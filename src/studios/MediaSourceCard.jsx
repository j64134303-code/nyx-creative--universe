import React from "react";

function safeMediaUrl(value) {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:" ? url.toString() : "";
  } catch { return ""; }
}

function mediaEmbed(value) {
  const safe = safeMediaUrl(value);
  if (!safe) return null;
  const parsed = new URL(safe);
  const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();
  const path = parsed.pathname;
  if (/\.(mp4|webm|ogg|ogv|mov|m4v)(?:$)/i.test(path)) return { type: "video", url: safe };
  if (host === "youtu.be" || host.endsWith("youtube.com")) {
    const id = host === "youtu.be" ? path.split("/").filter(Boolean)[0] : parsed.searchParams.get("v") || path.match(/^\/(?:embed|shorts)\/([A-Za-z0-9_-]+)/)?.[1];
    return id ? { type: "iframe", url: "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(id), aspect: "16 / 9" } : null;
  }
  if (host.endsWith("tiktok.com")) {
    const id = path.match(/\/video\/(\d+)/)?.[1];
    return id ? { type: "iframe", url: "https://www.tiktok.com/embed/v2/" + id, aspect: "9 / 16" } : null;
  }
  if (host.endsWith("instagram.com")) {
    const match = path.match(/^\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]+)/);
    return match ? { type: "iframe", url: "https://www.instagram.com/p/" + match[1] + "/embed/", aspect: "9 / 16" } : null;
  }
  if (host.endsWith("vimeo.com")) {
    const id = path.match(/\/(\d+)/)?.[1];
    return id ? { type: "iframe", url: "https://player.vimeo.com/video/" + id, aspect: "16 / 9" } : null;
  }
  if (host.endsWith("facebook.com")) return { type: "iframe", url: "https://www.facebook.com/plugins/video.php?href=" + encodeURIComponent(safe) + "&show_text=0", aspect: "16 / 9" };
  if (host === "archive.org") {
    const parts = path.split("/").filter(Boolean);
    const identifier = parts[0] === "details" ? parts[1] : "";
    return identifier ? { type: "iframe", url: "https://archive.org/embed/" + encodeURIComponent(identifier), aspect: "16 / 9" } : null;
  }
  if (host === "giphy.com" || host === "tenor.com") {
    const last = path.split("/").filter(Boolean).pop() || "";
    const identifier = last.split("-").pop() || "";
    if (!identifier) return null;
    return host === "giphy.com"
      ? { type: "iframe", url: "https://giphy.com/embed/" + encodeURIComponent(identifier), aspect: "1 / 1" }
      : { type: "iframe", url: "https://tenor.com/embed/" + encodeURIComponent(identifier), aspect: "1 / 1" };
  }
  return null;
}

const allowedMediaHost = host => /(^|\.)(upload\.wikimedia\.org|commons\.wikimedia\.org|archive\.org|freesound\.org|jamendo\.com|pexels\.com|pixabay\.com|coverr\.co|mixkit\.co|videvo\.net)$/i.test(host);

