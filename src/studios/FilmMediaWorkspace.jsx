import React, { useMemo, useState } from "react";

/**
 * Film media sourcing and montage brief workspace.
 * Platform discovery is intentionally marked unavailable until official API
 * credentials/scopes are configured. This component never scrapes or downloads
 * third-party media.
 */
const SOURCES = [
  { id: "tiktok", label: "TikTok" },
  { id: "instagram", label: "Instagram" },
  { id: "youtube", label: "YouTube" },
  { id: "x", label: "X (Twitter)" },
  { id: "pinterest", label: "Pinterest" },
  { id: "licensed", label: "Licensed media libraries" },
  { id: "creator", label: "Creator-authorised links" }
];

export default function FilmMediaWorkspace({
  projectId,
  projectAssets = [],
  onUpload,
  onSendToChat
}) {
  const [mode, setMode] = useState("destination");
  const [authenticity, setAuthenticity] = useState("real");
  const [destinations, setDestinations] = useState("");
  const [sound, setSound] = useState("");
  const [style, setStyle] = useState("cinematic");
  const [format, setFormat] = useState("9:16");
  const [sources, setSources] = useState(["licensed", "creator"]);
  const [sourceLinks, setSourceLinks] = useState("");
  const [notes, setNotes] = useState("");

  const mediaAssets = useMemo(
    () => projectAssets.filter(asset => ["image", "video", "audio"].includes(asset.asset_type)),
    [projectAssets]
  );

  function toggleSource(id) {
    setSources(current => current.includes(id)
      ? current.filter(item => item !== id)
      : [...current, id]);
  }

  function submitBrief(event) {
    event.preventDefault();
    const brief = [
      "FILM & VIDEO — MEDIA SOURCING AND MONTAGE WORKSPACE",
      "Task: " + (mode === "destination" ? "Destination / travel montage" : "Sound-led multi-clip montage"),
      "Media authenticity: " + (authenticity === "real" ? "REAL AUTHENTIC MEDIA ONLY. Do not generate substitute destination imagery or present AI imagery as real." : "AI creative media is allowed but must be clearly labelled."),
      "Destinations / concept: " + (destinations.trim() || "Not specified"),
      "Sound / audio reference: " + (sound.trim() || "Not specified"),
      "Selected source categories: " + sources.map(id => SOURCES.find(item => item.id === id)?.label || id).join(", "),
      "Source links supplied by creator: " + (sourceLinks.trim() || "None"),
      "Editing style: " + style,
      "Aspect ratio: " + format,
      "Creator notes: " + (notes.trim() || "None"),
      "Available project media files: " + mediaAssets.map(asset => asset.file_name).join(", "),
      "IMPORTANT: Do not claim to have searched, accessed, downloaded, licensed, analysed or edited external media unless the relevant approved integration actually completed that operation. Public availability does not equal reuse permission. Return a sourcing plan, rights/permission checks, shot sequence, transition plan, beat map, and identify which integrations are not configured."
    ].join("\n");
    onSendToChat?.(brief);
  }

  return (
    <section className="nyx-media-workspace">
      <div className="nyx-media-heading">
        <div>
          <span className="nyx-media-eyebrow">FILM & VIDEO · MEDIA LAB</span>
          <h2>Media Discovery & Montage</h2>
          <p>Build destination films and sound-led montages from authentic, approved media.</p>
        </div>
        <span className="nyx-media-project">{projectId ? "Project linked" : "No project selected"}</span>
      </div>

      <div className="nyx-media-mode-tabs" role="tablist" aria-label="Montage type">
        <button type="button" className={mode === "destination" ? "active" : ""} onClick={() => setMode("destination")}>🌍 Destination montage</button>
        <button type="button" className={mode === "sound" ? "active" : ""} onClick={() => setMode("sound")}>♫ Sound-to-video montage</button>
      </div>

      <form className="nyx-media-form" onSubmit={submitBrief}>
        <label className="nyx-media-field">
          <span>{mode === "destination" ? "Destinations" : "Video theme / concept"}</span>
          <textarea value={destinations} onChange={event => setDestinations(event.target.value)} placeholder={mode === "destination" ? "e.g. Zanzibar, Santorini, Bali and the Maldives" : "e.g. street fashion, football edits, travel moments..."} />
        </label>

        <label className="nyx-media-field">
          <span>Sound name, TikTok sound link or audio reference</span>
          <input value={sound} onChange={event => setSound(event.target.value)} placeholder="Paste a sound link or describe the music" />
        </label>

        <div className="nyx-media-field">
          <span>Media authenticity</span>
          <div className="nyx-media-choice-row">
            <button type="button" className={authenticity === "real" ? "active" : ""} onClick={() => setAuthenticity("real")}>Real media only · Default</button>
            <button type="button" className={authenticity === "ai" ? "active" : ""} onClick={() => setAuthenticity("ai")}>AI creative mode</button>
          </div>
          <small>{authenticity === "real" ? "Use genuine photos and footage of the actual locations. No AI substitutes." : "Generated imagery is allowed and must be labelled as AI-generated."}</small>
        </div>

        <div className="nyx-media-field">
          <span>Media sources to consider</span>
          <div className="nyx-media-source-grid">
            {SOURCES.map(source => (
              <label key={source.id} className="nyx-media-source">
                <input type="checkbox" checked={sources.includes(source.id)} onChange={() => toggleSource(source.id)} />
                <span>{source.label}</span>
              </label>
            ))}
          </div>
          <small>Platform search is not active until each provider's approved API access is configured. NYX must not scrape or download other creators' content without permission.</small>
        </div>

        <label className="nyx-media-field">
          <span>Media links you already have permission to use</span>
          <textarea value={sourceLinks} onChange={event => setSourceLinks(event.target.value)} placeholder="Paste source URLs, one per line" />
        </label>

        <div className="nyx-media-two-col">
          <label className="nyx-media-field">
            <span>Visual style</span>
            <select value={style} onChange={event => setStyle(event.target.value)}>
              <option value="cinematic">Cinematic</option>
              <option value="luxury">Luxury travel</option>
              <option value="documentary">Documentary</option>
              <option value="adventure">Adventure</option>
              <option value="fast social edit">Fast social edit</option>
            </select>
          </label>
          <label className="nyx-media-field">
            <span>Video format</span>
            <select value={format} onChange={event => setFormat(event.target.value)}>
              <option value="9:16">Vertical · 9:16</option>
              <option value="16:9">Landscape · 16:9</option>
              <option value="1:1">Square · 1:1</option>
            </select>
          </label>
        </div>

        <label className="nyx-media-field">
          <span>Extra direction</span>
          <textarea value={notes} onChange={event => setNotes(event.target.value)} placeholder="Transitions, pacing, captions, order of destinations, duration..." />
        </label>

        <button className="nyx-media-submit" type="submit">Prepare montage with NYX →</button>
      </form>

      <div className="nyx-media-assets">
        <div className="nyx-media-assets-head">
          <div><strong>Project media library</strong><small>{mediaAssets.length} image, video or audio assets</small></div>
          <label className="nyx-media-upload">＋ Add photos / videos / audio
            <input type="file" accept="image/*,video/*,audio/*" multiple onChange={event => onUpload?.(event)} disabled={!projectId} />
          </label>
        </div>
        {!projectId && <p>Select a project in the Projects section to attach media to it.</p>}
        {projectId && mediaAssets.length === 0 && <p>No media assets uploaded to this project yet.</p>}
        {mediaAssets.map(asset => (
          <div className="nyx-media-asset" key={asset.id}>
            <span>{asset.asset_type === "image" ? "▧" : asset.asset_type === "video" ? "▶" : "♫"}</span>
            <div><strong>{asset.file_name}</strong><small>{asset.mime_type || asset.asset_type}</small></div>
            {asset.signedUrl && <a href={asset.signedUrl} target="_blank" rel="noreferrer">Open</a>}
          </div>
        ))}
      </div>

      <div className="nyx-media-connectivity">
        <strong>External media engines</strong>
        <p>Not yet connected: TikTok discovery, Instagram media discovery, YouTube media search, X search, Pinterest discovery and licensed-stock provider APIs. Each needs its own approved credentials and rights-aware retrieval flow.</p>
        <p>Existing NYX project uploads are available here. Runway video generation is a separate engine and does not automatically provide a multi-clip editing timeline or platform media access.</p>
      </div>
    </section>
  );
}
