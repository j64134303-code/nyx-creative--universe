import { mixAudioTracks, MASTERING_PRESETS } from "./AudioStudioEngine.js";
const GROOVES = {
  "hip-hop": { kick:[0,6,8,14], snare:[4,12], hat:[0,2,4,6,8,10,12,14], bass:[0,6,8,14] },
  trap: { kick:[0,3,7,8,11,14], snare:[4,12], hat:[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15], bass:[0,3,7,8,11,14] },
  house: { kick:[0,4,8,12], snare:[4,12], hat:[2,6,10,14], bass:[0,3,6,8,11,14] },
  amapiano: { kick:[0,7,10], snare:[4,12], hat:[2,6,10,14], bass:[0,5,8,11,14] },
  afrobeat: { kick:[0,5,8,11], snare:[4,12], hat:[0,2,4,6,8,10,12,14], bass:[0,5,8,11] },
  drill: { kick:[0,3,7,10,14], snare:[4,12], hat:[0,2,3,6,8,10,11,14], bass:[0,3,7,10,14] },
  reggae: { kick:[0,8], snare:[4,12], hat:[2,6,10,14], bass:[0,4,8,12] },
  rock: { kick:[0,4,8,12], snare:[4,12], hat:[0,2,4,6,8,10,12,14], bass:[0,4,8,12] },
  rnb: { kick:[0,7,10], snare:[4,12], hat:[0,3,6,8,11,14], bass:[0,7,10,14] },
  "drum-and-bass": { kick:[0,10], snare:[4,12], hat:[0,2,4,6,8,10,12,14], bass:[0,3,6,8,11,14] },
  techno: { kick:[0,4,8,12], snare:[4,12], hat:[2,6,10,14], bass:[0,4,8,12] },
  jazz: { kick:[0,6,8,14], snare:[4,12], hat:[0,3,4,7,8,11,12,15], bass:[0,4,8,12] },
  pop: { kick:[0,4,8,12], snare:[4,12], hat:[2,6,10,14], bass:[0,4,8,12] },
  gospel: { kick:[0,6,8,14], snare:[4,12], hat:[0,2,4,6,8,10,12,14], bass:[0,6,8,14] },
  "afro-house": { kick:[0,6,8,14], snare:[4,12], hat:[2,4,6,10,12,14], bass:[0,3,6,8,11,14] },
  dancehall: { kick:[0,3,8,11], snare:[4,12], hat:[2,6,10,14], bass:[0,3,8,11] },
  reggaeton: { kick:[0,3,8,11], snare:[4,7,12,15], hat:[0,2,4,6,8,10,12,14], bass:[0,3,8,11] },
  "k-pop": { kick:[0,4,8,12], snare:[4,12], hat:[0,2,4,6,8,10,12,14], bass:[0,4,8,12] },
  funk: { kick:[0,3,8,11], snare:[4,12], hat:[0,2,3,6,8,10,11,14], bass:[0,3,6,8,11,14] },
  disco: { kick:[0,4,8,12], snare:[4,12], hat:[2,6,10,14], bass:[0,2,4,8,10,12] },
  phonk: { kick:[0,3,6,8,11,14], snare:[4,12], hat:[0,2,4,6,8,10,12,14], bass:[0,3,6,8,11,14] },
  dubstep: { kick:[0,7,10], snare:[4,12], hat:[0,2,4,6,8,10,12,14], bass:[0,7,10,14] },
  "uk-garage": { kick:[0,5,8,13], snare:[4,12], hat:[2,3,6,10,11,14], bass:[0,5,8,13] },
  "jersey-club": { kick:[0,3,6,8,11,14], snare:[4,12], hat:[0,2,4,6,8,10,12,14], bass:[0,3,6,8,11,14] },
  "gengetone": { kick:[0,3,8,11], snare:[4,12], hat:[0,2,4,6,8,10,12,14], bass:[0,3,8,11] },
  benga: { kick:[0,4,7,12], snare:[4,12], hat:[0,2,4,6,8,10,12,14], bass:[0,4,7,12] },
  taarab: { kick:[0,8], snare:[4,12], hat:[2,6,10,14], bass:[0,4,8,12] },
  country: { kick:[0,8], snare:[4,12], hat:[0,4,8,12], bass:[0,4,8,12] },
  metal: { kick:[0,2,4,6,8,10,12,14], snare:[4,12], hat:[0,2,4,6,8,10,12,14], bass:[0,2,4,6,8,10,12,14] },
  punk: { kick:[0,4,8,12], snare:[4,12], hat:[0,2,4,6,8,10,12,14], bass:[0,4,8,12] },
  blues: { kick:[0,8], snare:[4,12], hat:[0,2,4,6,8,10,12,14], bass:[0,4,8,12] },
  soul: { kick:[0,6,8,14], snare:[4,12], hat:[2,6,10,14], bass:[0,6,8,14] },
  latin: { kick:[0,6,8,14], snare:[4,12], hat:[0,3,4,7,8,11,12,15], bass:[0,3,6,8,11,14] }
};

