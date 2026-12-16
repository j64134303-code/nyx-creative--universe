import React from "react";

function mediaEmbed(url) {
  let parsed;
  try { parsed = new URL(url); } catch { return null; }
  if (parsed.protocol !== "https:") return null;
  const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();
  const path = parsed.pathname;
  if (/\.(mp4|webm|ogg|ogv|mov|m4v)(?:$)/i.test(path)) return { type: "video", url: parsed.toString() };
  if (host === "youtu.be") {
    const id = path.split("/").filter(Boolean)[0];
    return id ? { type: "iframe", url: "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(id) } : null;
  }
  if (host.endsWith("youtube.com")) {
    const id = parsed.searchParams.get("v") || path.match(/^\/(?:embed|shorts)\/([A-Za-z0-9_-]+)/)?.[1];
    return id ? { type: "iframe", url: "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(id) } : null;
  }
  if (host.endsWith("tiktok.com")) {
    const id = path.match(/\/video\/(\d+)/)?.[1];
    return id ? { type: "iframe", url: "https://www.tiktok.com/embed/v2/" + id } : null;
  }
  if (host.endsWith("instagram.com")) {
    const match = path.match(/^\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]+)/);
    return match ? { type: "iframe", url: "https://www.instagram.com/p/" + match[1] + "/embed/" } : null;
  }
  if (host.endsWith("facebook.com")) {
    return { type: "iframe", url: "https://www.facebook.com/plugins/video.php?href=" + encodeURIComponent(parsed.toString()) + "&show_text=0" };
  }
  if (host === "x.com" || host === "twitter.com") {
    const id = path.match(/\/status\/(\d+)/)?.[1];
    return id ? { type: "iframe", url: "https://platform.twitter.com/embed/Tweet.html?id=" + id + "&theme=dark" } : null;
  }
  return null;
}

