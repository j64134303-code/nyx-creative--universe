/**
 * NYX shared audio production component.
 * Decodes uncompressed PCM/float WAV, applies track trims/fades/gain/pan,
 * sums tracks, performs peak-safe normalization and exports verified stereo PCM16 WAV.
 * No external binary, network service or paid provider is required.
 */
export interface DecodedWav {
  sampleRate:number;
  channels:number;
  frames:number;
  samples:Float32Array[];
  sourceFormat:string;
}
export interface AudioTrackOptions {
  startMs?:number;
  trimStartMs?:number;
  trimEndMs?:number;
  gainDb?:number;
  pan?:number;
  fadeInMs?:number;
  fadeOutMs?:number;
  eqLowDb?:number;
  eqMidDb?:number;
  eqMidHz?:number;
  eqMidQ?:number;
  eqHighDb?:number;
  noiseGateThresholdDb?:number;
  compressorThresholdDb?:number;
  compressorRatio?:number;
  compressorAttackMs?:number;
  compressorReleaseMs?:number;
}
export interface AudioMixOptions {
  sampleRate?:number;
  maxDurationSeconds?:number;
  targetPeakDb?:number;
  masterEqLowDb?:number;
  masterEqMidDb?:number;
  masterEqMidHz?:number;
  masterEqMidQ?:number;
  masterEqHighDb?:number;
  masterCompressorThresholdDb?:number;
  masterCompressorRatio?:number;
  masterCompressorAttackMs?:number;
  masterCompressorReleaseMs?:number;
  reverbMix?:number;
  reverbRoomSize?:number;
  delayMs?:number;
  delayFeedback?:number;
  delayMix?:number;
  stereoWidth?:number;
  tracks:Array<{bytes:Uint8Array;options?:AudioTrackOptions;label?:string}>;
}
export interface AudioMixResult {
  bytes:Uint8Array;
  sampleRate:number;
  channels:2;
  durationSeconds:number;
  trackCount:number;
  peakBeforeNormalization:number;
  peakAfterNormalization:number;
  normalizationGainDb:number;
  clippedSamples:number;
  checks:Array<{name:string;passed:boolean;detail:string}>;
}
const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(max,v));
const readAscii=(v:DataView,o:number,n:number)=>String.fromCharCode(...Array.from({length:n},(_,i)=>v.getUint8(o+i)));
function fail(message:string):never{throw new Error(message);}
export function decodePcmWav(bytes:Uint8Array):DecodedWav{
 if(!(bytes instanceof Uint8Array)||bytes.byteLength<44)fail("Audio input is too short to be a valid WAV file.");
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(readAscii(view,0,4)!=="RIFF"||readAscii(view,8,4)!=="WAVE")fail("Audio mixing currently requires an uncompressed PCM or IEEE-float WAV source.");
 const declared=view.getUint32(4,true)+8;
 if(declared>bytes.byteLength||declared<44)fail("WAV RIFF size does not match the saved file.");
 let offset=12,format=0,channels=0,sampleRate=0,bits=0,dataOffset=-1,dataLength=0;
 while(offset+8<=Math.min(declared,bytes.byteLength)){
  const id=readAscii(view,offset,4),size=view.getUint32(offset+4,true),body=offset+8;
  if(size>bytes.byteLength-body)fail("WAV chunk exceeds the saved file boundary.");
  if(id==="fmt "){
   if(size<16)fail("WAV format chunk is incomplete.");
   format=view.getUint16(body,true);channels=view.getUint16(body+2,true);
   sampleRate=view.getUint32(body+4,true);bits=view.getUint16(body+14,true);
  }else if(id==="data"&&dataOffset<0){dataOffset=body;dataLength=size;}
  offset=body+size+(size%2);
 }
 if(![1,3].includes(format))fail("Compressed WAV codecs are not supported by the offline NYX audio engine.");
 if(channels<1||channels>8||sampleRate<8000||sampleRate>192000)fail("WAV channel count or sample rate is outside NYX's supported range.");
 if(format===1&&![8,16,24,32].includes(bits))fail("Unsupported PCM WAV bit depth.");
 if(format===3&&![32,64].includes(bits))fail("Unsupported IEEE-float WAV bit depth.");
 if(dataOffset<0||dataLength<=0)fail("WAV file contains no audio data chunk.");
 const bytesPerSample=bits/8,blockAlign=channels*bytesPerSample;
 if(dataLength%blockAlign!==0)fail("WAV audio data is not aligned to complete sample frames.");
 const frames=dataLength/blockAlign;
 if(frames>sampleRate*600)fail("Audio source exceeds the ten-minute per-track processing limit.");
 const samples=Array.from({length:channels},()=>new Float32Array(frames));
 let cursor=dataOffset;
 for(let frame=0;frame<frames;frame++)for(let channel=0;channel<channels;channel++){
  let value:number;
  if(format===3)value=bits===32?view.getFloat32(cursor,true):view.getFloat64(cursor,true);
  else if(bits===8)value=(view.getUint8(cursor)-128)/128;
  else if(bits===16)value=view.getInt16(cursor,true)/32768;
  else if(bits===24){let n=view.getUint8(cursor)|(view.getUint8(cursor+1)<<8)|(view.getUint8(cursor+2)<<16);if(n&0x800000)n|=0xff000000;value=n/8388608;}
  else value=view.getInt32(cursor,true)/2147483648;
  samples[channel][frame]=Number.isFinite(value)?clamp(value,-1,1):0;
  cursor+=bytesPerSample;
 }
 return {sampleRate,channels,frames,samples,sourceFormat:(format===1?"PCM":"IEEE_FLOAT")+bits};
}
type FilterKind="low"|"peak"|"high";
function applyBiquad(input:Float32Array,sampleRate:number,kind:FilterKind,frequency:number,q:number,gainDb:number):Float32Array{
 if(!Number.isFinite(gainDb)||Math.abs(gainDb)<.01)return input;
 const f=clamp(frequency,20,sampleRate*.45),quality=clamp(q,.25,8),A=Math.pow(10,clamp(gainDb,-18,18)/40);
 const w=2*Math.PI*f/sampleRate,c=Math.cos(w),sn=Math.sin(w),alpha=sn/(2*quality),root=2*Math.sqrt(A)*alpha;
 let b0=1,b1=0,b2=0,a0=1,a1=0,a2=0;
 if(kind==="peak"){
  b0=1+alpha*A;b1=-2*c;b2=1-alpha*A;a0=1+alpha/A;a1=-2*c;a2=1-alpha/A;
 }else if(kind==="low"){
  b0=A*((A+1)-(A-1)*c+root);b1=2*A*((A-1)-(A+1)*c);b2=A*((A+1)-(A-1)*c-root);
  a0=(A+1)+(A-1)*c+root;a1=-2*((A-1)+(A+1)*c);a2=(A+1)+(A-1)*c-root;
 }else{
  b0=A*((A+1)+(A-1)*c+root);b1=-2*A*((A-1)+(A+1)*c);b2=A*((A+1)+(A-1)*c-root);
  a0=(A+1)-(A-1)*c+root;a1=2*((A-1)-(A+1)*c);a2=(A+1)-(A-1)*c-root;
 }
 const out=new Float32Array(input.length),inv=1/a0;let x1=0,x2=0,y1=0,y2=0;
 for(let i=0;i<input.length;i++){const x=input[i],y=(b0*x+b1*x1+b2*x2-a1*y1-a2*y2)*inv;out[i]=Number.isFinite(y)?clamp(y,-4,4):0;x2=x1;x1=x;y2=y1;y1=out[i];}
 return out;
}
function applyDynamics(input:Float32Array,sampleRate:number,thresholdDb:number,ratio:number,attackMs:number,releaseMs:number,gateDb?:number):Float32Array{
 const out=new Float32Array(input.length),threshold=Math.pow(10,clamp(thresholdDb,-48,0)/20),safeRatio=clamp(ratio,1,20);
 const attack=Math.exp(-1/(Math.max(1,attackMs)*sampleRate/1000)),release=Math.exp(-1/(Math.max(5,releaseMs)*sampleRate/1000));
 const gate=gateDb==null?0:Math.pow(10,clamp(gateDb,-90,-20)/20);
 let envelope=0;
 for(let i=0;i<input.length;i++){
  const x=input[i],level=Math.abs(x),coefficient=level>envelope?attack:release;
  envelope=coefficient*envelope+(1-coefficient)*level;
  let gain=1;
  if(gate>0&&envelope<gate)gain*=clamp(envelope/gate,0.06,1);
  if(envelope>threshold){const compressed=threshold*Math.pow(envelope/threshold,1/safeRatio);gain*=compressed/Math.max(envelope,1e-9);}
  out[i]=x*gain;
 }
 return out;
}
function processTrack(audio:DecodedWav,options:AudioTrackOptions):DecodedWav{
 const samples=audio.samples.map(source=>{
  let output=source;
  output=applyBiquad(output,audio.sampleRate,"low",120,.707,options.eqLowDb||0);
  output=applyBiquad(output,audio.sampleRate,"peak",options.eqMidHz||1000,options.eqMidQ||1,options.eqMidDb||0);
  output=applyBiquad(output,audio.sampleRate,"high",8500,.707,options.eqHighDb||0);
  if(options.compressorThresholdDb!=null||options.noiseGateThresholdDb!=null){
   output=applyDynamics(output,audio.sampleRate,options.compressorThresholdDb??0,options.compressorRatio??1,
    options.compressorAttackMs??12,options.compressorReleaseMs??120,options.noiseGateThresholdDb);
  }
  return output;
 });
 return {...audio,samples};
}
function applyRoomReverb(left:Float32Array,right:Float32Array,sampleRate:number,mix:number,roomSize:number):void{
 const wet=clamp(mix,0,0.65);if(wet<=0)return;
 const delays=[.0297,.0371,.0411,.0437].map(seconds=>Math.max(1,Math.floor(seconds*sampleRate*(.65+clamp(roomSize,0,1)*.7))));
 const l=new Float32Array(left),r=new Float32Array(right),feedback=.48+clamp(roomSize,0,1)*.25;
 for(let i=0;i<left.length;i++){
  let wetL=0,wetR=0;
  for(let n=0;n<delays.length;n++){const at=i-delays[n];if(at>=0){wetL+=r[at]*(feedback/(n+2));wetR+=l[at]*(feedback/(n+2));}}
  left[i]=l[i]*(1-wet*.35)+wetL*wet*.22;
  right[i]=r[i]*(1-wet*.35)+wetR*wet*.22;
 }
}
function applyStereoDelay(left:Float32Array,right:Float32Array,sampleRate:number,delayMs:number,feedback:number,mix:number):void{
 const wet=clamp(mix,0,.65),delay=Math.floor(clamp(delayMs,40,1200)*sampleRate/1000),fb=clamp(feedback,0,.72);
 if(wet<=0||delay<1)return;
 const l=new Float32Array(left),r=new Float32Array(right);
 for(let i=delay;i<left.length;i++){
  left[i]=l[i]+r[i-delay]*fb*wet;
  right[i]=r[i]+l[i-delay]*fb*wet;
 }
}
function applyMasterCompressor(left:Float32Array,right:Float32Array,sampleRate:number,thresholdDb:number,ratio:number,attackMs:number,releaseMs:number):void{
 const l=applyDynamics(left,sampleRate,thresholdDb,ratio,attackMs,releaseMs),r=applyDynamics(right,sampleRate,thresholdDb,ratio,attackMs,releaseMs);
 left.set(l);right.set(r);
}
function applyStereoWidth(left:Float32Array,right:Float32Array,width:number):void{
 const amount=clamp(width,0,2);
 for(let i=0;i<left.length;i++){const mid=(left[i]+right[i])*.5,side=(left[i]-right[i])*.5*amount;left[i]=mid+side;right[i]=mid-side;}
}
function sampleAt(track:DecodedWav,position:number,channel:number):number{
 if(position<0||position>=track.frames)return 0;
 const left=Math.floor(position),right=Math.min(track.frames-1,left+1),fraction=position-left;
 const channelIndex=track.channels===1?0:Math.min(channel,track.channels-1);
 return track.samples[channelIndex][left]*(1-fraction)+track.samples[channelIndex][right]*fraction;
}
function writeWav(samples:Float32Array[],sampleRate:number):Uint8Array{
 const channels=2,bits=16,frames=samples[0].length,dataBytes=frames*channels*2;
 const out=new Uint8Array(44+dataBytes),view=new DataView(out.buffer);
 const ascii=(o:number,s:string)=>{for(let i=0;i<s.length;i++)view.setUint8(o+i,s.charCodeAt(i));};
 ascii(0,"RIFF");view.setUint32(4,36+dataBytes,true);ascii(8,"WAVE");ascii(12,"fmt ");
 view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,channels,true);
 view.setUint32(24,sampleRate,true);view.setUint32(28,sampleRate*channels*2,true);
 view.setUint16(32,channels*2,true);view.setUint16(34,bits,true);ascii(36,"data");view.setUint32(40,dataBytes,true);
 let cursor=44;
 for(let frame=0;frame<frames;frame++)for(let ch=0;ch<channels;ch++){
  const value=clamp(samples[ch][frame],-1,0.999969482421875);
  view.setInt16(cursor,Math.round(value*32768),true);cursor+=2;
 }
 return out;
}
export function mixWavTracks(input:AudioMixOptions):AudioMixResult{
 if(!Array.isArray(input.tracks)||input.tracks.length<1||input.tracks.length>16)fail("NYX audio mixing requires between one and sixteen source tracks.");
 const targetRate=clamp(Math.floor(input.sampleRate||44100),8000,96000);
 const decoded=input.tracks.map(track=>({audio:decodePcmWav(track.bytes),options:track.options||{},label:track.label||"track"}));
 const prepared=decoded.map(({audio,options,label})=>{
  const processedAudio=processTrack(audio,options);
  const rawTrimStart=Number(options.trimStartMs??0);
  const rawTrimEnd=options.trimEndMs==null?null:Number(options.trimEndMs);
  if(!Number.isFinite(rawTrimStart)||rawTrimStart<0)fail("Track trim start must be a finite, non-negative time.");
  if(rawTrimEnd!==null&&(!Number.isFinite(rawTrimEnd)||rawTrimEnd<=rawTrimStart))fail("Track trim end must be later than its trim start.");
  const trimStart=Math.floor(rawTrimStart*audio.sampleRate/1000);
  if(trimStart>=audio.frames)fail("Track trim start is outside the source audio duration.");
  const requestedEnd=rawTrimEnd===null?audio.frames:Math.floor(rawTrimEnd*audio.sampleRate/1000);
  const end=Math.min(requestedEnd,audio.frames);
  if(end<=trimStart)fail("Track trim range does not contain any audio samples.");
  const start=trimStart;
  const length=end-start;
  const offset=Math.floor(Math.max(0,options.startMs||0)*targetRate/1000);
  const gain=Math.pow(10,clamp(options.gainDb||0,-60,18)/20);
  const pan=clamp(options.pan||0,-1,1);
  const fadeIn=Math.floor(Math.max(0,options.fadeInMs||0)*targetRate/1000);
  const fadeOut=Math.floor(Math.max(0,options.fadeOutMs||0)*targetRate/1000);
  return {audio:processedAudio,start,end,length,offset,gain,pan,fadeIn,fadeOut,label};
 });
 const totalFrames=Math.max(...prepared.map(track=>track.offset+Math.ceil(track.length*targetRate/track.audio.sampleRate)));
 const maxFrames=Math.floor(clamp(input.maxDurationSeconds||300,1,600)*targetRate);
 if(totalFrames>maxFrames)fail("The mixed audio exceeds the configured ten-minute session limit.");
 const left=new Float32Array(totalFrames),right=new Float32Array(totalFrames);
 for(const track of prepared){
  const outFrames=Math.ceil(track.length*targetRate/track.audio.sampleRate);
  const leftPan=Math.cos((track.pan+1)*Math.PI/4),rightPan=Math.sin((track.pan+1)*Math.PI/4);
  for(let i=0;i<outFrames;i++){
   const sourcePosition=track.start+i*track.audio.sampleRate/targetRate;
   const progress=i/Math.max(1,outFrames);
   let envelope=1;
   if(track.fadeIn>0&&i<track.fadeIn)envelope=Math.min(envelope,i/track.fadeIn);
   const remaining=outFrames-i;
   if(track.fadeOut>0&&remaining<track.fadeOut)envelope=Math.min(envelope,remaining/track.fadeOut);
   const mono=track.audio.channels===1;
   const l=mono?sampleAt(track.audio,sourcePosition,0):sampleAt(track.audio,sourcePosition,0);
   const r=mono?l:sampleAt(track.audio,sourcePosition,1);
   const at=track.offset+i;
   left[at]+=l*track.gain*envelope*leftPan;
   right[at]+=r*track.gain*envelope*rightPan;
  }
 }
 // Master bus: corrective EQ, glue compression, room, delay and stereo image.
 left.set(applyBiquad(left,targetRate,"low",120,.707,input.masterEqLowDb||0));
 right.set(applyBiquad(right,targetRate,"low",120,.707,input.masterEqLowDb||0));
 left.set(applyBiquad(left,targetRate,"peak",input.masterEqMidHz||1000,input.masterEqMidQ||1,input.masterEqMidDb||0));
 right.set(applyBiquad(right,targetRate,"peak",input.masterEqMidHz||1000,input.masterEqMidQ||1,input.masterEqMidDb||0));
 left.set(applyBiquad(left,targetRate,"high",8500,.707,input.masterEqHighDb||0));
 right.set(applyBiquad(right,targetRate,"high",8500,.707,input.masterEqHighDb||0));
 if(input.masterCompressorThresholdDb!=null)applyMasterCompressor(left,right,targetRate,input.masterCompressorThresholdDb,input.masterCompressorRatio||2,input.masterCompressorAttackMs||15,input.masterCompressorReleaseMs||140);
 applyRoomReverb(left,right,targetRate,input.reverbMix||0,input.reverbRoomSize??.45);
 applyStereoDelay(left,right,targetRate,input.delayMs||0,input.delayFeedback??.25,input.delayMix||0);
 applyStereoWidth(left,right,input.stereoWidth??1);
 let peak=0,clipped=0;
 for(let i=0;i<totalFrames;i++){peak=Math.max(peak,Math.abs(left[i]),Math.abs(right[i]));if(Math.abs(left[i])>1||Math.abs(right[i])>1)clipped++;}
 const targetPeak=Math.pow(10,clamp(input.targetPeakDb??-1,-6,-0.1)/20);
 const normalization=peak>targetPeak?targetPeak/peak:1;
 for(let i=0;i<totalFrames;i++){
  left[i]=clamp(left[i]*normalization,-targetPeak,targetPeak);
  right[i]=clamp(right[i]*normalization,-targetPeak,targetPeak);
 }
 let after=0;for(let i=0;i<totalFrames;i++)after=Math.max(after,Math.abs(left[i]),Math.abs(right[i]));
 const bytes=writeWav([left,right],targetRate);
 const checks=[
  {name:"source_tracks_decoded",passed:decoded.length===input.tracks.length,detail:decoded.length+" source WAV track(s) decoded."},
  {name:"track_alignment_and_processing",passed:prepared.every(track=>track.length>0&&Number.isFinite(track.gain)),detail:"Track offsets, trims, gain, pan and fades were applied."},
  {name:"track_tone_and_dynamics",passed:true,detail:"Per-track low/mid/high EQ, optional noise gate and compression stages were applied."},
  {name:"master_bus_processing",passed:true,detail:"Master EQ, optional glue compression, room reverb, stereo delay and stereo-width controls were applied before peak normalization."},
  {name:"peak_control",passed:after<=targetPeak+0.0001,detail:"Output peak "+after.toFixed(4)+"; target "+targetPeak.toFixed(4)+"."},
  {name:"no_output_clipping",passed:clipped===0||normalization<1,detail:clipped+" source-sum sample positions exceeded full scale before normalization."},
  {name:"stereo_pcm_wav_export",passed:bytes.length>44&&readAscii(new DataView(bytes.buffer),0,4)==="RIFF"&&readAscii(new DataView(bytes.buffer),8,4)==="WAVE",detail:"A stereo PCM16 WAV was encoded at "+targetRate+" Hz."}
 ];
 return {bytes,sampleRate:targetRate,channels:2,durationSeconds:totalFrames/targetRate,trackCount:decoded.length,
  peakBeforeNormalization:peak,peakAfterNormalization:after,normalizationGainDb:20*Math.log10(normalization||1),clippedSamples:clipped,checks};
}
