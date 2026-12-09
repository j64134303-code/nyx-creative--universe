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

function clamp(value,min,max){return Math.min(max,Math.max(min,Number(value)||min));}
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
function wavBlob(samples,sampleRate){
  const bytes=new Uint8Array(44+samples.length*2),view=new DataView(bytes.buffer);
  const text=(offset,value)=>{for(let i=0;i<value.length;i++)bytes[offset+i]=value.charCodeAt(i);};
  text(0,"RIFF");view.setUint32(4,bytes.length-8,true);text(8,"WAVE");text(12,"fmt ");
  view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);
  view.setUint32(24,sampleRate,true);view.setUint32(28,sampleRate*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);
  text(36,"data");view.setUint32(40,samples.length*2,true);
  for(let i=0;i<samples.length;i++)view.setInt16(44+i*2,Math.round(Math.max(-1,Math.min(1,samples[i]))*32767),true);
  return new Blob([bytes],{type:"audio/wav"});
}

export function generateBeat({genre="hip-hop",bpm=100,bars=4,swing=0,master=0.8,sampleRate=44100}={}){
  const groove=GROOVES[genre]||GROOVES["hip-hop"];
  const tempo=clamp(bpm,50,200),barCount=clamp(bars,1,16),swingAmount=clamp(swing,0,0.6);
  const sr=clamp(sampleRate,22050,48000);
  const beatSeconds=60/tempo,stepSeconds=beatSeconds/4;
  const duration=barCount*4*beatSeconds;
  const samples=new Float32Array(Math.ceil(duration*sr));
  for(let bar=0;bar<barCount;bar++){
    for(let step=0;step<16;step++){
      const swung=step%2===1?stepSeconds*swingAmount:0;
      const at=Math.floor((bar*4*beatSeconds+step*stepSeconds+swung)*sr);
      if(groove.kick.includes(step))addTone(samples,at,Math.floor(sr*0.22),sr,105,0.82,"sine",0.82);
      if(groove.snare.includes(step)){addNoise(samples,at,Math.floor(sr*0.19),sr,0.28,22);addTone(samples,at,Math.floor(sr*0.12),sr,185,0.22,"square",0.3);}
      if(groove.hat.includes(step))addNoise(samples,at,Math.floor(sr*0.045),sr,0.12,85);
      if(groove.bass.includes(step))addTone(samples,at,Math.floor(sr*0.3),sr,55,0.34,"sine",0.12);
    }
  }
  const gain=clamp(master,0,1);
  for(let i=0;i<samples.length;i++)samples[i]=Math.tanh(samples[i]*gain);
  return {blob:wavBlob(samples,sr),durationSeconds:duration,bpm:tempo,bars:barCount,genre,sampleRate:sr};
}
export const BEAT_GENRES=Object.keys(GROOVES);
