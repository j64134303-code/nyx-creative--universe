import React, { useEffect, useMemo, useRef, useState } from "react";

const STATUSES = ["PROPOSED", "NEEDS CREATOR APPROVAL", "READY", "IN PROGRESS", "COMPLETED", "BLOCKED"];
const makeId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const newShot = (n) => ({ id: makeId(), title: "Shot " + String(n).padStart(2, "0"), framing: "Wide", camera: "", movement: "Static", lens: "", duration: "", lighting: "", action: "", dialogue: "", sound: "", reference: "", status: "PROPOSED", notes: "" });

export default function FilmSceneShotManager({ projectId, projectAssets = [], onSavePlan, onSendToChat }) {
  const storageKey = "nyx-film-scenes-" + (projectId || "unassigned");
  const [scenes, setScenes] = useState([]);
  const [activeSceneId, setActiveSceneId] = useState("");
  const [activeShotId, setActiveShotId] = useState("");
  const [loadedKey, setLoadedKey] = useState("");
  const [saveStatus, setSaveStatus] = useState("");
  const hasLocalScenesRef = useRef(false);
  const cloudRestoreStartedRef = useRef(false);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "[]");
      const list = Array.isArray(saved) ? saved : [];
      hasLocalScenesRef.current = list.length > 0;
      setScenes(list);
      setActiveSceneId(list[0]?.id || "");
    } catch { setScenes([]); setActiveSceneId(""); }
    finally { setLoadedKey(storageKey); }
  }, [storageKey]);
  useEffect(() => {
    if (loadedKey !== storageKey) return;
    try { if (scenes.length) hasLocalScenesRef.current = true; localStorage.setItem(storageKey, JSON.stringify(scenes)); } catch {}
  }, [scenes, storageKey, loadedKey]);

  useEffect(() => {
    if (!projectId || loadedKey !== storageKey || hasLocalScenesRef.current || cloudRestoreStartedRef.current) return;
    const snapshot = projectAssets.filter(asset => asset.file_name === "nyx-film-scene-shot-plan.json" && asset.signedUrl).sort((a,b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))[0];
    if (!snapshot) return;
    cloudRestoreStartedRef.current = true;
    let cancelled = false;
    fetch(snapshot.signedUrl).then(response => { if (!response.ok) throw new Error("Could not restore the saved scene plan."); return response.json(); }).then(saved => {
      if (cancelled || hasLocalScenesRef.current || !Array.isArray(saved.scenes)) return;
      hasLocalScenesRef.current = true;
      setScenes(saved.scenes); setActiveSceneId(saved.scenes[0]?.id || "");
      setSaveStatus("Restored the scene and shot plan from NYX Project Files.");
    }).catch(() => { cloudRestoreStartedRef.current = false; });
    return () => { cancelled = true; if (!hasLocalScenesRef.current) cloudRestoreStartedRef.current = false; };
  }, [projectId, loadedKey, storageKey, projectAssets]);

  const scene = useMemo(() => scenes.find(item => item.id === activeSceneId) || null, [scenes, activeSceneId]);
  const shot = useMemo(() => scene?.shots?.find(item => item.id === activeShotId) || null, [scene, activeShotId]);
  const updateScene = patch => setScenes(items => items.map(item => item.id === activeSceneId ? { ...item, ...patch } : item));
  const updateShot = patch => setScenes(items => items.map(item => item.id !== activeSceneId ? item : { ...item, shots: item.shots.map(s => s.id === activeShotId ? { ...s, ...patch } : s) }));
  const field = (label, key, value, update, placeholder) => <label className="nyx-film-field"><span>{label}</span><input value={value || ""} placeholder={placeholder || ""} onChange={e => update({ [key]: e.target.value })} /></label>;
  const area = (label, key, value, update, placeholder) => <label className="nyx-film-field nyx-film-field-wide"><span>{label}</span><textarea rows="3" value={value || ""} placeholder={placeholder || ""} onChange={e => update({ [key]: e.target.value })} /></label>;

  function addScene() {
    const item = { id: makeId(), title: "Scene " + (scenes.length + 1), location: "", time: "", purpose: "", action: "", continuity: "", shots: [] };
    setScenes(items => [...items, item]); setActiveSceneId(item.id); setActiveShotId("");
  }
  function addShot() {
    if (!scene) return;
    const item = newShot(scene.shots.length + 1);
    updateScene({ shots: [...scene.shots, item] }); setActiveShotId(item.id);
  }
  async function savePlanToProject() {
    if (!projectId || !onSavePlan) { setSaveStatus("Select a project to save this plan."); return; }
    try {
      const file = new File([JSON.stringify({ version: 1, projectId, savedAt: new Date().toISOString(), scenes }, null, 2)], "nyx-film-scene-shot-plan.json", { type: "application/json" });
      await onSavePlan(file, { createdBy: "nyx-film-scene-shot-manager", projectVersion: 1 });
      hasLocalScenesRef.current = true;
      setSaveStatus("Scene and shot plan saved to NYX Project Files.");
    } catch (error) { setSaveStatus(error.message || "Could not save the scene plan."); }
  }

  function exportPlan() {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ projectId: projectId || null, exportedAt: new Date().toISOString(), scenes }, null, 2)], { type: "application/json" }));
    const link = document.createElement("a"); link.href = url; link.download = "nyx-film-scene-shot-plan.json"; link.click(); URL.revokeObjectURL(url);
  }

  return <section className="nyx-scene-shot-manager">
    <div className="nyx-scene-shot-heading"><div><strong>Scene & Shot Manager</strong><small>Build and track every scene and shot. Drafts save on this device.</small></div><span><button type="button" onClick={exportPlan} disabled={!scenes.length}>Export plan</button><button type="button" onClick={savePlanToProject} disabled={!scenes.length || !projectId || !onSavePlan}>Save to NYX</button></span></div>
    {saveStatus && <p className="nyx-film-production-note">{saveStatus}</p>}
    {!projectId && <p className="nyx-film-production-note">No project selected. This draft is saved locally under an unassigned workspace. Select a project to keep plans separate.</p>}
    <div className="nyx-scene-shot-columns">
      <aside className="nyx-scene-list"><div className="nyx-scene-list-top"><strong>Scenes ({scenes.length})</strong><button type="button" onClick={addScene}>＋ Scene</button></div>
        {scenes.map((item, i) => <button type="button" key={item.id} className={item.id === activeSceneId ? "active" : ""} onClick={() => { setActiveSceneId(item.id); setActiveShotId(""); }}><b>{String(i + 1).padStart(2, "0")}</b> {item.title || "Untitled scene"}<small>{item.shots.length} shots</small></button>)}
        {!scenes.length && <p className="nyx-thread-meta">Add your first scene to begin.</p>}
      </aside>
      <div className="nyx-scene-editor">{!scene ? <p className="nyx-thread-meta">Choose or create a scene.</p> : <>
        <div className="nyx-scene-list-top"><strong>Scene details</strong><button type="button" onClick={() => { const rest = scenes.filter(x => x.id !== scene.id); setScenes(rest); setActiveSceneId(rest[0]?.id || ""); setActiveShotId(""); }}>Delete scene</button></div>
        <div className="nyx-film-field-grid">
          {field("Scene title", "title", scene.title, updateScene, "Scene 01")}
          {field("Location", "location", scene.location, updateScene, "Where it takes place")}
          {field("Time / chronology", "time", scene.time, updateScene, "Time of day / story date")}
          {area("Scene purpose", "purpose", scene.purpose, updateScene, "What must this scene achieve?")}
          {area("Action / beats", "action", scene.action, updateScene, "Describe the action in order")}
          {area("Continuity notes", "continuity", scene.continuity, updateScene, "Characters, costumes, props, geography and facts to preserve")}
        </div>
        <div className="nyx-scene-list-top"><strong>Shots ({scene.shots.length})</strong><button type="button" onClick={addShot}>＋ Shot</button></div>
        <div className="nyx-shot-tabs">{scene.shots.map((item, i) => <button type="button" key={item.id} className={item.id === activeShotId ? "active" : ""} onClick={() => setActiveShotId(item.id)}>{item.title || ("Shot " + (i + 1))}<small>{item.status}</small></button>)}</div>
        {shot && <>
          <div className="nyx-scene-list-top"><strong>{shot.title}</strong><button type="button" onClick={() => { updateScene({ shots: scene.shots.filter(x => x.id !== shot.id) }); setActiveShotId(""); }}>Delete shot</button></div>
          <div className="nyx-film-field-grid">
            {field("Shot ID / title", "title", shot.title, updateShot, "S01-SH01")}
            {field("Framing", "framing", shot.framing, updateShot, "Wide / medium / close-up")}
            {field("Camera / angle", "camera", shot.camera, updateShot, "Eye-level, low angle, POV")}
            {field("Camera movement", "movement", shot.movement, updateShot, "Static, pan, dolly, tracking")}
            {field("Lens", "lens", shot.lens, updateShot, "e.g. 35mm")}
            {field("Duration", "duration", shot.duration, updateShot, "e.g. 6 seconds")}
            {field("Lighting", "lighting", shot.lighting, updateShot, "Direction, source, mood")}
            {field("Reference / asset link", "reference", shot.reference, updateShot, "URL or asset name")}
            {area("On-screen action / performance", "action", shot.action, updateShot, "What the camera captures")}
            {area("Dialogue", "dialogue", shot.dialogue, updateShot, "Exact dialogue or none")}
            {area("Sound / music cue", "sound", shot.sound, updateShot, "Ambience, Foley, effects, score")}
            {area("Continuity / production notes", "notes", shot.notes, updateShot, "Props, screen direction, match action and visual consistency")}
            <label className="nyx-film-field"><span>Shot status</span><select value={shot.status} onChange={e => updateShot({ status: e.target.value })}>{STATUSES.map(status => <option key={status}>{status}</option>)}</select></label>
          </div>
        </>}
        {!scene.shots.length && <p className="nyx-thread-meta">Add shots to this scene to define camera, performance, sound and continuity.</p>}
      </>}</div>
    </div>
    {scene && <button type="button" className="nyx-history-new" onClick={() => onSendToChat?.("Review this draft scene and shot plan. Identify missing coverage and continuity risks. Do not change approved decisions without asking:\n" + JSON.stringify(scene, null, 2))}>Review this scene with NYX →</button>}
  </section>;
}
