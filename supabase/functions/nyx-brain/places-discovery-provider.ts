import type { DiscoveredSource, InspectedSource, ResearchDiscoveryProvider, ResearchRequest } from "./research-discovery.ts";

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
type PlaceResult = {
  place_id?: number;
  osm_type?: string;
  osm_id?: number;
  lat?: string;
  lon?: string;
  name?: string;
  display_name?: string;
  category?: string;
  type?: string;
  class?: string;
  extratags?: Record<string,string>;
  address?: Record<string,string>;
};

function clean(value: unknown, limit = 500): string {
  return typeof value === "string" ? value.replace(/<[^>]*>/g," ").replace(/\s+/g," ").trim().slice(0,limit) : "";
}

function placeLink(place: PlaceResult): string {
  const type = place.osm_type === "node" ? "node" : place.osm_type === "way" ? "way" : "relation";
  return place.osm_id ? "https://www.openstreetmap.org/" + type + "/" + place.osm_id : "";
}

function isPlaceDomain(domain: string): boolean {
  return domain === "places" || domain === "attractions";
}

/**
 * Structured point-of-interest discovery for real places and visitor attractions.
 * OpenStreetMap is used for names, coordinates, categories and visitor details;
 * its catalogue is not treated as proof of opening status or personal safety.
 */
export function createOpenStreetMapPlacesProvider(
  fallback: ResearchDiscoveryProvider,
  options: { planQueries?: (request: ResearchRequest) => Promise<string[]> } = {}
): ResearchDiscoveryProvider {
  const inspectedCache = new Map<string, InspectedSource>();

  async function search(request: ResearchRequest): Promise<InspectedSource[]> {
    const planned = options.planQueries ? await options.planQueries(request) : [];
    const queries = (planned.length ? planned : [request.task]).slice(0,3);
    const unique = new Map<string, InspectedSource>();
    for (let index = 0; index < queries.length; index += 1) {
      if (index > 0) await new Promise(resolve => setTimeout(resolve, 1100));
      const query = clean(queries[index],180);
      if (!query) continue;
      const url = new URL(NOMINATIM_URL);
      url.search = new URLSearchParams({
        q: query,
        format: "jsonv2",
        addressdetails: "1",
        extratags: "1",
        namedetails: "1",
        limit: "12"
      }).toString();
      const response = await fetch(url.toString(), {
        headers: {
          "Accept": "application/json",
          "User-Agent": "NYXCreativeUniverse/1.0 (place and attraction discovery)"
        },
        signal: AbortSignal.timeout(15000)
      });
      if (!response.ok) throw new Error("OpenStreetMap place search failed (HTTP " + response.status + ").");
      const results = await response.json() as PlaceResult[];
      for (const place of Array.isArray(results) ? results : []) {
        const latitude = Number(place.lat), longitude = Number(place.lon);
        const osmUrl = placeLink(place);
        const name = clean(place.name || place.address?.attraction || place.address?.tourism || place.display_name?.split(",")[0],180);
        if (!name || !osmUrl || !Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
        const tags = place.extratags || {};
        const address = clean(place.display_name,500);
        const category = clean([place.class,place.type].filter(Boolean).join(" / "),120);
        const website = clean(tags.website || tags["contact:website"],500);
        const openingHours = clean(tags.opening_hours,300);
        const wikidata = clean(tags.wikidata,40);
        const attractionSignal = /tourism|attraction|museum|zoo|theme_park|viewpoint|gallery|monument|park|castle|beach|waterfall|heritage/i.test(
          [place.class,place.type,tags.tourism,tags.amenity,tags.leisure,tags.historic].join(" ")
        );
        const id = "osm-" + String(place.osm_type || "place") + "-" + String(place.osm_id || place.place_id);
        const inspectedText = [
          "Name: " + name,
          "Category: " + (category || "Unclassified place"),
          "Address: " + (address || "Not supplied"),
          "Coordinates: " + latitude + ", " + longitude,
          website ? "Website: " + website : "",
          openingHours ? "Listed opening hours: " + openingHours : "",
          wikidata ? "Wikidata: " + wikidata : "",
          "OpenStreetMap feature: " + osmUrl
        ].filter(Boolean).join("\n");
        const source: DiscoveredSource = {
          id, title: name, url: osmUrl, domain: "openstreetmap.org",
          publisher: "OpenStreetMap contributors", sourceType: "platform",
          snippet: inspectedText, candidateRelevance: attractionSignal ? 0.9 : 0.72
        };
        const inspected: InspectedSource = {
          ...source,
          inspected: true,
          inspectedText,
          contentSummary: inspectedText.slice(0,900),
          claims: [{claim:name,supportingText:inspectedText,location:address}],
          placeMetadata: {
            latitude, longitude, category: category || undefined,
            address: address || undefined, website: website || undefined,
            openingHours: openingHours || undefined,
            osmType: place.osm_type, osmId: place.osm_id,
            wikidata: wikidata || undefined
          },
          rights: {
            status: "verified",
            license: "Open Database License (ODbL) 1.0",
            licenseUrl: "https://opendatacommons.org/licenses/odbl/1-0/",
            attribution: "© OpenStreetMap contributors",
            notes: "OpenStreetMap data is supplied under ODbL; retain attribution and review the licence before redistributing derived databases. Listing data does not confirm current access, opening status or safety."
          },
          inspectionChecks: [
            {name:"place_identity",passed:true,detail:"A named OpenStreetMap feature with a stable feature URL was returned."},
            {name:"geographic_coordinates",passed:true,detail:"Latitude and longitude were returned by the catalogue."},
            {name:"source_attribution",passed:true,detail:"OpenStreetMap attribution and ODbL licence information are attached."}
          ]
        };
        if (!unique.has(id)) unique.set(id,inspected);
        inspectedCache.set(id,inspected);
      }
    }
    return [...unique.values()].sort((a,b)=>b.candidateRelevance-a.candidateRelevance);
  }

  return {
    async discover(request) {
      if (isPlaceDomain(request.domain)) {
        const osm = (await search(request)).map(({placeMetadata:_place,...source})=>source);
        const external = await fallback.discover(request).catch(() => []);
        return [...osm,...external];
      }
      return fallback.discover(request);
    },
    async inspect(source,request) {
      const cached = inspectedCache.get(source.id);
      return cached || fallback.inspect(source,request);
    },
    async synthesize(request,sources) {
      if (isPlaceDomain(request.domain)) {
        const osmSources = sources.filter(source=>source.domain==="openstreetmap.org");
        const externalSources = sources.filter(source=>source.domain!=="openstreetmap.org");
        const external = externalSources.length
          ? await fallback.synthesize(request,externalSources)
          : {findings:[],disagreements:[],gaps:["No independent official or editorial place sources were available from the factual research provider."]};
        return {
          findings: [
            ...osmSources.map(source=>({
              claim: source.title + ": " + source.contentSummary,
              sourceIds: [source.id],
              confidence: "medium" as const,
              caveat: "Catalogue data is a discovery lead. Confirm opening status, access rules, prices, seasonal restrictions and safety with the attraction's official source before visiting."
            })),
            ...external.findings
          ],
          disagreements: external.disagreements,
          gaps: [...external.gaps,"OpenStreetMap listings do not independently confirm current opening status, ticket prices, accessibility or visitor restrictions."]
        };
      }
      return fallback.synthesize(request,sources);
    }
  };
}
