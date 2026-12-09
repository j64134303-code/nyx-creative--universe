export const ANIMATION_PRESETS=[
 {id:"bounce",label:"Bouncing shape"},{id:"orbit",label:"Orbiting motion"},{id:"walk",label:"Walk-cycle study"},{id:"wave",label:"Waving shape"},{id:"title",label:"Title reveal"},
 {id:"character-bounce",label:"Character bounce"},{id:"character-slide",label:"Character entrance"},{id:"character-orbit",label:"Character orbit"},{id:"character-wave",label:"Character wave"}
];

function drawBackground(ctx,width,height){
 ctx.fillStyle="#100b18";ctx.fillRect(0,0,width,height);
 const gradient=ctx.createLinearGradient(0,0,width,height);gradient.addColorStop(0,"#171025");gradient.addColorStop(1,"#090711");ctx.fillStyle=gradient;ctx.fillRect(0,0,width,height);
 ctx.strokeStyle="rgba(174,135,210,.12)";ctx.lineWidth=1;
 for(let x=0;x<width;x+=60){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,height);ctx.stroke();}
 for(let y=0;y<height;y+=60){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(width,y);ctx.stroke();}
}

function drawCharacterImage(ctx,image,{time,width,height,preset}){
 const ratio=Math.min(width*.58/image.width,height*.76/image.height),w=image.width*ratio,h=image.height*ratio;
 let x=width*.5,y=height*.53,rotation=0,scale=1;
 const t=time;
 if(preset==="character-slide"){const progress=Math.min(1,Math.max(0,t/1.25));const ease=1-Math.pow(1-progress,3);x=width*.18+width*.32*ease+Math.sin(t*2)*8;}
 else if(preset==="character-orbit"){const angle=t*1.25;x=width*.5+Math.cos(angle)*width*.16;y=height*.52+Math.sin(angle)*height*.09;rotation=Math.sin(angle)*.08;}
 else if(preset==="character-wave"){y+=Math.sin(t*3)*height*.018;rotation=Math.sin(t*4)*.055;}
 else {y-=Math.abs(Math.sin(t*2.8))*height*.075;scale=1+Math.sin(t*2.8+Math.PI/2)*.025;}
 ctx.save();ctx.translate(x,y);ctx.rotate(rotation);ctx.scale(scale,scale);
 ctx.shadowColor="rgba(0,0,0,.38)";ctx.shadowBlur=22;ctx.shadowOffsetY=12;
 ctx.drawImage(image,-w/2,-h/2,w,h);ctx.restore();
 ctx.fillStyle="rgba(0,0,0,.24)";ctx.beginPath();ctx.ellipse(x,height*.91,w*.28,13,0,0,Math.PI*2);ctx.fill();
}

export function renderAnimationFrame(ctx,{preset="bounce",time=0,width=960,height=540,title="NYX Animation",colour="#b68ae8",characterImage=null}={}){
 const W=width,H=height;ctx.clearRect(0,0,W,H);const t=time;
 const valid=ANIMATION_PRESETS.some(item=>item.id===preset)?preset:"bounce";
 drawBackground(ctx,W,H);
 if(valid.startsWith("character-")&&characterImage&&characterImage.complete&&characterImage.naturalWidth){
  drawCharacterImage(ctx,characterImage,{time:t,width:W,height:H,preset:valid});
 }else if(valid==="bounce"){const y=H*.55-Math.abs(Math.sin(t*3))*H*.28;ctx.fillStyle=colour;ctx.beginPath();ctx.arc(W*.5,y,52,0,Math.PI*2);ctx.fill();}
 else if(valid==="orbit"){const x=W*.5+Math.cos(t*1.8)*W*.25,y=H*.5+Math.sin(t*1.8)*H*.25;ctx.fillStyle=colour;ctx.beginPath();ctx.arc(W*.5,H*.5,18,0,Math.PI*2);ctx.fill();ctx.beginPath();ctx.arc(x,y,38,0,Math.PI*2);ctx.fill();}
 else if(valid==="walk"){const x=W*.5+Math.sin(t*2)*W*.18,y=H*.53;const leg=Math.sin(t*8)*28;ctx.fillStyle=colour;ctx.beginPath();ctx.arc(x,y-70,25,0,Math.PI*2);ctx.fill();ctx.fillRect(x-10,y-45,20,70);ctx.strokeStyle=colour;ctx.lineWidth=14;ctx.beginPath();ctx.moveTo(x,y+18);ctx.lineTo(x-20+leg,y+65);ctx.moveTo(x,y+18);ctx.lineTo(x+20-leg,y+65);ctx.stroke();}
 else if(valid==="wave"){const x=W*.5,y=H*.56;ctx.fillStyle=colour;ctx.beginPath();ctx.arc(x,y-60,30,0,Math.PI*2);ctx.fill();ctx.fillRect(x-14,y-30,28,90);ctx.strokeStyle=colour;ctx.lineWidth=15;ctx.beginPath();ctx.moveTo(x,y-10);ctx.lineTo(x+Math.cos(t*4)*65,y-60+Math.sin(t*4)*30);ctx.stroke();}
 else if(valid==="title"){const p=Math.min(1,(t%4)/1.5);ctx.globalAlpha=p;ctx.font="bold 64px system-ui";ctx.textAlign="center";ctx.fillStyle=colour;ctx.fillText(String(title||"NYX Animation").slice(0,60),W/2,H/2);ctx.globalAlpha=1;}
 ctx.fillStyle="#fff";ctx.font="16px system-ui";ctx.textAlign="left";ctx.fillText("NYX · "+valid.toUpperCase(),22,32);
}
