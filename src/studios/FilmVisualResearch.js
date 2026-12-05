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
    .replace(/\b(?:please|nyx|find|search|research|look for|show me|give me|collect|gather|pictures?|photos?|images?|visual references?|references?|footage|videos?|clips?|scenarios?|scenes?|shots?|about|for my film|for the movie|for the documentary|every detail|all details|preferably|prefer|downloadable|photograph|photography|real)\b/gi, " ")
    .replace(/\s+/g, " ").trim().slice(0, 180) || String(message || "").slice(0, 180);
}

function imageSearchQueries(message) {
  const q = queryForImages(message);
  const lower = q.toLowerCase();
  const candidates = [q];
  // Relax long natural-language prompts into useful subject/place searches.
  const subject = lower.match(/\b(elephants?|lions?|giraffes?|zebras?|rhinos?|buffalo|birds?|wildlife|protests?|riots?|waterfalls?|beaches?|mountains?|hotels?|streets?|markets?)\b/)?.[0];
  const place = lower.match(/\b(amboseli|masai mara|maasai mara|tsavo|nairobi|kenya|mombasa|kisumu|nakuru|tanzania|uganda)\b/)?.[0];
  if (subject && place) candidates.push(subject + " " + place);
  if (subject) candidates.push(subject + " Kenya");
  if (subject === "elephant" || subject === "elephants") candidates.push("African elephants");
  if (place) candidates.push("wildlife " + place);
  return [...new Set(candidates.map(value => value.trim()).filter(Boolean))].slice(0, 4);
}

async function requestCommonsImages(query) {
  const params = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: "filetype:bitmap " + query,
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
  return Object.values(payload?.query?.pages || {});
}

function requestedPlaceFromMessage(message) {
  const match = String(message || "").match(/\b(?:in|at|near|around|through|throughout|from|across)\s+(?:the\s+)?([a-z][a-z\s'-]{1,35}?)(?=\s+(?:during|between|for|about|with|using|from|on|filmed|recorded|shot|in|at|near|20\d{2}|19\d{2})\b|[,.;]|$)/i);
  return String(match?.[1] || "").trim().replace(/\s+/g, " ");
}

function requestedActionFromMessage(message) {
  return String(message || "").match(/\b(walk(?:ing|ed|s)?|run(?:ning|s)?|swim(?:ming|s)?|feed(?:ing|s)?|drink(?:ing|s)?|rest(?:ing|s)?)\b/i)?.[1] || "";
}

function requestedSubjectFromMessage(message) {
  return String(message || "").match(/\b(elephants?|giraffes?|zebras?|lions?|leopards?|cheetahs?|rhinos?|buffalo(?:es)?|hippos?|crocodiles?|ostriches?|flamingos?|monkeys?|baboons?|horses?|camels?)\b/i)?.[1]?.toLowerCase() || "";
}

function normalizeCommonsImagePages(pages, message = "") {
  const requestedPlace = requestedPlaceFromMessage(message);
  const requestedAction = requestedActionFromMessage(message).toLowerCase();
  const requestedSubject = requestedSubjectFromMessage(message);
  return pages.map(page => {
    const info = page.imageinfo?.[0];
    if (!info?.url || !String(info.mime || "").startsWith("image/")) return null;
    const meta = info.extmetadata || {};
    const license = licenseDetails(meta);
    const title = String(page.title || "").replace(/^File:/i, "");
    const description = plain(meta.ImageDescription?.value || meta.ObjectName?.value || "");
    const creator = plain(meta.Artist?.value || meta.Credit?.value || "");
    const location = plain(meta.RecordingLocation?.value || meta.LocationCreated?.value || meta.LocationOfCreation?.value || meta.Location?.value || meta.ObjectLocation?.value || "");
    const normalizedLocation = location.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const normalizedPlace = requestedPlace.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const locationMatches = !requestedPlace || Boolean(normalizedLocation && (" " + normalizedLocation + " ").includes(" " + normalizedPlace + " "));
    const evidenceText = (title + " " + description).toLowerCase();
    const subjectSingular = requestedSubject.replace(/(?:es|s)$/, "");
    const subjectMatches = !requestedSubject || evidenceText.includes(requestedSubject) || evidenceText.includes(subjectSingular);
    const actionMatches = !requestedAction || (requestedAction.startsWith("walk")
      ? /\bwalk(?:ing|ed|s)?\b|\bmove(?:s|d)? by\b|\bstride(?:s|d)?\b/i.test(evidenceText)
      : requestedAction.startsWith("run") ? /\brun(?:ning|s)?\b/i.test(evidenceText)
      : requestedAction.startsWith("swim") ? /\bswim(?:ming|s)?\b/i.test(evidenceText)
      : requestedAction.startsWith("feed") ? /\bfeed(?:ing|s)?\b|\bgraz(?:e|ing|es|ed)\b/i.test(evidenceText)
      : requestedAction.startsWith("drink") ? /\bdrink(?:ing|s)?\b/i.test(evidenceText)
      : /\brest(?:ing|s)?\b/i.test(evidenceText));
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
      locationRequired: Boolean(requestedPlace),
      requestedPlace,
      filmingLocationStatus: !requestedPlace ? (location ? "source-described" : "not-required") : locationMatches ? "verified" : "unverified",
      locationEvidence: !requestedPlace
        ? (location ? "Source location metadata: " + location : "No specific filming location was requested.")
        : locationMatches ? "Recording-location metadata identifies the requested place: " + requestedPlace + " (" + location + ")."
        : location ? "Source location metadata does not match requested place " + requestedPlace + ": " + location + "." : "No matching recording-location metadata was found for " + requestedPlace + ".",
      contentMatchStatus: actionMatches && subjectMatches,
      contentEvidence: description || title
    };
  }).filter(Boolean);
}

export async function searchFilmVisualReferences(message) {
  const queries = imageSearchQueries(message);
  const collected = [];
  const errors = [];
  for (const query of queries) {
    try {
      const pages = await requestCommonsImages(query);
      collected.push(...normalizeCommonsImagePages(pages, message));
      // Stop once a useful batch exists; broad fallback terms should not swamp relevance.
      if (collected.length >= 8) break;
    } catch (error) {
      errors.push(error);
    }
  }
  if (!collected.length && errors.length === queries.length) throw errors[0];
  return collected.filter((item, index, all) => all.findIndex(other => other.url === item.url) === index)
    .sort((a, b) => Number(b.reuseStatus === "reuse-cleared") - Number(a.reuseStatus === "reuse-cleared"))
    .slice(0, 18);
}

export async function importFilmImageReference({ projectId, source }) {
  if (!projectId || !source?.downloadUrl || source?.mediaType !== "image" || source?.reuseStatus !== "reuse-cleared") {
    throw new Error("This image is reference-only or does not have a reuse-cleared direct file.");
  }
  if (source?.locationRequired && source?.filmingLocationStatus !== "verified") {
    throw new Error("This image's recording location does not verify the requested place. It can remain a reference, but cannot be imported as location-matched footage.");
  }
  if (source?.contentMatchStatus === false) {
    throw new Error("This image does not show the requested action in its source description. Keep it as a reference only.");
  }
  return importResearchMedia({ projectId, studioId: "film", mediaType: "image", source });
}