function clamp(value,min,max){const number=Number(value);return Math.min(max,Math.max(min,Number.isFinite(number)?number:min));}
function humanFeel(bar,step,layer=0){
 let seed=(((bar+1)*374761393)^((step+1)*668265263)^((layer+1)*1442695041))>>>0;
 seed=(seed^(seed>>>13))*1274126177>>>0;
 return (seed/4294967295)*2-1;
}
function addTone(buffer, start, duration, sampleRate, frequency, volume, kind="sine", sweep=0){
  const end=Math.min(buffer.length,start+duration);
  for(let i=start;i<end;i++){
    const t=(i-start)/sampleRate, progress=(i-start)/Math.max(1,end-start);
    const freq=Math.max(25,frequency*(1-sweep*progress));
    const phase=2*Math.PI*freq*t;
    let sample=kind==="square"?(Math.sin(phase)>=0?1:-1):Math.sin(phase);
    const envelope=Math.exp(-t*(kind==="hat"?95:kind==="snare"?24:kind==="bass"?5:12));
    buffer[i]+=sample*volume*envelope;
  }
}
function addNoise(buffer,start,duration,sampleRate,volume,decay){
  const end=Math.min(buffer.length,start+duration);
  let seed=(start+1)*2654435761>>>0;
  for(let i=start;i<end;i++){
    seed=(1664525*seed+1013904223)>>>0;
    const noise=(seed/4294967295)*2-1;
    const t=(i-start)/sampleRate;
    buffer[i]+=noise*volume*Math.exp(-t*decay);
  }
}
function wavBlob(samples,sampleRate,pan=0){
 const frames=samples.length,bytes=new Uint8Array(44+frames*4),view=new DataView(bytes.buffer);
 const text=(offset,value)=>{for(let i=0;i<value.length;i++)bytes[offset+i]=value.charCodeAt(i);};
 const position=(clamp(pan,-1,1)+1)*Math.PI/4,leftGain=Math.cos(position),rightGain=Math.sin(position);
 text(0,"RIFF");view.setUint32(4,bytes.length-8,true);text(8,"WAVE");text(12,"fmt ");
 view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,2,true);
 view.setUint32(24,sampleRate,true);view.setUint32(28,sampleRate*4,true);view.setUint16(32,4,true);view.setUint16(34,16,true);
 text(36,"data");view.setUint32(40,frames*4,true);
 for(let i=0;i<frames;i++){const sample=Math.max(-1,Math.min(1,samples[i]||0));view.setInt16(44+i*4,Math.round(sample*leftGain*32767),true);view.setInt16(46+i*4,Math.round(sample*rightGain*32767),true);}
 return new Blob([bytes],{type:"audio/wav"});
}

