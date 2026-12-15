export const SOUND_EFFECTS=[
 {id:"impact",label:"Cinematic impact"},{id:"riser",label:"Riser"},{id:"whoosh",label:"Whoosh / transition"},{id:"wind",label:"Wind / breeze"},{id:"rain",label:"Rainfall"},{id:"thunder",label:"Thunder"},{id:"ocean",label:"Ocean waves"},{id:"water",label:"River / flowing water"},{id:"birds",label:"Bird calls"},{id:"sunrise",label:"Nature sunrise soundscape"},{id:"insects",label:"Night insects"},{id:"fire",label:"Fire / crackling"},{id:"footsteps",label:"Footsteps"},{id:"horse",label:"Horse movement"},{id:"heartbeat",label:"Heartbeat"},{id:"breathing",label:"Breathing"},{id:"crowd",label:"Crowd ambience"},{id:"traffic",label:"Traffic ambience"},{id:"engine",label:"Vehicle engine"},{id:"machine",label:"Machinery"},{id:"door",label:"Door / latch"},{id:"glass",label:"Glass / ceramic"},{id:"metal",label:"Metal impacts"},{id:"clock",label:"Clock ticking"},{id:"alarm",label:"Alarm / notification"},{id:"laser",label:"Sci-fi laser"},{id:"sci-fi",label:"Sci-fi ambience"},{id:"drone",label:"Atmospheric drone"},{id:"explosion",label:"Cinematic explosion"},{id:"magic",label:"Magical shimmer"},{id:"wind-chimes",label:"Wind chimes"},{id:"piano",label:"Soft piano tone"},{id:"laughter",label:"Human laughter (synthetic)"},{id:"crystal",label:"Crystal chimes"},{id:"guitar",label:"Tropical guitar riff"},{id:"bass",label:"Bass instrument"},{id:"drums",label:"Percussion and drums"},{id:"strings",label:"Orchestral strings"},{id:"flute",label:"Flute"},{id:"brass",label:"Brass"},{id:"synth",label:"Synthesizer"},{id:"applause",label:"Applause"},{id:"dog",label:"Dog bark"},{id:"cat",label:"Cat meow"},{id:"custom",label:"Custom layered soundscape"}
];
function clamp(v,a,b){return Math.max(a,Math.min(b,Number(v)||a));}
function noise(seed){seed.x=(1664525*seed.x+1013904223)>>>0;return seed.x/4294967295*2-1;}
function wav(samples,sr){const b=new Uint8Array(44+samples.length*2),v=new DataView(b.buffer),s=(o,t)=>{for(let i=0;i<t.length;i++)b[o+i]=t.charCodeAt(i);};s(0,"RIFF");v.setUint32(4,b.length-8,true);s(8,"WAVE");s(12,"fmt ");v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,sr,true);v.setUint32(28,sr*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);s(36,"data");v.setUint32(40,samples.length*2,true);for(let i=0;i<samples.length;i++)v.setInt16(44+i*2,Math.round(Math.max(-1,Math.min(1,samples[i]))*32767),true);return new Blob([b],{type:"audio/wav"});}

