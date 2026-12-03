const COMMONS_API = "https://commons.wikimedia.org/w/api.php";
const MAX_IMAGE_BYTES = 50 * 1024 * 1024;

function plain(value) {
  return String(value || "").replace(/<[^>]*>/g, " ").replace(/&amp;/g, "&").replace(/&#\d+;/g, " ").replace(/\s+/g, " ").trim();
}

function licenseDetails(meta = {}) {
  const name = plain(meta.LicenseShortName?.value || meta.License?.value || "");
  const url = plain(meta.LicenseUrl?.value || "");
  const key = (name + " " + url).toLowerCase();
  const allowed = /\bcc[\s-]?0\b|public domain|\bcc[\s-]?by(?:[\s-]?sa)?\b|creative commons attribution/i.test(key) &&
    !/non.?commercial|no.?derivatives|\bnd\b|\bnc\b/.test(key);
  return { name: name || "Licence not established", url, cleared: allowed };
}

function queryForImages(message) {
  return String(message || "")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/\b(?:please|nyx|find|search|research|look for|show me|give me|collect|gather|pictures?|photos?|images?|visual references?|references?|footage|videos?|clips?|scenarios?|scenes?|shots?|about|for my film|for the movie|for the documentary|every detail|all details)\b/gi, " ")
    .replace(/\s+/g, " ").trim().slice(0, 180) || String(message || "").slice(0, 180);
}

export async function searchFilmVisualReferences(message) {
  const q = queryForImages(message);
  const params = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: "filetype:bitmap " + q,
    gsrnamespace: "6",
    gsrlimit: "24",
    prop: "imageinfo|coordinates",
    iiprop: "url|size|mime|extmetadata",
    iiurlwidth: "1000",
    coprop: "country|region|name|globe",
    format: "json",
    origin: "*"
  });
  const response = await fetch(COMMONS_API + "?" + params.toString(), {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) throw new Error("Wikimedia Commons image search returned HTTP " + response.status + ".");
  const payload = await response.json();
  const pages = Object.values(payload?.query?.pages || {});
  const results = pages.map(page => {
    const info = page.imageinfo?.[0];
    if (!info?.url || !String(info.mime || "").startsWith("image/")) return null;
    const meta = info.extmetadata || {};
    const license = licenseDetails(meta);
    const title = String(page.title || "").replace(/^File:/i, "");
    const description = plain(meta.ImageDescription?.value || meta.ObjectName?.value || "");
    const creator = plain(meta.Artist?.value || meta.Credit?.value || "");
    const location = plain(meta.Location?.value || meta.LocationCreated?.value || meta.LocationOfCreation?.value || meta.ObjectLocation?.value || "");
    const url = String(info.descriptionurl || ("https://commons.wikimedia.org/wiki/" + encodeURIComponent(page.title.replace(/ /g, "_"))));
    const downloadUrl = license.cleared && Number(info.size || 0) > 0 && Number(info.size || 0) <= MAX_IMAGE_BYTES ? String(info.url) : "";
    return {
      title,
      url,
      previewUrl: String(info.thumburl || info.url),
      downloadUrl,
      mediaType: "image",
      platform: "Wikimedia Commons",
      description: [description, creator ? "Creator: " + creator : "", location ? "Location metadata: " + location : ""].filter(Boolean).join(" "),
      creator,
      license: license.name,
      licenseUrl: license.url,
      attribution: [creator, title, license.name, url].filter(Boolean).join(" — "),
      fileSizeBytes: Number(info.size || 0),
      verified: true,
      reuseStatus: license.cleared && downloadUrl ? "reuse-cleared" : "reference-only",
      filmingLocationStatus: location ? "verified" : "unverified",
      locationEvidence: location ? "Commons metadata lists: " + location : "No explicit location metadata was found; use as a visual reference, not proof of the scene's location.",
      contentEvidence: description || title
    };
  }).filter(Boolean);
  return results.filter((item, index, all) => all.findIndex(other => other.url === item.url) === index).slice(0, 18);
}

export async function importFilmImageReference({ projectId, source }) {
  if (!projectId || !source?.downloadUrl || source?.mediaType !== "image" || source?.reuseStatus !== "reuse-cleared") {
    throw new Error("This image is reference-only or does not have a reuse-cleared direct file.");
  }
  const response = await fetch(source.downloadUrl, { credentials: "omit", signal: AbortSignal.timeout(45000) });
  if (!response.ok) throw new Error("The image source refused the download (HTTP " + response.status + ").");
  const blob = await response.blob();
  if (!blob.size || blob.size > MAX_IMAGE_BYTES || !blob.type.startsWith("image/")) {
    throw new Error("The source did not return a valid image within NYX's 50 MB project limit.");
  }
  const extension = /\.(jpe?g|png|webp|gif|tiff?)(?:$|[?#])/i.exec(source.downloadUrl)?.[1] || "jpg";
  const file = new File([blob], String(source.title || "visual-reference").replace(/[^a-z0-9._-]+/gi, "-").slice(0, 80) + "." + extension, { type: blob.type });
  const { saveProjectAsset } = await import("./ProjectAssets");
  return saveProjectAsset({
    projectId,
    studioId: "film",
    file,
    assetType: "image",
    metadata: {
      importedFrom: "nyx-film-chat-visual-research",
      provider: source.platform || "Wikimedia Commons",
      sourceUrl: source.url,
      creator: source.creator || "",
      license: source.license || "",
      licenseUrl: source.licenseUrl || "",
      attribution: source.attribution || "",
      locationEvidence: source.locationEvidence || "",
      contentEvidence: source.contentEvidence || "",
      sourceAttributionRequired: true,
      retrievalVerified: true
    }
  });
}
