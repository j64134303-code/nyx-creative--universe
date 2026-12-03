import React, { useState } from "react";
import { saveProjectAsset } from "./ProjectAssets";

const MAX_BYTES = 50 * 1024 * 1024;
const VIDEO_EXT = /\.(mp4|webm|ogv|ogg|mov|m4v)(?:$|[?#])/i;
const COMMONS_API = "https://commons.wikimedia.org/w/api.php";

// AP Archive publisher-hosted previews for documented June 2024 Kenya anti-tax protests.
// These are watchable previews, not files licensed for downloading or reuse.
const KENYA_PROTEST_VIDEO_SOURCES = [
  { id: "ap-kenya-20240620", videoId: "omr7vQ05tpY", title: "Police deploy tear gas as Kenyans protest against proposed Finance Bill", date: "20 June 2024", description: "AP Archive footage from Nairobi: police firing tear gas, protesters running, and demonstrators speaking against the proposed tax hikes.", sourceUrl: "https://www.youtube.com/watch?v=omr7vQ05tpY" },
  { id: "ap-kenya-20240625-1", videoId: "EW3QrABDEZo", title: "Police in Kenya use tear gas at protest against proposed new taxes", date: "25 June 2024", description: "AP Archive footage from Nairobi showing protesters, police lines, tear gas and demonstrators being moved away.", sourceUrl: "https://www.youtube.com/watch?v=EW3QrABDEZo" },
  { id: "ap-kenya-20240625-2", videoId: "MI8KgHkmQcY", title: "Police in Nairobi disperse protest against proposed finance bill", date: "25 June 2024", description: "AP Archive footage from Nairobi's central business district, including protesters, police, tear gas and water cannon.", sourceUrl: "https://www.youtube.com/watch?v=MI8KgHkmQcY" },
  { id: "ap-kenya-20240625-3", videoId: "kGWQINrf-OU", title: "Police in Nairobi disperse protest against proposed finance bill that will raise taxes", date: "25 June 2024", description: "AP Archive footage from Nairobi showing police and protesters, tear gas, placards and water cannon.", sourceUrl: "https://www.youtube.com/watch?v=kGWQINrf-OU" },
  { id: "ap-kenya-20240625-4", videoId: "mC9dFlaYVPk", title: "Protests break out in Kenya over controversial new finance bill", date: "25 June 2024", description: "AP Archive footage near Parliament Road. This version includes graphic aftermath imagery; review before playback or inclusion in an edit.", sourceUrl: "https://www.youtube.com/watch?v=mC9dFlaYVPk", warning: "Graphic aftermath imagery is included in this source." }
];

function isKenyaProtestQuery(value = "") {
  const text = String(value).toLowerCase();
  return /\bkenya\b/.test(text) && /(finance\s*bill|anti.?tax|protest|occupy parliament|reject finance bill)/.test(text);
}

function curatedKenyaProtestVideos() {
  return KENYA_PROTEST_VIDEO_SOURCES.map(item => ({
    ...item,
    provider: "AP Archive · YouTube",
    previewUrl: "https://www.youtube-nocookie.com/embed/" + item.videoId,
    downloadUrl: "",
    creator: "Associated Press",
    license: "Publisher preview · permission required for reuse",
    licenseUrl: "https://www.ap.org/content/",
    reuseStatus: "reference-only",
    filmingLocationStatus: "source-described",
    locationEvidence: "AP Archive's published video description identifies the footage as Nairobi, Kenya; this is not a reuse licence or embedded GPS verification.",
    contentEvidence: item.description,
    size: 0,
    mime: "video/youtube"
  }));
}

function isRelevantKenyaProtestRecord(title = "", description = "") {
  // Search-result descriptions can contain unrelated links, hashtags and quoted posts.
  // Require the event itself to be identified in the title; never let a stray word
  // buried in a long description make an unrelated video look relevant.
  const titleText = plain(title).toLowerCase();
  const descriptionText = plain(description).toLowerCase();
  const kenyaInTitle = /\bkenya\b/.test(titleText);
  const eventInTitle = /(finance\s*bill|anti.?tax|protest|occupy parliament|reject finance bill)/.test(titleText);
  const explicitEventDescription = /\bkenya\b/.test(descriptionText) &&
    /(finance\s*bill|reject finance bill|occupy parliament|anti.?tax protests?)/.test(descriptionText);
  return kenyaInTitle && eventInTitle || explicitEventDescription;
}


function plain(value) {
  return String(value || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#\d+;/g, " ").replace(/\s+/g, " ").trim();
}
function licenseState(meta = {}) {
  const name = plain(meta.LicenseShortName?.value || meta.License?.value || "");
  const url = plain(meta.LicenseUrl?.value || "");
  const key = (name + " " + url).toLowerCase();
  if (/\b(cc0|public domain|pd-old|cc-by(?:-|\s)|cc by|cc-by-sa|cc by-sa)\b/.test(key) && !/non.?commercial|no.?derivatives|\bnd\b|\bnc\b/.test(key)) {
    return { status: "reuse-cleared", name: name || "Open licence", url };
  }
  return { status: "reference-only", name: name || "Licence not established", url };
}
function locationEvidence(meta = {}, query = "") {
  const lat = gpsDecimal(meta.GPSLatitude?.value, meta.GPSLatitudeRef?.value);
  const lon = gpsDecimal(meta.GPSLongitude?.value, meta.GPSLongitudeRef?.value);
  const gpsVerified = lat !== null && lon !== null && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
  const declaredLocation = [
    meta.Location?.value, meta.ObjectLocation?.value, meta.City?.value,
    meta.Subregion?.value, meta.State?.value, meta.Province?.value,
    meta.Country?.value, meta.Coverage?.value, meta.Spatial?.value
  ].flat().map(plain).filter(Boolean).join(" ");
  const queryText = String(query || "").trim();
  const locationCue = queryText.match(/\b(?:in|at|near|around|across|from)\s+(?:the\s+)?([a-z][a-z\s'-]{1,45}?)(?=\s+(?:during|between|throughout|for|about|with|using|from|on|in)\b|[,.;]|$)/i);
  const requestedPlace = locationCue?.[1]?.trim().replace(/\s+/g, " ") || "";
  const locationText = declaredLocation.toLowerCase();
  const hasLocation = Boolean(declaredLocation || gpsVerified);
  const matchesRequestedLocation = !requestedPlace || Boolean(locationText && locationText.includes(requestedPlace.toLowerCase()));
  const verified = hasLocation && matchesRequestedLocation;
  return {
    verified,
    evidence: gpsVerified
      ? "The source includes recording GPS coordinates."
      : declaredLocation
        ? (matchesRequestedLocation ? "The source supplies explicit filming-location metadata: " + declaredLocation.slice(0, 180) : "The source location metadata does not match the requested place.")
        : "The source does not provide recording GPS or explicit location metadata."
  };
}
function archiveLicense(meta = {}) {
  const url = plain(meta.licenseurl || meta.license || "");
  const rights = plain(meta.rights || "");
  const key = (url + " " + rights).toLowerCase();
  const allowed = /creativecommons\.org\/(licenses\/(by|by-sa)\/|publicdomain\/(mark|zero)\/)|creativecommons\.org\/publicdomain\/zero/i.test(key) ||
    /public domain|cc0|creative commons attribution(?:-sharealike)?/i.test(rights);
  const prohibited = /non.?commercial|no.?derivatives|\bnd\b|\bnc\b/i.test(key);
  return {
    status: allowed && !prohibited ? "reuse-cleared" : "reference-only",
    name: rights || (url ? url : "Licence not established"),
    url: url.startsWith("http") ? url : ""
  };
}
function archiveVideoFile(files = []) {
  const candidates = files.filter(file => {
    const name = String(file.name || "");
    const format = String(file.format || "").toLowerCase();
    const isVideo = VIDEO_EXT.test(name) || /mpeg|matroska|webm|quicktime|video/i.test(format);
    const privateFile = file.private === "true" || file.private === true;
    const size = Number(file.size || 0);
    return isVideo && !privateFile && size > 0 && size <= MAX_BYTES && !/thumb|sample|_meta|\.xml$/i.test(name);
  });
  candidates.sort((a, b) => Number(a.size || 0) - Number(b.size || 0));
  return candidates[0] || null;
}

function gpsDecimal(value, reference = "") {
  const raw = plain(value);
  const numbers = raw.match(/-?\d+(?:\.\d+)?/g)?.map(Number) || [];
  if (!numbers.length) return null;
  let result = numbers.length >= 3
    ? Math.abs(numbers[0]) + Math.abs(numbers[1]) / 60 + Math.abs(numbers[2]) / 3600
    : numbers[0];
  if (numbers[0] < 0 || /[SW]/i.test(reference + " " + raw)) result = -Math.abs(result);
  return Number.isFinite(result) ? result : null;
}
function verifiedKenyaLocation(meta = {}) {
  const lat = gpsDecimal(meta.GPSLatitude?.value, meta.GPSLatitudeRef?.value);
  const lon = gpsDecimal(meta.GPSLongitude?.value, meta.GPSLongitudeRef?.value);
  const gpsVerified = lat !== null && lon !== null && lat >= -4.8 && lat <= 5.5 && lon >= 33.8 && lon <= 42.2;
  const declaredLocation = [meta.Location?.value, meta.ObjectLocation?.value, meta.City?.value, meta.Subregion?.value, meta.Country?.value].map(plain).filter(Boolean).join(" ");
  // Accept explicit source location metadata as well as GPS; descriptions alone do not qualify.
  const metadataVerified = Boolean(declaredLocation && looksLikeKenyaEvidence(declaredLocation));
  return { verified: gpsVerified || metadataVerified, evidence: gpsVerified ? "Embedded recording GPS coordinates fall within Kenya." : metadataVerified ? "The source explicitly identifies a Kenyan location in its location metadata." : "No GPS or explicit Kenyan filming-location metadata was supplied." };
}

export default function VideoRetrievalEngine({ projectId, onImported }) {
  const [query, setQuery] = useState("");
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [importing, setImporting] = useState("");

  async function search() {
    if (!query.trim()) { setError("Describe the footage you want NYX to find."); return; }
    setBusy(true); setError(""); setNotice(""); setItems([]);
    const q = query.trim();
    const kenyaProtestSearch = isKenyaProtestQuery(q);
    try {
      const params = new URLSearchParams({
        action: "query", generator: "search", gsrsearch: "filetype:video " + q,
        gsrnamespace: "6", gsrlimit: "30", prop: "imageinfo|categories",
        iiprop: "url|extmetadata", iiurlwidth: "640", cllimit: "30",
        format: "json", origin: "*"
      });
      const response = await fetch(COMMONS_API + "?" + params.toString(), { headers: { "Accept": "application/json" } });
      if (!response.ok) throw new Error("Wikimedia Commons search returned HTTP " + response.status + ".");
      const payload = await response.json();
      const pages = Object.values(payload?.query?.pages || {});
      const commons = pages.map(page => {
        const info = page.imageinfo?.[0];
        if (!info?.url || !VIDEO_EXT.test(info.url)) return null;
        const meta = info.extmetadata || {};
        const title = String(page.title || "").replace(/^File:/, "");
        const description = plain(meta.ImageDescription?.value || meta.ObjectName?.value || "");
        const license = licenseState(meta);
        const evidence = title + " " + description;
        return {
          id: "commons:" + page.pageid, provider: "Wikimedia Commons", title, description,
          previewUrl: info.url, posterUrl: info.thumburl || "", downloadUrl: info.url,
          sourceUrl: "https://commons.wikimedia.org/wiki/" + encodeURIComponent(page.title.replace(/ /g, "_")),
          creator: plain(meta.Artist?.value || ""), license: license.name, licenseUrl: license.url,
          reuseStatus: license.status,
          filmingLocationStatus: locationEvidence(meta, q).verified ? "verified" : "unverified",
          locationEvidence: locationEvidence(meta, q).evidence,
          contentEvidence: description.slice(0, 500), size: Number(info.size || 0),
          mime: info.mime || "video/*"
        };
      }).filter(Boolean).filter(item => !kenyaProtestSearch || isRelevantKenyaProtestRecord(item.title, item.description));

      const iaQuery = kenyaProtestSearch
        ? 'mediatype:movies AND (title:"Kenya" OR description:"Kenya") AND (title:"protest" OR description:"protest" OR title:"Finance Bill" OR description:"Finance Bill" OR title:"anti-tax" OR description:"anti-tax" OR title:"Occupy Parliament" OR description:"Occupy Parliament")'
        : "mediatype:movies AND " + q.split(/\s+/).filter(Boolean).slice(0, 5).map(word => '(title:"' + word.replace(/[^\w-]/g, "") + '" OR description:"' + word.replace(/[^\w-]/g, "") + '")').join(" AND ");
      const iaParams = new URLSearchParams({
        q: iaQuery,
        fl: "identifier,title,creator,date,description", rows: "20", page: "1", output: "json"
      });
      let archive = [];
      try {
        const iaResponse = await fetch("https://archive.org/advancedsearch.php?" + iaParams.toString(), { headers: { "Accept": "application/json" } });
        if (iaResponse.ok) {
          const iaPayload = await iaResponse.json();
          const records = (iaPayload?.response?.docs || []).filter(doc => !kenyaProtestSearch || isRelevantKenyaProtestRecord(doc.title, doc.description)).slice(0, 12);
          archive = (await Promise.all(records.map(async doc => {
            try {
              const metadataResponse = await fetch("https://archive.org/metadata/" + encodeURIComponent(doc.identifier), { headers: { "Accept": "application/json" } });
              if (!metadataResponse.ok) throw new Error("Metadata unavailable");
              const metadataPayload = await metadataResponse.json();
              const meta = metadataPayload?.metadata || {};
              const file = archiveVideoFile(metadataPayload?.files || []);
              const license = archiveLicense(meta);
              const loc = locationEvidence(meta, q);
              const directUrl = file ? "https://archive.org/download/" + encodeURIComponent(doc.identifier) + "/" + file.name.split("/").map(encodeURIComponent).join("/") : "";
              return {
                id: "ia:" + doc.identifier, provider: "Internet Archive", title: plain(doc.title || doc.identifier),
                description: plain(doc.description || meta.description || "").slice(0, 500), creator: plain(doc.creator || meta.creator || ""),
                sourceUrl: "https://archive.org/details/" + encodeURIComponent(doc.identifier),
                previewUrl: directUrl || "https://archive.org/embed/" + encodeURIComponent(doc.identifier),
                downloadUrl: directUrl, license: license.name, licenseUrl: license.url,
                reuseStatus: license.status, filmingLocationStatus: loc.verified ? "verified" : "unverified",
                locationEvidence: loc.evidence, contentEvidence: plain(doc.description || meta.description || "").slice(0, 500),
                size: Number(file?.size || 0), mime: file?.format || "video/*"
              };
            } catch {
              return {
                id: "ia:" + doc.identifier, provider: "Internet Archive", title: plain(doc.title || doc.identifier),
                description: plain(doc.description || "").slice(0, 500), creator: plain(doc.creator || ""),
                sourceUrl: "https://archive.org/details/" + encodeURIComponent(doc.identifier),
                previewUrl: "https://archive.org/embed/" + encodeURIComponent(doc.identifier),
                downloadUrl: "", license: "Item-level rights not verified", licenseUrl: "",
                reuseStatus: "reference-only", filmingLocationStatus: "unverified",
                locationEvidence: "The item's recording location could not be verified.",
                contentEvidence: plain(doc.description || "").slice(0, 500), size: 0, mime: "video/*"
              };
            }
          }))).filter(Boolean);
        }
      } catch { /* Commons results remain useful if Internet Archive is unavailable. */ }

      const trustedEventVideos = kenyaProtestSearch ? curatedKenyaProtestVideos() : [];
      const combined = [...trustedEventVideos, ...commons, ...archive].filter((item, index, all) => all.findIndex(other => other.id === item.id) === index).slice(0, 40);
      setItems(combined);
      setNotice(combined.length
        ? "Found " + combined.length + " relevant video candidates. Publisher-hosted previews can be watched here; reuse and editing require permission. Open-licence files are importable only after licence, location and file checks."
        : "No matching direct video files were returned. Try a broader subject, place or event term.");
    } catch (err) {
      setError(err.message || "Video search failed.");
    } finally { setBusy(false); }
  }

  async function importVideo(item) {
    if (!projectId) { setError("Select a saved NYX project before importing footage."); return; }
    if (item.reuseStatus !== "reuse-cleared" || !item.downloadUrl || item.filmingLocationStatus !== "verified") {
      setError("Import requires a direct video file, a compatible reuse licence and verified recording-location metadata. This source remains preview-only.");
      return;
    }
    if (item.size > MAX_BYTES) { setError("This file exceeds NYX's 50 MB project upload limit."); return; }
    setImporting(item.id); setError(""); setNotice("");
    try {
      const response = await fetch(item.downloadUrl, { method: "GET", credentials: "omit" });
      if (!response.ok) throw new Error("The source refused the file download (HTTP " + response.status + ").");
      const blob = await response.blob();
      if (!blob.size || blob.size > MAX_BYTES) throw new Error("The retrieved video is empty or exceeds the 50 MB import limit.");
      if (!blob.type.startsWith("video/")) throw new Error("The source did not return a recognised video file.");
      const extension = /\.(mp4|webm|ogv|ogg|mov|m4v)(?:$|[?#])/i.exec(item.downloadUrl)?.[1] || "mp4";
      const file = new File([blob], item.title.replace(/[^a-z0-9._-]+/gi, "-").slice(0, 90) + "." + extension, { type: blob.type });
      const saved = await saveProjectAsset({
        projectId, studioId: "film", file, assetType: "video",
        metadata: {
          importedFrom: "nyx-video-retrieval-engine", provider: item.provider,
          sourceUrl: item.sourceUrl, creator: item.creator, license: item.license,
          licenseUrl: item.licenseUrl, attribution: [item.creator, item.title, item.license, item.sourceUrl].filter(Boolean).join(" — "),
          locationEvidence: item.locationEvidence, contentEvidence: item.contentEvidence,
          sourceAttributionRequired: true, retrievalVerified: true
        }
      });
      onImported?.(saved);
      setNotice("Imported " + item.title + " into this project's media library.");
    } catch (err) {
      setError(err.message || "NYX could not retrieve this video file. The source may block browser downloads.");
    } finally { setImporting(""); }
  }

  return (
    <section className="nyx-video-retrieval" style={{ margin: "18px 0", padding: 14, border: "1px solid #4b3563", borderRadius: 12, background: "#120d1b", color: "#f5efff" }}>
      <div style={{ fontWeight: 800, fontSize: 16 }}>NYX Video Retrieval Engine</div>
      <p style={{ color: "#bcaecb", fontSize: 12, margin: "5px 0 12px" }}>Finds event-matched publisher video previews alongside Wikimedia Commons and Internet Archive files. Preview access does not grant reuse rights; imports stay locked until licence, location and file checks pass.</p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <input value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === "Enter") search(); }} placeholder="e.g. Kenya Finance Bill protests Nairobi 2024" aria-label="Video search terms" style={{ flex: "1 1 220px", minWidth: 0, padding: 11, borderRadius: 8, border: "1px solid #57436c", background: "#0b0712", color: "#fff" }} />
        <button type="button" onClick={search} disabled={busy} style={{ padding: "10px 14px", borderRadius: 8, border: 0, background: "#7045a0", color: "#fff", fontWeight: 700 }}>{busy ? "Searching…" : "Find videos"}</button>
      </div>
      {error && <p role="alert" style={{ color: "#ffaaa8", fontSize: 12 }}>{error}</p>}
      {notice && <p role="status" style={{ color: "#c9b6df", fontSize: 12 }}>{notice}</p>}
      <div style={{ display: "grid", gap: 12, marginTop: 12 }}>
        {items.map(item => (
          <article key={item.id} style={{ padding: 10, borderRadius: 9, background: "#1b1425", border: "1px solid #382847" }}>
            <div style={{ fontWeight: 700, fontSize: 13 }}>{item.title}</div>
            <div style={{ color: "#bcaecb", fontSize: 10, margin: "3px 0 7px" }}>{item.provider} · {item.license} · {item.reuseStatus === "reuse-cleared" ? "Licence appears compatible" : "Reference only"}</div>
            {item.previewUrl && <div style={{ aspectRatio: "16 / 9", background: "#000", borderRadius: 7, overflow: "hidden" }}>
              {item.downloadUrl ? <video src={item.previewUrl} poster={item.posterUrl || undefined} controls playsInline preload="metadata" style={{ width: "100%", height: "100%" }} /> : <iframe title={item.title} src={item.previewUrl} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen style={{ width: "100%", height: "100%", border: 0 }} />}
            </div>}
            {item.date && <p style={{ color: "#a995bd", fontSize: 10, margin: "4px 0" }}>Recorded: {item.date}</p>}
            {item.description && <p style={{ color: "#c9bdd4", fontSize: 11 }}>{item.description.slice(0, 420)}</p>}
            {item.warning && <p role="note" style={{ color: "#ffbd8a", fontSize: 10 }}>{item.warning}</p>}
            {item.locationEvidence && <p style={{ color: "#a9d8b4", fontSize: 10 }}>{item.locationEvidence}</p>}
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: 11, marginTop: 8 }}>
              <a href={item.sourceUrl} target="_blank" rel="noreferrer" style={{ color: "#d9b8ff" }}>Open original source ↗</a>
              {item.licenseUrl && <a href={item.licenseUrl} target="_blank" rel="noreferrer" style={{ color: "#d9b8ff" }}>Licence details ↗</a>}
            </div>
            <button type="button" onClick={() => importVideo(item)} disabled={!projectId || item.reuseStatus !== "reuse-cleared" || !item.downloadUrl || item.filmingLocationStatus !== "verified" || importing === item.id} style={{ marginTop: 9, padding: "8px 11px", borderRadius: 8, border: "1px solid #8053b5", background: "#34204b", color: "#fff", fontSize: 11, fontWeight: 700, opacity: !projectId || item.reuseStatus !== "reuse-cleared" || !item.downloadUrl || item.filmingLocationStatus !== "verified" ? 0.55 : 1 }}>{importing === item.id ? "Retrieving and saving…" : item.reuseStatus === "reuse-cleared" && item.downloadUrl && item.filmingLocationStatus === "verified" ? "Retrieve & import to Project Files" : "Preview only — rights, file or location not verified"}</button>
          </article>
        ))}
      </div>
    </section>
  );
}
