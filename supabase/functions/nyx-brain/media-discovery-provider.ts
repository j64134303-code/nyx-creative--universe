import type {
  DiscoveredSource, InspectedSource, ResearchDiscoveryProvider, ResearchRequest
} from "./research-discovery.ts";

const COMMONS_API = "https://commons.wikimedia.org/w/api.php";
const ARCHIVE_API = "https://archive.org";

type Candidate = {
  source: DiscoveredSource;
  inspected: InspectedSource;
};

function text(value: unknown, limit = 1200): string {
  return typeof value === "string" ? value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, limit) : "";
}

function safeHttps(value: string): boolean {
  try {
    const u = new URL(value);
    return u.protocol === "https:" && !u.username && !u.password &&
      !["localhost", "127.0.0.1", "::1"].includes(u.hostname) && !u.hostname.endsWith(".local");
  } catch { return false; }
}

function durationSeconds(value: unknown): number | undefined {
  if(typeof value==="number")return Number.isFinite(value)&&value>0&&value<86400?value:undefined;
  if(typeof value!=="string")return undefined;
  const raw=value.trim();
  const parts=raw.split(":").map(Number);
  if(parts.length===2&&parts.every(Number.isFinite)){
    const n=parts[0]*60+parts[1];return n>0&&n<86400?n:undefined;
  }
  if(parts.length===3&&parts.every(Number.isFinite)){
    const n=parts[0]*3600+parts[1]*60+parts[2];return n>0&&n<86400?n:undefined;
  }
  const n=Number(raw);return Number.isFinite(n)&&n>0&&n<86400?n:undefined;
}

function rights(name: string, url: string): InspectedSource["rights"] {
  const value = (name + " " + url).toLowerCase();
  const reusable = /cc0|public domain|creativecommons\.org\/(licenses\/(by|by-sa)\/|publicdomain\/(mark|zero)\/)/i.test(value) &&
    !/non.?commercial|no.?derivatives|\bcc\s?by-nc|\bcc\s?by-nd/i.test(value);
  return {
    status: reusable ? "verified" : "restricted",
    license: name || undefined,
    licenseUrl: url || undefined,
    notes: reusable
      ? "Catalogue metadata identifies an open licence. Check attribution and licence conditions before publication."
      : "Reuse permission is not established. This item may be used as a reference, but do not republish it without permission."
  };
}

function mediaKind(request: ResearchRequest): "video" | "image" | "audio" {
  return request.media?.kind === "video" || request.media?.kind === "audio" ? request.media.kind : "image";
}

function matchesDuration(actual: number | undefined, target: number | undefined): boolean {
  if (!target) return true;
  if (!actual) return false;
  return Math.abs(actual - target) <= Math.max(3, Math.round(target * 0.1));
}

/**
 * Public-catalogue media discovery. Search results are only candidates.
 * A source is returned as inspected only after catalogue metadata identifies
 * the actual file URL, MIME, size, duration (where supplied), and rights.
 * Import and browser playback decoding remain a separate delivery verification.
 */
