import React, { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";

function durationFromPrompt(prompt) {
  const seconds = prompt.match(/\b(\d{1,2})[\s-]*(?:seconds?|secs?|s)\b/i);
  const minutes = prompt.match(/\b(\d{1,2})[\s-]*(?:minutes?|mins?)\b/i);
  const value = seconds ? Number(seconds[1]) : minutes ? Number(minutes[1]) * 60 : 5;
  return Math.min(30, Math.max(3, value));
}

export default function FilmChatVideoGenerator({ request, projectId, onSaveVideo }) {
  const [prompt, setPrompt] = useState("");
  const [duration, setDuration] = useState(5);
  const [ratio, setRatio] = useState("720:1280");
  const [estimate, setEstimate] = useState(null);
  const [task, setTask] = useState(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saveMessage, setSaveMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [pollFailures, setPollFailures] = useState(0);
  const savedTaskRef = useRef("");
  const savingTaskRef = useRef("");

  async function prepareVideo(nextPrompt, nextDuration, nextRatio) {
    if (!projectId || !nextPrompt.trim()) return;
    setBusy(true); setError(""); setEstimate(null); setTask(null); setStatus(""); setSaveMessage("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("nyx-core", {
        body: { action: "video_generate", studioId: "film", projectId, promptText: nextPrompt.trim(), duration: nextDuration, ratio: nextRatio, confirmed: false, approvedCredits: 0 }
      });
      if (invokeError) throw invokeError;
      if (data?.requiresConfirmation) setEstimate(data);
      else throw new Error(data?.message || data?.error || "NYX could not prepare a video estimate.");
    } catch (err) { setError(err.message || "Could not estimate this video."); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    if (!request?.id || !request?.prompt) return;
    const nextPrompt = String(request.prompt);
    const nextDuration = durationFromPrompt(nextPrompt);
    const nextRatio = /\b(landscape|horizontal|16:9)\b/i.test(nextPrompt) ? "1280:720" : "720:1280";
    setPrompt(nextPrompt); setDuration(nextDuration); setRatio(nextRatio);
    prepareVideo(nextPrompt, nextDuration, nextRatio);
  }, [request?.id, projectId]);

  async function approveAndGenerate() {
    if (!estimate || !projectId || busy) return;
    setBusy(true); setError(""); setSaveMessage("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("nyx-core", {
        body: { action: "video_generate", studioId: "film", projectId, promptText: prompt.trim(), duration, ratio, confirmed: true, approvedCredits: estimate.estimatedCredits }
      });
      if (invokeError) throw invokeError;
      if (!data?.success || !data?.task?.id) throw new Error(data?.message || data?.error || "The video provider did not return a task.");
      setTask(data.task); setStatus("Generation started. NYX is checking its progress."); setEstimate(null); setPollFailures(0);
    } catch (err) { setError(err.message || "Video generation could not start."); }
    finally { setBusy(false); }
  }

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

  async function saveGeneratedVideo() {
    if (!task?.id || savingTaskRef.current === task.id || savedTaskRef.current === task.id || terminalStatus !== "SUCCEEDED") return;
    savingTaskRef.current = task.id;
    setSaving(true); setSaveMessage(""); setError("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("nyx-core", {
        body: { action: "video_save", studioId: "film", projectId, taskId: task.id }
      });
      if (invokeError) throw invokeError;
      if (!data?.success || !data?.saved) throw new Error(data?.error || "NYX could not save this video.");
      savedTaskRef.current = task.id;
      setSaveMessage(data.message || "Saved to this NYX project's Files.");
      if (onSaveVideo) await onSaveVideo();
    } catch (err) {
      setError("The video is ready, but NYX could not save it to Project Files: " + (err.message || "save failed"));
    } finally {
      savingTaskRef.current = "";
      setSaving(false);
    }
  }

  useEffect(() => {
    if (terminalStatus === "SUCCEEDED" && task?.id && savedTaskRef.current !== task.id && savingTaskRef.current !== task.id) {
      saveGeneratedVideo();
    }
  }, [terminalStatus, task?.id]);

  if (!request?.id) return null;
  return (
    <section className="nyx-film-inline-generator" aria-live="polite">
      <strong>NYX video creation</strong>
      <p>{prompt}</p>
      {estimate && (
        <div className="nyx-media-approval">
          <strong>Review before spending credits</strong>
          <p>{estimate.model || "Kling 4.0"} · {estimate.resolution || "720p"} · {duration} seconds · estimated {estimate.estimatedCredits} credits.</p>
          <p>No credits will be used unless you approve this render.</p>
          <button type="button" onClick={approveAndGenerate} disabled={busy}>Approve {estimate.estimatedCredits} credits & generate</button>
          <button type="button" onClick={() => { setEstimate(null); setStatus("Generation cancelled. No credits were used."); }}>Cancel</button>
        </div>
      )}
      {busy && <p>Preparing or starting your video…</p>}
      {status && <p>{status}</p>}
      {task && !outputUrl && terminalStatus !== "FAILED" && <p>Generation task: {task.status || "processing"}. NYX will check again automatically.</p>}
      {pollFailures >= 6 && (
        <div>
          <p>Automatic status checks paused after repeated errors. Your generation task remains saved; do not submit another render yet.</p>
          <button type="button" onClick={() => { setError(""); setPollFailures(0); }}>Retry status checks</button>
        </div>
      )}
      {terminalStatus === "FAILED" && <p>Runway reported that this generation failed. Check the error before retrying; avoid submitting a duplicate render.</p>}
      {terminalStatus === "SUCCEEDED" && !outputUrl && <p>Runway marked this task complete but did not return a playable video link. NYX has not submitted another render, so you will not be charged twice by an automatic retry.</p>}
      {outputUrl && (
        <div className="nyx-film-inline-preview">
          <strong>Your generated video</strong>
          <video src={outputUrl} controls playsInline preload="metadata" />
          <a href={outputUrl} target="_blank" rel="noreferrer">Open / download video</a>
          <button type="button" onClick={saveGeneratedVideo} disabled={saving || savedTaskRef.current === task.id}>{saving ? "Saving securely…" : savedTaskRef.current === task.id ? "Saved to Project Files" : "Save to Project Files"}</button>
          {saveMessage && <p>{saveMessage}</p>}
        </div>
      )}
      {error && <p className="nyx-media-error">{error}</p>}
      <small>AI video generation uses provider credits. NYX requests your approval before every paid render. Normal editing of your own uploaded media does not use Runway generation credits.</small>
    </section>
  );
}
