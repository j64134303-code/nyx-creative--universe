import React, { useEffect, useMemo, useState } from "react";

const EMPTY = {
  masterVision: "",
  screenplay: "",
  characterBible: "",
  castAndPerformance: "",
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
  const [approvalState, setApprovalState] = useState("draft");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const storageKey = "nyx-film-continuity-" + (projectId || "unassigned");

  useEffect(() => {
    let active = true;
    setBible(EMPTY);
    setApprovalState("draft");
    setStatus("");
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
      if (saved && typeof saved === "object") setBible({ ...EMPTY, ...saved });
      setApprovalState(localStorage.getItem(storageKey + "-approval") === "creator-approved" ? "creator-approved" : "draft");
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
          const restoredApproval = saved.approvalState === "creator-approved" ? "creator-approved" : "draft";
          setBible(restored);
          setApprovalState(restoredApproval);
          try {
            localStorage.setItem(storageKey, JSON.stringify(restored));
            localStorage.setItem(storageKey + "-approval", restoredApproval);
          } catch {}
          setStatus(restoredApproval === "creator-approved"
            ? "Restored the creator-approved continuity bible from Project Files."
            : "Restored an unapproved continuity draft from Project Files.");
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
    setApprovalState("draft");
    try { localStorage.setItem(storageKey + "-approval", "draft"); } catch {}
    setStatus("Draft changed. Re-approve and save it before NYX treats it as project canon.");
  }

  function setApproval(nextState) {
    setApprovalState(nextState);
    try { localStorage.setItem(storageKey + "-approval", nextState); } catch {}
    setStatus(nextState === "creator-approved"
      ? "Approved on this device. Save the bible to sync this approval to Project Files."
      : "Approval revoked. Save the bible to sync the change.");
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
        version: 2,
        projectId,
        savedAt: new Date().toISOString(),
        approvalState,
        bible
      };
      const file = new File([JSON.stringify(payload, null, 2)], FILE_NAME, { type: "application/json" });
      await onSave(file, { createdBy: "nyx-film-continuity-manager", version: 2, approvalState });
      setStatus(approvalState === "creator-approved"
        ? "Creator-approved continuity bible saved to NYX Project Files."
        : "Unapproved continuity draft saved to NYX Project Files. NYX must not treat it as canon.");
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
    ["castAndPerformance", "Real actors, cast & scene performance", "For each real performer record their approved stage/name or casting ID, role and character ID, assigned scenes, likeness/voice-use consent, signed release status, dialogue and pronunciation notes. Direct every scene with character objective, subtext, emotional beats, reactions/listening, eyelines, blocking, movement, marks, entrances/exits and prop interaction. Record stunt/intimacy/safety constraints and who approves them. Do not store private contact details here; keep releases in private project storage. Never use a person's face or voice for synthetic generation without explicit permission."],
    ["wardrobeProps", "Costume, props & state continuity", "Per character and scene: costume layers, colours, materials, wear/dirt/damage, weapons, accessories, carried objects and injuries. State when changes are allowed."],
    ["locationsChronology", "Locations, geography & chronology", "Set layout, entrances/exits, time/date, weather, lighting direction, travel order, screen direction and where each character/prop is positioned."],
    ["backgroundCast", "Background cast & crowd rules", "Who may appear in each scene, approved crowd size/type, extras and exclusions. No random leads, duplicate people or unrelated background activity."],
    ["visualStyle", "Visual style guide", "Aspect ratio, lens language, camera movement, framing, colour palette, lighting, texture, production design, VFX style and references."],
    ["shotRules", "Scene / shot plan & continuity rules", "Scene IDs, shot IDs, purpose, action, coverage, duration, transitions, sound cues, match cuts and what must connect to the previous/next shot."],
    ["approvedReferences", "Approved visual / audio references", "List exact Project Files filenames or URLs and say what each reference controls. Distinguish approved references from inspiration only."]
  ];

  return <details className="nyx-film-continuity" style={{ margin: "12px 0", border: "1px solid rgba(170,130,210,.28)", borderRadius: 14, background: "rgba(22,13,32,.72)", color: "#eee6f7" }}>
    <summary style={{ cursor: "pointer", padding: "14px 16px", fontWeight: 700, listStylePosition: "inside" }}>
      🎬 Director continuity bible · {completedSections}/10 sections
      <span style={{ display: "block", margin: "5px 0 0 22px", fontSize: 11, fontWeight: 400, color: "#bda9cc" }}>Lock the vision, characters, costumes, locations, extras and shot rules before production.</span>
    </summary>
    <div style={{ padding: "0 14px 14px" }}>
      {!projectId && <p style={{ color: "#e6bd82", fontSize: 12 }}>Choose or create a saved project to sync this bible. Drafts remain on this device.</p>}
      {fields.map(([key, label, hint]) => <label key={key} style={{ display: "block", marginTop: 12 }}>
        <span style={{ display: "block", fontSize: 12, fontWeight: 650, marginBottom: 5 }}>{label}</span>
        <textarea value={bible[key]} onChange={event => update(key, event.target.value)} rows={key === "masterVision" ? 3 : 4} placeholder={hint} style={{ boxSizing: "border-box", width: "100%", resize: "vertical", borderRadius: 9, padding: 10, color: "#f2eafa", background: "#100a18", border: "1px solid #49365b", font: "inherit", fontSize: 12, lineHeight: 1.5 }} />
      </label>)}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
        <button type="button" onClick={() => setApproval(approvalState === "creator-approved" ? "draft" : "creator-approved")} disabled={busy || completedSections === 0} style={{ border: "1px solid #8053b5", borderRadius: 9, padding: "9px 13px", background: approvalState === "creator-approved" ? "#34204b" : "transparent", color: "#fff", fontWeight: 700 }}>
          {approvalState === "creator-approved" ? "Revoke canon approval" : "Approve as project canon"}
        </button>
        <button type="button" onClick={save} disabled={busy || !projectId || completedSections === 0} style={{ border: 0, borderRadius: 9, padding: "9px 13px", background: "#7650a2", color: "white", fontWeight: 700, opacity: busy || !projectId || completedSections === 0 ? .5 : 1 }}>{busy ? "Saving…" : "Save continuity bible to NYX"}</button>
        <button type="button" onClick={() => onSendToChat?.("Audit the saved Director Continuity Bible. Its approval state is " + approvalState + ". Treat it as binding canon only if it is creator-approved. Identify missing or conflicting information; do not invent or alter approved canon. Do not start a paid generation. " + JSON.stringify(bible))} disabled={completedSections === 0}>Ask NYX to audit this bible</button>
      </div>
      <p role="status" style={{ fontSize: 12, color: "#cdb9df", marginBottom: 0 }}>{status || (approvalState === "creator-approved" ? "Creator-approved canon. Save to sync approval." : "Draft — not approved as project canon.")}</p>
      <p style={{ fontSize: 11, color: "#a995ba", marginBottom: 0 }}>Only your explicit approval makes this bible canon. Editing any section revokes approval until you approve it again. Visual identity checks still require reference-aware media inspection.</p>
    </div>
  </details>;
}
