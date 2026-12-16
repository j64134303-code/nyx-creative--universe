import type {
  DiscoveredSource, InspectedSource, ResearchDiscoveryProvider, ResearchRequest
} from "./research-discovery.ts";
import type { ResearchSourceEvidence, ResearchSynthesis } from "./provider.ts";

type TavilySearchResult = {
  title?: string;
  url?: string;
  content?: string;
  score?: number;
  published_date?: string;
};

type TavilyExtractResult = {
  url?: string;
  raw_content?: string;
  content?: string;
  images?: string[];
};

function safeText(value: unknown, limit: number): string {
  return typeof value === "string" ? value.replace(/\u0000/g, "").trim().slice(0, limit) : "";
}

function sourceType(host: string): DiscoveredSource["sourceType"] {
  const h = host.toLowerCase();
  if (/\.gov$|\.gov\.|\.go\.|\.int$|\.who\.int$|\.un\.org$/.test(h)) return "institutional";
  if (/\.edu$|\.ac\.|\.edu\.|pubmed|nature\.com|science\.org|sciencedirect|springer|wiley/.test(h)) return "academic";
  if (/reuters|apnews|bbc|theguardian|nytimes|aljazeera|nation\.africa/.test(h)) return "editorial";
  if (/youtube|vimeo|tiktok|instagram|facebook/.test(h)) return "platform";
  return "unknown";
}

function hasReuseLicense(text: string): string | undefined {
  const match = text.match(/\b(CC BY(?:-SA|-NC|-ND)?(?: 4\.0| 3\.0)?|CC0|Creative Commons [^.;\n]{0,80}|Public Domain)\b/i);
  return match?.[0];
}

function safeHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return false;
    const host = url.hostname.toLowerCase();
    if (host === "localhost" || host.endsWith(".local") || host === "127.0.0.1" || host === "::1") return false;
    return true;
  } catch { return false; }
}

/**
 * Tavily-backed discovery and publisher-page extraction. Search snippets are
 * retained only as candidate metadata; only extracted page text is evidence.
 * Unknown copyright status is never treated as permission to reuse material.
 */
