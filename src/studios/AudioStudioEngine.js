export const SOUND_EFFECTS=[
 {id:"impact",label:"Cinematic impact"},{id:"riser",label:"Riser"},{id:"whoosh",label:"Whoosh / transition"},{id:"wind",label:"Wind / breeze"},{id:"rain",label:"Rainfall"},{id:"thunder",label:"Thunder"},{id:"ocean",label:"Ocean waves"},{id:"water",label:"River / flowing water"},{id:"birds",label:"Bird calls"},{id:"sunrise",label:"Nature sunrise soundscape"},{id:"insects",label:"Night insects"},{id:"fire",label:"Fire / crackling"},{id:"footsteps",label:"Footsteps"},{id:"horse",label:"Horse movement"},{id:"heartbeat",label:"Heartbeat"},{id:"breathing",label:"Breathing"},{id:"crowd",label:"Crowd ambience"},{id:"traffic",label:"Traffic ambience"},{id:"engine",label:"Vehicle engine"},{id:"machine",label:"Machinery"},{id:"door",label:"Door / latch"},{id:"glass",label:"Glass / ceramic"},{id:"metal",label:"Metal impacts"},{id:"clock",label:"Clock ticking"},{id:"alarm",label:"Alarm / notification"},{id:"laser",label:"Sci-fi laser"},{id:"sci-fi",label:"Sci-fi ambience"},{id:"drone",label:"Atmospheric drone"},{id:"explosion",label:"Cinematic explosion"},{id:"magic",label:"Magical shimmer"},{id:"wind-chimes",label:"Wind chimes"},{id:"piano",label:"Soft piano tone"},{id:"laughter",label:"Human laughter recording"},{id:"crystal",label:"Crystal chimes"},{id:"guitar",label:"Tropical guitar riff"},{id:"bass",label:"Bass instrument"},{id:"drums",label:"Percussion and drums"},{id:"strings",label:"Orchestral strings"},{id:"flute",label:"Flute"},{id:"brass",label:"Brass"},{id:"synth",label:"Synthesizer"},{id:"applause",label:"Applause"},{id:"dog",label:"Dog bark"},{id:"cat",label:"Cat meow"},{id:"custom",label:"Custom layered soundscape"}
];
function clamp(v,a,b){return Math.max(a,Math.min(b,Number(v)||a));}
function noise(seed){seed.x=(1664525*seed.x+1013904223)>>>0;return seed.x/4294967295*2-1;}
function wav(samples,sr){const b=new Uint8Array(44+samples.length*2),v=new DataView(b.buffer),s=(o,t)=>{for(let i=0;i<t.length;i++)b[o+i]=t.charCodeAt(i);};s(0,"RIFF");v.setUint32(4,b.length-8,true);s(8,"WAVE");s(12,"fmt ");v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,sr,true);v.setUint32(28,sr*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);s(36,"data");v.setUint32(40,samples.length*2,true);for(let i=0;i<samples.length;i++)v.setInt16(44+i*2,Math.round(Math.max(-1,Math.min(1,samples[i]))*32767),true);return new Blob([b],{type:"audio/wav"});}
function encodeStereoWav(left,right,sr){
 const frames=Math.min(left.length,right.length),bytes=new Uint8Array(44+frames*4),view=new DataView(bytes.buffer);
 const write=(offset,value)=>{for(let i=0;i<value.length;i++)bytes[offset+i]=value.charCodeAt(i);};
 write(0,"RIFF");view.setUint32(4,bytes.length-8,true);write(8,"WAVE");write(12,"fmt ");
 view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,2,true);view.setUint32(24,sr,true);
 view.setUint32(28,sr*4,true);view.setUint16(32,4,true);view.setUint16(34,16,true);write(36,"data");view.setUint32(40,frames*4,true);
 for(let i=0;i<frames;i++){view.setInt16(44+i*4,Math.round(Math.max(-1,Math.min(1,left[i]))*32767),true);view.setInt16(46+i*4,Math.round(Math.max(-1,Math.min(1,right[i]))*32767),true);}
 return new Blob([bytes],{type:"audio/wav"});
}

