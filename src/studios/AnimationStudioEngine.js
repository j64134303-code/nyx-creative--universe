export const ANIMATION_PRESETS=[
 {id:"bounce",label:"Bouncing character"},{id:"orbit",label:"Orbiting motion"},{id:"walk",label:"Walk cycle"},{id:"wave",label:"Waving motion"},{id:"title",label:"Title reveal"}
];
export function renderAnimationFrame(ctx,{preset="bounce",time=0,width=960,height=540,title="NYX Animation",colour="#b68ae8"}={}){
 const W=width,H=height;ctx.clearRect(0,0,W,H);const t=time;
 const valid=ANIMATION_PRESETS.some(item=>item.id===preset)?preset:"bounce";
 ctx.fillStyle="#100b18";ctx.fillRect(0,0,W,H);
 ctx.strokeStyle="#382743";ctx.lineWidth=2;for(let x=0;x<W;x+=60){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,H);ctx.stroke();}
 ctx.fillStyle=colour;
 if(valid==="bounce"){const y=H*.55-Math.abs(Math.sin(t*3))*H*.28;ctx.beginPath();ctx.arc(W*.5,y,52,0,Math.PI*2);ctx.fill();}
 else if(valid==="orbit"){const x=W*.5+Math.cos(t*1.8)*W*.25,y=H*.5+Math.sin(t*1.8)*H*.25;ctx.beginPath();ctx.arc(W*.5,H*.5,18,0,Math.PI*2);ctx.fill();ctx.beginPath();ctx.arc(x,y,38,0,Math.PI*2);ctx.fill();}
 else if(valid==="walk"){const x=W*.5+Math.sin(t*2)*W*.18,y=H*.53;const leg=Math.sin(t*8)*28;ctx.beginPath();ctx.arc(x,y-70,25,0,Math.PI*2);ctx.fill();ctx.fillRect(x-10,y-45,20,70);ctx.strokeStyle=colour;ctx.lineWidth=14;ctx.beginPath();ctx.moveTo(x,y+18);ctx.lineTo(x-20+leg,y+65);ctx.moveTo(x,y+18);ctx.lineTo(x+20-leg,y+65);ctx.stroke();}
 else if(valid==="wave"){const x=W*.5,y=H*.56;ctx.beginPath();ctx.arc(x,y-60,30,0,Math.PI*2);ctx.fill();ctx.fillRect(x-14,y-30,28,90);ctx.strokeStyle=colour;ctx.lineWidth=15;ctx.beginPath();ctx.moveTo(x,y-10);ctx.lineTo(x+Math.cos(t*4)*65,y-60+Math.sin(t*4)*30);ctx.stroke();}
 else{const p=Math.min(1,(t%4)/1.5);ctx.globalAlpha=p;ctx.font="bold 64px system-ui";ctx.textAlign="center";ctx.fillText(String(title||"NYX Animation").slice(0,60),W/2,H/2);ctx.globalAlpha=1;}
 ctx.fillStyle="#fff";ctx.font="16px system-ui";ctx.textAlign="left";ctx.fillText("NYX · "+valid.toUpperCase(),22,32);
}
