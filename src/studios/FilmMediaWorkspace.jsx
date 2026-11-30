import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";

/**
 * Rights-aware media sourcing and a lightweight, exportable montage edit plan.
 * Actual rendering and third-party discovery require separately configured engines.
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

const TRANSITIONS = ["cut", "fade", "dissolve", "wipe", "zoom"];

export default function FilmMediaWorkspace({ initialPrompt = "", projectId, projectAssets = [], onUpload, onSendToChat }) {
  const [mode, setMode] = useState("destination");
  const [authenticity, setAuthenticity] = useState("real");
  const [destinations, setDestinations] = useState("");
  const [sound, setSound] = useState("");
  const [style, setStyle] = useState("cinematic");
  const [format, setFormat] = useState("9:16");
  const [sources, setSources] = useState(["licensed", "creator"]);
  const [sourceLinks, setSourceLinks] = useState("");
  const [notes, setNotes] = useState("");
  const [timeline, setTimeline] = useState([]);
  const [previewId, setPreviewId] = useState(null);
  const [exportMessage, setExportMessage] = useState("");
  const [videoPrompt, setVideoPrompt] = useState("");
  const [videoDuration, setVideoDuration] = useState(5);
  const [videoFormat, setVideoFormat] = useState("720:1280");
  const [videoEstimate, setVideoEstimate] = useState(null);
  const [videoTask, setVideoTask] = useState(null);
  const [videoStatus, setVideoStatus] = useState("");
  const [videoBusy, setVideoBusy] = useState(false);
  const [videoError, setVideoError] = useState("");
  const [recentVideoTasks, setRecentVideoTasks] = useState([]);

  useEffect(() => { if (initialPrompt) setVideoPrompt(initialPrompt); }, [initialPrompt]);
  useEffect(() => {
    if (!videoTask?.id || !projectId) return undefined;
    const currentStatus = String(videoTask.result?.runwayStatus || videoTask.status || "").toUpperCase();
    if (["SUCCEEDED", "FAILED", "CANCELLED", "NEEDS_REVIEW", "COMPLETED"].includes(currentStatus)) return undefined;
    let cancelled = false;
    let timer;
    const poll = async () => {
      try {
        const { data, error } = await supabase.functions.invoke("nyx-core", {
          body: { action: "video_status", studioId: "film", projectId, taskId: videoTask.id }
        });
        if (error) throw error;
        if (!data?.success) throw new Error(data?.error || "Video status check failed.");
        if (cancelled) return;
        setVideoStatus(data.message || data.status || "Status updated.");
        const updated = { ...videoTask, status: data.nyxStatus || data.status, result: { ...(videoTask.result || {}), runwayStatus: data.status, output: data.output || [] } };
        setVideoTask(updated);
        setRecentVideoTasks(items => items.map(item => item.id === videoTask.id ? updated : item));
        const status = String(data.status || "").toUpperCase();
        if (!["SUCCEEDED", "FAILED", "CANCELLED"].includes(status)) timer = setTimeout(poll, 7000);
      } catch (error) {
        if (!cancelled) setVideoError(error.message || "Automatic status check failed. You can check again manually.");
      }
    };
    timer = setTimeout(poll, 7000);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [videoTask?.id, videoTask?.status, videoTask?.result?.runwayStatus, projectId]);

  useEffect(() => {
    let active = true;
    if (!projectId) { setRecentVideoTasks([]); return () => { active = false; }; }
    supabase.from("nyx_studio_tasks")
      .select("id,title,status,result,created_at")
      .eq("project_id", projectId)
      .eq("studio_id", "film")
      .eq("task_type", "runway_video_generation")
      .order("created_at", { ascending: false })
      .limit(10)
      .then(({ data, error }) => {
        if (active && !error) setRecentVideoTasks(data || []);
      });
    return () => { active = false; };
  }, [projectId]);


  const mediaAssets = useMemo(
    () => projectAssets.filter(asset => ["image", "video", "audio"].includes(asset.asset_type)),
    [projectAssets]
  );
  const timelineAssets = timeline.map(item => ({
    ...item,
    asset: mediaAssets.find(asset => asset.id === item.assetId)
  })).filter(item => item.asset);
  const previewItem = timelineAssets.find(item => item.assetId === previewId) || timelineAssets[0];
  const totalSeconds = timelineAssets.reduce((sum, item) => sum + Number(item.duration || 0), 0);

  function toggleSource(id) {
    setSources(current => current.includes(id) ? current.filter(item => item !== id) : [...current, id]);
  }

  function addToTimeline(asset) {
    setTimeline(current => current.some(item => item.assetId === asset.id) ? current : [
      ...current,
      { assetId: asset.id, duration: asset.asset_type === "image" ? 4 : 6, transition: "cut" }
    ]);
    setPreviewId(asset.id);
    setExportMessage("");
  }

  function updateClip(assetId, key, value) {
    setTimeline(current => current.map(item => item.assetId === assetId ? { ...item, [key]: value } : item));
  }

  function moveClip(index, direction) {
    setTimeline(current => {
      const next = [...current];
      const target = index + direction;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function removeClip(assetId) {
    setTimeline(current => current.filter(item => item.assetId !== assetId));
    if (previewId === assetId) setPreviewId(null);
  }

  function makeEditPlan() {
    const plan = {
      product: "NYX Film & Video Studio",
      projectId: projectId || null,
      montageType: mode === "destination" ? "Destination / travel montage" : "Sound-led multi-clip montage",
      authenticity: authenticity === "real" ? "Real authentic media only" : "AI media permitted and must be labelled",
      destinationsOrConcept: destinations,
      soundReference: sound,
      visualStyle: style,
      aspectRatio: format,
      totalPlannedSeconds: totalSeconds,
      clips: timelineAssets.map((item, index) => ({
        order: index + 1,
        assetId: item.assetId,
        fileName: item.asset.file_name,
        mediaType: item.asset.asset_type,
        durationSeconds: Number(item.duration),
        transitionIn: item.transition
      })),
      sourceCategories: sources.map(id => SOURCES.find(item => item.id === id)?.label || id),
      creatorProvidedSourceLinks: sourceLinks.split("\n").map(value => value.trim()).filter(Boolean),
      creativeNotes: notes,
      rightsInstruction: "Only use media the creator owns, has licensed, or has explicit permission to reuse. A public post is not reuse permission.",
      engineStatus: "This is an editable plan, not a rendered video. External platform discovery and final video rendering are not claimed as connected."
    };
    return plan;
  }

  function exportEditPlan() {
    const plan = makeEditPlan();
    const blob = new Blob([JSON.stringify(plan, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "nyx-montage-edit-plan.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setExportMessage("Edit plan exported. This file contains the timeline instructions, not a rendered video.");
  }


  async function requestVideoEstimate() {
    if (!projectId) { setVideoError("Select a saved project before generating a video."); return; }
    if (!videoPrompt.trim()) { setVideoError("Type a description of the video you want NYX to create."); return; }
    setVideoBusy(true); setVideoError(""); setVideoEstimate(null); setVideoTask(null);
    try {
      const { data, error } = await supabase.functions.invoke("nyx-core", {
        body: { action: "video_generate", studioId: "film", projectId, promptText: videoPrompt.trim(), duration: Number(videoDuration), ratio: videoFormat, confirmed: false, approvedCredits: 0 }
      });
      if (error) throw error;
      if (data?.requiresConfirmation) setVideoEstimate(data);
      else throw new Error(data?.error || data?.message || "NYX could not prepare the video generation.");
    } catch (error) { setVideoError(error.message || "Could not check the video generation estimate."); }
    finally { setVideoBusy(false); }
  }

  async function approveAndGenerate() {
    if (!videoEstimate || !projectId) return;
    setVideoBusy(true); setVideoError("");
    try {
      const { data, error } = await supabase.functions.invoke("nyx-core", {
        body: { action: "video_generate", studioId: "film", projectId, promptText: videoPrompt.trim(), duration: Number(videoDuration), ratio: videoFormat, confirmed: true, approvedCredits: videoEstimate.estimatedCredits }
      });
      if (error) throw error;
      if (!data?.success || !data?.task?.id) throw new Error(data?.error || "The video engine did not return a saved NYX task.");
      setVideoTask(data.task);
      setRecentVideoTasks(current => [data.task, ...current.filter(item => item.id !== data.task.id)].slice(0, 10));
      setVideoStatus("Generation queued. Check status in a moment.");
      setVideoEstimate(null);
    } catch (error) { setVideoError(error.message || "Video generation could not be started."); }
    finally { setVideoBusy(false); }
  }

  async function checkVideoStatus() {
    if (!videoTask?.id) return;
    setVideoBusy(true); setVideoError("");
    try {
      const { data, error } = await supabase.functions.invoke("nyx-core", {
        body: { action: "video_status", studioId: "film", projectId, taskId: videoTask.id }
      });
      if (error) throw error;
      if (!data?.success) throw new Error(data?.error || "Could not retrieve video status.");
      setVideoStatus(data.message || data.status || "Status updated.");
      setVideoTask(current => ({ ...current, status: data.nyxStatus || data.status, result: { ...(current.result || {}), runwayStatus: data.status, output: data.output || [] } }));\n      setRecentVideoTasks(current => current.map(item => item.id === videoTask.id ? { ...item, status: data.nyxStatus || data.status, result: { ...(item.result || {}), runwayStatus: data.status, output: data.output || [] } } : item));
    } catch (error) { setVideoError(error.message || "Could not check the video status."); }
    finally { setVideoBusy(false); }
  }

  function submitBrief(event) {
    event.preventDefault();
    const plan = makeEditPlan();
    const brief = [
      "FILM & VIDEO — MEDIA SOURCING AND MONTAGE WORKSPACE",
      "Task: " + plan.montageType,
      "Media authenticity: " + plan.authenticity + ". Do not present AI imagery as real.",
      "Destinations / concept: " + (destinations.trim() || "Not specified"),
      "Sound / audio reference: " + (sound.trim() || "Not specified"),
      "Selected source categories: " + plan.sourceCategories.join(", "),
      "Source links supplied by creator: " + (sourceLinks.trim() || "None"),
      "Editing style: " + style,
      "Aspect ratio: " + format,
      "Creator notes: " + (notes.trim() || "None"),
      "APPROVED PROJECT TIMELINE:",
      ...plan.clips.map(clip => clip.order + ". " + clip.fileName + " — " + clip.durationSeconds + " seconds; transition: " + clip.transitionIn),
      "Total planned duration: " + totalSeconds + " seconds",
      "IMPORTANT: This is an edit plan, not a rendered video. Do not claim external media has been searched, downloaded, licensed, analysed or edited unless an approved integration actually completed that operation. Return a beat map, shot sequence, rights checks, transition guidance and any missing engine requirements."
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
          <small>Provider discovery requires approved API access. NYX must not scrape or download other creators' content without permission.</small>
        </div>
        <label className="nyx-media-field">
          <span>Media links you already have permission to use</span>
          <textarea value={sourceLinks} onChange={event => setSourceLinks(event.target.value)} placeholder="Paste source URLs, one per line" />
        </label>
        <div className="nyx-media-two-col">
          <label className="nyx-media-field">
            <span>Visual style</span>
            <select value={style} onChange={event => setStyle(event.target.value)}>
              <option value="cinematic">Cinematic</option><option value="luxury">Luxury travel</option><option value="documentary">Documentary</option><option value="adventure">Adventure</option><option value="fast social edit">Fast social edit</option>
            </select>
          </label>
          <label className="nyx-media-field">
            <span>Video format</span>
            <select value={format} onChange={event => setFormat(event.target.value)}>
              <option value="9:16">Vertical · 9:16</option><option value="16:9">Landscape · 16:9</option><option value="1:1">Square · 1:1</option>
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
            <input type="file" accept="image/*,video/*,audio/*" multiple onChange={onUpload} disabled={!projectId} />
          </label>
        </div>
        {!projectId && <p>Select a project in the Projects section to attach media to it.</p>}
        {projectId && mediaAssets.length === 0 && <p>No media assets uploaded to this project yet.</p>}
        {mediaAssets.map(asset => (
          <div className="nyx-media-asset" key={asset.id}>
            <span>{asset.asset_type === "image" ? "▧" : asset.asset_type === "video" ? "▶" : "♫"}</span>
            <div><strong>{asset.file_name}</strong><small>{asset.mime_type || asset.asset_type}</small></div>
            {asset.signedUrl && <a href={asset.signedUrl} target="_blank" rel="noreferrer">Open</a>}
            <button type="button" onClick={() => addToTimeline(asset)} disabled={timeline.some(item => item.assetId === asset.id)}>Add to timeline</button>
          </div>
        ))}
      </div>

      <div className="nyx-media-timeline">
        <div className="nyx-media-assets-head">
          <div><strong>Montage timeline</strong><small>{timelineAssets.length} clips · {totalSeconds.toFixed(1)} planned seconds</small></div>
          <button type="button" onClick={() => mediaAssets.forEach(addToTimeline)} disabled={!mediaAssets.length}>＋ Add all media</button>
        </div>
        {timelineAssets.length === 0 ? <p>Add uploaded project media to start arranging your montage.</p> : (
          <>
            {previewItem?.asset?.signedUrl && (
              <div className="nyx-media-preview">
                {previewItem.asset.asset_type === "image"
                  ? <img src={previewItem.asset.signedUrl} alt={previewItem.asset.file_name} />
                  : previewItem.asset.asset_type === "video"
                    ? <video src={previewItem.asset.signedUrl} controls playsInline />
                    : <audio src={previewItem.asset.signedUrl} controls />}
                <small>Preview of selected source clip. This is not a rendered sequence preview.</small>
              </div>
            )}
            <ol className="nyx-media-timeline-list">
              {timelineAssets.map((item, index) => (
                <li key={item.assetId} className={previewId === item.assetId ? "selected" : ""}>
                  <button type="button" className="nyx-media-clip-name" onClick={() => setPreviewId(item.assetId)}>{index + 1}. {item.asset.file_name}</button>
                  <div className="nyx-media-clip-controls">
                    <label>Seconds <input type="number" min="1" max="120" step="0.5" value={item.duration} onChange={event => updateClip(item.assetId, "duration", Math.max(1, Math.min(120, Number(event.target.value) || 1)))} /></label>
                    <label>Transition <select value={item.transition} onChange={event => updateClip(item.assetId, "transition", event.target.value)}>{TRANSITIONS.map(value => <option key={value} value={value}>{value}</option>)}</select></label>
                    <button type="button" onClick={() => moveClip(index, -1)} disabled={index === 0}>↑</button>
                    <button type="button" onClick={() => moveClip(index, 1)} disabled={index === timelineAssets.length - 1}>↓</button>
                    <button type="button" onClick={() => removeClip(item.assetId)}>Remove</button>
                  </div>
                </li>
              ))}
            </ol>
            <div className="nyx-media-export-actions">
              <button type="button" onClick={exportEditPlan}>Export edit plan (JSON)</button>
              <button type="button" onClick={submitBrief}>Send timeline to NYX chat →</button>
            </div>
            {exportMessage && <p className="nyx-media-export-message">{exportMessage}</p>}
          </>
        )}
      </div>


      <div className="nyx-media-video-engine">
        <div className="nyx-media-assets-head"><div><strong>Generate a video with NYX</strong><small>Type what you want to see. NYX sends the approved prompt to its connected video engine.</small></div></div>
        <label className="nyx-media-field"><span>Describe the video</span><textarea value={videoPrompt} onChange={event => setVideoPrompt(event.target.value)} maxLength={1000} placeholder="A cinematic aerial journey over Zanzibar at golden hour, realistic coastlines, smooth camera movement..." /></label>
        <div className="nyx-media-two-col">
          <label className="nyx-media-field"><span>Duration</span><select value={videoDuration} onChange={event => setVideoDuration(Number(event.target.value))}>{[3,5,10,15,20,25,30].map(value => <option key={value} value={value}>{value} seconds</option>)}</select></label>
          <label className="nyx-media-field"><span>Format</span><select value={videoFormat} onChange={event => setVideoFormat(event.target.value)}><option value="720:1280">Vertical · 9:16</option><option value="1280:720">Landscape · 16:9</option></select></label>
        </div>
        <button type="button" className="nyx-media-submit" onClick={requestVideoEstimate} disabled={videoBusy || !projectId}>{videoBusy ? "Checking engine..." : "Prepare video & show credit estimate"}</button>
        {videoEstimate && <div className="nyx-media-approval"><strong>Creator approval required</strong><p>{videoEstimate.model || "Video model"} · {videoEstimate.resolution || "720p"} · {videoEstimate.duration}s · estimated {videoEstimate.estimatedCredits} credits.</p><p>No generation starts until you approve this estimate.</p><button type="button" onClick={approveAndGenerate} disabled={videoBusy}>Approve {videoEstimate.estimatedCredits} credits & create video</button><button type="button" onClick={() => setVideoEstimate(null)} disabled={videoBusy}>Cancel</button></div>}
        {videoTask && <div className="nyx-media-video-result"><strong>Your video task</strong><p>{videoStatus || videoTask.status || "Queued"} · Saved in this NYX project.</p><button type="button" onClick={checkVideoStatus} disabled={videoBusy}>{videoBusy ? "Checking..." : "Check generation status"}</button>
          {(videoTask.result?.output || []).map((url,index) => typeof url === "string" && <div key={index} className="nyx-media-generated-video"><video src={url} controls playsInline /><a href={url} target="_blank" rel="noreferrer">Open / save generated video</a></div>)}
          <small>When generation succeeds, the video link appears here. The task is also recorded in the project's studio task records.</small>
        </div>}
        {recentVideoTasks.length > 0 && <div className="nyx-media-saved-tasks"><strong>Recent videos in this project</strong>{recentVideoTasks.map(task => <div key={task.id}><span>{task.title || "Generated video"} · {task.status || "queued"}</span><button type="button" onClick={() => { setVideoTask(task); setVideoStatus(task.result?.runwayStatus || task.status || "Saved task loaded."); }}>Open task</button></div>)}</div>}
        {videoError && <p className="nyx-media-error">{videoError}</p>}
        <p className="nyx-media-footnote">This uses Runway's configured Kling 4.0 video engine and may consume credits. It creates a video shot from a text prompt; it does not yet assemble a multi-clip montage or add licensed commercial music.</p>
      </div>

      <div className="nyx-media-connectivity">
        <strong>Engine connection status</strong>
        <p><b>Connected in this workspace:</b> NYX project media library and montage-brief handoff.</p>
        <p><b>Requires provider approval and credentials:</b> TikTok discovery, Instagram media discovery, YouTube search/import, X search, Pinterest discovery and licensed-stock provider APIs.</p>
        <p><b>Not yet implemented:</b> automated beat detection, multi-track video rendering, full timeline playback, transitions rendered into a video, subtitles burn-in and final MP4 export. Runway generation is separate and does not provide these editing functions.</p>
        <p>Public availability is not reuse permission. Only use media the creator owns, has licensed or has explicit permission to reuse.</p>
      </div>
    </section>
  );
}
