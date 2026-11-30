import React from "react";

function mediaEmbed(url) {
  let parsed;
  try { parsed = new URL(url); } catch { return null; }
  if (parsed.protocol !== "https:") return null;
  const host = parsed.hostname.replace(/^www\\./i, "").toLowerCase();
  const path = parsed.pathname;
  if (/\\.(mp4|webm|ogg)(?:$)/i.test(path)) return { type: "video", url: parsed.toString() };
  if (host === "youtu.be") {
    const id = path.split("/").filter(Boolean)[0];
    return id ? { type: "iframe", url: "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(id) } : null;
  }
  if (host.endsWith("youtube.com")) {
    const id = parsed.searchParams.get("v") || path.match(/^\\/(?:embed|shorts)\\/([A-Za-z0-9_-]+)/)?.[1];
    return id ? { type: "iframe", url: "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(id) } : null;
  }
  if (host.endsWith("tiktok.com")) {
    const id = path.match(/\\/video\\/(\\d+)/)?.[1];
    return id ? { type: "iframe", url: "https://www.tiktok.com/embed/v2/" + id } : null;
  }
  if (host.endsWith("instagram.com")) {
    const match = path.match(/^\\/(?:reel|reels|p|tv)\\/([A-Za-z0-9_-]+)/);
    return match ? { type: "iframe", url: "https://www.instagram.com/p/" + match[1] + "/embed/" } : null;
  }
  if (host.endsWith("facebook.com")) {
    return { type: "iframe", url: "https://www.facebook.com/plugins/video.php?href=" + encodeURIComponent(parsed.toString()) + "&show_text=0" };
  }
  if (host === "x.com" || host === "twitter.com") {
    const id = path.match(/\\/status\\/(\\d+)/)?.[1];
    return id ? { type: "iframe", url: "https://platform.twitter.com/embed/Tweet.html?id=" + id + "&theme=dark" } : null;
  }
  return null;
}

export default function MediaSourceCard({ source }) {
  const media = mediaEmbed(source?.url || "");
  return (
    <article style={{ margin: "10px 0", padding: 10, border: "1px solid #49315e", borderRadius: 12, background: "#17121f" }}>
      <strong style={{ display: "block", color: "#f3e8ff", fontSize: 12, marginBottom: 5 }}>{source.title || "Video source"}</strong>
      {source.platform && <span style={{ display: "block", marginBottom: 7, color: "#a78bfa", fontSize: 10 }}>{source.platform}{source.publishedDate ? " · " + source.publishedDate : ""}</span>}
      {source.description && <p style={{ margin: "0 0 9px", color: "#b9abc7", fontSize: 11, lineHeight: 1.45 }}>{source.description}</p>}
      {media?.type === "video" ? (
        <video controls playsInline preload="metadata" src={media.url} style={{ display: "block", width: "100%", maxHeight: 360, borderRadius: 8, background: "#000" }} />
      ) : media?.type === "iframe" ? (
        <div style={{ position: "relative", width: "100%", aspectRatio: "9 / 16", maxHeight: 520, overflow: "hidden", borderRadius: 8, background: "#000" }}>
          <iframe title={source.title || "Source video"} src={media.url} loading="lazy" allow="autoplay; encrypted-media; picture-in-picture; clipboard-write" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" style={{ width: "100%", height: "100%", border: 0 }} />
        </div>
      ) : (
        <p style={{ margin: "0 0 8px", color: "#a99bb7", fontSize: 11 }}>This platform does not provide an embeddable preview for this result. Open the original post to watch it.</p>
      )}
      <a href={source.url} target="_blank" rel="noreferrer" style={{ display: "inline-block", marginTop: 8, color: "#d8b4fe", fontSize: 11, overflowWrap: "anywhere" }}>Open original post / source ↗</a>
    </article>
  );
}