const SOUND_ALIASES={"nature":"sunrise","ambience":"sunrise","african-landscape":"sunrise","savanna":"sunrise","bird":"birds","birdsong":"birds","waves":"ocean","sea":"ocean","river":"water","stream":"water","fire-crackle":"fire","vehicle":"engine","car":"engine","motor":"engine","soundscape":"custom","notification":"alarm","laugh":"laughter","laughing":"laughter","bells":"crystal","chimes":"crystal","tropical-guitar":"guitar","acoustic-guitar":"guitar","percussion":"drums","violin":"strings","cello":"strings","woodwind":"flute","trumpet":"brass"};
function normalizedSoundType(value){const key=String(value||"impact").toLowerCase().trim().replace(/[_ ]+/g,"-");return SOUND_ALIASES[key]||key;}
// Kept as a compatibility guard for older callers. NYX no longer fabricates
// real-world or acoustic-instrument sounds with oscillators/noise.
export function generateSoundEffect(){
 throw new Error("Procedural audio generation is disabled for production. NYX requires a genuine source recording; no robotic substitute was generated.");
}

export function mixAudioTracks(tracks,{sampleRate=44100,normalize=true,peakLimit=0.98,maxDurationSeconds=180}={}){
 if(!Array.isArray(tracks)||!tracks.length)throw new Error("Add at least one audio track before mixing.");
 const sr=clamp(sampleRate,22050,48000),limit=clamp(maxDurationSeconds,1,180);
 const active=tracks.filter(track=>!track?.muted&&Array.isArray(track?.channels)&&track.channels[0] instanceof Float32Array&&track.channels[0].length);
 if(!active.length)throw new Error("All audio tracks are muted or contain no decoded audio.");
 if(active.length>12)throw new Error("NYX can mix up to 12 tracks at once.");
 const inputBytes=active.reduce((sum,track)=>sum+track.channels.slice(0,2).reduce((bytes,channel)=>bytes+channel.length*4,0),0);
 if(inputBytes>64*1024*1024)throw new Error("These tracks exceed the mobile-safe 64 MB decoded-audio limit. Shorten the tracks or mix fewer at a time.");
 const prepared=active.map(track=>{
  const channels=track.channels.slice(0,2),inputRate=clamp(track.sampleRate,8000,192000);
  const speed=clamp(track.playbackRate,0.25,4),gain=clamp(track.gain,0,2),pan=clamp(track.pan,-1,1),start=Math.max(0,Number(track.startSeconds)||0);
  const length=Math.max(...channels.map(channel=>channel.length));
  return {channels,inputRate,speed,gain,pan,start,length};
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
   const mono=(l+r)*0.5;
   // Balance stereo content without collapsing its width.
   const balanceL=track.pan>0?1-track.pan:1,balanceR=track.pan<0?1+track.pan:1;
   left[frame]+= (track.channels[1]?l:mono)*track.gain*balanceL;
   right[frame]+= (track.channels[1]?r:mono)*track.gain*balanceR;
  }
 }
 let peak=0,sumSquares=0;
 for(let i=0;i<frames;i++){peak=Math.max(peak,Math.abs(left[i]),Math.abs(right[i]));sumSquares+=(left[i]*left[i]+right[i]*right[i])*0.5;}
 const appliedGain=normalize&&peak>0?Math.min(peakLimit/peak,4):1;
 for(let i=0;i<frames;i++){left[i]*=appliedGain;right[i]*=appliedGain;}
 let outputPeak=0;for(let i=0;i<frames;i++)outputPeak=Math.max(outputPeak,Math.abs(left[i]),Math.abs(right[i]));
 return {blob:encodeStereoWav(left,right,sr),durationSeconds:frames/sr,sampleRate:sr,trackCount:active.length,peakBefore:peak,peakAfter:outputPeak,rmsBefore:Math.sqrt(sumSquares/frames),appliedGain};
}