function addKick(samples,at,sr,velocity=1,kit="studio"){
 const length=Math.floor(sr*(kit==="lofi"?.30:.24)),end=Math.min(samples.length,at+length);
 let phase=0,seed=(at+71)*3266489917>>>0;
 for(let i=at;i<end;i++){
  const t=(i-at)/sr,progress=(i-at)/Math.max(1,length);
  const frequency=(kit==="808"?145:kit==="lofi"?82:118)*Math.exp(-t*(kit==="808"?8:13))+34;
  phase+=2*Math.PI*frequency/sr;
  const body=Math.sin(phase)*Math.exp(-t*(kit==="808"?5.5:10));
  seed=(1664525*seed+1013904223)>>>0;
  const click=((seed/4294967295)*2-1)*Math.exp(-t*180)*.055;
  samples[i]+=(body+click)*.88*velocity;
 }
}
function addSnare(samples,at,sr,velocity=1,kit="studio"){
 const length=Math.floor(sr*(kit==="lofi"?.24:.19)),end=Math.min(samples.length,at+length);
 let seed=(at+31)*2654435761>>>0;
 for(let i=at;i<end;i++){
  seed=(1664525*seed+1013904223)>>>0;
  const noise=(seed/4294967295)*2-1,t=(i-at)/sr;
  const body=Math.sin(2*Math.PI*(kit==="lofi"?150:190)*t)*Math.exp(-t*24);
  const snap=noise*Math.exp(-t*(kit==="lofi"?17:27));
  samples[i]+=(snap*.30+body*.18)*velocity;
 }
}
function addHat(samples,at,sr,velocity=1,open=false,kit="studio"){
 const length=Math.floor(sr*(open?.16:.045)),end=Math.min(samples.length,at+length);
 let seed=(at+97)*2246822519>>>0;
 for(let i=at;i<end;i++){
  seed=(1664525*seed+1013904223)>>>0;
  const noise=(seed/4294967295)*2-1,t=(i-at)/sr;
  const metallic=(Math.sin(2*Math.PI*6300*t)+Math.sin(2*Math.PI*9100*t)*.45+Math.sin(2*Math.PI*11700*t)*.25)/1.7;
  const decay=open?18:92;
  samples[i]+=(noise*.48+metallic*.16)*Math.exp(-t*decay)*velocity*(kit==="lofi"?.65:1);
 }
}
export function getBeatPattern(genre="hip-hop"){
 const groove=GROOVES[genre]||GROOVES["hip-hop"];
 return Object.fromEntries(["kick","snare","hat"].map(layer=>[layer,Array.from({length:16},(_,step)=>groove[layer].includes(step))]));
}
function normalizeGroovePatterns(patterns,fallback){
 if(!patterns||typeof patterns!=="object")return fallback;
 const result={...fallback};
 for(const layer of ["kick","snare","hat"]){
  const value=patterns[layer];
  if(Array.isArray(value)){
   const steps=value.length===16&&value.every(item=>typeof item==="boolean")
    ?value.map((active,index)=>active?index:-1).filter(index=>index>=0)
    :value.map(Number).filter(step=>Number.isInteger(step)&&step>=0&&step<16);
   if(value.length===16&&value.every(item=>typeof item==="boolean"))result[layer]=steps;
   else if(value.length<=16)result[layer]=[...new Set(steps)];
  }
 }
 result.bass=fallback.bass;
 return result;
}
function addSample(buffer,at,source,sampleRate,velocity=1){
 if(!(source?.samples instanceof Float32Array)||!source.samples.length)return false;
 const inputRate=clamp(source.sampleRate||sampleRate,8000,192000);
 const outputLength=Math.min(buffer.length-at,Math.ceil(source.samples.length*sampleRate/inputRate));
 for(let i=0;i<outputLength;i++){
  const position=i*inputRate/sampleRate,index=Math.floor(position),fraction=position-index;
  const a=source.samples[index]||0,b=source.samples[Math.min(index+1,source.samples.length-1)]||0;
  buffer[at+i]+=(a+(b-a)*fraction)*velocity;
 }
 return outputLength>0;
}
function sampleLayerManifest(sampleKit){
 return ["kick","snare","hat"].filter(layer=>sampleKit?.[layer]?.samples instanceof Float32Array&&sampleKit[layer].samples.length)
  .map(layer=>({layer,name:String(sampleKit[layer].name||"Imported "+layer+" sample").slice(0,100),sampleRate:Number(sampleKit[layer].sampleRate)||44100}));
}
function patternForBar(groove,bar,bars){
 const kick=[...groove.kick],snare=[...groove.snare],hat=[...groove.hat];
 if(bar%4===3){
  if(!kick.includes(14))kick.push(14);
  if(!snare.includes(15))snare.push(15);
  if(!hat.includes(14))hat.push(14);
 }
 if(bar%2===1&&bars>2&&!hat.includes(15))hat.push(15);
 return {kick,snare,hat};
}
export function generateBeat({genre="hip-hop",bpm=100,bars=4,swing=0,master=0.8,sampleRate=44100,kit="studio",humanize=0.08,variation=true,openHat=true,patterns=null,mastering="clean",sampleKit=null}={}){
 const groove=normalizeGroovePatterns(patterns,GROOVES[genre]||GROOVES["hip-hop"]);
 const tempo=clamp(bpm,50,200),barCount=clamp(bars,1,64),swingAmount=clamp(swing,0,0.6);
 const sr=clamp(sampleRate,22050,48000),kitName=["studio","808","lofi"].includes(kit)?kit:"studio";
 const humanization=clamp(humanize,0,.2),beatSeconds=60/tempo,stepSeconds=beatSeconds/4;
 const duration=barCount*4*beatSeconds,samples=new Float32Array(Math.ceil(duration*sr));
 for(let bar=0;bar<barCount;bar++){
  const pattern=variation?patternForBar(groove,bar,barCount):groove;
  for(let step=0;step<16;step++){
   const swung=step%2===1?stepSeconds*swingAmount:0;
   const micro=(step%4!==0&&humanization>0)?humanFeel(bar,step,1)*stepSeconds*humanization*.42:0;
   const at=Math.max(0,Math.floor((bar*4*beatSeconds+step*stepSeconds+swung+micro)*sr));
   const baseAccent=step%4===0?1:step%2===0?.82:.68;const accent=baseAccent*(1+humanFeel(bar,step,2)*humanization*.34);
   if(pattern.kick.includes(step)&&!addSample(samples,at,sampleKit?.kick,sr,accent))addKick(samples,at,sr,accent,kitName);
   if(pattern.snare.includes(step)&&!addSample(samples,at,sampleKit?.snare,sr,accent))addSnare(samples,at,sr,accent,kitName);
   if(pattern.hat.includes(step)&&!addSample(samples,at,sampleKit?.hat,sr,accent*.72))addHat(samples,at,sr,accent*.72,openHat&&step===15&&bar%4===3,kitName);
   if(step===10&&bar%4===3)addSnare(samples,at,sr,.22,kitName);
  }
 }
 const gain=clamp(master,0,1);
 let peak=0;
 for(let i=0;i<samples.length;i++){samples[i]=Math.tanh(samples[i]*gain);peak=Math.max(peak,Math.abs(samples[i]));}
 const masteringName=Object.prototype.hasOwnProperty.call(MASTERING_PRESETS,mastering)?mastering:"clean";
 const rendered=mixAudioTracks([{channels:[samples],sampleRate:sr,gain:1,pan:0}],{sampleRate:sr,normalize:true,maxDurationSeconds:180,effects:masteringName});
 return {blob:rendered.blob,samples,durationSeconds:duration,bpm:tempo,bars:barCount,genre,sampleRate:sr,kit:kitName,peak,variation:!!variation,humanize:humanization,channels:2,mastering:masteringName,customSampleLayers:sampleLayerManifest(sampleKit)};
}
export const BEAT_GENRES=Object.keys(GROOVES);