export function createCommonsArchiveMediaProvider(fallback: ResearchDiscoveryProvider, options: { planQueries?: (request: ResearchRequest) => Promise<string[]> } = {}): ResearchDiscoveryProvider {
  const cache = new Map<string, Candidate>();

  async function commons(request: ResearchRequest): Promise<Candidate[]> {
    const kind = mediaKind(request);
    if (kind === "audio") return [];
    const queries=options.planQueries?await options.planQueries(request):[request.task];
    const payloads=await Promise.all(queries.slice(0,6).map(async query=>{
      const params = new URLSearchParams({
        action: "query",generator: "search",gsrsearch: query.slice(0,300),
        gsrnamespace: "6",gsrlimit: "30",prop: "imageinfo",
        iiprop: "url|size|mime|extmetadata",iiurlwidth: "1000",
        format: "json",origin: "*"
      });
      const response=await fetch(COMMONS_API+"?"+params.toString(),{
        headers:{"Accept":"application/json"},signal:AbortSignal.timeout(15000)
      });
      if(!response.ok)throw new Error("Wikimedia Commons media search failed (HTTP "+response.status+").");
      return await response.json() as {query?:{pages?:Record<string,any>}};
    }));
    const pageMap=new Map<string,any>();
    for(const payload of payloads)for(const [key,page] of Object.entries(payload.query?.pages||{}))pageMap.set(String(page.pageid||key),page);
    return [...pageMap.values()].flatMap((page: any, index) => {
      const info = page.imageinfo?.[0];
      const url = text(info?.url, 2000);
      const mime = text(info?.mime, 120);
      const isVideo = /^video\//i.test(mime) || /\.(mp4|webm|ogv|ogg|mov|m4v)(?:$|[?#])/i.test(url);
      const isImage = /^image\//i.test(mime) && !/\.svg(?:$|[?#])/i.test(url);
      if (!safeHttps(url) || !(kind === "video" ? isVideo : isImage)) return [];
      const meta = info?.extmetadata || {};
      const title = text(page.title, 300).replace(/^File:/, "") || "Wikimedia Commons media";
      const description = text(meta.ImageDescription?.value || meta.ObjectName?.value, 1800);
      const licenseName = text(meta.LicenseShortName?.value || meta.License?.value, 120);
      const licenseUrl = text(meta.LicenseUrl?.value, 1000);
      const duration = durationSeconds(meta.Duration?.value || meta.MediaDuration?.value);
      const size = Number(info.size || 0);
      if (!size || size > 50 * 1024 * 1024 || (kind === "video" && !matchesDuration(duration, request.media?.durationSeconds))) return [];
      const pageUrl = "https://commons.wikimedia.org/wiki/" + encodeURIComponent(String(page.title || "").replace(/ /g, "_"));
      const id = "commons-media-" + String(page.pageid || index);
      const source: DiscoveredSource = {
        id, title, url: pageUrl, domain: "commons.wikimedia.org", publisher: "Wikimedia Commons",
        sourceType: "platform", mediaType: kind, snippet: description,
        candidateRelevance: 0.75
      };
      const inspected: InspectedSource = {
        ...source, inspected: true, inspectedText: [title, description, licenseName].filter(Boolean).join("\n"),
        contentSummary: description.slice(0, 500), claims: [],
        mediaMetadata: { durationSeconds: duration, width: Number(info.width) || undefined, height: Number(info.height) || undefined, mimeType: mime, playable: kind === "video" },
        rights: rights(licenseName, licenseUrl),
        inspectionChecks: [
          { name: "catalogue_file_metadata", passed: true, detail: "Commons returned a direct media file, MIME type and file size." },
          { name: "file_size_limit", passed: true, detail: "File is within NYX's current 50 MB import limit." },
          { name: "duration_match", passed: kind !== "video" || Boolean(duration), detail: duration ? "Catalogue duration: " + duration + " seconds." : "No reliable duration was supplied." },
          { name: "reuse_rights", passed: true, detail: licenseName || "Licence not established; reference-only." }
        ]
      };
      inspected.mediaFileUrl = url;
      cache.set(id, { source, inspected });
      return [{ source, inspected }];
    });
  }

  async function openverseAudio(request: ResearchRequest): Promise<Candidate[]> {
    if (mediaKind(request) !== "audio") return [];
    const queries=options.planQueries?await options.planQueries(request):[request.task];
    const payloads=await Promise.all(queries.slice(0,6).map(async query=>{
      const url=new URL("https://api.openverse.org/v1/audio/");
      url.search=new URLSearchParams({q:query.slice(0,180),page_size:"20",filter_dead:"true"}).toString();
      const response=await fetch(url.toString(),{headers:{"Accept":"application/json"},signal:AbortSignal.timeout(15000)});
      if(!response.ok)throw new Error("Openverse audio search failed (HTTP "+response.status+").");
      return await response.json() as {results?:Array<Record<string,any>>};
    }));
    const byId=new Map<string,Record<string,any>>();
    for(const payload of payloads)for(const item of payload.results||[]){
      const id=text(item.id,180);if(id&&!byId.has(id))byId.set(id,item);
    }
    return [...byId.values()].flatMap((item,index)=>{
      const fileUrl=text(item.url,2000),landing=text(item.foreign_landing_url,2000);
      if(!safeHttps(fileUrl)||!safeHttps(landing))return [];
      const host=new URL(fileUrl).hostname.toLowerCase();
      const importHost=host==="upload.wikimedia.org"||host==="archive.org"||host.endsWith(".archive.org");
      if(!importHost)return [];
      const size=Number(item.filesize||0),duration=durationSeconds(item.duration);
      const extension=text(item.filetype,100).toLowerCase().replace(/^\./,"");
      const mime=extension==="mp3"?"audio/mpeg":extension==="ogg"?"audio/ogg":extension==="wav"?"audio/wav":extension==="flac"?"audio/flac":extension==="m4a"?"audio/mp4":extension.startsWith("audio/")?extension:"";
      if(!size||size>50*1024*1024||!mime)return [];
      if(!matchesDuration(duration,request.media?.durationSeconds))return [];
      const license=text(item.license,80).toLowerCase();
      const licenseName=license?license.toUpperCase().replace(/^BY(-SA|-NC|-ND)?$/,"CC BY$1"):"";
      const licenseUrl=text(item.license_url,1000);
      const title=text(item.title,300)||"Openly catalogued audio";
      const creator=text(item.creator,200);
      const id="openverse-audio-"+text(item.id,100);
      const source:DiscoveredSource={
        id,title,url:landing,domain:new URL(landing).hostname,publisher:text(item.source,120)||"Openverse catalogue",
        author:creator||undefined,sourceType:"platform",mediaType:"audio",snippet:text(item.attribution,1000),
        candidateRelevance:0.8
      };
      const inspected:InspectedSource={
        ...source,inspected:true,inspectedText:[title,creator,licenseName, text(item.tags,800)].filter(Boolean).join("\\n"),
        contentSummary:"Openverse catalogue audio. Creator: "+(creator||"not supplied")+". Duration: "+(duration||"unknown")+" seconds.",
        claims:[],mediaMetadata:{durationSeconds:duration,mimeType:mime,playable:true},
        rights:rights(licenseName,licenseUrl),
        inspectionChecks:[
          {name:"catalogue_metadata",passed:true,detail:"Openverse returned a catalogue record, direct media URL, creator and licence metadata where available."},
          {name:"approved_file_host",passed:true,detail:"Direct file host is an approved Wikimedia Commons or Internet Archive host."},
          {name:"file_size_limit",passed:true,detail:"Audio file is within NYX's current 50 MB import limit."},
          {name:"duration_match",passed:!request.media?.durationSeconds||Boolean(duration),detail:duration?"Catalogue duration: "+duration+" seconds.":"No exact duration was requested."},
          {name:"reuse_rights",passed:true,detail:licenseName||"No reusable licence established; reference-only."}
        ]
      };
      inspected.mediaFileUrl=fileUrl;
      cache.set(id,{source,inspected});
      return [{source,inspected}];
    });
  }

  async function archiveVideos(request: ResearchRequest): Promise<Candidate[]> {
    if (mediaKind(request) !== "video") return [];
    const queries=options.planQueries?await options.planQueries(request):[request.task];
    const payloads=await Promise.all(queries.slice(0,6).map(async query=>{
      const clean=query.replace(/["\\]/g," ").slice(0,160);
      const q='mediatype:movies AND (title:"'+clean+'" OR description:"'+clean+'")';
      const search=new URL(ARCHIVE_API+"/advancedsearch.php");
      search.search=new URLSearchParams({q,fl:"identifier,title,description,creator,date",rows:"20",output:"json"}).toString();
      const response=await fetch(search.toString(),{headers:{"Accept":"application/json"},signal:AbortSignal.timeout(15000)});
      if(!response.ok)throw new Error("Internet Archive media search failed (HTTP "+response.status+").");
      return await response.json() as {response?:{docs?:Array<Record<string,unknown>>}};
    }));
    const docMap=new Map<string,Record<string,unknown>>();
    for(const payload of payloads)for(const doc of payload.response?.docs||[]){
      const identifier=text(doc.identifier,180);if(identifier&&!docMap.has(identifier))docMap.set(identifier,doc);
    }
    const docs=[...docMap.values()].slice(0,24);
    return (await Promise.all(docs.map(async (doc, index) => {
      const identifier = text(doc.identifier, 180);
      if (!/^[a-zA-Z0-9._-]+$/.test(identifier)) return null;
      try {
        const metaResponse = await fetch(ARCHIVE_API + "/metadata/" + encodeURIComponent(identifier), { signal: AbortSignal.timeout(10000) });
        if (!metaResponse.ok) return null;
        const meta = await metaResponse.json() as { metadata?: Record<string, any>; files?: Array<Record<string, any>> };
        const files = Array.isArray(meta.files) ? meta.files : [];
        const file = files.filter(f => /\.(mp4|webm|ogv|ogg|mov|m4v)$/i.test(text(f.name, 500)) &&
          Number(f.size || 0) > 0 && Number(f.size || 0) <= 50 * 1024 * 1024 &&
          !/private|sample|thumb|_meta/i.test(text(f.name, 500)))
          .sort((a,b) => Number(a.size || 0) - Number(b.size || 0))[0];
        if (!file) return null;
        const filename = text(file.name, 500);
        const duration = durationSeconds(file.length || meta.metadata?.runtime);
        if (!matchesDuration(duration, request.media?.durationSeconds)) return null;
        const downloadUrl = ARCHIVE_API + "/download/" + encodeURIComponent(identifier) + "/" + encodeURIComponent(filename);
        if (!safeHttps(downloadUrl)) return null;
        const licenseName = text(meta.metadata?.license || meta.metadata?.rights, 200);
        const licenseUrl = text(meta.metadata?.licenseurl, 1000);
        const title = text(meta.metadata?.title || doc.title, 300) || identifier;
        const description = text(meta.metadata?.description || doc.description, 1800);
        const id = "ia-media-" + identifier;
        const source: DiscoveredSource = {
          id, title, url: ARCHIVE_API + "/details/" + encodeURIComponent(identifier),
          domain: "archive.org", publisher: "Internet Archive", author: text(meta.metadata?.creator,200) || undefined, sourceType: "platform",
          mediaType: "video", snippet: description, candidateRelevance: 0.7
        };
        const inspected: InspectedSource = {
          ...source, inspected: true, inspectedText: [title, description, text(meta.metadata?.creator, 200)].filter(Boolean).join("\n"),
          contentSummary: description.slice(0, 500), claims: [],
          mediaMetadata: { durationSeconds: duration, mimeType: text(file.format, 120), playable: true },
          rights: rights(licenseName, licenseUrl),
          inspectionChecks: [
            { name: "catalogue_file_metadata", passed: true, detail: "Internet Archive metadata identifies a direct video file." },
            { name: "file_size_limit", passed: true, detail: "File is within NYX's current 50 MB import limit." },
            { name: "duration_match", passed: Boolean(duration), detail: duration ? "Catalogue duration: " + duration + " seconds." : "No reliable duration was supplied." },
            { name: "reuse_rights", passed: true, detail: licenseName || "Licence not established; reference-only." }
          ]
        };
        // The actual file URL is deliberately stored as a metadata field for the
        // import adapter; the catalogue page remains the human-readable source.
        (inspected as any).mediaFileUrl = downloadUrl;
        cache.set(id, { source, inspected });
        return { source, inspected };
      } catch { return null; }
    }))).filter((item): item is Candidate => Boolean(item));
  }

  return {
    async discover(request: ResearchRequest): Promise<DiscoveredSource[]> {
      if (!request.domain.startsWith("existing_")) return fallback.discover(request);
      const [commonsItems, archiveItems, audioItems] = await Promise.all([
        commons(request).catch(() => []),
        archiveVideos(request).catch(() => []),
        openverseAudio(request).catch(() => [])
      ]);
      return [...commonsItems, ...archiveItems, ...audioItems].map(item => item.source)
        .sort((a,b) => b.candidateRelevance - a.candidateRelevance);
    },
    async inspect(source: DiscoveredSource, request: ResearchRequest): Promise<InspectedSource> {
      const cached = cache.get(source.id);
      if (cached) return cached.inspected;
      return fallback.inspect(source, request);
    },
    async synthesize(request: ResearchRequest, sources: InspectedSource[]) {
      if (request.domain.startsWith("existing_")) {
        return {
          findings: sources.map(source => ({
            claim: source.title + (source.contentSummary ? ": " + source.contentSummary : ""),
            sourceIds: [source.id],
            confidence: "medium" as const,
            caveat: "Catalogue metadata is not a substitute for watching the full media."
          })),
          disagreements: [],
          gaps: sources.length ? [] : ["No matching public-catalogue media files passed metadata checks."]
        };
      }
      return fallback.synthesize(request, sources);
    }
  };
}
