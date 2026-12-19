import React, { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { buildFilmVideoSceneQueue } from "./FilmVideoProductionQueue.js";

function durationFromPrompt(prompt) {
  const seconds = prompt.match(/\b(\d{1,4})[\s-]*(?:seconds?|secs?|s)\b/i);
  const minutes = prompt.match(/\b(\d{1,3})[\s-]*(?:minutes?|mins?)\b/i);
  const value = seconds ? Number(seconds[1]) : minutes ? Number(minutes[1]) * 60 : 5;
  return Math.min(1800, Math.max(3, value));
}

export default function FilmChatVideoGenerator({ request, approvalRequest = null, projectId, assets = [], onSaveVideo }) {
  const [prompt, setPrompt] = useState("");
  const [generatedPrompt, setGeneratedPrompt] = useState("");
  const [duration, setDuration] = useState(5);
  const [ratio, setRatio] = useState("720:1280");
  const [estimate, setEstimate] = useState(null);
  const [sceneQueue, setSceneQueue] = useState([]);
  const [sceneIndex, setSceneIndex] = useState(0);
  const [queueId, setQueueId] = useState("");
  const [batchApproved, setBatchApproved] = useState(false);
  const [task, setTask] = useState(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saveMessage, setSaveMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [pollFailures, setPollFailures] = useState(0);
  const [referenceAssetIds, setReferenceAssetIds] = useState([]);
  const [actorReferenceConsent, setActorReferenceConsent] = useState(false);
  const [inspection, setInspection] = useState(null);
  const [inspectionStatus, setInspectionStatus] = useState("");
  const [inspectionBusy, setInspectionBusy] = useState(false);
  const [creatorApproved, setCreatorApproved] = useState(false);
  const inspectionStartedRef = useRef("");
  const savedTaskRef = useRef("");
  const savingTaskRef = useRef("");
  const approvalStartedRef = useRef("");

  async function prepareVideo(nextQueue) {
    if (!projectId || !Array.isArray(nextQueue) || !nextQueue.length) return;
    setBusy(true); setError(""); setEstimate(null); setTask(null); setStatus(""); setSaveMessage(""); setInspection(null); setInspectionStatus(""); setCreatorApproved(false); setBatchApproved(false);
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("nyx-core", {
        body: { action: "video_estimate_batch", studioId: "film", projectId, durations: nextQueue.map(scene => scene.duration) }
      });
      if (invokeError) throw invokeError;
      if (!data?.success || !Array.isArray(data.sceneEstimates) || data.sceneEstimates.length !== nextQueue.length) {
        throw new Error(data?.message || data?.error || "NYX could not estimate every directed video shot.");
      }
      setEstimate(data);
    } catch (err) { setError(err.message || "Could not estimate this film."); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    if (request?.mode !== "ai-generation" || !request?.id || !request?.prompt) return;
    setSceneQueue([]);
    setEstimate(null);
    setTask(null);
    setBatchApproved(false);
    setSceneIndex(0);
    setReferenceAssetIds([]);
    setActorReferenceConsent(false);
    setError("");
    try {
      const nextPrompt = String(request.prompt);
      const nextRatio = request.aspectRatio === "16:9" || request.aspectRatio === "1280:720" || /\b(landscape|horizontal|16:9)\b/i.test(nextPrompt) ? "16:9" : "9:16";
      const nextQueue = buildFilmVideoSceneQueue({
        prompt: nextPrompt,
        scenePlan: request.scenePlan,
        targetDuration: request.targetDuration || durationFromPrompt(nextPrompt),
        characterBible: request.characterBible,
        locationBible: request.locationBible,
        propBible: request.propBible,
        aspectRatio: nextRatio
      });
      setSceneQueue(nextQueue);
      setSceneIndex(0);
      setQueueId(request.id);
      setPrompt(nextQueue[0].prompt);
      setDuration(nextQueue[0].duration);
      setRatio(nextQueue[0].ratio);
      prepareVideo(nextQueue);
    } catch (err) {
      setError(err.message || "NYX could not prepare the director's video shot list.");
    }
  }, [request?.id, projectId]);

  async function startScene(index) {
    const scene = sceneQueue[index];
    const sceneEstimate = estimate?.sceneEstimates?.[index];
    if (!scene || !sceneEstimate || !projectId) throw new Error("NYX is missing the approved estimate for this shot.");
    setBusy(true); setError(""); setSaveMessage("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("nyx-core", {
        body: {
          action: "video_generate", studioId: "film", projectId,
          promptText: scene.prompt, duration: scene.duration, ratio: scene.ratio,
          referenceAssetIds, confirmed: true, approvedCredits: sceneEstimate.estimatedCredits,
          queueId, sceneIndex: index, sceneId: scene.sceneId, sceneTitle: scene.title, shotCount: sceneQueue.length
        }
      });
      if (invokeError) throw invokeError;
      if (!data?.success || !data?.task?.id) throw new Error(data?.message || data?.error || "The video provider did not return a task.");
      setGeneratedPrompt(scene.prompt);
      setPrompt(scene.prompt); setDuration(scene.duration); setRatio(scene.ratio);
      setTask(data.task);
      setStatus("Generating shot " + (index + 1) + " of " + sceneQueue.length + ": " + scene.title + ".");
      setPollFailures(0); setInspection(null); setInspectionStatus(""); setCreatorApproved(false);
    } catch (err) {
      setError(err.message || "Video generation could not start.");
      throw err;
    } finally { setBusy(false); }
  }

  async function approveAndGenerate() {
    if (!estimate || !projectId || busy || !sceneQueue.length) return;
    if (referenceAssetIds.length && !actorReferenceConsent) {
      setError("Please confirm that you have permission to use any real person's likeness shown in the selected reference images. You can also continue without reference images.");
      return;
    }
    setBatchApproved(true);
    try { await startScene(0); }
    catch { setBatchApproved(false); }
  }

  // Chat approvals are routed here instead of being sent back to the planner.
  // Keep approval pending while the estimate loads, then start the exact queue once.
  useEffect(() => {
    if (!approvalRequest?.nonce || approvalRequest.requestId !== request?.id ||
        !estimate || busy || batchApproved ||
        approvalStartedRef.current === String(approvalRequest.nonce)) return;
    approvalStartedRef.current = String(approvalRequest.nonce);
    void approveAndGenerate();
  }, [approvalRequest?.nonce, approvalRequest?.requestId, request?.id, estimate, busy, batchApproved]);

  useEffect(() => {
    if (!task?.id || !projectId) return undefined;
    const current = String(task.result?.runwayStatus || task.status || "").toUpperCase();
    if (["SUCCEEDED", "FAILED", "CANCELLED", "COMPLETED"].includes(current) || pollFailures >= 6) return undefined;
    let cancelled = false;
    let timer;
    const poll = async () => {
      try {
        const { data, error: invokeError } = await supabase.functions.invoke("nyx-core", {
          body: { action: "video_status", studioId: "film", projectId, taskId: task.id }
        });
        if (invokeError) throw invokeError;
        if (!data?.success) throw new Error(data?.message || data?.error || "Video status check failed.");
        if (cancelled) return;
        setPollFailures(0);
        const updated = { ...task, status: data.nyxStatus || data.status, result: { ...(task.result || {}), runwayStatus: data.status, output: data.output || [] } };
        setTask(updated); setStatus(data.message || data.status || "Video status updated.");
        const nextStatus = String(data.status || "").toUpperCase();
        if (!["SUCCEEDED", "FAILED", "CANCELLED"].includes(nextStatus)) timer = setTimeout(poll, 7000);
      } catch (err) {
        if (!cancelled) {
          setPollFailures(count => count + 1);
          setError("Status check failed: " + (err.message || "unknown error") + ". NYX will retry a limited number of times.");
          timer = setTimeout(poll, 12000);
        }
      }
    };
    timer = setTimeout(poll, 7000);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [task?.id, task?.status, task?.result?.runwayStatus, projectId, pollFailures]);

  const outputUrl = (task?.result?.output || []).find(value => typeof value === "string" && /^https:\/\//i.test(value));
  const terminalStatus = String(task?.result?.runwayStatus || "").toUpperCase();

  async function inspectGeneratedVideo() {
    if (!outputUrl || !task?.id || inspectionBusy) return;
    setInspectionBusy(true);
    setInspectionStatus("Analysing 12 moments across the video, checking characters, action and continuity…");
    setError("");
    try {
      const video = document.createElement("video");
      video.crossOrigin = "anonymous";
      video.muted = true;
      video.preload = "auto";
      video.src = outputUrl;
      await new Promise((resolve, reject) => {
        video.onloadedmetadata = resolve;
        video.onerror = () => reject(new Error("The generated video could not be opened for analysis. The shot remains unreviewed."));
        video.load();
      });
      if (!Number.isFinite(video.duration) || video.duration < 0.5) throw new Error("The generated video has no usable duration for analysis.");
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 512 / (video.videoWidth || 512));
      canvas.width = Math.max(1, Math.round((video.videoWidth || 960) * scale));
      canvas.height = Math.max(1, Math.round((video.videoHeight || 540) * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("This browser could not prepare video frames for analysis.");
      const frames = [];
      const frameTimes = [];
      for (let index = 0; index < 12; index += 1) {
        const fraction = 0.04 + (0.92 * index / 11);
        const time = Math.min(Math.max(0.05, video.duration * fraction), Math.max(0, video.duration - 0.05));
        await new Promise((resolve, reject) => {
          const onSeeked = () => { video.removeEventListener("error", onError); resolve(); };
          const onError = () => { video.removeEventListener("seeked", onSeeked); reject(new Error("A video moment could not be sampled.")); };
          video.addEventListener("seeked", onSeeked, { once: true });
          video.addEventListener("error", onError, { once: true });
          video.currentTime = time;
        });
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        frames.push(canvas.toDataURL("image/jpeg", 0.55));
        frameTimes.push(time);
      }
      const { data, error: invokeError } = await supabase.functions.invoke("nyx-core", {
        body: { action: "video_inspect", studioId: "film", projectId, taskId: task.id, frames, frameTimes }
      });
      if (invokeError) throw invokeError;
      if (!data?.success || !data?.inspection) throw new Error(data?.error || "The visual inspector did not return a report.");
      setInspection(data.inspection);
      setInspectionStatus(data.message || "Visual inspection complete.");
      setTask(current => current?.id === task.id ? { ...current, status: data.inspection.verdict === "PASS" ? "completed" : "needs_review", result: { ...(current.result || {}), visualInspection: data.inspection } } : current);
    } catch (err) {
      setInspectionStatus("Inspection unavailable — this shot remains unreviewed. " + (err.message || "Frame inspection failed."));
      setInspection({ verdict: "NEEDS_REVIEW", report: { limitations: ["Automated visual inspection could not complete. Creator review is required."] } });
    } finally {
      setInspectionBusy(false);
    }
  }

  useEffect(() => {
    if (terminalStatus !== "SUCCEEDED" || !task?.id || !outputUrl || inspectionStartedRef.current === task.id) return;
    inspectionStartedRef.current = task.id;
    inspectGeneratedVideo();
  }, [terminalStatus, task?.id, outputUrl]);

  async function saveGeneratedVideo(forceCreatorApproval = false) {
    if (!task?.id || savingTaskRef.current === task.id || savedTaskRef.current === task.id || terminalStatus !== "SUCCEEDED" || (inspection?.verdict !== "PASS" && !creatorApproved && !forceCreatorApproval)) return;
    savingTaskRef.current = task.id;
    setSaving(true); setSaveMessage(""); setError("");
    let fileSaved = false;
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("nyx-core", {
        body: { action: "video_save", studioId: "film", projectId, taskId: task.id, creatorApproved: forceCreatorApproval || creatorApproved, inspectionVerdict: inspection?.verdict || "UNAVAILABLE" }
      });
      if (invokeError) throw invokeError;
      if (!data?.success || !data?.saved) throw new Error(data?.error || "NYX could not save this video.");
      savedTaskRef.current = task.id;
      fileSaved = true;
      setSaveMessage(data.message || "Saved to this NYX project's Files.");
      if (onSaveVideo) await onSaveVideo(data.asset || null, duration, generatedPrompt || prompt, {
        queueId, sceneIndex, totalScenes: sceneQueue.length,
        sceneId: sceneQueue[sceneIndex]?.id,
        sceneTitle: sceneQueue[sceneIndex]?.title,
        isLast: sceneIndex === sceneQueue.length - 1
      });
      if (sceneIndex + 1 < sceneQueue.length) {
        const nextIndex = sceneIndex + 1;
        setSceneIndex(nextIndex);
        setTask(null);
        setStatus("Shot " + (sceneIndex + 1) + " saved. Preparing shot " + (nextIndex + 1) + " of " + sceneQueue.length + ".");
        await startScene(nextIndex);
      } else {
        setStatus("All " + sceneQueue.length + " directed video shots are generated, inspected and saved. NYX is handing the complete footage sequence to the editor.");
      }
    } catch (err) {
      setError(fileSaved
        ? "The video is saved in Project Files, but NYX could not hand it to the Film editor: " + (err.message || "editor handoff failed")
        : "The video is ready, but NYX could not save it to Project Files: " + (err.message || "save failed"));
    } finally {
      savingTaskRef.current = "";
      setSaving(false);
    }
  }

  // After the creator approves the complete batch estimate, automatically
  // save every shot that passes visual inspection and advance the queue. A
  // failed or uncertain inspection still pauses for creator review.
  useEffect(() => {
    if (!batchApproved || terminalStatus !== "SUCCEEDED" || !outputUrl ||
        inspection?.verdict !== "PASS" || !task?.id || saving ||
        savedTaskRef.current === task.id || savingTaskRef.current === task.id) return;
    void saveGeneratedVideo();
  }, [batchApproved, terminalStatus, outputUrl, inspection?.verdict, task?.id, saving, sceneIndex]);

  if (request?.mode !== "ai-generation" || !request?.id) return null;
  return (
    <section className="nyx-film-inline-generator" aria-live="polite">
      <strong>NYX moving-video production</strong>
      <p>{request?.prompt}</p>
      {sceneQueue.length > 1 && <p>Directed shot {Math.min(sceneIndex + 1, sceneQueue.length)} of {sceneQueue.length} · {sceneQueue.reduce((sum, scene) => sum + scene.duration, 0)} seconds total.</p>}
      {Array.isArray(assets) && assets.some(asset => asset.asset_type === "image" && asset.signedUrl) && (
        <details className="nyx-media-approval">
          <summary>Real actors, AI characters, animals & location references</summary>
          <p>Select approved reference images for real actors, photorealistic AI characters, animals, costumes, props and locations. Up to 8 can guide this shot. For real actors, use their actual recorded footage in the edit to preserve their real performances; an AI reference image alone cannot guarantee an exact likeness.</p>
          {assets.filter(asset => asset.asset_type === "image" && asset.signedUrl).map(asset => (
            <label key={asset.id} style={{ display: "flex", alignItems: "center", gap: 8, margin: "8px 0" }}>
              <input
                type="checkbox"
                checked={referenceAssetIds.includes(asset.id)}
                disabled={!referenceAssetIds.includes(asset.id) && referenceAssetIds.length >= 8}
                onChange={event => setReferenceAssetIds(current => event.target.checked ? [...current, asset.id].slice(0, 8) : current.filter(id => id !== asset.id))}
              />
              <img src={asset.signedUrl} alt="" style={{ width: 42, height: 42, objectFit: "cover", borderRadius: 6 }} />
              <span>{asset.file_name}</span>
            </label>
          ))}
          {referenceAssetIds.length > 0 && (
            <label style={{ display: "flex", alignItems: "flex-start", gap: 8, marginTop: 10, color: "#d9cbe8", fontSize: 12 }}>
              <input type="checkbox" checked={actorReferenceConsent} onChange={event => setActorReferenceConsent(event.target.checked)} />
              <span>If any selected image shows a real, identifiable person, I have their permission to use their likeness in this project.</span>
            </label>
          )}
        </details>
      )}
      {estimate && !batchApproved && (
        <div className="nyx-media-approval">
          <strong>Review before spending credits</strong>
          <p>{estimate.model || "Kling 4.0"} · {estimate.resolution || "720p"} · {estimate.shotCount || sceneQueue.length} moving shots · {estimate.totalDurationSeconds || duration} seconds · estimated {estimate.estimatedCredits} credits total.</p>
          <p>No credits will be used unless you approve the complete film estimate. After approval, NYX generates the directed shots one by one using this approved total.</p>
          <ol>{sceneQueue.map((scene, index) => <li key={scene.id}>{scene.title} · {scene.duration}s</li>)}</ol>
          <button type="button" onClick={approveAndGenerate} disabled={busy}>Approve {estimate.estimatedCredits} credits & generate film</button>
          <button type="button" onClick={() => { setEstimate(null); setStatus("Generation cancelled. No credits were used."); }}>Cancel</button>
        </div>
      )}
      {busy && <p>Preparing or starting your video…</p>}
      {status && <p>{status}</p>}
      {task && !outputUrl && terminalStatus !== "FAILED" && <p>Shot {sceneIndex + 1} of {sceneQueue.length} · generation task: {task.status || "processing"}. NYX will check again automatically.</p>}
      {pollFailures >= 6 && (
        <div>
          <p>Automatic status checks paused after repeated errors. Your generation task remains saved; do not submit another render yet.</p>
          <button type="button" onClick={() => { setError(""); setPollFailures(0); }}>Retry status checks</button>
        </div>
      )}
      {terminalStatus === "FAILED" && <p>Runway reported that this shot failed. The remaining film shots have not been submitted. A new paid attempt requires a fresh cost estimate and your approval.</p>}
      {terminalStatus === "SUCCEEDED" && !outputUrl && <p>Runway marked this task complete but did not return a playable video link. NYX has not submitted another render, so you will not be charged twice by an automatic retry.</p>}
      {inspectionStatus && (
        <div className="nyx-media-approval" role="status">
          <strong>Visual inspection · {inspection?.verdict || "IN PROGRESS"}</strong>
          <p>{inspectionStatus}</p>
          {inspection?.report?.defects?.length > 0 && <ul>{inspection.report.defects.map((defect, index) => <li key={index}>{String(defect)}</li>)}</ul>}
          {inspection?.report?.limitations?.length > 0 && <small>{inspection.report.limitations.map(String).join(" · ")}</small>}
          {inspection?.verdict === "NEEDS_REVIEW" && <button type="button" onClick={inspectGeneratedVideo} disabled={inspectionBusy}>{inspectionBusy ? "Inspecting…" : "Retry visual inspection"}</button>}
        </div>
      )}
      {outputUrl && (
        <div className="nyx-film-inline-preview">
          <strong>Your generated video</strong>
          <video src={outputUrl} controls playsInline preload="metadata" />
          <a href={outputUrl} target="_blank" rel="noreferrer">Open / download video</a>
          <button type="button" onClick={() => saveGeneratedVideo()} disabled={saving || savedTaskRef.current === task.id || (inspection?.verdict !== "PASS" && !creatorApproved)}>{saving ? "Saving securely…" : savedTaskRef.current === task.id ? "Saved to Project Files" : inspection?.verdict === "PASS" ? "Approve shot & save to Project Files" : "Awaiting visual approval"}</button>
          {inspection?.verdict !== "PASS" && savedTaskRef.current !== task.id && (
            <button type="button" onClick={() => { setCreatorApproved(true); saveGeneratedVideo(true); }} disabled={saving}>
              I reviewed this shot — approve & save anyway
            </button>
          )}
          {saveMessage && <p>{saveMessage}</p>}
        </div>
      )}
      {error && <p className="nyx-media-error">{error}</p>}
      <small>AI video generation uses provider credits. NYX requests one approval for the full directed shot list before any paid render begins. Normal editing of your own uploaded media does not use Runway generation credits.</small>
    </section>
  );
}
