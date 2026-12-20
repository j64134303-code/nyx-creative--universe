export const SOUND_EFFECTS=[
 {id:"impact",label:"Cinematic impact"},{id:"riser",label:"Riser"},{id:"whoosh",label:"Whoosh / transition"},{id:"wind",label:"Wind / breeze"},{id:"rain",label:"Rainfall"},{id:"thunder",label:"Thunder"},{id:"ocean",label:"Ocean waves"},{id:"water",label:"River / flowing water"},{id:"birds",label:"Bird calls"},{id:"sunrise",label:"Nature sunrise soundscape"},{id:"insects",label:"Night insects"},{id:"fire",label:"Fire / crackling"},{id:"footsteps",label:"Footsteps"},{id:"horse",label:"Horse movement"},{id:"heartbeat",label:"Heartbeat"},{id:"breathing",label:"Breathing"},{id:"crowd",label:"Crowd ambience"},{id:"traffic",label:"Traffic ambience"},{id:"engine",label:"Vehicle engine"},{id:"machine",label:"Machinery"},{id:"door",label:"Door / latch"},{id:"glass",label:"Glass / ceramic"},{id:"metal",label:"Metal impacts"},{id:"clock",label:"Clock ticking"},{id:"alarm",label:"Alarm / notification"},{id:"laser",label:"Sci-fi laser"},{id:"sci-fi",label:"Sci-fi ambience"},{id:"drone",label:"Atmospheric drone"},{id:"explosion",label:"Cinematic explosion"},{id:"magic",label:"Magical shimmer"},{id:"wind-chimes",label:"Wind chimes"},{id:"piano",label:"Soft piano tone"},{id:"laughter",label:"Human laughter recording"},{id:"crystal",label:"Crystal chimes"},{id:"guitar",label:"Tropical guitar riff"},{id:"bass",label:"Bass instrument"},{id:"drums",label:"Percussion and drums"},{id:"strings",label:"Orchestral strings"},{id:"flute",label:"Flute"},{id:"brass",label:"Brass"},{id:"synth",label:"Synthesizer"},{id:"applause",label:"Applause"},{id:"dog",label:"Dog bark"},{id:"cat",label:"Cat meow"},{id:"custom",label:"Custom layered soundscape"}
];
function clamp(v,a,b){const number=Number(v);return Math.max(a,Math.min(b,Number.isFinite(number)?number:a));}
function encodeStereoWav(left,right,sr){
 const frames=Math.min(left.length,right.length),bytes=new Uint8Array(44+frames*4),view=new DataView(bytes.buffer);
 const write=(offset,value)=>{for(let i=0;i<value.length;i++)bytes[offset+i]=value.charCodeAt(i);};
 write(0,"RIFF");view.setUint32(4,bytes.length-8,true);write(8,"WAVE");write(12,"fmt ");
 view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,2,true);view.setUint32(24,sr,true);
 view.setUint32(28,sr*4,true);view.setUint16(32,4,true);view.setUint16(34,16,true);write(36,"data");view.setUint32(40,frames*4,true);
 for(let i=0;i<frames;i++){view.setInt16(44+i*4,Math.round(Math.max(-1,Math.min(1,left[i]))*32767),true);view.setInt16(46+i*4,Math.round(Math.max(-1,Math.min(1,right[i]))*32767),true);}
 return new Blob([bytes],{type:"audio/wav"});
}


// Kept as a compatibility guard for older callers. NYX no longer fabricates
// real-world or acoustic-instrument sounds with oscillators/noise.
export function generateSoundEffect(){
 throw new Error("Procedural audio generation is disabled for production. NYX requires a genuine source recording; no robotic substitute was generated.");
}

