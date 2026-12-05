import React, { useState } from "react";
import { saveProjectAsset } from "./ProjectAssets";
import { supabase } from "../lib/supabase";

const MAX_BYTES = 50 * 1024 * 1024;
const VIDEO_EXT = /\.(mp4|webm|ogv|ogg|mov|m4v)(?:$|[?#])/i;
const COMMONS_API = "https://commons.wikimedia.org/w/api.php";
function readBlobVideoDuration(blob) {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const video = document.createElement("video");
    video.preload = "metadata";
    const finish = (error, duration) => {
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(objectUrl);
      if (error) reject(error);
      else resolve(duration);
    };
    video.onloadedmetadata = () => {
      const duration = Number(video.duration);
      if (Number.isFinite(duration) && duration > 0) finish(null, duration);
      else finish(new Error("The downloaded video has no readable duration."));
    };
    video.onerror = () => finish(new Error("NYX could not read the downloaded video's duration."));
    video.src = objectUrl;
  });
}

// AP Archive publisher-hosted previews for documented June 2024 Kenya anti-tax protests.
// These remain external previews; NYX never attempts to extract or bypass a publisher player.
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
  const locationCue = queryText.match(/\b(?:in|at|near|around|across|from)\s+(?:the\s+)?([a-z][a-z\s'-]{1,35}?)(?=\s+(?:during|between|throughout|for|about|with|using|from|on|filmed|recorded|shot|in|at|near|20\d{2}|19\d{2})\b|[,.;]|$)/i);
  const requestedPlace = locationCue?.[1]?.trim().replace(/\s+/g, " ") || "";
  const locationText = declaredLocation.toLowerCase();
  const locationRequired = Boolean(requestedPlace);
  const hasLocation = Boolean(declaredLocation || gpsVerified);
  const matchesRequestedLocation = !locationRequired || Boolean(locationText && locationText.includes(requestedPlace.toLowerCase()));
  const verified = !locationRequired || (hasLocation && matchesRequestedLocation);
  return {
    verified,
    required: locationRequired,
    evidence: gpsVerified
      ? "The source includes recording GPS coordinates."
      : declaredLocation
        ? (matchesRequestedLocation ? "The source supplies explicit filming-location metadata: " + declaredLocation.slice(0, 180) : "The source location metadata does not match the requested place.")
        : locationRequired
          ? "A location was requested, but the source does not provide matching filming-location metadata."
          : "No specific filming location was requested; location metadata is not required for this search."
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
export default function VideoRetrievalEngine({ projectId, onImported }) {
  const [query, setQuery] = useState("");
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [importing, setImporting] = useState("");
  const [reviewedItems, setReviewedItems] = useState(() => new Set());

  async function search() {
    if (!query.trim()) { setError("Describe the footage you want NYX to find."); return; }
    setBusy(true); setError(""); setNotice(""); setItems([]);
    const q = query.trim();
    const kenyaProtestSearch = isKenyaProtestQuery(q);
    try {
      // Route the studio's visible search through the same authenticated live
      // research service used by Film chat. The service combines Tavily with
      // Commons/Internet Archive and returns page-inspected candidates.
      let liveResearchNotice = "";
      if (projectId) {
        try {
          const { data, error: researchError } = await supabase.functions.invoke("nyx-core", {
            body: { action: "film_research", studioId: "film", projectId, message: q }
          });
          if (researchError) throw researchError;
          if (!data?.success) throw new Error(data?.error || "Live research did not return a successful response.");
          const researchSources = Array.isArray(data.sources) ? data.sources : Array.isArray(data.research?.sources) ? data.research.sources : [];
          const liveVideos = researchSources
            .filter(source => source?.resourceType === "video")
            .map((source, index) => {
              let sourceUrl = String(source.url || "");
              let parsed;
              try { parsed = new URL(sourceUrl); } catch { return null; }
              if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) return null;
              const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();
              let previewUrl = source.previewUrl || "";
              if (!previewUrl && (host === "youtube.com" || host === "youtu.be" || host.endsWith(".youtube.com"))) {
                const videoId = host === "youtu.be" ? parsed.pathname.split("/").filter(Boolean)[0] : parsed.searchParams.get("v") || parsed.pathname.split("/").filter(Boolean).pop();
                if (videoId && /^[A-Za-z0-9_-]{6,20}$/.test(videoId)) previewUrl = "https://www.youtube-nocookie.com/embed/" + videoId;
              }
              return {
                id: "live:" + sourceUrl,
                provider: source.platform || host,
                title: source.title || "Untitled video source",
                description: source.description || "",
                previewUrl: previewUrl || source.downloadUrl || "",
                downloadUrl: source.downloadUrl || "",
                sourceUrl,
                creator: source.creator || "",
                license: source.license || "Licence not established",
                licenseUrl: source.licenseUrl || "",
                reuseStatus: source.reuseStatus || "reference-only",
                filmingLocationStatus: source.filmingLocationStatus || "unverified",
                locationEvidence: source.locationEvidence || "Filming location not established by the source metadata.",
                contentEvidence: source.contentEvidence || source.description || "",
                size: Number(source.fileSizeBytes || 0),
                mime: source.resourceType || "video/*",
                date: source.publishedDate || ""
              };
            }).filter(Boolean);
          const curated = kenyaProtestSearch ? curatedKenyaProtestVideos() : [];
          const combinedLive = [...curated, ...liveVideos]
            .filter((item, index, all) => all.findIndex(other => other.id === item.id) === index)
            .slice(0, 40);
          if (combinedLive.length) {
            setItems(combinedLive);
            setNotice("Live research returned " + liveVideos.length + " video candidate(s)" +
              (curated.length ? " plus " + curated.length + " AP Archive reference previews" : "") +
              ". Only confirmed direct video files can be imported; preview pages remain references. " +
              (data.research?.saveMessage || ""));
            return;
          }
          liveResearchNotice = data.research?.saveMessage || "Live research returned no video-file candidates.";
        } catch (liveError) {
          liveResearchNotice = "Live research could not be completed: " + String(liveError?.message || "provider unavailable").slice(0, 220);
        }
      } else {
        liveResearchNotice = "Select a saved project to use NYX live research.";
      }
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
          filmingLocationStatus: locationEvidence(meta, q).required ? (locationEvidence(meta, q).verified ? "verified" : "unverified") : "not-required",
          locationEvidence: locationEvidence(meta, q).evidence,
          contentEvidence: description.slice(0, 500), size: Number(info.size || 0),
          mime: info.mime || "video/*"
        };
      }).filter(Boolean).filter(item => !kenyaProtestSearch || isRelevantKenyaProtestRecord(item.title, item.description));

      const iaTerms = kenyaProtestSearch
        ? ["Kenya", "protest", "Finance Bill", "anti-tax", "Occupy Parliament"]
        : q.split(/\s+/).map(word => word.replace(/[^\w-]/g, "")).filter(word => word.length > 2).slice(0, 8);
      const iaQuery = "mediatype:movies AND (" + iaTerms.map(word => '(title:"' + word + '" OR description:"' + word + '")').join(" OR ") + ")";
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
                reuseStatus: license.status, filmingLocationStatus: loc.required ? (loc.verified ? "verified" : "unverified") : "not-required",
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
      setNotice((combined.length
        ? "Found " + combined.length + " archive video candidates. Direct video files can be added to a private working draft; external player-only previews cannot be placed on the editable timeline."
        : "No matching video candidates were returned by the archive fallback. Try a broader subject or different search terms.") +
        (liveResearchNotice ? " Live research: " + liveResearchNotice : ""));
    } catch (err) {
      setError(err.message || "Video search failed.");
    } finally { setBusy(false); }
  }

  async function importVideo(item) {
    if (!projectId) { setError("Select a saved NYX project before importing footage."); return; }
    if (!item.downloadUrl || !VIDEO_EXT.test(item.downloadUrl)) {
      setError("This source is an external player preview, not a direct video file. NYX cannot place it on the editable timeline without a downloadable video file from the source.");
      return;
    }
    if (item.size > MAX_BYTES) { setError("This file exceeds NYX's 50 MB project upload limit."); return; }
    setImporting(item.id); setError(""); setNotice("");
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 45000);
      let response;
      let blob;
      try {
        response = await fetch(item.downloadUrl, { method: "GET", credentials: "omit", signal: controller.signal });
        if (!response.ok) throw new Error("The source refused the file download (HTTP " + response.status + ").");
        const declaredSize = Number(response.headers.get("content-length") || 0);
        if (declaredSize > MAX_BYTES) throw new Error("This file exceeds NYX's 50 MB project upload limit.");
        blob = await response.blob();
      } finally {
        clearTimeout(timeoutId);
      }
      if (!blob.size || blob.size > MAX_BYTES) throw new Error("The retrieved video is empty or exceeds the 50 MB import limit.");
      const signature = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
      const ascii = String.fromCharCode(...signature);
      const isHtml = /^\s*</.test(ascii) || /^\s*\{/.test(ascii);
      const hasVideoSignature = ascii.includes("ftyp") || ascii.startsWith("OggS") || ascii.startsWith("RIFF") || ascii.startsWith("FLV") ||
        (signature[0] === 0x1a && signature[1] === 0x45 && signature[2] === 0xdf && signature[3] === 0xa3);
      if (isHtml || (!blob.type.startsWith("video/") && !hasVideoSignature)) throw new Error("The source returned a webpage or an unrecognised file, not a video.");
      const durationSeconds = await readBlobVideoDuration(blob);
      const extension = /\.(mp4|webm|ogv|ogg|mov|m4v)(?:$|[?#])/i.exec(item.downloadUrl)?.[1] || "mp4";
      const mimeType = blob.type || (extension === "webm" ? "video/webm" : extension === "ogv" || extension === "ogg" ? "video/ogg" : extension === "mov" ? "video/quicktime" : "video/mp4");
      const file = new File([blob], item.title.replace(/[^a-z0-9._-]+/gi, "-").slice(0, 90) + "." + extension, { type: mimeType });
      const saved = await saveProjectAsset({
        projectId, studioId: "film", file, assetType: "video",
        metadata: {
          importedFrom: "nyx-video-retrieval-engine", provider: item.provider,
          sourceUrl: item.sourceUrl, creator: item.creator, license: item.license,
          licenseUrl: item.licenseUrl, attribution: [item.creator, item.title, item.license, item.sourceUrl].filter(Boolean).join(" — "),
          locationEvidence: item.locationEvidence, contentEvidence: item.contentEvidence,
          sourceAttributionRequired: true, retrievalVerified: true, durationSeconds,
          draftUseOnly: item.reuseStatus !== "reuse-cleared",
          publicationReuseStatus: item.reuseStatus === "reuse-cleared" ? "source-licence-cleared" : "permission-not-established",
          publicationLocationStatus: item.filmingLocationStatus || "unverified",
          privateDraftNotice: "Added for private working-draft editing only. Reuse permission and requested filming location are not established; obtain permission and verify the source before public distribution."
        }
      });
      onImported?.(saved);
      setNotice("Added " + item.title + " to the private working draft. Public reuse permission and location are still unverified.");
    } catch (err) {
      setError(err.name === "AbortError" ? "The video download timed out after 45 seconds. No file was saved." : (err.message || "NYX could not retrieve this video file. The source may block browser downloads."));
    } finally { setImporting(""); }
  }

  return (
    <section className="nyx-video-retrieval" style={{ margin: "18px 0", padding: 14, border: "1px solid #4b3563", borderRadius: 12, background: "#120d1b", color: "#f5efff" }}>
      <div style={{ fontWeight: 800, fontSize: 16 }}>NYX Video Retrieval Engine</div>
      <p style={{ color: "#bcaecb", fontSize: 12, margin: "5px 0 12px" }}>Finds publisher previews and downloadable video files. Direct files may be added to a private working draft even when public reuse permission is unverified. External player-only previews cannot be extracted; NYX flags publication restrictions separately.</p>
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
            <div style={{ color: "#bcaecb", fontSize: 10, margin: "3px 0 7px" }}>{item.provider} · {item.license} · {item.reuseStatus === "reuse-cleared" ? "Reuse licence identified" : "Private draft only"}</div>
            {item.previewUrl && <div style={{ aspectRatio: "16 / 9", background: "#000", borderRadius: 7, overflow: "hidden" }}>
              {item.downloadUrl ? <video src={item.previewUrl} poster={item.posterUrl || undefined} controls playsInline preload="metadata" style={{ width: "100%", height: "100%" }} /> : <iframe title={item.title} src={item.previewUrl} loading="lazy" referrerPolicy="strict-origin-when-cross-origin" allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen style={{ width: "100%", height: "100%", border: 0 }} />}
            </div>}
            {item.date && <p style={{ color: "#a995bd", fontSize: 10, margin: "4px 0" }}>Recorded: {item.date}</p>}
            {item.description && <p style={{ color: "#c9bdd4", fontSize: 11 }}>{item.description.slice(0, 420)}</p>}
            {item.warning && <p role="note" style={{ color: "#ffbd8a", fontSize: 10 }}>{item.warning}</p>}
            {item.locationEvidence && <p style={{ color: item.filmingLocationStatus === "verified" || item.filmingLocationStatus === "source-described" ? "#c4b2db" : "#ffbd8a", fontSize: 10 }}>{item.filmingLocationStatus === "source-described" ? "Location described by publisher — manual verification needed. " : item.filmingLocationStatus === "verified" ? "Location metadata verified. " : "Location not verified. "}{item.locationEvidence}</p>}
            <button type="button" onClick={() => setReviewedItems(current => { const next = new Set(current); if (next.has(item.id)) next.delete(item.id); else next.add(item.id); return next; })} style={{ marginTop: 4, padding: "6px 9px", borderRadius: 7, border: "1px solid #59436f", background: reviewedItems.has(item.id) ? "#2a2034" : "#171020", color: "#d9c8ea", fontSize: 10 }}>{reviewedItems.has(item.id) ? "Marked reviewed ✓" : "Mark preview manually reviewed"}</button>
            {reviewedItems.has(item.id) && <p style={{ color: "#c5b2d8", fontSize: 10 }}>Preview reviewed for this session. This does not change the source's publication permission or location evidence.</p>}
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", fontSize: 11, marginTop: 8 }}>
              <a href={item.sourceUrl} target="_blank" rel="noreferrer" style={{ color: "#d9b8ff" }}>Open original source ↗</a>
              {item.licenseUrl && <a href={item.licenseUrl} target="_blank" rel="noreferrer" style={{ color: "#d9b8ff" }}>Licence details ↗</a>}
            </div>
            <button type="button" onClick={() => importVideo(item)} disabled={!projectId || !item.downloadUrl || !VIDEO_EXT.test(item.downloadUrl) || importing === item.id} style={{ marginTop: 9, padding: "8px 11px", borderRadius: 8, border: "1px solid #8053b5", background: "#34204b", color: "#fff", fontSize: 11, fontWeight: 700, opacity: !projectId || !item.downloadUrl || !VIDEO_EXT.test(item.downloadUrl) ? 0.55 : 1 }}>{importing === item.id ? "Retrieving and saving…" : item.downloadUrl && VIDEO_EXT.test(item.downloadUrl) ? "Add to private working draft" : "External preview only — source file unavailable"}</button>
          </article>
        ))}
      </div>
    </section>
  );
}
