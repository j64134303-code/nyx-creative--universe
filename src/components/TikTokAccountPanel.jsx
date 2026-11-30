import React, { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

const panelStyle = {
  marginTop: 24, padding: 18, border: "1px solid rgba(190,151,255,.2)",
  borderRadius: 18, background: "linear-gradient(145deg,#1b1228,#120c1b)", color: "#f5efff"
};
const buttonStyle = {
  minHeight: 42, padding: "10px 15px", borderRadius: 11, border: "1px solid rgba(190,151,255,.3)",
  background: "linear-gradient(135deg,#8756c7,#56318d)", color: "#fff", fontWeight: 700
};
const fieldStyle = {
  width: "100%", padding: 11, marginTop: 7, borderRadius: 10, border: "1px solid rgba(190,151,255,.22)",
  background: "#0e0917", color: "#f5efff"
};
const helpStyle = { color: "#b8a9c8", fontSize: 12, lineHeight: 1.6 };

export default function TikTokAccountPanel({ user }) {
  const [connected, setConnected] = useState(false);
  const [creator, setCreator] = useState(null);
  const [account, setAccount] = useState(null);
  const [file, setFile] = useState(null);
  const [duration, setDuration] = useState(0);
  const [caption, setCaption] = useState("");
  const [privacy, setPrivacy] = useState("");
  const [allowComment, setAllowComment] = useState(false);
  const [allowDuet, setAllowDuet] = useState(false);
  const [allowStitch, setAllowStitch] = useState(false);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [publishId, setPublishId] = useState("");
  const [publishStatus, setPublishStatus] = useState("");

  const invoke = async (name, body = {}) => {
    const { data, error } = await supabase.functions.invoke(name, { body });
    if (error) throw new Error(error.message || "NYX could not reach the TikTok service.");
    if (data?.error || data?.success === false) throw new Error(data.error || "TikTok request failed.");
    return data;
  };

  const loadStatus = async () => {
    if (!user) return;
    const data = await invoke("tiktok-account", { action: "status" });
    setConnected(Boolean(data.connected));
    setAccount(data.account || null);
  };

  const loadCreator = async () => {
    const data = await invoke("tiktok-account", { action: "creator-info" });
    setCreator(data.creator);
    setPrivacy("");
  };

  useEffect(() => {
    if (!user) return;
    const params = new URLSearchParams(window.location.search);
    const result = params.get("tiktok");
    if (result) {
      window.history.replaceState({}, "", window.location.pathname + window.location.hash);
      if (result === "connected") setMessage("TikTok account connected. Loading account details...");
      else setMessage("TikTok connection did not complete. Please try again.");
    }
    loadStatus().catch(error => setMessage(error.message));
  }, [user?.id]);

  useEffect(() => {
    if (connected) loadCreator().catch(error => setMessage(error.message));
  }, [connected]);

  const connect = async () => {
    setBusy(true); setMessage("");
    try {
      const data = await invoke("tiktok-oauth-start", {});
      if (!data.authorization_url) throw new Error("TikTok did not return an authorization link.");
      window.location.assign(data.authorization_url);
    } catch (error) {
      setMessage(error.message);
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (!window.confirm("Disconnect TikTok from NYX? This removes the saved TikTok authorization from your NYX account.")) return;
    setBusy(true);
    try {
      await invoke("tiktok-account", { action: "disconnect" });
      setConnected(false); setAccount(null); setCreator(null); setPublishId(""); setPublishStatus("");
      setMessage("TikTok has been disconnected from NYX.");
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  };

  const chooseFile = (selected) => {
    setFile(selected || null); setDuration(0); setPublishId(""); setPublishStatus(""); setConsent(false);
    if (!selected) return;
    const url = URL.createObjectURL(selected);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      setDuration(Number.isFinite(video.duration) ? Math.ceil(video.duration) : 0);
      URL.revokeObjectURL(url);
    };
    video.onerror = () => URL.revokeObjectURL(url);
    video.src = url;
  };

  const publish = async () => {
    if (!file || !creator || !privacy || !consent) return;
    setBusy(true); setMessage("Preparing your video for TikTok...");
    try {
      const init = await invoke("tiktok-publish", {
        action: "init",
        title: caption.trim(),
        privacy_level: privacy,
        video_size: file.size,
        duration_seconds: duration,
        creator_options: creator,
        allow_comment: allowComment,
        allow_duet: allowDuet,
        allow_stitch: allowStitch
      });
      setPublishId(init.publish_id);
      const chunkSize = Number(init.chunk_size);
      const total = Number(init.total_chunk_count);
      for (let index = 0; index < total; index++) {
        const start = index * chunkSize;
        const endExclusive = Math.min(start + chunkSize, file.size);
        const chunk = file.slice(start, endExclusive);
        const response = await fetch(init.upload_url, {
          method: "PUT",
          headers: {
            "Content-Type": file.type || "video/mp4",
            "Content-Range": "bytes " + start + "-" + (endExclusive - 1) + "/" + file.size
          },
          body: chunk
        });
        if (!response.ok) {
          const detail = await response.text().catch(() => "");
          throw new Error("TikTok video upload failed (" + response.status + "). " + detail.slice(0, 180));
        }
        setMessage("Uploading video to TikTok: " + Math.round((endExclusive / file.size) * 100) + "%");
      }
      setMessage("Video uploaded. Checking TikTok publishing status...");
      let finalStatus = null;
      for (let attempt = 0; attempt < 8; attempt++) {
        const statusData = await invoke("tiktok-publish", { action: "status", publish_id: init.publish_id });
        finalStatus = statusData.status;
        const status = String(finalStatus?.status || "");
        setPublishStatus(status);
        if (["PUBLISH_COMPLETE", "FAILED", "SEND_TO_USER_INBOX"].includes(status)) break;
        await new Promise(resolve => setTimeout(resolve, 2500));
      }
      const status = String(finalStatus?.status || "PROCESSING");
      if (status === "PUBLISH_COMPLETE") setMessage("TikTok reports that your post is published.");
      else if (status === "SEND_TO_USER_INBOX") setMessage("Video sent to your TikTok inbox. Open TikTok to finish editing and publish it.");
      else if (status === "FAILED") setMessage("TikTok could not publish this video. Check the TikTok status details and try again.");
      else setMessage("TikTok is still processing this video. Your publish ID is saved below; check status again shortly.");
    } catch (error) {
      setMessage(error.message || "Could not publish to TikTok.");
    } finally { setBusy(false); }
  };

  const checkStatus = async () => {
    if (!publishId) return;
    setBusy(true);
    try {
      const data = await invoke("tiktok-publish", { action: "status", publish_id: publishId });
      setPublishStatus(data.status?.status || "UNKNOWN");
      setMessage("TikTok status: " + (data.status?.status || "Unknown"));
    } catch (error) { setMessage(error.message); }
    finally { setBusy(false); }
  };

  return (
    <section style={panelStyle} aria-label="TikTok connection and publishing">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div>
          <div style={{ color: "#c4a2ff", fontSize: 11, letterSpacing: 1.5, fontWeight: 800 }}>SOCIAL CONNECTIONS</div>
          <h2 style={{ margin: "7px 0", fontSize: 21 }}>TikTok</h2>
          <p style={{ ...helpStyle, margin: 0 }}>Connect your creator account and publish NYX video exports.</p>
        </div>
        <span style={{ fontSize: 11, color: connected ? "#86efac" : "#d6c4e8" }}>{connected ? "● CONNECTED" : "○ NOT CONNECTED"}</span>
      </div>

      {!user ? (
        <p style={helpStyle}>Sign in to NYX before connecting a TikTok account.</p>
      ) : !connected ? (
        <button type="button" style={{ ...buttonStyle, marginTop: 15 }} disabled={busy} onClick={connect}>
          {busy ? "Connecting..." : "Continue with TikTok"}
        </button>
      ) : (
        <>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 15 }}>
            {account?.avatar_url ? <img src={account.avatar_url} alt="" width="42" height="42" style={{ borderRadius: "50%" }} /> : null}
            <div style={{ flex: 1 }}>
              <strong>{account?.display_name || "TikTok creator"}</strong>
              <div style={helpStyle}>TikTok authorization is stored securely by NYX.</div>
            </div>
            <button type="button" onClick={disconnect} disabled={busy} style={{ ...buttonStyle, background: "#21172c" }}>Disconnect</button>
          </div>

          <div style={{ marginTop: 20, borderTop: "1px solid rgba(190,151,255,.15)", paddingTop: 17 }}>
            <h3 style={{ margin: "0 0 8px" }}>Publish a video</h3>
            <p style={helpStyle}>Choose an exported video, review TikTok's current account limits, select privacy yourself, and confirm before sending.</p>
            <button type="button" onClick={() => loadCreator().then(() => setMessage("TikTok creator settings refreshed.")).catch(error => setMessage(error.message))} disabled={busy} style={{ ...buttonStyle, background: "#21172c", margin: "5px 0 12px" }}>Refresh TikTok settings</button>
            {creator && <p style={helpStyle}>Account: <strong>{creator.creator_nickname || creator.creator_username}</strong> · Maximum duration: {creator.max_video_post_duration_sec || "Not reported"} seconds</p>}
            <label style={{ display: "block", marginTop: 10, fontSize: 13, fontWeight: 700 }}>Video file</label>
            <input type="file" accept="video/mp4,video/quicktime,video/webm" onChange={event => chooseFile(event.target.files?.[0])} style={{ ...fieldStyle, padding: 9 }} />
            {file && <p style={helpStyle}>{file.name} · {(file.size / (1024 * 1024)).toFixed(1)} MB · {duration ? duration + " seconds" : "Reading duration..."}</p>}
            <label style={{ display: "block", marginTop: 12, fontSize: 13, fontWeight: 700 }}>Caption and hashtags</label>
            <textarea value={caption} onChange={event => setCaption(event.target.value)} maxLength={2200} rows={3} placeholder="Write your TikTok caption..." style={fieldStyle} />
            <label style={{ display: "block", marginTop: 12, fontSize: 13, fontWeight: 700 }}>Who can watch? (required)</label>
            <select value={privacy} onChange={event => setPrivacy(event.target.value)} style={fieldStyle}>
              <option value="">Select a privacy setting</option>
              {(creator?.privacy_level_options || []).map(option => <option key={option} value={option}>{option.replaceAll("_", " ")}</option>)}
            </select>
            <div style={{ display: "grid", gap: 8, marginTop: 14 }}>
              <label style={helpStyle}><input type="checkbox" checked={allowComment} disabled={Boolean(creator?.comment_disabled)} onChange={event => setAllowComment(event.target.checked)} /> Allow comments</label>
              <label style={helpStyle}><input type="checkbox" checked={allowDuet} disabled={Boolean(creator?.duet_disabled)} onChange={event => setAllowDuet(event.target.checked)} /> Allow Duet</label>
              <label style={helpStyle}><input type="checkbox" checked={allowStitch} disabled={Boolean(creator?.stitch_disabled)} onChange={event => setAllowStitch(event.target.checked)} /> Allow Stitch</label>
            </div>
            <label style={{ display: "flex", alignItems: "flex-start", gap: 8, marginTop: 15, ...helpStyle }}>
              <input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} />
              I confirm that I own or have permission to upload this video, and I authorize NYX to send this video and caption to the TikTok account shown above.
            </label>
            <button type="button" style={{ ...buttonStyle, width: "100%", marginTop: 15 }} disabled={busy || !file || !caption.trim() || !privacy || !consent || !creator} onClick={publish}>
              {busy ? "Working..." : "Send video to TikTok"}
            </button>
            {publishId && <div style={{ marginTop: 12, ...helpStyle }}>Publish ID: <code>{publishId}</code> · Status: {publishStatus || "Submitted"} <button type="button" onClick={checkStatus} disabled={busy} style={{ ...buttonStyle, marginLeft: 8, padding: "5px 9px", minHeight: 30 }}>Check status</button></div>}
            <p style={helpStyle}>Important: TikTok restricts posts from unaudited apps. Until TikTok audits NYX, direct-post visibility may be limited or posting may be blocked. NYX does not bypass those restrictions.</p>
          </div>
        </>
      )}
      {message && <p role="status" style={{ ...helpStyle, marginTop: 14, color: "#e3d3f5" }}>{message}</p>}
    </section>
  );
}
