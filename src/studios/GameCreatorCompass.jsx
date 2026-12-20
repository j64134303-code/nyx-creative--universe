import React, { useMemo, useState } from "react";
import { buildGameCreatorDiscovery, GAME_CREATOR_KNOWLEDGE, GAME_CREATION_LEVELS } from "./GameCreatorKnowledge.js";

const CATEGORIES = ["All", ...new Set(GAME_CREATOR_KNOWLEDGE.map(item => item.category))];

export default function GameCreatorCompass({ brief = "", dimension = "2d", targetPlatforms = ["browser"], multiplayer = false }) {
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [showLevels, setShowLevels] = useState(false);
  const discovery = useMemo(() => buildGameCreatorDiscovery({ brief, dimension, targetPlatforms, multiplayer }), [brief, dimension, targetPlatforms, multiplayer]);
  const visible = useMemo(() => GAME_CREATOR_KNOWLEDGE.filter(item => {
    const categoryMatch = category === "All" || item.category === category;
    const haystack = [item.title, item.insight, item.hidden, ...item.questions, ...item.checks].join(" ").toLowerCase();
    return categoryMatch && (!query.trim() || haystack.includes(query.trim().toLowerCase()));
  }), [category, query]);

  return <section className="nyx-game-compass" aria-label="Game Creator Compass">
    <style>{`
      .nyx-game-compass{margin:12px 12px 14px;padding:14px;border:1px solid #62447b;border-radius:13px;background:linear-gradient(145deg,#1a1024,#100b17);color:#f1e8f8}
      .nyx-game-compass h2{font-size:16px;margin:0 0 5px}.nyx-game-compass p{font-size:12px;line-height:1.55;color:#c0b1cc;margin:5px 0 10px}
      .nyx-game-compass .intro{color:#e4d7ef}.nyx-game-compass .chips{display:flex;gap:6px;overflow-x:auto;padding:4px 0 9px}
      .nyx-game-compass button{border:1px solid #614879;border-radius:18px;background:#21162d;color:#e9ddf2;padding:7px 10px;font-size:11px;white-space:nowrap}
      .nyx-game-compass button[aria-pressed="true"]{background:#63388a;border-color:#a879c9}
      .nyx-game-compass input{width:100%;box-sizing:border-box;border:1px solid #58416b;border-radius:8px;background:#0b0712;color:#fff;padding:10px;font-size:12px;margin:4px 0 9px}
      .nyx-game-compass details{border-top:1px solid #382844;padding:9px 0}.nyx-game-compass summary{cursor:pointer;font-size:12px;font-weight:700;color:#f3e9fa}
      .nyx-game-compass .meta{font-size:10px;color:#b49bc8;text-transform:uppercase;letter-spacing:.05em;margin:5px 0}
      .nyx-game-compass .hidden-insight{border-left:2px solid #a879c9;padding:7px 9px;background:#1b1225;color:#e5d8ef;border-radius:0 7px 7px 0}
      .nyx-game-compass ul{padding-left:18px;margin:5px 0 10px;color:#d5c8df;font-size:11px;line-height:1.55}
      .nyx-game-compass .sources{display:flex;flex-wrap:wrap;gap:8px;font-size:11px}.nyx-game-compass a{color:#d9b9ff;text-decoration:underline}
      .nyx-game-compass .discovery{padding:10px;border:1px solid #4a345d;border-radius:9px;background:#160f20;margin:10px 0}
      .nyx-game-compass .discovery strong{font-size:12px}.nyx-game-compass .level-list{display:grid;gap:7px;margin-top:8px}
      .nyx-game-compass .level{padding:8px;border-radius:8px;background:#191222;border:1px solid #382844}
      .nyx-game-compass .level strong{font-size:11px}.nyx-game-compass .level p{margin:3px 0 0;font-size:11px}
    `}</style>
    <div className="meta">Research and design support</div>
    <h2>Creator Compass</h2>
    <p className="intro">Discover important decisions beyond the idea you typed. NYX should help you see risks, creative possibilities and production needs before they become expensive problems.</p>
    <div className="discovery">
      <strong>Things worth considering for this project</strong>
      <p>These are prompts, not blockers or claims that a feature is already available.</p>
      <ul>{discovery.slice(0, 6).map(item => <li key={item.id}>{item.title}</li>)}</ul>
    </div>
    <div className="chips" aria-label="Knowledge categories">
      {CATEGORIES.map(item => <button key={item} type="button" aria-pressed={category === item} onClick={() => setCategory(item)}>{item}</button>)}
    </div>
    <input aria-label="Search game development guidance" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search design, 3D assets, AI, multiplayer, accessibility…" />
    <div>
      {visible.map(item => <details key={item.id}>
        <summary>{item.title}</summary>
        <div className="meta">{item.category}</div>
        <p>{item.insight}</p>
        <div className="hidden-insight"><strong>Easy-to-miss detail:</strong> {item.hidden}</div>
        <p><strong>Questions to explore</strong></p>
        <ul>{item.questions.map(value => <li key={value}>{value}</li>)}</ul>
        <p><strong>Production checks</strong></p>
        <ul>{item.checks.map(value => <li key={value}>{value}</li>)}</ul>
        <p><strong>Watch out:</strong> {item.risk}</p>
        <div className="sources">{item.sources.map(([label, url]) => <a key={url} href={url} target="_blank" rel="noreferrer">{label}</a>)}</div>
      </details>)}
      {!visible.length && <p>No guidance matched that search. Try a broader term.</p>}
    </div>
    <button type="button" aria-expanded={showLevels} onClick={() => setShowLevels(value => !value)}>{showLevels ? "Hide" : "View"} the six cumulative creation levels</button>
    {showLevels && <div className="level-list">{GAME_CREATION_LEVELS.map(item => <div className="level" key={item.level}><strong>Level {item.level} · {item.name}</strong><p>{item.requirement}</p></div>)}</div>}
  </section>;
}