export function createTavilyResearchProvider(input: {
  apiKey?: string;
  synthesize: (question: string, sources: ResearchSourceEvidence[]) => Promise<ResearchSynthesis>;
  planQueries?: (request: ResearchRequest) => Promise<string[]>;
}): ResearchDiscoveryProvider {
  const apiKey = input.apiKey || Deno.env.get("TAVILY_API_KEY") || "";

  return {
    async discover(request: ResearchRequest): Promise<DiscoveredSource[]> {
      if (!apiKey) throw new Error("Tavily research is not configured in this NYX runtime.");
      const queries = input.planQueries
        ? await input.planQueries(request)
        : [[request.task,request.purpose,"credible independent sources primary evidence publisher pages"].filter(Boolean).join(" ")];
      const searchResults = await Promise.all(queries.slice(0,7).map(async query => {
        const response = await fetch("https://api.tavily.com/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(18000),
          body: JSON.stringify({
            api_key: apiKey,
            query: query.slice(0, 1400),
            search_depth: "advanced",
            max_results: 8,
            include_answer: false,
            include_raw_content: false,
            ...(request.freshness === "current" ? { days: 7 } : request.freshness === "recent" ? { days: 30 } : {})
          })
        });
        if (!response.ok) throw new Error("Tavily search failed with HTTP " + response.status + ".");
        const payload = await response.json() as { results?: TavilySearchResult[] };
        return Array.isArray(payload.results) ? payload.results : [];
      }));
      const merged = new Map<string,TavilySearchResult>();
      for (const item of searchResults.flat()) {
        const url = safeText(item.url,2000);
        if (!url || !safeHttpsUrl(url)) continue;
        const key = url.split("#")[0].replace(/\/$/,"").toLowerCase();
        const previous = merged.get(key);
        if (!previous || Number(item.score||0)>Number(previous.score||0)) merged.set(key,item);
      }
      return [...merged.values()].sort((a,b)=>Number(b.score||0)-Number(a.score||0)).slice(0,24).flatMap((item, index) => {
        const url = safeText(item.url, 2000);
        if (!url || !safeHttpsUrl(url)) return [];
        const host = new URL(url).hostname.toLowerCase().replace(/^www\\./, "");
        return [{
          id: "tavily-" + index + "-" + btoa(url).replace(/[^a-z0-9]/gi, "").slice(0, 18),
          title: safeText(item.title, 300) || host,
          url,
          domain: host,
          publisher: host,
          publishedAt: safeText(item.published_date, 80) || undefined,
          sourceType: sourceType(host),
          mediaType: "webpage" as const,
          snippet: safeText(item.content, 1600) || undefined,
          candidateRelevance: Number.isFinite(item.score) ? Math.max(0, Math.min(1, Number(item.score))) : 0.25
        }];
      });
    },

    async inspect(source: DiscoveredSource): Promise<InspectedSource> {
    async inspect(source: DiscoveredSource): Promise<InspectedSource> {
      const base: InspectedSource = {
        ...source,
        inspected: false,
        inspectedText: "",
        contentSummary: "",
        claims: [],
        rights: {
          status: "restricted",
          notes: "Reuse permission has not been established. Treat this as a research reference; obtain permission or verify a reuse licence before publishing source material."
        },
        inspectionChecks: [
          { name: "publisher_page_extracted", passed: false, detail: "Publisher page text has not yet been extracted." },
          { name: "reuse_rights", passed: true, detail: "Reuse is not assumed; source is reference-only until rights are verified." }
        ]
      };
      if (!apiKey || !safeHttpsUrl(source.url)) return base;
      try {
        const response = await fetch("https://api.tavily.com/extract", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(18000),
          body: JSON.stringify({
            api_key: apiKey,
            urls: [source.url],
            extract_depth: "advanced",
            format: "text"
          })
        });
        if (!response.ok) return base;
        const payload = await response.json() as { results?: TavilyExtractResult[] };
        const extracted = (Array.isArray(payload.results) ? payload.results : [])
          .find(item => item.url && new URL(item.url).hostname === new URL(source.url).hostname);
        const text = safeText(extracted?.raw_content || extracted?.content, 14000);
        if (text.length < 240) return base;
        const license = hasReuseLicense(text);
        return {
          ...base,
          inspected: true,
          inspectedText: text,
          contentSummary: text.slice(0, 900),
          rights: {
            status: license ? "verified" : "restricted",
            license,
            attribution: source.publisher || source.domain,
            notes: license ? "A licence statement was detected in the inspected page; confirm its scope and conditions before reuse." : "No clear reuse licence was detected. Reference and cite the page; do not assume permission to reproduce its content."
          },
          inspectionChecks: [
            { name: "publisher_page_extracted", passed: true, detail: "Extracted " + text.length + " characters from the publisher page." },
            { name: "reuse_rights", passed: true, detail: license ? "A licence statement was detected and recorded for further scope review." : "Reuse permission is not established; source remains reference-only." }
          ]
        };
      } catch {
        return base;
      }
    },

    async synthesize(request: ResearchRequest, sources: InspectedSource[]) {
      if (!sources.length) return {
        findings: [],
        disagreements: [],
        gaps: ["No publisher pages could be inspected; search-result snippets are not accepted as evidence."]
      };
      const evidence: ResearchSourceEvidence[] = sources.map(source => ({
        id: source.id,
        title: source.title,
        url: source.url,
        domain: source.domain,
        publishedAt: source.publishedAt || null,
        inspectedText: source.inspectedText
      }));
      const result = await input.synthesize(request.task + "\nStudio purpose: " + request.purpose, evidence);
      return {
        findings: result.findings,
        disagreements: result.uncertainties,
        gaps: result.findings.length ? [] : ["The reasoning model did not produce any source-linked findings."]
      };
    }
  };
}
