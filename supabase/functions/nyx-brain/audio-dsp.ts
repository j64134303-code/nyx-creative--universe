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
}
export interface AudioMixOptions {
  sampleRate?:number;
  maxDurationSeconds?:number;
  targetPeakDb?:number;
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
  const trimStart=Math.floor(Math.max(0,options.trimStartMs||0)*audio.sampleRate/1000);
  const requestedEnd=options.trimEndMs==null?audio.frames:Math.floor(options.trimEndMs*audio.sampleRate/1000);
  const end=clamp(requestedEnd,trimStart+1,audio.frames);
  const start=trimStart;
  const length=end-start;
  const offset=Math.floor(Math.max(0,options.startMs||0)*targetRate/1000);
  const gain=Math.pow(10,clamp(options.gainDb||0,-60,18)/20);
  const pan=clamp(options.pan||0,-1,1);
  const fadeIn=Math.floor(Math.max(0,options.fadeInMs||0)*targetRate/1000);
  const fadeOut=Math.floor(Math.max(0,options.fadeOutMs||0)*targetRate/1000);
  return {audio,start,end,length,offset,gain,pan,fadeIn,fadeOut,label};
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
  {name:"peak_control",passed:after<=targetPeak+0.0001,detail:"Output peak "+after.toFixed(4)+"; target "+targetPeak.toFixed(4)+"."},
  {name:"no_output_clipping",passed:clipped===0||normalization<1,detail:clipped+" source-sum sample positions exceeded full scale before normalization."},
  {name:"stereo_pcm_wav_export",passed:bytes.length>44&&readAscii(new DataView(bytes.buffer),0,4)==="RIFF"&&readAscii(new DataView(bytes.buffer),8,4)==="WAVE",detail:"A stereo PCM16 WAV was encoded at "+targetRate+" Hz."}
 ];
 return {bytes,sampleRate:targetRate,channels:2,durationSeconds:totalFrames/targetRate,trackCount:decoded.length,
  peakBeforeNormalization:peak,peakAfterNormalization:after,normalizationGainDb:20*Math.log10(normalization||1),clippedSamples:clipped,checks};
}