const SOUND_ALIASES={"nature":"sunrise","ambience":"sunrise","african-landscape":"sunrise","savanna":"sunrise","bird":"birds","birdsong":"birds","waves":"ocean","sea":"ocean","river":"water","stream":"water","fire-crackle":"fire","vehicle":"engine","car":"engine","motor":"engine","soundscape":"custom","notification":"alarm","laugh":"laughter","laughing":"laughter","bells":"crystal","chimes":"crystal","tropical-guitar":"guitar","acoustic-guitar":"guitar","percussion":"drums","violin":"strings","cello":"strings","woodwind":"flute","trumpet":"brass"};
function normalizedSoundType(value){const key=String(value||"impact").toLowerCase().trim().replace(/[_ ]+/g,"-");return SOUND_ALIASES[key]||key;}
export function generateSoundEffect({type="impact",duration=3,intensity=0.7,musicalTone=false,noBackgroundMusic=false,sampleRate=44100,layers=[]}={}){
 const sr=clamp(sampleRate,22050,48000),seconds=clamp(duration,0.5,30),gain=clamp(intensity,0,1),kind=normalizedSoundType(type);
 const supportedTypes=new Set(SOUND_EFFECTS.map(item=>item.id));
 if(!supportedTypes.has(kind))throw new Error("NYX has no verified synthesis profile for the requested sound type: "+kind+". No generic impact sound was substituted.");
 const layerSet=new Set(Array.isArray(layers)?layers.map(item=>String(item).toLowerCase()):[]);
 const supportedLayers=new Set(["birds","wind","water","rain","thunder","ocean","fire","insects","crowd","traffic","engine","machine","drone","laughter","crystal","guitar","bass","drums","strings","flute","brass","synth","applause","dog","cat","horse","footsteps","heartbeat","breathing","music","musicaltone"]);
 const unknownLayers=[...layerSet].filter(layer=>!supportedLayers.has(layer));
 if(unknownLayers.length)throw new Error("NYX cannot render these requested audio layers yet: "+unknownLayers.join(", ")+". No layer was silently omitted.");
 if(kind==="sunrise"){layerSet.add("birds");layerSet.add("wind");}
 if(kind==="custom"&&!layerSet.size){layerSet.add("wind");layerSet.add("drone");}
 const out=new Float32Array(Math.floor(sr*seconds)),seed={x:0x1234abcd};let low=0,slow=0;
 for(let i=0;i<out.length;i++){
  const t=i/sr,p=t/seconds,n=noise(seed),fade=Math.min(1,t/.22)*Math.min(1,(seconds-t)/Math.min(.75,seconds*.22));
  low+=.012*(n-low);slow+=.0018*(low-slow);const air=low*1.7+slow*1.2;
  const phase=t%1.9,active=(phase>.12&&phase<.52)||(phase>.94&&phase<1.16),local=phase>.94?phase-.94:phase-.12,len=phase>.94?.22:.4;
  const chirp=active?Math.sin(Math.PI*Math.max(0,Math.min(1,local/len)))**1.5:0;
  const birds=Math.sin(2*Math.PI*(1850+1050*Math.sin(Math.PI*Math.max(0,local/len))+260*Math.sin(t*2.1))*t)*chirp*.42;
  const breeze=air*(.25+.75*(.5+.5*Math.sin(t*.43)));let x=0;
  if(kind==="impact"||kind==="explosion"){const decay=Math.exp(-t*(kind==="impact"?22:5.5));x=(Math.sin(2*Math.PI*(kind==="impact"?90:48)*t)*.75+n*.45)*decay;}
  else if(kind==="riser")x=(Math.sin(2*Math.PI*(80+1200*p*p)*t)*.45+n*.35*p)*Math.pow(p,1.7);
  else if(kind==="whoosh")x=(air*1.5+Math.sin(2*Math.PI*(180+900*p)*t)*.2)*Math.sin(Math.PI*p);
  else if(kind==="wind")x=breeze*1.8;
  else if(kind==="rain")x=(n*.75+Math.sin(2*Math.PI*1800*t)*.06)*(.55+.45*Math.sin(t*.7));
  else if(kind==="thunder")x=(air*.9+Math.sin(2*Math.PI*(38+18*Math.sin(t*.8))*t)*.65)*(.4+.6*Math.exp(-Math.max(0,t-seconds*.22)*1.3));
  else if(kind==="ocean")x=(air*1.4+n*.12)*(.35+.65*(.5+.5*Math.sin(2*Math.PI*t/6)));
  else if(kind==="water")x=(air*.8+n*.12)*(.65+.2*Math.sin(t*3)+.15*Math.sin(t*7));
  else if(kind==="birds")x=birds+air*.08;
  else if(kind==="sunrise")x=birds+breeze*.95;
  else if(kind==="insects")x=Math.sin(2*Math.PI*(4300+150*Math.sin(t*8))*t)*(.12+.1*Math.sin(t*17))+n*.035;
  else if(kind==="fire")x=air*.25+(n>.94?Math.pow((n-.94)/.06,2):0)*.85+n*.04;
  else if(kind==="footsteps"||kind==="horse"){const beat=t%(kind==="horse"?.72:.52),pulse=Math.exp(-beat*(kind==="horse"?18:25));x=(n*.5+Math.sin(2*Math.PI*(kind==="horse"?72:90)*t)*.45)*pulse;}
  else if(kind==="heartbeat"){const q=t%.86,pulse=Math.exp(-Math.pow((q-.08)*22,2))+Math.exp(-Math.pow((q-.22)*18,2))*.6;x=(Math.sin(2*Math.PI*58*t)+n*.1)*pulse;}
  else if(kind==="breathing")x=air*(.3+.7*(.5+.5*Math.sin(2*Math.PI*t/3.6)));
  else if(kind==="crowd")x=air*.55+n*.08+Math.sin(2*Math.PI*(170+9*Math.sin(t*2))*t)*.035;
  else if(kind==="traffic"||kind==="engine")x=air*.65+Math.sin(2*Math.PI*(kind==="engine"?55:65)*t)*(.24+.15*Math.sin(t));
  else if(kind==="machine")x=Math.sin(2*Math.PI*92*t)*.35+Math.sin(2*Math.PI*184*t)*.16+n*.12;
  else if(kind==="door"||kind==="glass"||kind==="metal"){const f=kind==="glass"?1250:kind==="metal"?420:115,decay=Math.exp(-t*(kind==="door"?18:8));x=(Math.sin(2*Math.PI*f*t)+Math.sin(2*Math.PI*f*1.4*t)*.45)*decay*.45;}
  else if(kind==="clock"){const q=t%1;x=(Math.sin(2*Math.PI*1300*t)*Math.exp(-q*85)+Math.sin(2*Math.PI*90*t)*Math.exp(-q*30))*.55;}
  else if(kind==="alarm")x=(Math.sin(2*Math.PI*880*t)+Math.sin(2*Math.PI*1046.5*t)*.4)*(.35+.2*Math.sin(t*13));
  else if(kind==="laser")x=Math.sin(2*Math.PI*(1250-950*p)*t)*Math.exp(-t*2.1);
  else if(kind==="sci-fi")x=Math.sin(2*Math.PI*(70+320*p)*t)*.28+Math.sin(2*Math.PI*(440+70*Math.sin(t*2))*t)*.12+n*.04;
  else if(kind==="drone")x=(Math.sin(2*Math.PI*55*t)+Math.sin(2*Math.PI*82.4*t)*.55+Math.sin(2*Math.PI*110.1*t)*.25)*.25*(.7+.3*Math.sin(t*1.3));
  else if(kind==="magic"||kind==="wind-chimes"||kind==="piano"){const f=kind==="piano"?261.63:kind==="magic"?660:880,decay=kind==="piano"?Math.exp(-t*1.7):.4+.6*Math.sin(Math.PI*p)**2;x=(Math.sin(2*Math.PI*f*t)+Math.sin(2*Math.PI*f*1.25*t)*.5)*.22*decay;}
  else if(kind==="custom")x=birds*.6+breeze*.8+Math.sin(2*Math.PI*(90+18*Math.sin(t*.8))*t)*.12;
  else x=(Math.sin(2*Math.PI*85*t)*.45+n*.15)*Math.exp(-t*4);
  if(layerSet.has("birds")&&kind!=="birds"&&kind!=="sunrise")x+=birds*.7;
  if(layerSet.has("wind")&&kind!=="wind"&&kind!=="sunrise")x+=breeze*.65;
  if(layerSet.has("water"))x+=air*.35*Math.sin(t*3.1);
  if(layerSet.has("rain")&&kind!=="rain")x+=(n*.65+Math.sin(2*Math.PI*1800*t)*.05)*.22;
  if(layerSet.has("thunder")&&kind!=="thunder")x+=(Math.sin(2*Math.PI*42*t)*.45+n*.18)*(.25+.35*Math.exp(-Math.max(0,t-seconds*.2)));
  if(layerSet.has("ocean")&&kind!=="ocean")x+=(air+n*.08)*(.18+.2*(.5+.5*Math.sin(2*Math.PI*t/6)));
  if(layerSet.has("fire")&&kind!=="fire")x+=(n>.94?Math.pow((n-.94)/.06,2):0)*.22;
  if(layerSet.has("insects")&&kind!=="insects")x+=Math.sin(2*Math.PI*(4300+120*Math.sin(t*8))*t)*.07;
  if(layerSet.has("crowd")&&kind!=="crowd")x+=(air*.2+Math.sin(2*Math.PI*(165+8*Math.sin(t*2))*t)*.03);
  if(layerSet.has("traffic")&&kind!=="traffic")x+=Math.sin(2*Math.PI*(65+15*Math.sin(t*.4))*t)*.12;
  if(layerSet.has("engine")&&kind!=="engine")x+=Math.sin(2*Math.PI*(58+6*Math.sin(t*2))*t)*.13;
  if(layerSet.has("machine")&&kind!=="machine")x+=(Math.sin(2*Math.PI*92*t)+Math.sin(2*Math.PI*184*t)*.5)*.09;
  if(layerSet.has("drone")&&kind!=="drone")x+=(Math.sin(2*Math.PI*55*t)+Math.sin(2*Math.PI*82.4*t)*.5)*.09;
  // Additional original procedural layers. These are synthesis approximations,
  // not claims of sampled human/animal recordings or acoustic instrument performances.
  if(layerSet.has("guitar")){
   const step=.315,beat=Math.floor(t/step),local=t-beat*step;
   const notes=[196,220,246.94,293.66,329.63,293.66,246.94,220];
   const freq=notes[beat%notes.length]*(beat%4===2?1.125:1);
   const env=Math.exp(-local*7.8);
   x+=(Math.sin(2*Math.PI*freq*t)+.48*Math.sin(2*Math.PI*freq*2.01*t)+.19*Math.sin(2*Math.PI*freq*3.97*t))*env*.22;
   if(local<.012)x+=n*.07*(1-local/.012);
  }
  if(layerSet.has("crystal")){
   const step=.74,beat=Math.floor(t/step),local=t-beat*step;
   const notes=[1046.5,1318.5,1568,2093,1760,1568];
   const f=notes[beat%notes.length];
   const env=Math.exp(-local*5.8);
   x+=(Math.sin(2*Math.PI*f*t)+.42*Math.sin(2*Math.PI*f*2.76*t)+.18*Math.sin(2*Math.PI*f*4.1*t))*env*.13;
  }
  if(layerSet.has("laughter")){
   const q=t%1.42;
   const burst=(q>.04&&q<.24)||(q>.34&&q<.54)||(q>.69&&q<.91);
   if(burst){
    const local=q<.24?q-.04:q<.54?q-.34:q-.69;
    const env=Math.sin(Math.PI*Math.min(1,local/.25))**.7;
    const f0=145+34*Math.sin(local*19)+18*Math.sin(t*5.1);
    let voice=0;
    for(let h=1;h<=8;h++){
     const hz=f0*h,formant=Math.exp(-Math.pow((hz-720)/430,2))+.65*Math.exp(-Math.pow((hz-1450)/620,2));
     voice+=Math.sin(2*Math.PI*hz*t)*formant/h;
    }
    x+=voice*env*.075+n*.025*env;
   }
  }
  if(layerSet.has("bass"))x+=(Math.sin(2*Math.PI*55*t)+.35*Math.sin(2*Math.PI*110*t))*((.7+.3*Math.sin(t*2))*.16);
  if(layerSet.has("strings"))x+=(Math.sin(2*Math.PI*220*t)+.55*Math.sin(2*Math.PI*277.18*t)+.35*Math.sin(2*Math.PI*329.63*t))*.075*(.75+.25*Math.sin(t*1.7));
  if(layerSet.has("flute"))x+=(Math.sin(2*Math.PI*(523.25+3*Math.sin(t*2))*t)+.12*Math.sin(2*Math.PI*1046.5*t))*.11;
  if(layerSet.has("brass")){const f=233.08;x+=(Math.sin(2*Math.PI*f*t)+.52*Math.sin(2*Math.PI*f*2*t)+.24*Math.sin(2*Math.PI*f*3*t))*.11;}
  if(layerSet.has("synth"))x+=(Math.sin(2*Math.PI*110*t)+Math.sin(2*Math.PI*164.81*t)*.55)*.12;
  if(layerSet.has("drums")){
   const kick=Math.exp(-((t%0.62)*25))*Math.sin(2*Math.PI*(48+30*Math.exp(-((t%0.62)*18)))*t);
   const snarePhase=t%1.24,snare=(snarePhase>.60&&snarePhase<.78)?n*.35*Math.exp(-(snarePhase-.60)*22):0;
   const hatPhase=t%0.31,hat=(hatPhase<.025)?n*.08*(1-hatPhase/.025):0;
   x+=kick*.2+snare+hat;
  }
  if(layerSet.has("applause")){const pulse=.5+.5*Math.sin(t*17+Math.sin(t*2)*2);x+=(n>.35?n*.18:0)*pulse;}
  if(layerSet.has("dog")){const q=t%1.7;if(q<.16|| (q>.38&&q<.54))x+=(Math.sin(2*Math.PI*115*t)+n*.18)*Math.exp(-(q%0.3)*12)*.24;}
  if(layerSet.has("cat")){const q=t%2.2;if(q<.9)x+=Math.sin(2*Math.PI*(520+90*Math.sin(q*3))*t)*Math.sin(Math.PI*q/.9)*.12;}
  if(!noBackgroundMusic&&(musicalTone||layerSet.has("music")||layerSet.has("musicaltone"))){const e=Math.min(1,p*5)*Math.min(1,(1-p)*5),chord=(Math.sin(2*Math.PI*220*t)+Math.sin(2*Math.PI*277.18*t)*.72+Math.sin(2*Math.PI*329.63*t)*.52)/2.24;x+=chord*.2*e*(.72+.28*Math.sin(Math.PI*p));}
  out[i]=Math.tanh(x*gain)*fade;
 }
 let peak=0;for(let i=0;i<out.length;i++)peak=Math.max(peak,Math.abs(out[i]));
 if(peak>0)for(let i=0;i<out.length;i++)out[i]=out[i]/peak*.72;
 return {blob:wav(out,sr),durationSeconds:seconds,type:kind,sampleRate:sr,layers:[...layerSet,...(!noBackgroundMusic&&musicalTone?["musicalTone"]:[])],noBackgroundMusic,renderMode:"procedural-synthesis",peak};
}

function encodeStereoWav(left,right,sampleRate){
 const frames=Math.min(left.length,right.length),bytes=new Uint8Array(44+frames*4),view=new DataView(bytes.buffer);
 const write=(offset,value)=>{for(let i=0;i<value.length;i++)bytes[offset+i]=value.charCodeAt(i);};
 write(0,"RIFF");view.setUint32(4,bytes.length-8,true);write(8,"WAVE");write(12,"fmt ");
 view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,2,true);
 view.setUint32(24,sampleRate,true);view.setUint32(28,sampleRate*4,true);
 view.setUint16(32,4,true);view.setUint16(34,16,true);write(36,"data");view.setUint32(40,frames*4,true);
 for(let i=0;i<frames;i++){view.setInt16(44+i*4,Math.round(Math.max(-1,Math.min(1,left[i]))*32767),true);view.setInt16(46+i*4,Math.round(Math.max(-1,Math.min(1,right[i]))*32767),true);}
 return new Blob([bytes],{type:"audio/wav"});
}

/**
 * Offline multitrack mixdown. Each track supplies one or two Float32Array
 * channels and its original sample rate. Speed, gain, pan, mute and start
 * offset are applied before a peak-safe stereo PCM WAV is encoded.
 */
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