const KEY_MIDI={C:60,"C#":61,Db:61,D:62,"D#":63,Eb:63,E:64,F:65,"F#":66,Gb:66,G:67,"G#":68,Ab:68,A:69,"A#":70,Bb:70,B:71};
const SCALE_INTERVALS={major:[0,2,4,5,7,9,11],minor:[0,2,3,5,7,8,10],pentatonic:[0,3,5,7,10]};
function midiFrequency(note){return 440*Math.pow(2,(note-69)/12);}
function addSustain(buffer,start,duration,sampleRate,frequency,volume,wave="sine"){
 const end=Math.min(buffer.length,start+duration),length=Math.max(1,end-start);
 for(let i=start;i<end;i++){
  const t=(i-start)/sampleRate,progress=(i-start)/length;
  const attack=Math.min(1,t/.045),release=Math.min(1,(1-progress)/.18),envelope=attack*release;
  const phase=2*Math.PI*frequency*t;
  const sample=wave==="triangle"?(2/Math.PI)*Math.asin(Math.sin(phase)):Math.sin(phase);
  buffer[i]+=sample*volume*envelope;
 }
}

/** Original instrumental arrangement with separate rhythm, bass, chord and melody stems.
 * This is a procedural instrumental draft, not a vocal performance or mastered commercial song.
 */
