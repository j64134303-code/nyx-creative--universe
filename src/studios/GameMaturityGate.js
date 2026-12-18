import { createGameMaturityProfile } from "./GameMaturityProfile.js";

/**
 * Adds a self-attested age/content gate to a standalone HTML game.
 * This is an access warning, not legal age verification or a storefront rating.
 */
export function applyGameMaturityGate(html, input = {}) {
  const profile = createGameMaturityProfile(input);
  if (!profile.ageGateRequired) return String(html || "");
  const config = JSON.stringify({
    ageRating: profile.ageRating === "unrated" ? (profile.mature ? "18+" : "16+") : profile.ageRating,
    descriptors: profile.contentDescriptors,
    title: String(input.title || "Mature content").slice(0, 100)
  }).replace(/</g, "\\u003c");
  const markup = `<style id="nyx-maturity-style">
  #nyx-maturity-gate{position:fixed;inset:0;z-index:2147483647;background:rgba(8,5,14,.98);display:grid;place-items:center;padding:20px;color:#f8efff;font:16px system-ui}
  #nyx-maturity-gate .panel{width:min(100%,520px);padding:24px;border:1px solid #79539a;border-radius:16px;background:#171020;box-shadow:0 20px 80px #000b}
  #nyx-maturity-gate h1{font-size:24px;margin:0 0 12px}#nyx-maturity-gate p{line-height:1.55;color:#d4c4e2}
  #nyx-maturity-gate button{padding:12px 16px;border:1px solid #a879ce;border-radius:9px;background:#63338b;color:#fff;font-weight:700;cursor:pointer;margin:8px 8px 0 0}
  #nyx-maturity-gate button.secondary{background:#292033;border-color:#6b5b78}
  </style>
  <section id="nyx-maturity-gate" role="dialog" aria-modal="true" aria-labelledby="nyx-maturity-title">
   <div class="panel"><h1 id="nyx-maturity-title">Mature content · ${profile.ageRating}</h1>
   <p>This game may contain: ${profile.contentDescriptors.join(", ").replace(/-/g," ") || "mature themes"}.</p>
   <p>Continue only if you meet the age requirement where you live and are comfortable with this content. This confirmation is self-attested and does not verify identity or age.</p>
   <button id="nyx-maturity-enter" type="button">I meet the age requirement — continue</button>
   <button id="nyx-maturity-exit" class="secondary" type="button">Leave game</button></div>
  </section>
  <script>(function(){var c=${config},g=document.getElementById("nyx-maturity-gate");if(!g)return;document.addEventListener("keydown",function(e){if(document.getElementById("nyx-maturity-gate")){e.preventDefault();e.stopImmediatePropagation();}},true);document.getElementById("nyx-maturity-enter").addEventListener("click",function(){g.remove();});document.getElementById("nyx-maturity-exit").addEventListener("click",function(){document.body.innerHTML="<main style='font:16px system-ui;color:#fff;background:#0b0712;padding:30px'>You chose not to enter this mature game.</main>";});})();</script>`;
  return String(html || "").replace(/<body([^>]*)>/i, (match, attrs) => match + markup);
}
