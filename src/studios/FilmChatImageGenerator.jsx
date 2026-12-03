import React, { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";

export default function FilmChatImageGenerator({ request, projectId, assets = [], onSaveImage }) {
  const [prompt, setPrompt] = useState("");
  const [estimate, setEstimate] = useState(null);
  const [task, setTask] = useState(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [referenceAssetIds, setReferenceAssetIds] = useState([]);
  const [likenessConsent, setLikenessConsent] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pollFailures, setPollFailures] = useState(0);
  const requestIdRef = useRef("");

  useEffect(() => {
    if (request?.mode !== "image-generation" || !request?.id || !request?.prompt || requestIdRef.current === request.id) return;
    requestIdRef.current = request.id;
    setPrompt(String(request.prompt));
    setTask(null);
    setEstimate(null);
    setStatus("");
    setError("");
    setSaved(false);
    setReferenceAssetIds([]);
    setLikenessConsent(false);
    (async () => {
      if (!projectId) { setError("Create or select a NYX project before generating an image."); return; }
      setBusy(true);
      try {
        const { data, error: invokeError } = await supabase.functions.invoke("nyx-core", {
          body: { action: "image_generate", studioId: "film", projectId, promptText: String(request.prompt).trim(), confirmed: false }
        });
        if (invokeError) throw invokeError;
        if (!data?.requiresConfirmation) throw new Error(data?.error || data?.message || "NYX could not prepare image generation.");
        setEstimate(data);
      } catch (err) { setError(err.message || "Image generation could not be prepared."); }
      finally { setBusy(false); }
    })();
  }, [request?.id, projectId]);

  async function generate() {
    if (!estimate || !projectId || busy) return;
    if (referenceAssetIds.length && !likenessConsent) {
      setError("Confirm you have permission to use any real person's likeness in the selected reference images, or remove those references.");
      return;
    }
    setBusy(true); setError(""); setStatus("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("nyx-core", {
        body: {
          action: "image_generate", studioId: "film", projectId,
          promptText: prompt.trim(), ratio: "1024:1024",
          referenceAssetIds, confirmed: true
        }
      });
      if (invokeError) throw invokeError;
      if (!data?.success || !data?.task?.id) throw new Error(data?.error || data?.message || "The image provider did not return a task.");
      setTask(data.task);
      setEstimate(null);
      setStatus(data.message || "Image generation started.");
      setPollFailures(0);
    } catch (err) { setError(err.message || "Image generation could not start."); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    if (!task?.id || !projectId) return undefined;
    const terminal = String(task.result?.runwayStatus || "").toUpperCase();
    if (["SUCCEEDED", "FAILED", "CANCELLED"].includes(terminal) || pollFailures >= 6) return undefined;
    let cancelled = false;
    let timer;
    const poll = async () => {
      try {
        const { data, error: invokeError } = await supabase.functions.invoke("nyx-core", {
          body: { action: "video_status", studioId: "film", projectId, taskId: task.id }
        });
        if (invokeError) throw invokeError;
        if (!data?.success) throw new Error(data?.error || "Image status check failed.");
        if (cancelled) return;
        setPollFailures(0);
        setTask(current => current?.id === task.id ? {
          ...current,
          status: data.nyxStatus || data.status,
          result: { ...(current.result || {}), runwayStatus: data.status, output: data.output || [] }
        } : current);
        setStatus(data.message || data.status || "Image status updated.");
        if (!["SUCCEEDED", "FAILED", "CANCELLED"].includes(String(data.status || "").toUpperCase())) timer = setTimeout(poll, 7000);
      } catch (err) {
        if (!cancelled) {
          setPollFailures(count => count + 1);
          setError("Image status check failed: " + (err.message || "unknown error") + ". NYX will retry.");
          timer = setTimeout(poll, 12000);
        }
      }
    };
    timer = setTimeout(poll, 7000);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [task?.id, task?.result?.runwayStatus, projectId, pollFailures]);

  const outputUrl = (task?.result?.output || []).find(value => typeof value === "string" && /^https:\/\//i.test(value));
  const terminal = String(task?.result?.runwayStatus || "").toUpperCase();

  async function saveImage() {
    if (!task?.id || terminal !== "SUCCEEDED" || saving || saved) return;
    setSaving(true); setError("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("nyx-core", {
        body: { action: "image_save", studioId: "film", projectId, taskId: task.id }
      });
      if (invokeError) throw invokeError;
      if (!data?.success || !data?.saved) throw new Error(data?.error || "NYX could not save the image.");
      setSaved(true);
      setStatus(data.message || "Image saved to Project Files.");
      if (onSaveImage) await onSaveImage();
    } catch (err) { setError(err.message || "The image could not be saved."); }
    finally { setSaving(false); }
  }

  const imageReferences = assets.filter(asset => asset.asset_type === "image" && asset.signedUrl);
  return (
    <section className="nyx-film-inline-generator" aria-live="polite">
      <strong>NYX visual creation</strong>
      <p style={{ whiteSpace: "pre-wrap" }}>{prompt}</p>
      {imageReferences.length > 0 && !task && (
        <details className="nyx-media-approval">
          <summary>Use saved character, animal, object or location references</summary>
          <p>Choose up to four saved images to guide the new visual. Reference guidance helps, but does not guarantee identical faces or details in every generated image.</p>
          {imageReferences.map(asset => (
            <label key={asset.id} style={{ display: "flex", alignItems: "center", gap: 8, margin: "8px 0" }}>
              <input type="checkbox" checked={referenceAssetIds.includes(asset.id)} disabled={!referenceAssetIds.includes(asset.id) && referenceAssetIds.length >= 4}
                onChange={event => setReferenceAssetIds(current => event.target.checked ? [...current, asset.id] : current.filter(id => id !== asset.id))} />
              <img src={asset.signedUrl} alt="" style={{ width: 42, height: 42, objectFit: "cover", borderRadius: 6 }} />
              <span>{asset.file_name}</span>
            </label>
          ))}
          {referenceAssetIds.length > 0 && (
            <label style={{ display: "flex", gap: 8, alignItems: "flex-start", marginTop: 8 }}>
              <input type="checkbox" checked={likenessConsent} onChange={event => setLikenessConsent(event.target.checked)} />
              <span>I have permission to use any real person's likeness in these references.</span>
            </label>
          )}
        </details>
      )}
      {estimate && (
        <div style={{ marginTop: 12 }}>
          <p>Provider: Runway · Model: Gen-4 Image Turbo · Square image. This is a paid generation and will use Runway credits. The exact provider estimate is not available before submission.</p>
          <button type="button" disabled={busy} onClick={generate}>{busy ? "Starting…" : "Confirm and generate image"}</button>
        </div>
      )}
      {busy && !estimate && <p>Preparing image generation…</p>}
      {status && <p>{status}</p>}
      {task && terminal === "SUCCEEDED" && outputUrl && (
        <div style={{ marginTop: 12 }}>
          <img src={outputUrl} alt="NYX generated visual" style={{ display: "block", width: "100%", maxWidth: 520, borderRadius: 12 }} />
          <button type="button" disabled={saving || saved} onClick={saveImage}>{saved ? "Saved to Project Files" : saving ? "Saving…" : "Save image to Project Files"}</button>
        </div>
      )}
      {task && terminal === "FAILED" && <p>The provider failed to generate this image. No finished image is available.</p>}
      {error && <p role="alert" style={{ color: "#ff9c9c" }}>{error}</p>}
    </section>
  );
}
