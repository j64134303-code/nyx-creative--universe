import type { StudioId } from "./contracts.ts";

/**
 * Shared, app-wide research and discovery service.
 * It is infrastructure used by every studio, not a routing destination.
 * Adapters receive this service through StudioExecutionContext.services.
 */

export type ResearchDomain =
  | "facts" | "science" | "history" | "culture" | "market"
  | "technical" | "creative_reference" | "visual_reference" | "places" | "attractions"
  | "existing_video" | "existing_image" | "existing_audio"
  | "datasets" | "licensing" | "platform_trends" | "other";

export interface ResearchRequest {
  task:string;
  domain:ResearchDomain;
  studioId:StudioId;
  purpose:string;
  constraints?:Record<string,unknown>;
  requireIndependentSources?:number;
  freshness?: "current"|"recent"|"evergreen"|"any";
  media?: {kind:"video"|"image"|"audio"|"dataset";durationSeconds?:number;aspectRatio?:string};
}

export interface DiscoveredSource {
  id:string;
  title:string;
  url:string;
  domain:string;
  publisher?:string;
  author?:string;
  publishedAt?:string;
  sourceType:"primary"|"institutional"|"academic"|"editorial"|"community"|"platform"|"unknown";
  mediaType?:"video"|"image"|"audio"|"dataset"|"webpage";
  snippet?:string;
  candidateRelevance:number;
}

export interface InspectedSource extends DiscoveredSource {
  inspected:boolean;
  inspectedText:string;
  contentSummary:string;
  claims:Array<{claim:string;supportingText:string;location?:string}>;
  mediaMetadata?:{durationSeconds?:number;width?:number;height?:number;mimeType?:string;playable?:boolean};
  placeMetadata?:{latitude:number;longitude:number;category?:string;address?:string;website?:string;openingHours?:string;osmType?:string;osmId?:number;wikidata?:string};
  mediaFileUrl?:string;
  rights:{status:"verified"|"restricted"|"unknown";license?:string;licenseUrl?:string;attribution?:string;notes:string};
  inspectionChecks:Array<{name:string;passed:boolean;detail:string}>;
}

export interface ResearchEvidencePack {
  request:ResearchRequest;
  sources:InspectedSource[];
  findings:Array<{claim:string;sourceIds:string[];confidence:"high"|"medium"|"low";caveat?:string}>;
  disagreements:string[];
  gaps:string[];
  completedAt:string;
}

export interface ResearchDiscoveryProvider {
  discover(request:ResearchRequest):Promise<DiscoveredSource[]>;
  inspect(source:DiscoveredSource,request:ResearchRequest):Promise<InspectedSource>;
  synthesize(request:ResearchRequest,sources:InspectedSource[]):Promise<{
    findings:ResearchEvidencePack["findings"];
    disagreements:string[];
    gaps:string[];
  }>;
}

export interface ResearchDiscoveryService {
  investigate(request:ResearchRequest):Promise<ResearchEvidencePack>;
  discoverMedia(request:ResearchRequest & {media:NonNullable<ResearchRequest["media"]>}):Promise<InspectedSource[]>;
}

function domainKey(url:string):string{
  try{return new URL(url).hostname.toLowerCase().replace(/^www\./,"");}
  catch{return ""; }
}

function validateCandidate(source:DiscoveredSource):boolean{
  return Boolean(source.id&&source.title?.trim()&&source.url?.startsWith("https://")&&domainKey(source.url));
}

function independentCount(sources:InspectedSource[]):number{
  return new Set(sources.map(source=>domainKey(source.url)).filter(Boolean)).size;
}

function qualityChecks(sources:InspectedSource[]){
  return [
    {name:"actual_source_inspection",passed:sources.length>0&&sources.every(source=>source.inspected&&source.inspectedText.trim().length>0),detail:"Every retained source must have inspected content, not just a search snippet."},
    {name:"source_identity",passed:sources.every(source=>Boolean(source.publisher||source.author||source.sourceType!=="unknown")),detail:"Source identity is recorded where available."},
    {name:"source_rights_disclosed",passed:sources.every(source=>source.rights.status!=="unknown"),detail:"Unknown reuse rights must remain explicit and must not be treated as permission."}
  ];
}

/** Create a capability-safe research service around real discovery/inspection tools. */
export function createResearchDiscoveryService(provider:ResearchDiscoveryProvider):ResearchDiscoveryService{
  async function inspectCandidates(request:ResearchRequest):Promise<InspectedSource[]>{
    const candidates=(await provider.discover(request))
      .filter(validateCandidate)
      .sort((a,b)=>b.candidateRelevance-a.candidateRelevance);
    const seen=new Set<string>();
    const unique=candidates.filter(source=>{
      const key=source.url.split("#")[0].replace(/\/$/,"").toLowerCase();
      if(seen.has(key))return false;
      seen.add(key);return true;
    });
    const inspected=await Promise.all(unique.slice(0,24).map(source=>provider.inspect(source,request)));
    return inspected.filter(source=>source.inspected&&source.inspectedText.trim().length>0);
  }

  return {
    async investigate(request){
      const sources=await inspectCandidates(request);
      const required=Math.max(1,Math.min(8,request.requireIndependentSources||3));
      const distinct=independentCount(sources);
      const synthesis=await provider.synthesize(request,sources);
      const gaps=[...synthesis.gaps];
      if(distinct<required)gaps.push("Only "+distinct+" independent source domains were inspected; "+required+" were requested.");
      const checks=qualityChecks(sources);
      if(checks.some(check=>!check.passed))gaps.push("One or more source quality checks did not pass.");
      return {request,sources,findings:synthesis.findings.filter(item=>item.sourceIds.length>0&&item.sourceIds.every(id=>sources.some(source=>source.id===id))),disagreements:synthesis.disagreements,gaps,completedAt:new Date().toISOString()};
    },
    async discoverMedia(request){
      const sources=await inspectCandidates(request);
      const expected=request.media.kind;
      return sources.filter(source=>{
        if(source.mediaType!==expected)return false;
        if(request.media.durationSeconds){
          const actual=source.mediaMetadata?.durationSeconds;
          const target=request.media.durationSeconds;
          if(!actual||Math.abs(actual-target)>Math.max(3,Math.round(target*0.1)))return false;
        }
        return source.inspectionChecks.every(check=>check.passed);
      });
    }
  };
}

/** Safe helper for studio stages: missing research tools are reported, never simulated. */
export async function researchForStudio(
  service:ResearchDiscoveryService|undefined,
  request:ResearchRequest
):Promise<{status:"completed"|"unavailable";evidence?:ResearchEvidencePack;message?:string}>{
  if(!service)return {status:"unavailable",message:"The shared NYX Research & Discovery service is not connected in this runtime. This studio must not claim research was completed."};
  const evidence=await service.investigate(request);
  return {status:"completed",evidence};
}