export default function MediaSourceCard({ source, sourceNumber, onImport, importing = false }) {
  const kind = String(source?.resourceType || "").toLowerCase();
  const preview = safeMediaUrl(source?.previewUrl || "");
  const download = safeMediaUrl(source?.downloadUrl || "");
  const original = safeMediaUrl(source?.url || "");
  const media = mediaEmbed(preview || download || original);
  const isImage = kind === "image" || /\.(jpe?g|png|gif|webp|svg)(?:$|[?#])/i.test(preview || download || original);
  const isAudio = kind === "audio" || /\.(mp3|wav|m4a|ogg|flac|aac)(?:$|[?#])/i.test(download || preview);
  const isDocument = kind === "document" || kind === "dataset" || /\.(pdf|docx?|pptx?|xlsx?|epub|csv|json|txt)(?:$|[?#])/i.test(download || original);
  const isPdf = /\.pdf(?:$|[?#])/i.test(download || preview || original);
  const contentAllowed = source?.contentMatchStatus !== false;
  const normalizedAudioLicense = String(source?.license || "").toLowerCase().replace(/[^a-z0-9+.-]/g, "");
  const audioReuseAllowed = ["cc0", "cc0-1.0", "pdm", "pdm-1.0", "by", "ccby", "ccby3.0", "ccby4.0", "by-sa", "by-sa3.0", "by-sa4.0", "ccby-sa3.0", "ccby-sa4.0", "ccbysa", "ccbysa3.0", "ccbysa4.0", "publicdomain"].includes(normalizedAudioLicense);
  let importAllowed = false;
  try {
    const file = new URL(download);
    const page = new URL(original);
    importAllowed = contentAllowed && file.protocol === "https:" && page.protocol === "https:" &&
      (allowedMediaHost(file.hostname) || /(^|\.)(tiktokcdn\.com|tiktokv\.com|byteoversea\.com|ibytedtos\.com)$/i.test(file.hostname)) &&
      (allowedMediaHost(page.hostname) || /(^|\.)(tiktok\.com|youtube\.com|youtu\.be)$/i.test(page.hostname)) &&
      (isImage || isDocument || Boolean(media?.type === "video") || (isAudio && audioReuseAllowed));
  } catch { /* References without direct downloadable files remain view-only. */ }

  return (
    <article style={{ margin: "10px 0", padding: 11, border: "1px solid #49315e", borderRadius: 12, background: "#17121f", color: "#eee6f7" }}>
      <strong style={{ display: "block", fontSize: 12, marginBottom: 5 }}>{sourceNumber ? "[S" + sourceNumber + "] " : ""}{source?.title || "Research result"}</strong>
      <div style={{ color: "#a78bfa", fontSize: 10, marginBottom: 7 }}>
        {[source?.platform, source?.creator, source?.publishedDate, source?.isMeme ? "Meme / GIF" : kind].filter(Boolean).join(" · ")}
      </div>
      {source?.description && <p style={{ margin: "0 0 9px", color: "#b9abc7", fontSize: 11, lineHeight: 1.5 }}>{source.description}</p>}
      {(source?.contentEvidence || source?.filmingLocationStatus === "unverified") && <div style={{ margin: "0 0 8px", color: "#d7c5e7", fontSize: 10, lineHeight: 1.45 }}>
        <strong>{source?.verified ? "Subject match supported" : "Candidate — not fully verified"}</strong>
        {source?.contentEvidence ? " · " + source.contentEvidence : ""}
        {source?.filmingLocationStatus === "unverified" ? " · Recording location not confirmed." : ""}
      </div>}
      {source?.publisherPageText && <details style={{ margin: "8px 0" }}>
        <summary style={{ color: "#d8b4fe", fontSize: 11, cursor: "pointer" }}>Read inspected source extract</summary>
        <p style={{ marginTop: 8, color: "#cbb9db", fontSize: 11, lineHeight: 1.6, whiteSpace: "pre-wrap" }}>{source.publisherPageText}</p>
      </details>}
      {isImage && (preview || download || original) && (
        <img src={preview || download || original} alt={source?.title || "Research image"} loading="lazy" referrerPolicy="no-referrer"
          style={{ display: "block", width: "100%", maxHeight: 360, objectFit: "contain", borderRadius: 8, background: "#08080d" }} />
      )}
      {!isImage && media?.type === "video" && (
        <video controls playsInline preload="metadata" src={media.url} style={{ display: "block", width: "100%", maxHeight: 420, borderRadius: 8, background: "#000" }} />
      )}
      {!isImage && media?.type === "iframe" && (
        <div style={{ width: "100%", aspectRatio: media.aspect || "16 / 9", maxHeight: 520, overflow: "hidden", borderRadius: 8, background: "#000" }}>
          <iframe title={source?.title || "Video preview"} src={media.url} loading="lazy" allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin" style={{ width: "100%", height: "100%", border: 0 }} />
        </div>
      )}
      {!isImage && isAudio && (preview || download) && (
        <audio controls preload="none" src={preview || download} style={{ display: "block", width: "100%", margin: "9px 0" }}>
          Your browser cannot play this audio format.
        </audio>
      )}
      {!isImage && isDocument && isPdf && (preview || download) && (
        <iframe title={source?.title || "PDF preview"} src={preview || download} loading="lazy"
          style={{ display: "block", width: "100%", height: 380, border: "1px solid #49315e", borderRadius: 8, background: "#fff" }} />
      )}
      {!isImage && isDocument && !isPdf && (
        <p style={{ color: "#cbb9db", fontSize: 11 }}>Document or dataset found. Open the original file to read it; NYX can import it when a direct supported file is available.</p>
      )}
      {!isImage && !isAudio && !isDocument && !media && (
        <p style={{ color: "#a99bb7", fontSize: 11 }}>No embedded player is available for this source. NYX keeps it as a reference rather than pretending it is playable.</p>
      )}
      <div style={{ marginTop: 8, color: source?.reuseStatus === "reuse-cleared" ? "#9fe2b5" : "#f0c58b", fontSize: 10 }}>
        {source?.reuseStatus === "reuse-cleared" ? "Reuse licence identified" : download ? "Direct file found · reuse permission not established" : "Reference or player preview · reuse permission not established"}
        {source?.license ? " · Licence: " + source.license : ""}
      </div>
      {original && <details style={{ marginTop: 8 }}>
        <summary style={{ color: "#d8b4fe", fontSize: 11, cursor: "pointer" }}>Source and attribution</summary>
        <a href={original} target="_blank" rel="noreferrer" style={{ display: "block", marginTop: 7, color: "#c9a7ff", fontSize: 10, overflowWrap: "anywhere" }}>{original}</a>
        {source?.creator && <p style={{ color: "#b9abc7", fontSize: 10 }}>Creator: {source.creator}</p>}
        {source?.license && <p style={{ color: "#b9abc7", fontSize: 10 }}>Licence: {source.license}</p>}
      </details>}
      {importAllowed && typeof onImport === "function" && (
        <button type="button" onClick={() => onImport(source)} disabled={importing}
          style={{ display: "block", marginTop: 9, padding: "8px 11px", border: "1px solid #8053b5", borderRadius: 9, background: "#34204b", color: "#fff", fontSize: 11, fontWeight: 700 }}>
          {importing ? "Importing…" : "Import to NYX Project Files"}
        </button>
      )}
    </article>
  );
}
