/**
 * NYX Audio Sound Design Engine
 *
 * A composable, deterministic procedural renderer for layered ambience,
 * stylized creature calls, cinematic emotional beds and short musical cues.
 * These are synthesized sound designs, not sampled wildlife recordings or
 * live instrument performances. Realistic field recordings must be imported
 * from a verified, reusable source and kept distinct from generated assets.
 */
const clamp=(v,min,max)=>Math.max(min,Math.min(max,Number.isFinite(Number(v))?Number(v):min));
const TAU=Math.PI*2;
const LAYERS=[
 "wind","leaves","birds","insects","frogs","laughter","water","river","ocean","rain","thunder","fire","crowd","traffic","engine","machine",
 "dog","cat","horse","lion","elephant","monkey","frog","owl","wolf","hyena","cow","goat","sheep","snake","eagle","chicken","pig","hippo","zebra",
 "footsteps","heartbeat","breathing","door","glass","metal","clock","alarm","impact","riser","whoosh","explosion","laser","magic","drone",
 "guitar","piano","strings","brass","flute","crystal","bells","bass","drums","synth","applause","voice_texture"
];
const MOODS={
 suspense:{root:55,intervals:[1,1.059,1.414],pulse:2.7,air:.16,brightness:.12,curve:"rise"},
 fear:{root:43,intervals:[1,1.06,1.414,1.89],pulse:4.1,air:.24,brightness:.08,curve:"rise"},
 sadness:{root:110,intervals:[1,1.189,1.498],pulse:.18,air:.06,brightness:.035,curve:"fall"},
 joy:{root:196,intervals:[1,1.25,1.5],pulse:2.1,air:.08,brightness:.2,curve:"lift"},
 excitement:{root:146.83,intervals:[1,1.25,1.498,2],pulse:4.8,air:.12,brightness:.22,curve:"rise"},
 confusion:{root:130.81,intervals:[1,1.071,1.414,1.782],pulse:1.8,air:.18,brightness:.12,curve:"waver"},
 regret:{root:98,intervals:[1,1.189,1.414],pulse:.12,air:.09,brightness:.025,curve:"fall"},
 memory:{root:174.61,intervals:[1,1.25,1.498],pulse:.35,air:.13,brightness:.045,curve:"fade"},
 mystery:{root:65.41,intervals:[1,1.059,1.498],pulse:1.1,air:.2,brightness:.08,curve:"waver"},
 wonder:{root:164.81,intervals:[1,1.25,1.5,2],pulse:.7,air:.1,brightness:.16,curve:"lift"},
 triumph:{root:130.81,intervals:[1,1.25,1.5,2],pulse:1.7,air:.08,brightness:.2,curve:"lift"},
 loneliness:{root:82.41,intervals:[1,1.189,1.414],pulse:.08,air:.1,brightness:.025,curve:"fade"},
 relief:{root:146.83,intervals:[1,1.25,1.5],pulse:.45,air:.08,brightness:.12,curve:"release"},
 neutral:{root:110,intervals:[1,1.25,1.5],pulse:0,air:.06,brightness:.08,curve:"steady"}
};
export const SOUND_DESIGN_LAYERS=LAYERS.map(id=>({id,label:id.replace(/[_-]/g," ").replace(/\b\w/g,c=>c.toUpperCase())}));
export const SOUND_DESIGN_MOODS=Object.keys(MOODS);
function hashNoise(seed){seed.x=(1664525*seed.x+1013904223)>>>0;return seed.x/4294967295*2-1;}
function smooth(v){v=clamp(v,0,1);return v*v*(3-2*v);}
function env(t,start,duration,attack=.03,release=.15){const x=t-start;if(x<0||x>duration)return 0;return smooth(x/Math.max(.001,attack))*smooth((duration-x)/Math.max(.001,release));}
function osc(freq,t,phase=0){return Math.sin(TAU*freq*t+phase);}
function animal(id,t,seed){
 const period=({bird:.9,birds:.9,dog:1.65,cat:2.4,horse:3.1,lion:4.6,elephant:5.2,monkey:1.8,frog:1.25,owl:3.8,wolf:5.8,hyena:2.9,cow:4.2,goat:2.1,sheep:2.3,snake:3.5,eagle:4.4,chicken:1.1,pig:1.7,hippo:3.7,zebra:2.8})[id]||2;
 const q=t%period,noise=hashNoise(seed);
 if(id==="birds"||id==="bird"||id==="eagle"){const on=q<.22||q>.42&&q<.58;if(!on)return 0;const u=q<.22?q/.22:(q-.42)/.16;return osc(1750+1150*Math.sin(Math.PI*u)+260*Math.sin(t*2.2),t)*Math.sin(Math.PI*u)**1.5*.22;}
 if(id==="laughter"){const a=env(q,.04,.22,.025,.1)+env(q,.34,.2,.02,.09)+env(q,.72,.25,.03,.12);const f0=145+34*Math.sin(t*5)+16*Math.sin(t*13);let voice=0;for(let h=1;h<=7;h++){const hz=f0*h,formant=Math.exp(-(((hz-720)/430)**2))+.65*Math.exp(-(((hz-1450)/620)**2));voice+=osc(hz,t)*formant/h;}return voice*a*.3+noise*a*.035;}
 if(id==="dog"){const a=env(q,0,.19,.015,.09),b=env(q,.34,.17,.01,.08);return (osc(118+18*Math.sin(t*21),t)+noise*.35)*(a+b)*.32;}
 if(id==="cat"){const a=env(q,.08,1.05,.16,.3),f=420+150*Math.sin(q*2.4)+35*Math.sin(t*7);return (osc(f,t)+.35*osc(f*2.03,t)) *a*.2;}
 if(id==="horse"){const a=env(q,.05,1.1,.12,.3);return (osc(360+220*Math.sin(q*8),t)+noise*.28)*a*.2;}
 if(id==="lion"||id==="hippo"){const a=env(q,.12,1.65,.22,.55),growl=osc(48+13*Math.sin(t*3.2),t)+.45*osc(96+21*Math.sin(t*3.2),t);return (growl*.55+noise*.45)*a*(id==="lion"?.34:.25);}
 if(id==="elephant"){const a=env(q,.08,1.2,.1,.32),f=390+250*Math.sin(q*2.5);return (osc(f,t)+.4*osc(f*1.7,t)+noise*.25)*a*.24;}
 if(id==="monkey"||id==="hyena"){const a=env(q,.04,.24,.025,.1)+env(q,.37,.2,.02,.08)+env(q,.75,.27,.03,.12);return (osc(560+180*Math.sin(t*11),t)+noise*.3)*a*(id==="hyena"?.2:.18);}
 if(id==="frog"){const a=env(q,.05,.38,.03,.16);return (osc(150+18*Math.sin(t*9),t)+.3*osc(300,t))*a*.24;}
 if(id==="owl"){const a=env(q,.08,.52,.08,.2);return (osc(430,t)+.45*osc(215,t))*a*.18;}
 if(id==="wolf"){const a=env(q,.15,2.1,.4,.55),f=260+85*Math.sin(q*1.1);return (osc(f,t)+.4*osc(f*2,t)+noise*.12)*a*.22;}
 if(id==="cow"){const a=env(q,.1,1.3,.2,.4),f=115+18*Math.sin(t*3);return (osc(f,t)+.45*osc(f*2,t)+.2*osc(f*3,t))*a*.25;}
 if(id==="goat"||id==="sheep"){const a=env(q,.06,.45,.04,.2),f=310+50*Math.sin(t*13);return (osc(f,t)+.3*osc(f*2,t))*a*.2;}
 if(id==="snake"){const a=env(q,.1,1.2,.2,.25);return noise*a*.12;}
 if(id==="chicken"||id==="pig"||id==="zebra"){const a=env(q,.03,.22,.015,.1)+env(q,.42,.2,.02,.08);return (osc(id==="chicken"?850:id==="pig"?190:420,t)+noise*.3)*a*.17;}
 return 0;
}
function layerSample(id,t,duration,seed){
 const p=t/duration,n=hashNoise(seed),slow=Math.sin(t*.37),pulse=t%1;
 if(["bird","birds","frogs","laughter","dog","cat","horse","lion","elephant","monkey","frog","owl","wolf","hyena","cow","goat","sheep","snake","eagle","chicken","pig","hippo","zebra"].includes(id))return animal(id==="frogs"?"frog":id,t,seed);
 if(id==="wind")return (n*.28+slow*.18)*(.55+.45*Math.sin(t*.23+1));
 if(id==="leaves")return n*(.12+.12*Math.sin(t*2.1));
 if(id==="insects")return osc(3900+180*Math.sin(t*8),t)*(.07+.05*Math.sin(t*13));
 if(id==="water"||id==="river")return (n*.25+osc(620+80*Math.sin(t*1.3),t)*.06)*(.65+.25*Math.sin(t*2.3));
 if(id==="ocean")return n*(.12+.34*(.5+.5*Math.sin(TAU*t/6)));
 if(id==="rain")return n*(.22+.12*Math.sin(t*1.7));
 if(id==="thunder")return (n*.3+osc(42+12*Math.sin(t),t)*.3)*Math.exp(-Math.max(0,t-duration*.22)*.5);
 if(id==="fire")return n*(Math.abs(n)>.8?.5:.08);
 if(id==="crowd"||id==="voice_texture")return n*.11+osc(170+12*Math.sin(t*2),t)*.035;
 if(id==="traffic"||id==="engine")return osc(58+12*Math.sin(t*.8),t)*(.18+.05*Math.sin(t*3));
 if(id==="machine")return osc(92,t)*.2+osc(184,t)*.1+n*.05;
 if(id==="footsteps")return Math.exp(-pulse*22)*(osc(82,t)*.3+n*.12);
 if(id==="heartbeat"){const q=t%.86;return (osc(58,t)+n*.08)*(Math.exp(-(((q-.08)*22)**2))+.6*Math.exp(-(((q-.22)*18)**2)))*.45;}
 if(id==="breathing")return n*(.06+.14*(.5+.5*Math.sin(TAU*t/3.6)));
 if(id==="door"||id==="glass"||id==="metal"||id==="impact"||id==="alarm"||id==="clock"){const f={door:110,glass:1250,metal:420,impact:76,alarm:880,clock:1300}[id];const q=t%({clock:1,alarm:.7}[id]||2.4);return osc(f,t)*Math.exp(-q*(id==="glass"?8:22))*.38;}
 if(id==="riser")return osc(90+900*p*p,t)*p*.3+n*p*.08;
 if(id==="whoosh")return n*Math.sin(Math.PI*p)*.5;
 if(id==="explosion")return (n*.6+osc(45,t)*.4)*Math.exp(-t*2);
 if(id==="laser")return osc(1300-900*p,t)*Math.exp(-t*2);
 if(id==="magic"||id==="crystal"||id==="bells"){const q=t%1.1,f=[1046,1318,1568,2093][Math.floor(t/1.1)%4];return (osc(f,t)+.3*osc(f*2.76,t))*Math.exp(-q*5)*.22;}
 if(id==="guitar"){const q=t%.32,f=[196,220,246.94,293.66,329.63,293.66,246.94,220][Math.floor(t/.32)%8];return (osc(f,t)+.42*osc(f*2,t)+.18*osc(f*3.97,t))*Math.exp(-q*7)*.23;}
 if(id==="piano"||id==="strings"||id==="brass"||id==="flute"||id==="bass"||id==="synth"||id==="drums"){
  const f=id==="bass"?55:id==="flute"?523:id==="brass"?233:id==="piano"?262:id==="strings"?220:id==="drums"?70:110;
  const decay=id==="piano"?Math.exp(-pulse*3):.7+.3*Math.sin(t*1.4);
  return (osc(f,t)+.35*osc(f*2,t)+.15*osc(f*3,t))*decay*(id==="drums"?.25:.12);
 }
 if(id==="applause")return n*.14*(.5+.5*Math.sin(t*15));
 if(id==="drone")return (osc(55,t)+.5*osc(82.4,t)+.25*osc(110,t))*.22;
 return 0;
}
function moodSample(mood,t,duration){const m=MOODS[mood]||MOODS.neutral,p=t/duration,fade=Math.min(1,t/.8)*Math.min(1,(duration-t)/1.2);let value=0;m.intervals.forEach((ratio,i)=>{value+=osc(m.root*ratio,t+i*.013)*(.15/(i+1));});const pulse=m.pulse?(.65+.35*Math.sin(TAU*m.pulse*t)):1;const curve=m.curve==="rise"?p:m.curve==="fall"?1-p:m.curve==="fade"?Math.max(0,1-p):m.curve==="lift"?Math.min(1,p*2):m.curve==="release"?1-Math.exp(-p*6):m.curve==="waver"?.55+.45*Math.sin(t*1.3):.8;return value*pulse*curve*fade;}
function encodeWav(samples,sr){const bytes=new Uint8Array(44+samples.length*2),view=new DataView(bytes.buffer),write=(o,s)=>{for(let i=0;i<s.length;i++)bytes[o+i]=s.charCodeAt(i);};write(0,"RIFF");view.setUint32(4,bytes.length-8,true);write(8,"WAVE");write(12,"fmt ");view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,sr,true);view.setUint32(28,sr*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);write(36,"data");view.setUint32(40,samples.length*2,true);for(let i=0;i<samples.length;i++)view.setInt16(44+i*2,Math.round(clamp(samples[i],-1,1)*32767),true);return new Blob([bytes],{type:"audio/wav"});}
export function renderSoundDesign({duration=8,intensity=.7,sampleRate=22050,layers=[],mood="neutral",noBackgroundMusic=true,musicalTone=false,type="custom"}={}){
 const seconds=clamp(duration,.5,30),sr=clamp(sampleRate,16000,44100),gain=clamp(intensity,0,1),chosen=[...new Set((Array.isArray(layers)?layers:[]).map(x=>String(x).toLowerCase().trim()).filter(Boolean))];
 if(type&&type!=="custom"&&!chosen.includes(type))chosen.push(type);
 const unknown=chosen.filter(x=>!LAYERS.includes(x));
 if(unknown.length)throw new Error("Unsupported sound-design layers: "+unknown.join(", ")+". No requested sound was silently replaced.");
 const moodKey=MOODS[mood]?mood:"neutral";
 if(!chosen.length&&moodKey==="neutral")throw new Error("Describe at least one sound layer or choose an emotional sound-design mood.");
 const count=Math.floor(sr*seconds);
 if(count>sr*30)throw new Error("Audio render exceeds the 30-second safety limit.");
 const out=new Float32Array(count),seed={x:0x6d2b79f5};let peak=0;
 for(let i=0;i<count;i++){const t=i/sr;let x=0;for(let j=0;j<chosen.length;j++)x+=layerSample(chosen[j],t,seconds,seed)/(Math.sqrt(chosen.length)*1.3);if(moodKey!=="neutral"){const emotional=moodSample(moodKey,t,seconds);if(noBackgroundMusic){const profile=MOODS[moodKey];const curve=profile.curve==="rise"?t/seconds:profile.curve==="fall"?1-t/seconds:profile.curve==="fade"?1-t/seconds:.65;x+=hashNoise(seed)*profile.air*Math.max(0,curve)*.55;}else{x+=emotional*.65;}}if(musicalTone&&!noBackgroundMusic){const fadeIn=Math.min(1,t/.6),fadeOut=Math.min(1,(seconds-t)/.8);x+=(osc(220,t)+.72*osc(277.18,t)+.52*osc(329.63,t))*.12*fadeIn*fadeOut;}const fade=Math.min(1,t/.12)*Math.min(1,(seconds-t)/Math.min(.8,seconds*.18));out[i]=Math.tanh(x*gain*1.7)*fade;peak=Math.max(peak,Math.abs(out[i]));}
 if(peak>0)for(let i=0;i<count;i++)out[i]=out[i]/peak*.78;
 return {blob:encodeWav(out,sr),durationSeconds:seconds,sampleRate:sr,type,mood:moodKey,layers:chosen,noBackgroundMusic,musicalTone:!!musicalTone&&!noBackgroundMusic,renderMode:"procedural-sound-design",sourceKind:"synthesized-not-field-recording",peak};
}
