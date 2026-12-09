export const SOUND_EFFECTS=[
 {id:"impact",label:"Cinematic impact"},{id:"riser",label:"Riser"},{id:"wind",label:"Wind"},{id:"rain",label:"Rain"},{id:"footsteps",label:"Footsteps"},{id:"laser",label:"Sci-fi laser"},{id:"drone",label:"Atmospheric drone"},{id:"heartbeat",label:"Heartbeat"}
];
function clamp(v,a,b){return Math.max(a,Math.min(b,Number(v)||a));}
function noise(seed){seed.x=(1664525*seed.x+1013904223)>>>0;return seed.x/4294967295*2-1;}
function wav(samples,sr){const b=new Uint8Array(44+samples.length*2),v=new DataView(b.buffer),s=(o,t)=>{for(let i=0;i<t.length;i++)b[o+i]=t.charCodeAt(i);};s(0,"RIFF");v.setUint32(4,b.length-8,true);s(8,"WAVE");s(12,"fmt ");v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,sr,true);v.setUint32(28,sr*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);s(36,"data");v.setUint32(40,samples.length*2,true);for(let i=0;i<samples.length;i++)v.setInt16(44+i*2,Math.round(Math.max(-1,Math.min(1,samples[i]))*32767),true);return new Blob([b],{type:"audio/wav"});}
export function generateSoundEffect({type="impact",duration=3,intensity=0.7,sampleRate=44100}={}){
 const sr=clamp(sampleRate,22050,48000),seconds=clamp(duration,0.5,12),gain=clamp(intensity,0,1),out=new Float32Array(Math.floor(sr*seconds)),seed={x:0x1234abcd};
 for(let i=0;i<out.length;i++){
  const t=i/sr,p=t/seconds,n=noise(seed),env=Math.max(0,1-p);
  let x=0;
  if(type==="impact"){const transient=Math.exp(-t*22);x=(Math.sin(2*Math.PI*(85+30*Math.exp(-t*18))*t)*0.75+n*0.4)*transient;}
  else if(type==="riser"){x=(Math.sin(2*Math.PI*(80+1200*p*p)*t)*0.45+n*0.35*p)*Math.pow(p,1.7);}
  else if(type==="wind"){x=(n*0.65+Math.sin(2*Math.PI*(70+20*Math.sin(t*1.2))*t)*0.25)*(.3+.7*env);}
  else if(type==="rain"){x=(n*0.55+Math.sin(2*Math.PI*1800*t)*0.04)*(.5+.5*env);}
  else if(type==="footsteps"){const beat=(t%0.52),pulse=Math.exp(-beat*30);x=(n*.5+Math.sin(2*Math.PI*90*t)*.45)*pulse;}
  else if(type==="laser"){const freq=900-720*p;x=Math.sin(2*Math.PI*freq*t)*Math.exp(-t*2.8);}
  else if(type==="drone"){x=(Math.sin(2*Math.PI*55*t)+Math.sin(2*Math.PI*82.4*t)*.55+Math.sin(2*Math.PI*110.1*t)*.25)*.25*(.7+.3*Math.sin(t*1.3));}
  else if(type==="heartbeat"){const phase=t%0.86,pulse=Math.exp(-Math.pow((phase-.08)*22,2))+Math.exp(-Math.pow((phase-.22)*18,2))*.6;x=(Math.sin(2*Math.PI*58*t)*pulse+n*.1*pulse);}
  out[i]=Math.tanh(x*gain);
 }
 return {blob:wav(out,sr),durationSeconds:seconds,type,sampleRate:sr};
}
