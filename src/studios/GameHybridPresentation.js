const HYBRID_STYLE = `
#nyx-hybrid-overlay{position:fixed;inset:0;z-index:9998;pointer-events:none;overflow:hidden;color:#f1e7d7;font:600 12px/1.3 system-ui,sans-serif}
#nyx-hybrid-overlay:before{content:"";position:absolute;inset:0;background:radial-gradient(ellipse at center,transparent 48%,rgba(0,0,0,.28) 78%,rgba(0,0,0,.78) 120%);opacity:.82}
#nyx-hybrid-overlay:after{content:"";position:absolute;inset:0;background:repeating-linear-gradient(0deg,rgba(255,255,255,.018) 0 1px,transparent 1px 4px);mix-blend-mode:screen;opacity:.24;animation:nyxScan 9s linear infinite}
#nyx-hybrid-hud{position:absolute;top:env(safe-area-inset-top,12px);left:14px;right:14px;display:flex;justify-content:space-between;align-items:flex-start;gap:12px;text-shadow:0 2px 8px #000}
#nyx-hybrid-title{letter-spacing:.18em;font-size:10px;color:#d8c9ad}
#nyx-hybrid-objective{margin-top:5px;font-size:12px;color:#fff;max-width:65vw}
#nyx-hybrid-signal{border:1px solid rgba(190,65,54,.55);background:rgba(28,8,9,.55);padding:6px 9px;color:#f0c7b7;letter-spacing:.12em;font-size:9px}
#nyx-hybrid-effects{position:absolute;inset:0;width:100%;height:100%;opacity:.4}
#nyx-hybrid-flash{position:absolute;inset:0;background:rgba(175,12,24,.0);transition:background .16s}
@keyframes nyxScan{0%{transform:translateY(-3%)}100%{transform:translateY(3%)}}
@media(prefers-reduced-motion:reduce){#nyx-hybrid-overlay:after{animation:none}}
@media(max-width:560px){#nyx-hybrid-hud{top:calc(env(safe-area-inset-top,0px) + 8px);left:9px;right:9px}#nyx-hybrid-objective{font-size:10px}#nyx-hybrid-signal{font-size:8px;padding:5px 6px}}
`;

const HYBRID_RUNTIME = `
(()=>{const root=document.getElementById("nyx-hybrid-overlay");const canvas=document.getElementById("nyx-hybrid-effects");if(!root||!canvas)return;const ctx=canvas.getContext("2d");if(!ctx)return;let w=0,h=0,dpr=1,particles=[];let last=0;function resize(){dpr=Math.min(1.5,window.devicePixelRatio||1);w=innerWidth;h=innerHeight;canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);particles=Array.from({length:Math.max(18,Math.floor(w*h/26000))},()=>({x:Math.random()*w,y:Math.random()*h,r:.3+Math.random()*1.5,v:.12+Math.random()*.35,a:.08+Math.random()*.24}));}function frame(t){const dt=Math.min(40,t-last||16);last=t;ctx.clearRect(0,0,w,h);for(const p of particles){p.y-=p.v*dt*.05;p.x+=Math.sin(t*.00025+p.y)*.08;if(p.y<0){p.y=h;p.x=Math.random()*w;}ctx.globalAlpha=p.a;ctx.fillStyle="#d7c9b4";ctx.beginPath();ctx.arc(p.x,p.y,p.r,0,Math.PI*2);ctx.fill();}ctx.globalAlpha=1;requestAnimationFrame(frame);}resize();addEventListener("resize",resize,{passive:true});requestAnimationFrame(frame);const signal=document.getElementById("nyx-hybrid-signal");let pulse=0;setInterval(()=>{pulse++;if(signal){signal.textContent=pulse%5===0?"SIGNAL LOST":"SIGNAL UNSTABLE";signal.style.opacity=pulse%5===0?".45":"1";}},2100);window.NYX_HYBRID_PRESENTATION={version:1,mode:"hybrid-2.5d",worldRenderer:"3d",effectsRenderer:"2d",overlayReady:true};})();
`;

export function enhanceGameHtmlWithHybridPresentation(html,{title="NYX Game",objective="Explore. Survive. Escape."}={}){
 const source=String(html||"");
 if(!/^<!doctype html/i.test(source)||!source.includes("</body>")||!source.includes("</head>"))throw new Error("Hybrid presentation requires a complete standalone HTML5 game document.");
 if(source.includes('id="nyx-hybrid-overlay"'))return source;
 const safeTitle=String(title).replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
 const safeObjective=String(objective).replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
 const style="<style>"+HYBRID_STYLE+"</style>";
 const markup='<div id="nyx-hybrid-overlay" aria-hidden="true"><canvas id="nyx-hybrid-effects"></canvas><div id="nyx-hybrid-hud"><div><div id="nyx-hybrid-title">'+safeTitle.toUpperCase()+' · HYBRID 2.5D</div><div id="nyx-hybrid-objective">'+safeObjective+'</div></div><div id="nyx-hybrid-signal">SIGNAL UNSTABLE</div></div><div id="nyx-hybrid-flash"></div></div>';
 const runtime="<script>"+HYBRID_RUNTIME+"</script>";
 return source.replace("</head>",style+"</head>").replace("</body>",markup+runtime+"</body>");
}


export function shouldUseHybridPresentation({requires3D=false,genres=[],brief="",features=[]}={}){
 if(!requires3D)return false;
 const intent=[...(Array.isArray(genres)?genres:[]),...(Array.isArray(features)?features:[]),String(brief||"")].join(" ").toLowerCase();
 return /horror|survival|thriller|cinematic|stealth|adventure|subway|underwater|exploration|story.driven/.test(intent);
}

export function inspectHybridGameHtml(html){
 const source=String(html||"");
 return {valid:source.includes('id="nyx-hybrid-overlay"')&&source.includes('id="nyx-hybrid-effects"')&&source.includes('mode:"hybrid-2.5d"'),worldRenderer:"3d",effectsRenderer:"2d",inputPassthrough:source.includes("pointer-events:none"),standalone:source.startsWith("<!doctype html")};
}
