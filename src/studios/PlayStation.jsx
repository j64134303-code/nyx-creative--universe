import React, { useEffect, useMemo, useRef, useState } from "react";
import { listProjectAssets, refreshProjectAssetUrl, updateProjectAssetMetadata, saveProjectAsset, deleteProjectAsset } from "./ProjectAssets";
import { isPlayableGameAsset, isCompletedGameRelease } from "./PlayStationLibrary.js";
import { createGameProgressRecord, normalizeGameProgress } from "./GameProgress.js";
import { assessGameRelease, createGameReleaseMetadata, GAME_RELEASE_CHECKS } from "./GameReleaseGate.js";
import { Gamepad2, Play, RotateCcw, Maximize2, Search, Trophy, MonitorPlay, ArrowLeft } from "lucide-react";

const localProgressKey = (assetId, userId) => "nyx-game-progress:" + String(userId || "guest") + ":" + String(assetId || "");
const localLibraryKey = (projectId, userId) => "nyx-play-station-library:" + String(userId || "guest") + ":" + String(projectId || "");
const localGameCacheId = (assetId, userId) => String(userId || "guest") + ":" + String(assetId || "");
function readCachedProjectGames(projectId, userId) {
  try {
    const rows = JSON.parse(window.localStorage.getItem(localLibraryKey(projectId, userId)) || "[]");
    return Array.isArray(rows) ? rows.map(asset => ({ ...asset, signedUrl: null, projectId, projectTitle: asset.projectTitle || "Untitled game project" })) : [];
  } catch { return []; }
}
function writeCachedProjectGames(projectId, userId, assets, projectTitle) {
  try {
    const rows = assets.slice(0, 50).map(({ signedUrl, ...asset }) => {
      const metadata = { ...(asset.metadata || {}) };
      delete metadata.gameProgress;
      delete metadata.qualityEvidence;
      delete metadata.qualityChecks;
      return { ...asset, metadata, projectId, projectTitle };
    });
    window.localStorage.setItem(localLibraryKey(projectId, userId), JSON.stringify(rows));
  } catch { /* The live Project Files list remains the primary library. */ }
}
function openGameCache() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) { reject(new Error("Offline game storage is unavailable in this browser.")); return; }
    const request = window.indexedDB.open("nyx-play-station-cache", 1);
    request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains("games")) request.result.createObjectStore("games"); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open offline game storage."));
  });
}
async function cacheGameHtml(assetId, userId, html) {
  const db = await openGameCache();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction("games", "readwrite");
      tx.objectStore("games").put(String(html), localGameCacheId(assetId, userId));
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error || new Error("Offline game cache write failed.")); tx.onabort = () => reject(tx.error || new Error("Offline game cache write was aborted."));
    });
  } finally { db.close(); }
}
async function readCachedGameHtml(assetId, userId) {
  const db = await openGameCache();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("games", "readonly"), request = tx.objectStore("games").get(localGameCacheId(assetId, userId));
      request.onsuccess = () => resolve(typeof request.result === "string" ? request.result : null);
      request.onerror = () => reject(request.error || new Error("Offline game cache read failed."));
    });
  } finally { db.close(); }
}
function readLocalGameProgress(assetId, userId) {
  try {
    const raw = window.localStorage.getItem(localProgressKey(assetId, userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const normalized = normalizeGameProgress(parsed);
    return normalized ? { ...normalized, savedAt: parsed.savedAt || null, pendingSync: parsed.pendingSync === true } : null;
  } catch {
    return null;
  }
}

export default function PlayStation({ user, projects = [], activeProjectId = "", onNavigate, onOpenGameCreation }) {
  const [games, setGames] = useState([]);
  const [projectAssets, setProjectAssets] = useState([]);
  const [releaseTarget, setReleaseTarget] = useState(null);
  const [releaseChecks, setReleaseChecks] = useState({});
  const [releaseSaving, setReleaseSaving] = useState(false);
  const [releaseError, setReleaseError] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [releasedOnly, setReleasedOnly] = useState(false);
  const [selected, setSelected] = useState(null);
  const [source, setSource] = useState("");
  const [opening, setOpening] = useState(false);
  const [openError, setOpenError] = useState("");
  const [sessionKey, setSessionKey] = useState(0);
  const [progressStatus, setProgressStatus] = useState("");
  const [coinQuestSaving, setCoinQuestSaving] = useState(false);
  const [coinQuestStatus, setCoinQuestStatus] = useState("");
  const progressRef = useRef(null);
  const progressTimerRef = useRef(null);
  const progressSaveRef = useRef(null);
  const localProgressPendingRef = useRef(false);

  useEffect(() => {
    if (!selected) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previousOverflow; };
  }, [selected]);

  useEffect(() => {
    let alive = true;
    if (!user) {
      setGames([]);
      setProjectAssets([]);
      setLoading(false);
      setError("");
      return () => { alive = false; };
    }
    if (!projects.length) {
      setGames([]);
      setProjectAssets([]);
      setLoading(false);
      return () => { alive = false; };
    }
    setLoading(true);
    setError("");
    Promise.all(projects.map(async project => {
      try {
        const assets = await listProjectAssets({ projectId: project.id, studioId: "games" });
        writeCachedProjectGames(project.id, user?.id, assets, project.title || "Untitled game project");
        return assets.map(asset => ({
          ...asset,
          projectTitle: project.title || "Untitled game project",
          projectId: project.id
        }));
      } catch (err) {
        const cached = readCachedProjectGames(project.id, user?.id);
        if (cached.length) return cached;
        return [{ loadError: err?.message || "Could not load this project's games.", projectId: project.id, projectTitle: project.title || "Untitled game project" }];
      }
    })).then(groups => {
      if (!alive) return;
      const rows = groups.flat().filter(item => !item.loadError)
        .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));
      setProjectAssets(rows);
      const playableRows = rows.filter(isPlayableGameAsset);
      const failures = groups.flat().filter(item => item.loadError);
      setGames(playableRows);
      if (failures.length && !playableRows.length) setError(failures[0].loadError);
      else if (failures.length) setError("Some projects could not be checked. Showing the games NYX could load.");
    }).catch(err => {
      if (alive) setError(err?.message || "NYX could not load your game library.");
    }).finally(() => {
      if (alive) setLoading(false);
    });
    return () => { alive = false; };
  }, [user, projects]);

  const releaseProjectAssets = releaseTarget ? projectAssets.filter(asset => asset.projectId === releaseTarget.projectId) : [];
  const releaseAssessment = releaseTarget ? assessGameRelease({ gameAsset: releaseTarget, projectAssets: releaseProjectAssets, checks: releaseChecks }) : null;

  const installCoinQuestBuild = async game => {
    if (coinQuestSaving || !game?.projectId) return;
    setCoinQuestSaving(true);
    setCoinQuestStatus("");
    let saved = null;
    try {
      const response = await fetch("/games/coin-quest.html", { cache: "no-store" });
      if (!response.ok) throw new Error("The Coin Quest build is not deployed yet (HTTP " + response.status + ").");
      const html = await response.text();
      if (!html.trim().toLowerCase().startsWith("<!doctype html") ||
          !html.includes("coin-quest") || !html.includes("requestAnimationFrame") ||
          !html.includes("pointerdown") || !html.includes("Coins 0 / 8")) {
        throw new Error("The deployed Coin Quest file failed its content checks. Nothing was saved.");
      }
      const file = new File([html], "Coin-Quest.html", { type: "text/html;charset=utf-8" });
      saved = await saveProjectAsset({
        projectId: game.projectId,
        studioId: "games",
        file,
        assetType: "document",
        metadata: {
          deliverableType: "playable-html5-game",
          engine: "HTML5 Canvas",
          genres: ["2D platformer", "collectathon"],
          targetPlatforms: ["desktop browser", "Android browser"],
          prototypeOnly: false,
          outputStatus: "needs_review",
          gameplayVerificationStatus: "pending-manual-desktop-and-android-playtest",
          buildVersion: "coin-quest-2026-12-21",
          controls: ["keyboard", "mobile touch"],
          requiredFeatures: ["left-right movement", "jump", "platforms", "spikes", "8 collectible coins", "locked finish flag", "restart"],
          sourceFile: "public/games/coin-quest.html"
        }
      });
      try {
        await updateProjectAssetMetadata({
          assetId: game.id,
          metadata: { supersededBy: saved.id, supersededAt: new Date().toISOString() }
        });
      } catch (retireError) {
        await deleteProjectAsset(saved).catch(() => {});
        saved = null;
        throw new Error("The new build could not safely replace the older library entry: " + (retireError?.message || "retirement failed") + ". The previous game was kept.");
      }
      const savedGame = { ...saved, projectId: game.projectId, projectTitle: game.projectTitle, signedUrl: null };
      setGames(previous => [savedGame, ...previous.filter(item => item.id !== game.id)]);
      setProjectAssets(previous => [savedGame, ...previous.filter(item => item.id !== game.id)]);
      setCoinQuestStatus("New Coin Quest build saved. Gameplay still needs desktop and Android testing; it is not released.");
    } catch (err) {
      setCoinQuestStatus(err?.message || "NYX could not install the Coin Quest build.");
    } finally {
      setCoinQuestSaving(false);
    }
  };

  const beginReleaseChecklist = game => {
    setReleaseTarget(game);
    setReleaseChecks({});
    setReleaseError("");
  };

  const completeRelease = async () => {
    if (!releaseTarget || !releaseAssessment?.ready || releaseSaving) return;
    setReleaseSaving(true);
    setReleaseError("");
    try {
      const metadata = createGameReleaseMetadata(releaseChecks);
      const saved = await updateProjectAssetMetadata({ assetId: releaseTarget.id, metadata });
      setGames(previous => previous.map(game => game.id === saved.id ? { ...game, ...saved, signedUrl: game.signedUrl } : game));
      setProjectAssets(previous => previous.map(asset => asset.id === saved.id ? { ...asset, ...saved, signedUrl: asset.signedUrl } : asset));
      setReleaseTarget(null);
    } catch (err) {
      setReleaseError(err?.message || "NYX could not save the release status.");
    } finally {
      setReleaseSaving(false);
    }
  };

  const visibleGames = useMemo(() => games.filter(game => {
    if (releasedOnly && !isCompletedGameRelease(game)) return false;
    const text = [game.file_name, game.projectTitle, ...(game.metadata?.genres || [])].join(" ").toLowerCase();
    return text.includes(query.toLowerCase());
  }), [games, query, releasedOnly]);

  const openGame = async game => {
    setOpening(true);
    setOpenError("");
    const cloudProgress = normalizeGameProgress(game.metadata?.gameProgress);
    if (cloudProgress) cloudProgress.savedAt = game.metadata?.gameProgress?.savedAt || null;
    const localProgress = readLocalGameProgress(game.id, user?.id);
    const localIsNewer = Boolean(localProgress && (localProgress.pendingSync || !cloudProgress || !cloudProgress.savedAt || Date.parse(localProgress.savedAt || "") > Date.parse(cloudProgress.savedAt || "")));
    const progressToRestore = localIsNewer ? localProgress : cloudProgress;
    progressRef.current = progressToRestore;
    localProgressPendingRef.current = Boolean(localIsNewer);
    setProgressStatus(progressToRestore ? (localProgressPendingRef.current ? "Local progress found · syncing and restoring…" : "Saved progress found · restoring…") : "New game session");
    setSource("");
    try {
      const cachedHtml = await readCachedGameHtml(game.id, user?.id).catch(() => null);
      if (navigator.onLine === false && cachedHtml) {
        const offlineGame = progressToRestore ? { ...game, metadata: { ...(game.metadata || {}), gameProgress: progressToRestore } } : game;
        setSelected(offlineGame);
        setSource(cachedHtml);
        setSessionKey(value => value + 1);
        setProgressStatus("Offline cached copy · local co-op and device saves are available.");
        return;
      }
      const refreshedGame = await refreshProjectAssetUrl(game);
      const launchGame = progressToRestore ? { ...refreshedGame, metadata: { ...(refreshedGame.metadata || {}), gameProgress: progressToRestore } } : refreshedGame;
      setSelected(launchGame);
      setGames(previous => previous.map(item => item.id === game.id ? { ...item, ...launchGame } : item));
      setProjectAssets(previous => previous.map(item => item.id === game.id ? { ...item, ...launchGame } : item));
      const response = await fetch(launchGame.signedUrl);
      if (!response.ok) throw new Error("NYX could not retrieve this saved game. Refresh the library and try again.");
      const html = await response.text();
      const trimmed = html.trim().toLowerCase();
      if (!trimmed.startsWith("<!doctype html") && !trimmed.startsWith("<html")) {
        throw new Error("This saved file is not a standalone HTML game, so it cannot be launched here.");
      }
      setSource(html);
      setSessionKey(value => value + 1);
      void cacheGameHtml(game.id, user?.id, html).catch(() => {});
    } catch (err) {
      const cachedHtml = await readCachedGameHtml(game.id, user?.id).catch(() => null);
      if (cachedHtml) {
        const offlineGame = progressToRestore ? { ...game, metadata: { ...(game.metadata || {}), gameProgress: progressToRestore } } : game;
        setSelected(offlineGame);
        setSource(cachedHtml);
        setSessionKey(value => value + 1);
        setProgressStatus("Network unavailable · playing the cached offline copy.");
      } else {
        setOpenError(err?.message || "The game could not be opened.");
      }
    } finally {
      setOpening(false);
    }
  };

  const persistGameProgress = async (game = selected) => {
    const snapshot = progressRef.current;
    if (!game?.id || !snapshot) return;
    if (progressSaveRef.current) return progressSaveRef.current;
    const record = createGameProgressRecord(snapshot);
    const localRecord = { ...record, pendingSync: true };
    try { window.localStorage.setItem(localProgressKey(game.id, user?.id), JSON.stringify(localRecord)); } catch { /* Cloud save can still succeed if local storage is unavailable. */ }
    const snapshotKey = JSON.stringify(snapshot);
    const pending = updateProjectAssetMetadata({ assetId: game.id, metadata: { gameProgress: record } })
      .then(saved => {
        const syncedRecord = { ...record, pendingSync: false };
        try { window.localStorage.setItem(localProgressKey(game.id, user?.id), JSON.stringify(syncedRecord)); } catch { /* Project Files remains the durable copy. */ }
        const patch = { ...game, ...saved, signedUrl: game.signedUrl, metadata: { ...(game.metadata || {}), ...(saved.metadata || {}), gameProgress: syncedRecord } };
        setGames(previous => previous.map(item => item.id === game.id ? { ...item, ...patch } : item));
        setProjectAssets(previous => previous.map(item => item.id === game.id ? { ...item, ...patch } : item));
        setSelected(previous => previous?.id === game.id ? { ...previous, ...patch } : previous);
        setProgressStatus("Progress saved to NYX Project Files and this device.");
      })
      .catch(err => setProgressStatus("Progress saved on this device; cloud sync pending: " + (err?.message || "storage unavailable")))
      .finally(() => { progressSaveRef.current = null; if (progressRef.current && JSON.stringify(progressRef.current) !== snapshotKey && selected?.id === game.id) { clearTimeout(progressTimerRef.current); progressTimerRef.current = window.setTimeout(() => { void persistGameProgress(game); }, 500); } });
    progressSaveRef.current = pending;
    return pending;
  };

  useEffect(() => {
    if (!selected) return undefined;
    if (localProgressPendingRef.current) {
      localProgressPendingRef.current = false;
      progressTimerRef.current = window.setTimeout(() => { void persistGameProgress(selected); }, 1000);
    }
    const receiveProgress = event => {
      if (event.source !== document.getElementById("nyx-play-frame")?.contentWindow || event.data?.type !== "NYX_GAME_PROGRESS") return;
      const normalized = normalizeGameProgress(event.data.payload);
      if (!normalized) return;
      progressRef.current = normalized;
      try { window.localStorage.setItem(localProgressKey(selected.id, user?.id), JSON.stringify({ ...createGameProgressRecord(normalized), pendingSync: true })); } catch { /* Project Files sync remains available. */ }
      setProgressStatus("Progress backed up on this device · syncing to Project Files…");
      clearTimeout(progressTimerRef.current);
      progressTimerRef.current = window.setTimeout(() => { void persistGameProgress(selected); }, 4000);
    };
    const syncWhenOnline = () => { if (progressRef.current) void persistGameProgress(selected); };
    const flushWhenHidden = () => { if (document.visibilityState === "hidden") { clearTimeout(progressTimerRef.current); void persistGameProgress(selected); } };
    const flushOnPageHide = () => { clearTimeout(progressTimerRef.current); void persistGameProgress(selected); };
    window.addEventListener("message", receiveProgress);
    window.addEventListener("online", syncWhenOnline);
    document.addEventListener("visibilitychange", flushWhenHidden);
    window.addEventListener("pagehide", flushOnPageHide);
    return () => {
      window.removeEventListener("message", receiveProgress);
      window.removeEventListener("online", syncWhenOnline);
      document.removeEventListener("visibilitychange", flushWhenHidden);
      window.removeEventListener("pagehide", flushOnPageHide);
      clearTimeout(progressTimerRef.current);
    };
  }, [selected]);

  const restoreGameProgress = () => {
    const progress = normalizeGameProgress(selected?.metadata?.gameProgress);
    if (progress) document.getElementById("nyx-play-frame")?.contentWindow?.postMessage({ type: "NYX_GAME_RESTORE_PROGRESS", payload: progress }, "*");
  };

  const closeGame = () => {
    clearTimeout(progressTimerRef.current);
    void persistGameProgress(selected);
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
        .nyx-play-stage{position:fixed;inset:0;z-index:1000;width:100vw;height:100vh;height:100dvh;overflow:hidden;background:#000;color:#fff;isolation:isolate}
        .nyx-play-stage header{position:absolute;z-index:4;top:0;left:0;right:0;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:calc(env(safe-area-inset-top,0px) + 9px) max(12px,env(safe-area-inset-right,0px)) 10px max(12px,env(safe-area-inset-left,0px));background:linear-gradient(180deg,rgba(8,5,15,.82),rgba(8,5,15,.28),transparent);border:0;pointer-events:none}
        .nyx-play-stage header strong{max-width:45vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-shadow:0 1px 5px #000}
        .nyx-play-actions{display:flex;gap:7px;flex-shrink:0;pointer-events:auto}
        .nyx-play-actions button{padding:8px 10px;background:rgba(27,17,42,.78);border-color:#8065a5;backdrop-filter:blur(10px)}
        .nyx-play-actions .nyx-play-back{background:rgba(42,28,62,.92);border-color:#a78bfa;min-width:76px}
        .nyx-play-frame{position:absolute;inset:0;display:block;width:100%;height:100%;height:100dvh;border:0;background:#000}
        .nyx-play-stage .nyx-play-empty,.nyx-play-stage .nyx-play-error{position:absolute;z-index:5;left:50%;top:50%;transform:translate(-50%,-50%);width:min(440px,calc(100% - 32px));margin:0;padding:18px;border:1px solid #59466d;border-radius:14px;color:#f5efff;background:rgba(18,12,29,.94);text-align:center;box-shadow:0 15px 50px #0009}
        .nyx-play-stage .nyx-play-error[role="status"]{top:auto;bottom:calc(env(safe-area-inset-bottom,0px) + 14px);transform:translateX(-50%);font-size:12px;pointer-events:none}
        .nyx-release-overlay{position:fixed;inset:0;z-index:1100;background:rgba(5,3,9,.88);display:grid;place-items:center;padding:16px}
        .nyx-release-panel{width:min(560px,100%);max-height:88vh;overflow:auto;background:#171020;border:1px solid #59436f;border-radius:16px;padding:18px;color:#f5efff}
        .nyx-release-panel h2{margin:0 0 8px}.nyx-release-panel p{color:#c9bdd8;line-height:1.5}
        .nyx-release-check{display:flex;gap:10px;align-items:flex-start;padding:10px 0;border-bottom:1px solid #30243d;font-size:13px}
        .nyx-release-check input{margin-top:2px;accent-color:#a78bfa}
        .nyx-release-reasons{margin:12px 0;padding:10px;background:#241622;border-radius:10px;color:#f4c2d2;font-size:12px}
        .nyx-release-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}
        .nyx-release-actions button:disabled{opacity:.45;cursor:not-allowed}
        @media(max-width:520px){.nyx-play-stage header strong{max-width:28vw;font-size:12px}.nyx-play-actions{gap:5px}.nyx-play-actions button{padding:7px}.nyx-play-actions button span{display:none}}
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
                  {game.metadata?.gameProgress?.savedAt && <small>Progress saved: {new Date(game.metadata.gameProgress.savedAt).toLocaleString()}</small>}
                  <button type="button" onClick={() => openGame(game)}><Play size={15} fill="currentColor"/> {game.metadata?.gameProgress ? "Continue" : "Play"}</button>
                  {String(game.file_name || "").toLowerCase() === "coin-quest.html" && game.metadata?.buildVersion !== "coin-quest-2026-12-21" && <button type="button" disabled={coinQuestSaving} onClick={() => installCoinQuestBuild(game)}>{coinQuestSaving ? "Installing Coin Quest…" : "Install complete Coin Quest build"}</button>}
                  {String(game.file_name || "").toLowerCase() === "coin-quest.html" && coinQuestStatus && <small role="status">{coinQuestStatus}</small>}
                  {!isCompletedGameRelease(game) && <button type="button" onClick={() => beginReleaseChecklist(game)}>Release checklist</button>}
                </article>;
              })}
            </div> : <div className="nyx-play-empty">
              <Gamepad2 size={34}/>
              <h3>{releasedOnly ? "No completed releases yet" : "Your game library is waiting"}</h3>
              <p>{releasedOnly ? "Only games explicitly marked complete and released appear in this view. Prototypes are not labelled as finished games." : "Create or save a playable game in Game Creation. It will appear here automatically."}</p>
              {(onOpenGameCreation || onNavigate) && <button type="button" onClick={() => {
                if (onOpenGameCreation) onOpenGameCreation();
                else onNavigate("games");
              }}>Open Game Creation</button>}
            </div>}
        </>
      )}

      {releaseTarget && <div className="nyx-release-overlay" role="dialog" aria-modal="true" aria-label="Game release checklist">
        <div className="nyx-release-panel">
          <h2>Complete game release checks</h2>
          <p>Only mark a game complete after you have personally verified the finished build. This updates its NYX library status; it does not publish the game to an external store.</p>
          {GAME_RELEASE_CHECKS.filter(item => item.id !== "rights-review-cleared" || releaseTarget.metadata?.rightsReviewRequired === true).map(item => <label className="nyx-release-check" key={item.id}>
            <input type="checkbox" checked={releaseChecks[item.id] === true} onChange={event => setReleaseChecks(previous => ({ ...previous, [item.id]: event.target.checked }))}/>
            <span>{item.label}</span>
          </label>)}
          {releaseAssessment?.reasons?.length > 0 && <div className="nyx-release-reasons">{releaseAssessment.reasons.map((reason,index) => <div key={index}>• {reason}</div>)}</div>}
          {releaseError && <div className="nyx-play-error" role="alert">{releaseError}</div>}
          <div className="nyx-release-actions">
            <button type="button" disabled={!releaseAssessment?.ready || releaseSaving} onClick={completeRelease}>{releaseSaving ? "Saving…" : "Mark game complete"}</button>
            <button type="button" onClick={() => setReleaseTarget(null)} disabled={releaseSaving}>Cancel</button>
          </div>
        </div>
      </div>}

      {selected && <div id="nyx-game-player" className="nyx-play-stage" role="dialog" aria-modal="true" aria-label={"Playing " + selected.file_name}>
        <header>
          <strong>{String(selected.file_name || "NYX game").replace(/\.html?$/i, "")}</strong>
          <div className="nyx-play-actions">
            <button type="button" onClick={() => setSessionKey(value => value + 1)} title="Restart game"><RotateCcw size={17}/><span>Restart</span></button>
            <button type="button" onClick={() => { const player = document.getElementById("nyx-game-player"); if (player?.requestFullscreen) Promise.resolve(player.requestFullscreen()).catch(() => {}); }} title="Enter immersive full screen"><Maximize2 size={17}/><span>Full screen</span></button>
            <button type="button" className="nyx-play-back" onClick={closeGame} title="Back to game library" aria-label="Exit game and return to game library"><ArrowLeft size={19}/><span>Games</span></button>
          </div>
        </header>
        {progressStatus && <div className="nyx-play-error" role="status">{progressStatus}</div>}
        {opening && <div className="nyx-play-empty">Loading game…</div>}
        {openError && <div className="nyx-play-error" role="alert">{openError}</div>}
        {source && <iframe id="nyx-play-frame" key={sessionKey} className="nyx-play-frame" title={"NYX game: " + selected.file_name} srcDoc={source} onLoad={restoreGameProgress} sandbox="allow-scripts allow-pointer-lock allow-forms allow-modals" allow="fullscreen; gamepad" />}
      </div>}
    </section>
  );
}