export const CHORD_PROGRESSIONS=Object.freeze({emotional:[0,5,3,4],cinematic:[0,3,4,0],uplifting:[0,4,5,3],dark:[0,5,6,4],soulful:[0,3,4,3],amapiano:[0,5,3,4],classic:[0,3,5,4],tension:[0,6,5,4]});
export const MUSIC_MOODS=Object.freeze(["emotional","cinematic","uplifting","dark","soulful","energetic","dreamy"]);
export function generateArrangement({genre="hip-hop",bpm=100,bars=16,swing=0,key="C",scale="minor",sampleRate=44100,kit="studio",humanize=0.08,variation=true,mood="emotional",progression="emotional",patterns=null,mastering="clean",sampleKit=null,trackMix={}}={}){
 const tempo=clamp(bpm,50,200),maxBarDuration=240/tempo,maxBars=Math.max(4,Math.floor(180/maxBarDuration)),barCount=clamp(bars,4,Math.min(64,maxBars)),requestedSampleRate=clamp(sampleRate,22050,48000),estimatedSeconds=barCount*maxBarDuration,estimatedStemBytes=estimatedSeconds*requestedSampleRate*4*4,sr=estimatedStemBytes>64*1024*1024?22050:requestedSampleRate,humanization=clamp(humanize,0,0.2);
 const keyName=KEY_MIDI[key]!==undefined?key:"C",scaleName=SCALE_INTERVALS[scale]?scale:"minor",intervals=SCALE_INTERVALS[scaleName];
 const rhythm=generateBeat({genre,bpm:tempo,bars:barCount,swing,master:.68,sampleRate:sr,kit,humanize,variation,patterns,mastering:"clean",sampleKit});
 const bass=new Float32Array(rhythm.samples.length),chords=new Float32Array(rhythm.samples.length),melody=new Float32Array(rhythm.samples.length);
 const beatSeconds=60/tempo,stepSeconds=beatSeconds/4,barSeconds=beatSeconds*4,root=KEY_MIDI[keyName];
 const progressionDegrees=CHORD_PROGRESSIONS[progression]||CHORD_PROGRESSIONS.emotional,melodySteps=[0,3,5,8,10,12,14,15],moodName=MUSIC_MOODS.includes(mood)?mood:"emotional";
 for(let bar=0;bar<barCount;bar++){
  const degree=progressionDegrees[bar%progressionDegrees.length];
  const scaleNote=offset=>root+intervals[(degree+offset)%intervals.length]+Math.floor((degree+offset)/intervals.length)*12;
  const chordRoot=scaleNote(0);
  const barStart=Math.floor(bar*barSeconds*sr),sectionGain=bar===0?.68:(bar%4===0?1.12:1);
  const chordNotes=[scaleNote(0),scaleNote(2),scaleNote(4),scaleNote(6)];
  const voicing=moodName==="dreamy"?[1,1,2,2]:[0,0,1,1];
  for(let voice=0;voice<chordNotes.length;voice++){const note=chordNotes[voice]+12+voicing[voice]*12;addSustain(chords,barStart,Math.floor(barSeconds*.92*sr),sr,midiFrequency(note),.075*sectionGain*(1+humanFeel(bar,voice,5)*humanization*.16),voice%2?"triangle":"sine");}
  const groove=GROOVES[genre]||GROOVES["hip-hop"];
  for(const step of groove.bass){
   const at=Math.floor((bar*barSeconds+step*stepSeconds+(step%2?stepSeconds*clamp(swing,0,.6):0))*sr);
   const bassJitter=humanization?humanFeel(bar,step,3)*stepSeconds*humanization*.28:0;const bassAt=Math.max(barStart,at+Math.floor(bassJitter*sr));addSustain(bass,bassAt,Math.floor(sr*.34),sr,midiFrequency(chordRoot-12),.23*(1+humanFeel(bar,step,4)*humanization*.25),"sine");
  }
  if(bar>=1&&bar<barCount-1){
   const phraseShift=moodName==="uplifting"?2:moodName==="dark"?-2:moodName==="dreamy"?1:0;
   const activeSteps=moodName==="cinematic"?[0,2,4,6]:moodName==="energetic"?[0,1,2,3,4,5,6,7]:[0,2,3,5,7];
   for(let n=0;n<activeSteps.length;n++){
    const step=melodySteps[activeSteps[n]],at=barStart+Math.floor(step*stepSeconds*sr);
    const scaleIndex=((bar*2+n*2+degree+phraseShift)%intervals.length+intervals.length)%intervals.length;
    const note=root+intervals[scaleIndex]+(moodName==="dreamy"?24:12);
    const duration=sr*(moodName==="cinematic"?.34:moodName==="energetic"?.12:n%2?.18:.26);
    const melodyJitter=humanization?humanFeel(bar,step,6)*stepSeconds*humanization*.22:0;const melodyAt=Math.max(barStart,at+Math.floor(melodyJitter*sr));addSustain(melody,melodyAt,Math.floor(duration),sr,midiFrequency(note),.085*sectionGain*(1+humanFeel(bar,n,7)*humanization*.22),n%2?"sine":"triangle");
   }
  }
 }
 const stems=[
  {id:"rhythm",label:"Drums & rhythm",channels:[rhythm.samples],gain:clamp(trackMix.rhythm?.gain??.88,0,2),pan:clamp(trackMix.rhythm?.pan??0,-1,1)},
  {id:"bass",label:"Bass",channels:[bass],gain:clamp(trackMix.bass?.gain??1,0,2),pan:clamp(trackMix.bass?.pan??0,-1,1)},
  {id:"chords",label:"Chord pad",channels:[chords],gain:clamp(trackMix.chords?.gain??1,0,2),pan:clamp(trackMix.chords?.pan??-.28,-1,1)},
  {id:"melody",label:"Melody",channels:[melody],gain:clamp(trackMix.melody?.gain??1,0,2),pan:clamp(trackMix.melody?.pan??.28,-1,1)}
 ].map(stem=>({...stem,blob:wavBlob(stem.channels[0],sr,stem.pan)}));
 const masteringName=Object.prototype.hasOwnProperty.call(MASTERING_PRESETS,mastering)?mastering:"clean";
 const mixed=mixAudioTracks(stems.map(stem=>({channels:stem.channels,sampleRate:sr,gain:stem.gain,pan:stem.pan,playbackRate:1})),{sampleRate:sr,normalize:true,maxDurationSeconds:180,effects:masteringName});
 return {blob:mixed.blob,stems:stems.map(({id,label,blob})=>({id,label,blob})),durationSeconds:rhythm.durationSeconds,bpm:rhythm.bpm,bars:rhythm.bars,genre,key:keyName,scale:scaleName,kit:rhythm.kit,humanize:rhythm.humanize,variation:rhythm.variation,mood:moodName,progression,mastering:masteringName,trackMix:Object.fromEntries(stems.map(stem=>[stem.id,{gain:stem.gain,pan:stem.pan}])),customSampleLayers:sampleLayerManifest(sampleKit),sampleRate:sr,channels:2,arrangement:true};
}
