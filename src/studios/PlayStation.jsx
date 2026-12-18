import React, { useEffect, useMemo, useState } from "react";
import { listProjectAssets } from "./ProjectAssets";
import { Gamepad2, Play, RotateCcw, Maximize2, Search, Trophy, MonitorPlay } from "lucide-react";

const PLAYABLE_TYPES = new Set([
  "playable-html5-game",
  "playable-html5-3d-prototype",
  "playable-html5-adaptation-prototype"
]);

export function isPlayableGameAsset(asset) {
  return asset?.asset_type === "document" &&
    PLAYABLE_TYPES.has(asset.metadata?.deliverableType) &&
    Boolean(asset.signedUrl) &&
    /\.html?$/i.test(String(asset.file_name || ""));
}

export function isCompletedGameRelease(asset) {
  return asset?.metadata?.productionComplete === true ||
    asset?.metadata?.releaseStatus === "complete";
}

export default function PlayStation({ user, projects = [], activeProjectId = "", onNavigate }) {
  const [games, setGames] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [releasedOnly, setReleasedOnly] = useState(false);
  const [selected, setSelected] = useState(null);
  const [source, setSource] = useState("");
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState("");
  const [sessionKey, setSessionKey] = useState(0);

  useEffect(() => {
    let alive = true;
    if (!user) {
      setGames([]);
      setLoading(false);
      setError("");
      return () => { alive = false; };
    }
    if (!projects.length) {
      setGames([]);
      setLoading(false);
      return () => { alive = false; };
    }
    setLoading(true);
    setError("");
    Promise.all(projects.map(async project => {
      try {
        const assets = await listProjectAssets({ projectId: project.id, studioId: "games" });
        return assets.filter(isPlayableGameAsset).map(asset => ({
          ...asset,
          projectTitle: project.title || "Untitled game project",
          projectId: project.id
        }));
      } catch (err) {
        return [{ loadError: err?.message || "Could not load this project's games.", projectId: project.id, projectTitle: project.title || "Untitled game project" }];
      }
    })).then(groups => {
      if (!alive) return;
      const rows = groups.flat().filter(item => !item.loadError)
        .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
      const failures = groups.flat().filter(item => item.loadError);
      setGames(rows);
      if (failures.length && !rows.length) setError(failures[0].loadError);
      else if (failures.length) setError("Some projects could not be checked. Showing the games NYX could load.");
    }).catch(err => {
      if (alive) setError(err?.message || "NYX could not load your game library.");
    }).finally(() => {
      if (alive) setLoading(false);
    });
    return () => { alive = false; };
  }, [user, projects]);

  const visibleGames = useMemo(() => games.filter(game => {
    if (releasedOnly && !isCompletedGameRelease(game)) return false;
    const text = [game.file_name, game.projectTitle, ...(game.metadata?.genres || [])].join(" ").toLowerCase();
    return text.includes(query.toLowerCase());
  }), [games, query, releasedOnly]);

  const openGame = async game => {
    setOpening(true);
    setOpenError("");
    setSelected(game);
    setSource("");
    try {
      const response = await fetch(game.signedUrl);
      if (!response.ok) throw new Error("NYX could not retrieve this saved game. Refresh the library and try again.");
      const html = await response.text();
      const trimmed = html.trim().toLowerCase();
      if (!trimmed.startsWith("<!doctype html") && !trimmed.startsWith("<html")) {
        throw new Error("This saved file is not a standalone HTML game, so it cannot be launched here.");
      }
      setSource(html);
      setSessionKey(value => value + 1);
    } catch (err) {
      setOpenError(err?.message || "The game could not be opened.");
    } finally {
      setOpening(false);
    }
  };

  const closeGame = () => {
    setSelected(null);
    setSource("");
    setOpenError("");
  };

  return (
    <section className="nyx-page-content nyx-play-station">
      <style>{`
        .nyx-play-station{padding-bottom:90px}
        .nyx-play-hero{border:1px solid #49365f;border-radius:18px;padding:20px;background:radial-gradient(circle at 85% 5%,#392052 0,transparent 45%),#120d1a;color:#f5efff}
        .nyx-play-hero h1{display:flex;align-items:center;gap:10px;margin:0 0 8px;font-size:26px}
        .nyx-play-hero p{color:#c9bdd8;margin:0;line-height:1.55}
        .nyx-play-toolbar{display:flex;gap:9px;flex-wrap:wrap;margin:16px 0}
        .nyx-play-toolbar input{flex:1;min-width:170px}
        .nyx-play-toolbar input,.nyx-play-toolbar button{background:#171020;border:1px solid #49365f;border-radius:10px;color:#f4eefe;padding:11px}
        .nyx-play-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px}
        .nyx-play-card{background:#15101d;border:1px solid #382a49;border-radius:14px;padding:14px;color:#f5efff;display:grid;gap:9px}
        .nyx-play-card strong{overflow-wrap:anywhere}
        .nyx-play-card small{color:#b9abc9}
        .nyx-play-card button,.nyx-play-actions button{border:1px solid #72539b;background:#38234e;color:#fff;border-radius:10px;padding:10px;display:flex;align-items:center;justify-content:center;gap:7px}
        .nyx-play-tag{font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:#d6c2ff}
        .nyx-play-stage{position:fixed;inset:0;z-index:1000;background:#08060d;display:flex;flex-direction:column;color:#fff}
        .nyx-play-stage header{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;background:#140d1d;border-bottom:1px solid #49365f}
        .nyx-play-stage header strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        .nyx-play-actions{display:flex;gap:7px;flex-shrink:0}
        .nyx-play-actions button{padding:8px;background:#261735}
        .nyx-play-frame{width:100%;height:100%;border:0;background:#050505;flex:1}
        .nyx-play-empty{padding:22px;border:1px dashed #59466d;border-radius:14px;color:#c9bdd8;text-align:center}
        .nyx-play-error{color:#ffb4c5;background:#28131f;padding:10px;border-radius:10px;margin:10px 0}
        @media(max-width:520px){.nyx-play-stage header{align-items:flex-start}.nyx-play-stage header strong{max-width:38vw}.nyx-play-actions button span{display:none}}
      `}</style>

      <div className="nyx-play-hero">
        <h1><Gamepad2 size={27}/> NYX Play Station</h1>
        <p>Your game library. Launch saved browser games, test prototypes, and return to creation whenever you want. Games marked as prototypes are playable previews—not finished releases.</p>
      </div>

      {!user ? (
        <div className="nyx-play-empty"><MonitorPlay size={34}/><h3>Sign in to open your game library</h3><p>Your saved games are private to your NYX account.</p></div>
      ) : (
        <>
          <div className="nyx-play-toolbar">
            <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search games, projects or genres…" aria-label="Search games"/>
            <button type="button" aria-pressed={releasedOnly} onClick={() => setReleasedOnly(value => !value)}><Trophy size={15}/> {releasedOnly ? "All saved games" : "Released only"}</button>
          </div>
          {error && <div className="nyx-play-error" role="status">{error}</div>}
          {loading ? <div className="nyx-play-empty">Loading your saved games…</div> :
            visibleGames.length ? <div className="nyx-play-grid">
              {visibleGames.map(game => {
                const label = game.metadata?.deliverableType === "playable-html5-game" && !game.metadata?.prototypeOnly ? "Browser game" : isCompletedGameRelease(game) ? "Released game" : "Playable prototype";
                return <article className="nyx-play-card" key={game.id}>
                  <span className="nyx-play-tag">{label}</span>
                  <strong>{String(game.file_name || "NYX game").replace(/\.html?$/i, "")}</strong>
                  <small>{game.projectTitle}</small>
                  <small>{Array.isArray(game.metadata?.genres) ? game.metadata.genres.join(" · ") : game.metadata?.engine || "HTML5"}</small>
                  <button type="button" onClick={() => openGame(game)}><Play size={15} fill="currentColor"/> Play</button>
                </article>;
              })}
            </div> : <div className="nyx-play-empty">
              <Gamepad2 size={34}/>
              <h3>{releasedOnly ? "No completed releases yet" : "Your game library is waiting"}</h3>
              <p>{releasedOnly ? "Only games explicitly marked complete and released appear in this view. Prototypes are not labelled as finished games." : "Create or save a playable game in Game Creation. It will appear here automatically."}</p>
              {onNavigate && <button type="button" onClick={() => onNavigate("studio")}>Open Game Creation</button>}
            </div>}
        </>
      )}

      {selected && <div className="nyx-play-stage" role="dialog" aria-modal="true" aria-label={"Playing " + selected.file_name}>
        <header>
          <strong>{String(selected.file_name || "NYX game").replace(/\.html?$/i, "")}</strong>
          <div className="nyx-play-actions">
            <button type="button" onClick={() => setSessionKey(value => value + 1)} title="Restart game"><RotateCcw size={17}/><span>Restart</span></button>
            <button type="button" onClick={() => document.getElementById("nyx-play-frame")?.requestFullscreen?.()} title="Fullscreen"><Maximize2 size={17}/><span>Fullscreen</span></button>
            <button type="button" onClick={closeGame} title="Close game">Close</button>
          </div>
        </header>
        {opening && <div className="nyx-play-empty">Opening game…</div>}
        {openError && <div className="nyx-play-error" role="alert">{openError}</div>}
        {source && <iframe id="nyx-play-frame" key={sessionKey} className="nyx-play-frame" title={"NYX game: " + selected.file_name} srcDoc={source} sandbox="allow-scripts allow-pointer-lock allow-forms allow-modals" allow="fullscreen; gamepad" />}
      </div>}
    </section>
  );
}
