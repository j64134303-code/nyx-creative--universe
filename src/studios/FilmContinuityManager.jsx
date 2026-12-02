import React, { useEffect, useMemo, useState } from "react";

const EMPTY = {
  masterVision: "",
  screenplay: "",
  characterBible: "",
  wardrobeProps: "",
  locationsChronology: "",
  backgroundCast: "",
  visualStyle: "",
  shotRules: "",
  approvedReferences: ""
};

const FILE_NAME = "nyx-film-continuity-bible.json";

export default function FilmContinuityManager({ projectId, projectAssets = [], onSave, onSendToChat }) {
  const [bible, setBible] = useState(EMPTY);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const storageKey = "nyx-film-continuity-" + (projectId || "unassigned");

  useEffect(() => {
    let active = true;
    setBible(EMPTY);
    setStatus("");
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
      if (saved && typeof saved === "object") setBible({ ...EMPTY, ...saved });
    } catch {}
    const asset = projectAssets
      .filter(item => item.file_name === FILE_NAME && item.signedUrl)
      .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))[0];
    if (asset) {
      fetch(asset.signedUrl)
        .then(response => { if (!response.ok) throw new Error("Could not restore the project continuity bible."); return response.json(); })
        .then(saved => {
          if (!active || !saved || typeof saved !== "object" || !saved.bible) return;
          const restored = { ...EMPTY, ...saved.bible };
          setBible(restored);
          try { localStorage.setItem(storageKey, JSON.stringify(restored)); } catch {}
          setStatus("Restored the approved continuity bible from Project Files.");
        })
        .catch(() => {});
    }
    return () => { active = false; };
  }, [storageKey, projectAssets]);

  const completedSections = useMemo(() => Object.values(bible).filter(value => String(value || "").trim()).length, [bible]);

  function update(key, value) {
    setBible(current => {
      const next = { ...current, [key]: value };
      try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch {}
      return next;
    });
    setStatus("Draft updated on this device. Save to NYX to sync it with the project.");
  }

  async function save() {
    if (!projectId || !onSave) {
      setStatus("Select a saved NYX project before syncing the continuity bible.");
      return;
    }
    setBusy(true);
    setStatus("");
    try {
      const payload = {
        version: 1,
        projectId,
        savedAt: new Date().toISOString(),
        approvalState: "creator-authored-reference-needs-explicit-approval",
        bible
      };
      const file = new File([JSON.stringify(payload, null, 2)], FILE_NAME, { type: "application/json" });
      await onSave(file, { createdBy: "nyx-film-continuity-manager", version: 1 });
      setStatus("Continuity bible saved to NYX Project Files. Treat its contents as the source of truth; proposed changes still need your approval.");
    } catch (error) {
      setStatus(error?.message || "Could not save the continuity bible.");
    } finally {
      setBusy(false);
    }
  }

  const fields = [
    ["masterVision", "Master creative vision", "Genre, tone, theme, audience, format, director intent and non-negotiable creative decisions."],
    ["screenplay", "Approved screenplay / story outline", "Paste the approved screenplay or current scene outline. Mark drafts clearly."],
    ["characterBible", "Character bible & identity locks", "Give every character a stable ID. Record face/body/silhouette, age presentation, hair, skin/fur/material traits, voice, personality, relationships and reference-image filenames. Include recurring extras where needed."],
    ["wardrobeProps", "Costume, props & state continuity", "Per character and scene: costume layers, colours, materials, wear/dirt/damage, weapons, accessories, carried objects and injuries. State when changes are allowed."],
    ["locationsChronology", "Locations, geography & chronology", "Set layout, entrances/exits, time/date, weather, lighting direction, travel order, screen direction and where each character/prop is positioned."],
    ["backgroundCast", "Background cast & crowd rules", "Who may appear in each scene, approved crowd size/type, extras and exclusions. No random leads, duplicate people or unrelated background activity."],
    ["visualStyle", "Visual style guide", "Aspect ratio, lens language, camera movement, framing, colour palette, lighting, texture, production design, VFX style and references."],
    ["shotRules", "Scene / shot plan & continuity rules", "Scene IDs, shot IDs, purpose, action, coverage, duration, transitions, sound cues, match cuts and what must connect to the previous/next shot."],
    ["approvedReferences", "Approved visual / audio references", "List exact Project Files filenames or URLs and say what each reference controls. Distinguish approved references from inspiration only."]
  ];

  return <details className="nyx-film-continuity" style={{ margin: "12px 0", border: "1px solid rgba(170,130,210,.28)", borderRadius: 14, background: "rgba(22,13,32,.72)", color: "#eee6f7" }}>
    <summary style={{ cursor: "pointer", padding: "14px 16px", fontWeight: 700, listStylePosition: "inside" }}>
      🎬 Director continuity bible · {completedSections}/9 sections
      <span style={{ display: "block", margin: "5px 0 0 22px", fontSize: 11, fontWeight: 400, color: "#bda9cc" }}>Lock the vision, characters, costumes, locations, extras and shot rules before production.</span>
    </summary>
    <div style={{ padding: "0 14px 14px" }}>
      {!projectId && <p style={{ color: "#e6bd82", fontSize: 12 }}>Choose or create a saved project to sync this bible. Drafts remain on this device.</p>}
      {fields.map(([key, label, hint]) => <label key={key} style={{ display: "block", marginTop: 12 }}>
        <span style={{ display: "block", fontSize: 12, fontWeight: 650, marginBottom: 5 }}>{label}</span>
        <textarea value={bible[key]} onChange={event => update(key, event.target.value)} rows={key === "masterVision" ? 3 : 4} placeholder={hint} style={{ boxSizing: "border-box", width: "100%", resize: "vertical", borderRadius: 9, padding: 10, color: "#f2eafa", background: "#100a18", border: "1px solid #49365b", font: "inherit", fontSize: 12, lineHeight: 1.5 }} />
      </label>)}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
        <button type="button" onClick={save} disabled={busy || !projectId || completedSections === 0} style={{ border: 0, borderRadius: 9, padding: "9px 13px", background: "#7650a2", color: "white", fontWeight: 700, opacity: busy || !projectId || completedSections === 0 ? .5 : 1 }}>{busy ? "Saving…" : "Save continuity bible to NYX"}</button>
        <button type="button" onClick={() => onSendToChat?.("Use the saved Director Continuity Bible as the governing source of truth for this project. Audit the screenplay, scenes and shots against it. Identify missing or conflicting information; do not invent or alter approved canon. Do not start a paid generation. " + JSON.stringify(bible))} disabled={completedSections === 0} style={{ border: "1px solid #604879", borderRadius: 9, padding: "9px 13px", background: "transparent", color: "#e8d9f5" }}>Ask NYX to audit this bible</button>
      </div>
      {status && <p role="status" style={{ fontSize: 12, color: "#cdb9df", marginBottom: 0 }}>{status}</p>}
      <p style={{ fontSize: 11, color: "#a995ba", marginBottom: 0 }}>Creator-authored content is stored as a project reference. NYX must not treat an unapproved draft as canon. Visual identity checks require reference-aware media inspection; text instructions alone cannot guarantee identical generated faces.</p>
    </div>
  </details>;
}
