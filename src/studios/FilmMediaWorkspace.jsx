import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import FilmTimelineEditor from "./FilmTimelineEditor";
import VideoRetrievalEngine from "./VideoRetrievalEngine";

/**
 * Rights-aware media sourcing and a lightweight, exportable montage edit plan.
 * Actual rendering and third-party discovery require separately configured engines.
 */
const SOURCES = [
  { id: "tiktok", label: "TikTok" },
  { id: "instagram", label: "Instagram" },
  { id: "youtube", label: "YouTube" },
  { id: "x", label: "X (Twitter)" },
  { id: "facebook", label: "Facebook" },
  { id: "threads", label: "Threads" },
  { id: "pinterest", label: "Pinterest" },
  { id: "licensed", label: "Licensed media libraries" },
  { id: "creator", label: "Creator-authorised links" }
];

const TRANSITIONS = ["cut", "fade", "dissolve", "wipe", "zoom"];

export default function FilmMediaWorkspace({ initialPrompt = "", projectId, projectAssets = [], onUpload, onSaveExport, onSaveAudio, onSaveProject, onSendToChat }) {
  const [mode, setMode] = useState("destination");
  const [authenticity, setAuthenticity] = useState("real");
  const [destinations, setDestinations] = useState("");
  const [sound, setSound] = useState("");
  const [musicArtist, setMusicArtist] = useState("");
  const [musicTrack, setMusicTrack] = useState("");
  const [musicSourceLink, setMusicSourceLink] = useState("");
  const [musicTreatment, setMusicTreatment] = useState("original");
  const [musicRights, setMusicRights] = useState("reference_only");
  const [musicStart, setMusicStart] = useState(0);
  const [musicFadeIn, setMusicFadeIn] = useState(0.5);
  const [musicFadeOut, setMusicFadeOut] = useState(0.5);
  const [musicVolume, setMusicVolume] = useState(35);
  const [projectTitle, setProjectTitle] = useState("");
  const [captionDirection, setCaptionDirection] = useState("");
  const [colourDirection, setColourDirection] = useState("natural");
  const [exportResolution, setExportResolution] = useState("1080p");
  const [exportFrameRate, setExportFrameRate] = useState("30");
  const [style, setStyle] = useState("cinematic");
  const [format, setFormat] = useState("9:16");
  const [sources, setSources] = useState(["tiktok", "instagram", "youtube", "x", "facebook", "threads", "pinterest", "licensed", "creator"]);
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
  const [runwayConnectionStatus, setRunwayConnectionStatus] = useState("");
  const [recentVideoTasks, setRecentVideoTasks] = useState([]);

  useEffect(() => {
    if (!initialPrompt) return;
    setVideoPrompt(initialPrompt);
    if (projectId && /\b(create|generate|make|render|produce)\b/i.test(initialPrompt)) {
      const secondsMatch = initialPrompt.match(/\b(\d{1,2})[\s-]*(?:seconds?|secs?|s)\b/i);
      const minutesMatch = initialPrompt.match(/\b(\d{1,2})[\s-]*(?:minutes?|mins?)\b/i);
      const requestedLength = secondsMatch ? Number(secondsMatch[1]) : minutesMatch ? Number(minutesMatch[1]) * 60 : videoDuration;
      const requestedDuration = Math.min(30, Math.max(3, requestedLength));
      const requestedFormat = /\b(landscape|horizontal|16:9)\b/i.test(initialPrompt) ? "1280:720" : "720:1280";
      setVideoDuration(requestedDuration);
      setVideoFormat(requestedFormat);
      if (requestedLength > 30) setVideoStatus("One Kling 4.0 generation is limited to 30 seconds; NYX prepared a 30-second segment.");
      requestVideoEstimate(initialPrompt, requestedDuration, requestedFormat);
    }
  }, [initialPrompt, projectId]);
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
      music: {
        artist: musicArtist.trim(),
        track: musicTrack.trim(),
        officialSourceLink: musicSourceLink.trim(),
        treatment: musicTreatment,
        startAtSeconds: Number(musicStart),
        fadeInSeconds: Number(musicFadeIn),
        fadeOutSeconds: Number(musicFadeOut),
        volumePercent: Number(musicVolume),
        rightsStatus: musicRights,
        instruction: "A speed change, slowed/reverb treatment or attribution does not itself grant music rights. Use as a reference unless the creator has permission or an approved platform licence."
      },
      delivery: {
        title: projectTitle.trim(),
        captions: captionDirection.trim(),
        colourTreatment: colourDirection,
        resolution: exportResolution,
        frameRate: Number(exportFrameRate),
        container: "MP4"
      },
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


  async function checkRunwayConnection() {
    if (!projectId) { setRunwayConnectionStatus("Open a saved NYX project first."); return; }
    setVideoBusy(true); setRunwayConnectionStatus(""); setVideoError("");
    try {
      const { data, error } = await supabase.functions.invoke("nyx-core", { body: { action: "video_check", studioId: "film", projectId } });
      if (error) throw error;
      if (!data?.success || !data?.credentialVerified) throw new Error(data?.message || data?.error || "Runway could not verify this API key.");
      const balance = typeof data.creditBalance === "number" ? ` Available Runway balance: ${data.creditBalance} credits.` : "";
      setRunwayConnectionStatus("Runway API key verified. No video was generated and no credits were used." + balance);
    } catch (error) { setVideoError(error.message || "Runway connection check failed."); }
    finally { setVideoBusy(false); }
  }

  async function requestVideoEstimate(promptOverride = videoPrompt, durationOverride = videoDuration, formatOverride = videoFormat) {
    if (!projectId) { setVideoError("Select a saved project before generating a video."); return; }
    const promptText = String(promptOverride || "").trim();
    if (!promptText) { setVideoError("Type a description of the video you want NYX to create."); return; }
    setVideoBusy(true); setVideoError(""); setVideoEstimate(null); setVideoTask(null);
    try {
      const { data, error } = await supabase.functions.invoke("nyx-core", {
        body: { action: "video_generate", studioId: "film", projectId, promptText, duration: Number(durationOverride), ratio: formatOverride, confirmed: false, approvedCredits: 0 }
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
      setVideoTask(current => ({ ...current, status: data.nyxStatus || data.status, result: { ...(current.result || {}), runwayStatus: data.status, output: data.output || [] } }));
      setRecentVideoTasks(current => current.map(item => item.id === videoTask.id ? { ...item, status: data.nyxStatus || data.status, result: { ...(item.result || {}), runwayStatus: data.status, output: data.output || [] } } : item));
    } catch (error) { setVideoError(error.message || "Could not check the video status."); }
    finally { setVideoBusy(false); }
  }

  function findVideosUsingSound() {
    const query = sound.trim();
    if (!query) { setExportMessage("Paste a sound link, sound name or artist and track first."); return; }
    const platforms = sources.filter(id => ["tiktok","instagram","youtube","x","facebook","threads","pinterest"].includes(id)).map(id => SOURCES.find(item => item.id === id)?.label || id);
    const brief = [
      "FILM & VIDEO — PUBLIC SOUND-BASED VIDEO DISCOVERY",
      "FIND VIDEOS USING THIS SOUND. Find publicly viewable video posts that use or are explicitly associated with this exact sound: " + query,
      "Artist: " + (musicArtist.trim() || "identify if verifiable") + "; track: " + (musicTrack.trim() || "identify if verifiable"),
      "Search only these selected platforms: " + (platforms.join(", ") || "No social platforms selected; ask creator to select at least one."),
      "Theme / visual subject: " + (destinations.trim() || "match the sound's style and creator's later direction"),
      "Return post URLs, creator/attribution, platform, sound-title match evidence, publication date where visible, and a short visual description. Separate exact sound matches from similar audio, remixes, sped-up/slowed edits and unrelated uses. Never invent results or claim the sound is trending without current evidence.",
      "Do not download, copy or reuse third-party video files. Build a shortlist of references and identify creator-authorised or licensed footage alternatives. Ask the creator to upload their own clips or obtain creator permission before adding any source to the editing timeline.",
      "After discovery, propose a 9:16 montage shot order with smooth beat-aligned transitions. Do not claim footage was imported or the final video rendered."
    ].join("\n");
    onSendToChat?.(brief);
    setExportMessage("NYX is researching public posts for this sound. Results are references only; upload authorised footage to use it in your edit.");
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
      "REAL ARTIST MUSIC REQUEST: " + [musicArtist.trim(), musicTrack.trim()].filter(Boolean).join(" — ") + (musicArtist.trim() || musicTrack.trim() ? "" : "Find a real released track that fits the creator brief"),
      "Official artist / track source: " + (musicSourceLink.trim() || "NYX should locate and verify the official source if live research is available") + ".",
      "Music treatment: " + musicTreatment + "; start at " + musicStart + "s; fade in " + musicFadeIn + "s; fade out " + musicFadeOut + "s; background volume " + musicVolume + "%.",
      "Music rights status: " + musicRights + ". Do not assume slowed/sped-up audio or artist credit makes reuse lawful. If not cleared, use the track as a reference and show platform-approved/licensed alternatives.",
      "Delivery title: " + (projectTitle.trim() || "Not specified") + "; captions: " + (captionDirection.trim() || "NYX propose readable captions if useful") + "; colour: " + colourDirection + "; resolution: " + exportResolution + "; frame rate: " + exportFrameRate + " fps; container: MP4.",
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
        <div className="nyx-media-music-panel">
          <strong>Real artist music & sound direction</strong>
          <p>Ask NYX to find a real released song, or enter the artist and track you already have in mind.</p>
          <div className="nyx-media-two-col">
            <label className="nyx-media-field"><span>Artist</span><input value={musicArtist} onChange={event => setMusicArtist(event.target.value)} placeholder="Artist name (optional)" /></label>
            <label className="nyx-media-field"><span>Song title</span><input value={musicTrack} onChange={event => setMusicTrack(event.target.value)} placeholder="Track title (optional)" /></label>
          </div>
          <label className="nyx-media-field"><span>Official artist / track link (optional)</span><input value={musicSourceLink} onChange={event => setMusicSourceLink(event.target.value)} placeholder="Paste the artist's official track or release link" /></label>
          <div className="nyx-media-two-col">
            <label className="nyx-media-field"><span>Playback treatment</span><select value={musicTreatment} onChange={event => setMusicTreatment(event.target.value)}><option value="original">Original speed / as released</option><option value="slowed_reverb">Slowed + reverb</option><option value="sped_up">Sped up</option><option value="instrumental">Instrumental version</option><option value="specific_section">Use a selected section</option></select></label>
            <label className="nyx-media-field"><span>Rights status</span><select value={musicRights} onChange={event => setMusicRights(event.target.value)}><option value="reference_only">Reference / not cleared yet</option><option value="creator_has_permission">I have permission or a licence</option><option value="platform_approved">Use through an approved platform music library</option></select></label>
          </div>
          <div className="nyx-media-four-col">
            <label className="nyx-media-field"><span>Start (seconds)</span><input type="number" min="0" step="1" value={musicStart} onChange={event => setMusicStart(Math.max(0, Number(event.target.value) || 0))} /></label>
            <label className="nyx-media-field"><span>Fade in</span><input type="number" min="0" max="20" step="0.5" value={musicFadeIn} onChange={event => setMusicFadeIn(Math.max(0, Number(event.target.value) || 0))} /></label>
            <label className="nyx-media-field"><span>Fade out</span><input type="number" min="0" max="20" step="0.5" value={musicFadeOut} onChange={event => setMusicFadeOut(Math.max(0, Number(event.target.value) || 0))} /></label>
            <label className="nyx-media-field"><span>Volume %</span><input type="number" min="0" max="100" value={musicVolume} onChange={event => setMusicVolume(Math.max(0, Math.min(100, Number(event.target.value) || 0)))} /></label>
          </div>
          <small>NYX should credit the artist and link to official music. Attribution, exposure and audio effects do not replace permission to use a recording.</small>
        </div>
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
          <small>NYX searches publicly indexed references where available. Direct platform API access and permission to reuse footage are separate requirements.</small>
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
          <textarea value={notes} onChange={event => setNotes(event.target.value)} placeholder="Transitions, pacing, order of destinations, duration..." />
        </label>
        <div className="nyx-media-delivery-panel">
          <strong>Editing & delivery brief</strong>
          <div className="nyx-media-two-col">
            <label className="nyx-media-field"><span>Video title</span><input value={projectTitle} onChange={event => setProjectTitle(event.target.value)} placeholder="Optional title" /></label>
            <label className="nyx-media-field"><span>Colour direction</span><select value={colourDirection} onChange={event => setColourDirection(event.target.value)}><option value="natural">Natural / true-to-life</option><option value="cinematic_warm">Cinematic warm</option><option value="cool_film">Cool film look</option><option value="high_contrast">High contrast</option><option value="monochrome">Black and white</option></select></label>
          </div>
          <label className="nyx-media-field"><span>Captions / subtitles</span><input value={captionDirection} onChange={event => setCaptionDirection(event.target.value)} placeholder="e.g. English subtitles, destination names, no captions" /></label>
          <div className="nyx-media-two-col">
            <label className="nyx-media-field"><span>Target resolution</span><select value={exportResolution} onChange={event => setExportResolution(event.target.value)}><option value="720p">720p</option><option value="1080p">1080p</option><option value="4K">4K</option></select></label>
            <label className="nyx-media-field"><span>Frame rate</span><select value={exportFrameRate} onChange={event => setExportFrameRate(event.target.value)}><option value="24">24 fps</option><option value="25">25 fps</option><option value="30">30 fps</option><option value="60">60 fps</option></select></label>
          </div>
        </div>
        <button className="nyx-media-submit" type="submit">Prepare montage with NYX →</button>
      </form>

      <VideoRetrievalEngine projectId={projectId} onImported={() => onSaveProject?.()} />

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


      <FilmTimelineEditor assets={projectAssets} projectId={projectId} onSaveExport={onSaveExport} onSaveAudio={onSaveAudio} onSaveProject={onSaveProject} musicSettings={{ startAt: musicStart, fadeIn: musicFadeIn, fadeOut: musicFadeOut, volume: musicVolume }} />

      <div className="nyx-media-video-engine">
        <div className="nyx-media-assets-head"><div><strong>Generate a video with NYX</strong><small>Type what you want to see. NYX sends the approved prompt to its connected video engine.</small></div></div>
        <label className="nyx-media-field"><span>Describe the video</span><textarea value={videoPrompt} onChange={event => setVideoPrompt(event.target.value)} maxLength={1000} placeholder="A cinematic aerial journey over Zanzibar at golden hour, realistic coastlines, smooth camera movement..." /></label>
        <div className="nyx-media-two-col">
          <label className="nyx-media-field"><span>Duration</span><select value={videoDuration} onChange={event => setVideoDuration(Number(event.target.value))}>{[3,5,10,15,20,25,30].map(value => <option key={value} value={value}>{value} seconds</option>)}</select></label>
          <label className="nyx-media-field"><span>Format</span><select value={videoFormat} onChange={event => setVideoFormat(event.target.value)}><option value="720:1280">Vertical · 9:16</option><option value="1280:720">Landscape · 16:9</option></select></label>
        </div>
        <button type="button" className="nyx-media-submit" onClick={checkRunwayConnection} disabled={videoBusy || !projectId}>{videoBusy ? "Checking..." : "Verify Runway connection (free check)"}</button>
        {runwayConnectionStatus && <p className="nyx-media-export-message">{runwayConnectionStatus}</p>}
        <button type="button" className="nyx-media-submit" onClick={requestVideoEstimate} disabled={videoBusy || !projectId}>{videoBusy ? "Checking engine..." : "Prepare video & show credit estimate"}</button>
        {videoEstimate && <div className="nyx-media-approval"><strong>Creator approval required</strong><p>{videoEstimate.model || "Video model"} · {videoEstimate.resolution || "720p"} · {videoEstimate.duration}s · estimated {videoEstimate.estimatedCredits} credits.</p><p>No generation starts until you approve this estimate.</p><button type="button" onClick={approveAndGenerate} disabled={videoBusy}>Approve {videoEstimate.estimatedCredits} credits & create video</button><button type="button" onClick={() => setVideoEstimate(null)} disabled={videoBusy}>Cancel</button></div>}
        {videoTask && <div className="nyx-media-video-result"><strong>Your video task</strong><p>{videoStatus || videoTask.status || "Queued"} · Task tracked in this NYX project.</p><button type="button" onClick={checkVideoStatus} disabled={videoBusy}>{videoBusy ? "Checking..." : "Check generation status"}</button>
          {(videoTask.result?.output || []).map((url,index) => typeof url === "string" && <div key={index} className="nyx-media-generated-video"><video src={url} controls playsInline /><a href={url} target="_blank" rel="noreferrer">Open / save generated video</a></div>)}
          <small>When generation succeeds, the video link appears here. The task is saved in project records; the video file is not yet copied into Project Files. Download it while the provider link is available.</small>
        </div>}
        {recentVideoTasks.length > 0 && <div className="nyx-media-saved-tasks"><strong>Recent videos in this project</strong>{recentVideoTasks.map(task => <div key={task.id}><span>{task.title || "Generated video"} · {task.status || "queued"}</span><button type="button" onClick={() => { setVideoTask(task); setVideoStatus(task.result?.runwayStatus || task.status || "Saved task loaded."); }}>Open task</button></div>)}</div>}
        {videoError && <p className="nyx-media-error">{videoError}</p>}
        <p className="nyx-media-footnote">This uses Runway Kling 4.0 and may consume credits. Kling 4.0 can generate a multi-shot sequence with native audio when the prompt describes shot order and timing. This does not automatically edit your uploaded clips together or mix the specific artist song you selected; those still need a connected editing and music-render workflow.</p>
      </div>

      <div className="nyx-media-connectivity">
        <strong>Engine connection status</strong>
        <p><b>Connected in this workspace:</b> NYX project media library and montage-brief handoff.</p>
        <p><b>Requires provider approval and credentials:</b> TikTok discovery, Instagram media discovery, YouTube search/import, X search, Pinterest discovery and licensed-stock provider APIs.</p>
        <p><b>Built-in editor:</b> photo/video assembly, trim and split, clip reordering, cut/crossfade/wipe/zoom transitions, title and subtitle overlays, colour looks, beat estimation, separate music/dialogue/SFX tracks with timing, fades and volume, browser rendering, preview and automatic save to Project Files. MP4 is used only when supported by the browser; otherwise export falls back to WebM. Runway generation remains a separate tool.</p>
        <p>Public availability is not reuse permission. Only use media the creator owns, has licensed or has explicit permission to reuse.</p>
      </div>
    </section>
  );
}