export const MASTERING_PRESETS=Object.freeze({
 clean:{compressor:.18,saturation:.02,reverb:.03,delay:0,width:1,lowShelf:.02,highShelf:.02},
 punch:{compressor:.58,saturation:.08,reverb:.01,delay:0,width:.96,lowShelf:.12,highShelf:.08},
 warm:{compressor:.32,saturation:.16,reverb:.12,delay:.03,width:1.04,lowShelf:.18,highShelf:-.04},
 cinematic:{compressor:.22,saturation:.04,reverb:.34,delay:.12,width:1.18,lowShelf:.08,highShelf:.12},
 wide:{compressor:.2,saturation:.03,reverb:.1,delay:.04,width:1.35,lowShelf:.02,highShelf:.1}
});
function applyMasterBus(left,right,sr,effects={}){
 const lowShelf=clamp(effects.lowShelf??0,-.4,.4),highShelf=clamp(effects.highShelf??0,-.4,.4);
 const compressor=clamp(effects.compressor,0,1),saturation=clamp(effects.saturation,0,.5);
 const reverb=clamp(effects.reverb,0,.6),delay=clamp(effects.delay,0,.35),width=clamp(effects.width??1,.5,1.5);
 let lowL=0,lowR=0,envelope=0,gain=1;
 const eqAlpha=1-Math.exp(-2*Math.PI*180/sr),attack=1-Math.exp(-1/(.012*sr)),release=1-Math.exp(-1/(.12*sr));
 const threshold=.72,ratio=1+compressor*5,drive=1+saturation*5,normalizer=Math.tanh(drive);
 const delayFrames=Math.max(1,Math.floor(sr*.31)),delayL=new Float32Array(delayFrames),delayR=new Float32Array(delayFrames);
 const reverbTimes=[.0297,.0371,.0411].map(seconds=>Math.max(1,Math.floor(sr*seconds)));
 const reverbL=reverbTimes.map(length=>new Float32Array(length)),reverbR=reverbTimes.map(length=>new Float32Array(length));
 const reverbPositions=[0,0,0];
 for(let i=0;i<left.length;i++){
  let l=left[i],r=right[i];
  lowL+=eqAlpha*(l-lowL);lowR+=eqAlpha*(r-lowR);
  l+=lowL*lowShelf+(l-lowL)*highShelf;
  r+=lowR*lowShelf+(r-lowR)*highShelf;
  const level=Math.max(Math.abs(l),Math.abs(r)),coefficient=level>envelope?attack:release;
  envelope+=coefficient*(level-envelope);
  const target=envelope>threshold?Math.pow(threshold/envelope,1-1/ratio):1;
  gain+=(target-gain)*(target<gain?.35:.025);
  l*=gain;r*=gain;
  if(saturation>0){l=Math.tanh(l*drive)/normalizer;r=Math.tanh(r*drive)/normalizer;}
  const mid=(l+r)*.5,side=(l-r)*.5*width;
  l=mid+side;r=mid-side;
  if(delay>0){
   const delayedL=delayL[i%delayFrames],delayedR=delayR[i%delayFrames];
   delayL[i%delayFrames]=l+delayedL*.28;delayR[i%delayFrames]=r+delayedR*.28;
   l+=delayedL*delay;r+=delayedR*delay;
  }
  if(reverb>0){
   let wetL=0,wetR=0;
   for(let tap=0;tap<reverbTimes.length;tap++){
    const position=reverbPositions[tap],oldL=reverbL[tap][position],oldR=reverbR[tap][position];
    reverbL[tap][position]=l+oldL*.52;reverbR[tap][position]=r+oldR*.52;
    reverbPositions[tap]=(position+1)%reverbTimes[tap];
    wetL+=oldL;wetR+=oldR;
   }
   l+=wetL*(reverb/3);r+=wetR*(reverb/3);
  }
  left[i]=l;right[i]=r;
 }
}
export function mixAudioTracks(tracks,{sampleRate=44100,normalize=true,peakLimit=0.98,maxDurationSeconds=180,effects=null}={}){
 if(!Array.isArray(tracks)||!tracks.length)throw new Error("Add at least one audio track before mixing.");
 const sr=clamp(sampleRate,22050,48000),limit=clamp(maxDurationSeconds,1,180);
 const active=tracks.filter(track=>!track?.muted&&Array.isArray(track?.channels)&&track.channels[0] instanceof Float32Array&&track.channels[0].length);
 if(!active.length)throw new Error("All audio tracks are muted or contain no decoded audio.");
 if(active.length>12)throw new Error("NYX can mix up to 12 tracks at once.");
 const inputBytes=active.reduce((sum,track)=>sum+track.channels.slice(0,2).reduce((bytes,channel)=>bytes+channel.length*4,0),0);
 if(inputBytes>64*1024*1024)throw new Error("These tracks exceed the mobile-safe 64 MB decoded-audio limit. Shorten the tracks or mix fewer at a time.");
 const prepared=active.map(track=>{
  const channels=track.channels.slice(0,2),inputRate=clamp(track.sampleRate??sr,8000,192000);
  const speed=clamp(track.playbackRate??1,0.25,4),gain=clamp(track.gain??1,0,2),pan=clamp(track.pan??0,-1,1),start=Math.max(0,Number(track.startSeconds)||0);
  const length=Math.max(...channels.map(channel=>channel.length));
  return {channels,inputRate,speed,gain,pan,start,length,fadeIn:clamp(track.fadeInSeconds,0,10),fadeOut:clamp(track.fadeOutSeconds,0,10)};
 });
 const duration=Math.min(limit,Math.max(...prepared.map(t=>t.start+t.length/t.inputRate/t.speed)));
 if(!Number.isFinite(duration)||duration<=0)throw new Error("The selected tracks have no usable duration.");
 const frames=Math.ceil(duration*sr),left=new Float32Array(frames),right=new Float32Array(frames);
 for(const track of prepared){
  const startFrame=Math.floor(track.start*sr),endFrame=Math.min(frames,startFrame+Math.ceil(track.length/track.inputRate/track.speed*sr));
  for(let frame=startFrame;frame<endFrame;frame++){
   const position=(frame-startFrame)/sr*track.inputRate*track.speed,index=Math.floor(position),fraction=position-index;
   if(index>=track.length)continue;
   const sample=(channel)=>{const a=channel[index]||0,b=channel[Math.min(index+1,channel.length-1)]||0;return a+(b-a)*fraction;};
   const l=sample(track.channels[0]),r=track.channels[1]?sample(track.channels[1]):l;
   const elapsed=(frame-startFrame)/sr,remaining=(endFrame-frame)/sr;
   const envelope=Math.min(1,track.fadeIn>0?elapsed/track.fadeIn:1,track.fadeOut>0?remaining/track.fadeOut:1);
   const mono=(l+r)*0.5;
   // Balance stereo content without collapsing its width.
   const balanceL=track.pan>0?1-track.pan:1,balanceR=track.pan<0?1+track.pan:1;
   left[frame]+= (track.channels[1]?l:mono)*track.gain*balanceL*envelope;
   right[frame]+= (track.channels[1]?r:mono)*track.gain*balanceR*envelope;
  }
 }
 if(effects){const settings=typeof effects==="string"?(MASTERING_PRESETS[effects]||MASTERING_PRESETS.clean):effects;applyMasterBus(left,right,sr,settings);}
 let peak=0,sumSquares=0;
 for(let i=0;i<frames;i++){peak=Math.max(peak,Math.abs(left[i]),Math.abs(right[i]));sumSquares+=(left[i]*left[i]+right[i]*right[i])*0.5;}
 const appliedGain=normalize&&peak>0?Math.min(peakLimit/peak,4):1;
 for(let i=0;i<frames;i++){left[i]*=appliedGain;right[i]*=appliedGain;}
 let outputPeak=0;for(let i=0;i<frames;i++)outputPeak=Math.max(outputPeak,Math.abs(left[i]),Math.abs(right[i]));
 return {blob:encodeStereoWav(left,right,sr),durationSeconds:frames/sr,sampleRate:sr,trackCount:active.length,peakBefore:peak,peakAfter:outputPeak,rmsBefore:Math.sqrt(sumSquares/frames),appliedGain,effectsApplied:effects?true:false};
}