export default function MediaSourceCard({ source, onImport, importing = false }) {
  const media = mediaEmbed(source?.previewUrl || source?.downloadUrl || source?.url || "");
  const isImage = source?.mediaType === "image" || source?.resourceType === "image" || (source?.isMeme === true && Boolean(source?.previewUrl || source?.downloadUrl)) || /\.(jpe?g|png|gif|webp|svg)(?:$|[?#])/i.test(String(source?.previewUrl || source?.downloadUrl || source?.url || ""));
  const contentAllowed = source?.contentMatchStatus !== false;
  // A direct file may be stored in a private working draft even when its
  // publication licence or filming location is not established.
  const imageImportAllowed = (() => {
    try {
      const file = new URL(source?.downloadUrl || "");
      const page = new URL(source?.url || "");
      const allowed = value => /(^|\.)(upload\.wikimedia\.org|commons\.wikimedia\.org|archive\.org|freesound\.org|jamendo\.com|pexels\.com|pixabay\.com|coverr\.co|mixkit\.co|videvo\.net)$/i.test(value);
      return file.protocol === "https:" && page.protocol === "https:" && allowed(file.hostname) && allowed(page.hostname);
    } catch { return false; }
  })();
  const videoImportAllowed = /\.(mp4|webm|mov)(?:$|[?#])/i.test(String(source?.downloadUrl || "")) || /(^|\.)(tiktokcdn\.com|tiktokv\.com|byteoversea\.com|ibytedtos\.com)$/i.test((() => { try { return new URL(source?.downloadUrl || "").hostname; } catch { return ""; } })());
  const canImport = Boolean(source?.downloadUrl && contentAllowed && (isImage ? imageImportAllowed : videoImportAllowed));
  return (
    <article style={{ margin: "10px 0", padding: 10, border: "1px solid #49315e", borderRadius: 12, background: "#17121f" }}>
      <strong style={{ display: "block", color: "#f3e8ff", fontSize: 12, marginBottom: 5 }}>{source.title || "External reference"}</strong>
      {source.platform && <span style={{ display: "block", marginBottom: 7, color: "#a78bfa", fontSize: 10 }}>{source.platform}{source.publishedDate ? " · " + source.publishedDate : ""}</span>}
      {source.description && <p style={{ margin: "0 0 9px", color: "#b9abc7", fontSize: 11, lineHeight: 1.45 }}>{source.description}</p>}
      {source.license && <p style={{ margin: "0 0 8px", color: "#9fe2b5", fontSize: 10 }}>Licence: {source.license}{source.fileSizeBytes ? " · " + (source.fileSizeBytes / (1024 * 1024)).toFixed(1) + " MB" : ""}</p>}
      <p style={{ margin: "0 0 8px", color: source.reuseStatus === "reuse-cleared" ? "#9fe2b5" : "#f0c58b", fontSize: 10 }}>
        {source.reuseStatus === "reuse-cleared" ? "Reuse licence identified" : source.downloadUrl ? "Direct file available · private draft only; public reuse permission not established" : "Preview only · reuse permission not established"}
        {source.filmingLocationStatus === "unverified" ? " · filming location not confirmed (not an import blocker)" : ""}
        {source.contentMatchStatus === false ? " · requested action not established" : ""}
      </p>
      {isImage && (source.previewUrl || source.downloadUrl || source.url) ? (
        <img src={source.previewUrl || source.downloadUrl || source.url} alt={source.title || (source.isMeme ? "Meme or GIF reference" : "Research image")} loading="lazy"
          style={{ display: "block", width: "100%", maxHeight: 320, objectFit: "contain", borderRadius: 8, background: "#08080d", marginTop: 8 }} />
      ) : media ? (
        <details style={{ marginTop: 8 }}>
          <summary style={{ color: "#d8b4fe", fontSize: 11, cursor: "pointer" }}>Play video preview (external source · not project footage)</summary>
          <div style={{ marginTop: 9 }}>
            {media.type === "video" ? (
              <video controls playsInline preload="none" src={media.url} style={{ display: "block", width: "100%", maxHeight: 360, borderRadius: 8, background: "#000" }} />
            ) : (
              <div style={{ position: "relative", width: "100%", aspectRatio: /youtube|youtu\.be|facebook|x\.com|twitter/i.test(source.url || "") ? "16 / 9" : "9 / 16", maxHeight: 520, overflow: "hidden", borderRadius: 8, background: "#000" }}>
                <iframe title={source.title || "External reference video"} src={media.url} loading="lazy" allow="autoplay; encrypted-media; picture-in-picture; clipboard-write" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" style={{ width: "100%", height: "100%", border: 0 }} />
              </div>
            )}
          </div>
        </details>
      ) : (
        <p style={{ margin: "0 0 8px", color: "#a99bb7", fontSize: 11 }}>No embeddable preview is available. Open the original source to view it.</p>
      )}
      <a href={source.url} target="_blank" rel="noreferrer" style={{ display: "inline-block", marginTop: 8, color: "#d8b4fe", fontSize: 11, overflowWrap: "anywhere" }}>Open original source ↗</a>
      {canImport && typeof onImport === "function" && (
        <button type="button" onClick={() => onImport(source)} disabled={importing}
          style={{ display: "block", marginTop: 9, padding: "8px 11px", border: "1px solid #8053b5", borderRadius: 9, background: "#34204b", color: "#fff", fontSize: 11, fontWeight: 700 }}>
          {importing ? "Importing…" : source.reuseStatus === "reuse-cleared" ? "Import reusable media to Project Files" : "Import to private Project Files"}
        </button>
      )}
      {source.previewUrl && <small style={{ display: "block", marginTop: 5, color: "#a99bb7", fontSize: 10 }}>{isImage ? (source.isMeme ? "Meme/GIF preview from the original source. Check attribution and reuse rights before reuse." : "Image preview from the original source. Check the licence and attribution before reuse.") : "Direct video file available for preview. Previewing does not grant reuse permission."}</small>}
      {source.downloadUrl && source.reuseStatus !== "reuse-cleared" && <small style={{ display: "block", marginTop: 5, color: "#f0c58b", fontSize: 10 }}>Private working draft only · public reuse permission is not established. Check the source licence before publication.</small>}
      {source.downloadUrl && !contentAllowed && <small style={{ display: "block", marginTop: 5, color: "#f0c58b", fontSize: 10 }}>Import disabled because the source description does not establish the requested subject or action.</small>}
    </article>
  );
}
