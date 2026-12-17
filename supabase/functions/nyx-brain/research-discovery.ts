import type { StudioId } from "./contracts.ts";

/** Shared research infrastructure. Each studio retains its own specialist research lens. */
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
  depth?:"quick"|"standard"|"deep"|"exhaustive";
  media?: {kind:"video"|"image"|"audio"|"dataset";durationSeconds?:number;aspectRatio?:string};
}

export interface DiscoveredSource {
  id:string; title:string; url:string; domain:string; publisher?:string; author?:string;
  publishedAt?:string; sourceType:"primary"|"institutional"|"academic"|"editorial"|"community"|"platform"|"unknown";
  mediaType?:"video"|"image"|"audio"|"dataset"|"webpage"; snippet?:string; candidateRelevance:number;
}
export interface InspectedSource extends DiscoveredSource {
  inspected:boolean; inspectedText:string; contentSummary:string;
  claims:Array<{claim:string;supportingText:string;location?:string}>;
  mediaMetadata?:{durationSeconds?:number;width?:number;height?:number;mimeType?:string;playable?:boolean};
  placeMetadata?:{latitude:number;longitude:number;category?:string;address?:string;website?:string;openingHours?:string;osmType?:string;osmId?:number;wikidata?:string};
  mediaFileUrl?:string;
  rights:{status:"verified"|"restricted"|"unknown";license?:string;licenseUrl?:string;attribution?:string;notes:string};
  inspectionChecks:Array<{name:string;passed:boolean;detail:string}>;
}
export interface ResearchEvidencePack {
  request:ResearchRequest; sources:InspectedSource[];
  findings:Array<{claim:string;sourceIds:string[];confidence:"high"|"medium"|"low";caveat?:string}>;
  disagreements:string[]; gaps:string[]; completedAt:string;
  investigation:{rounds:number;searchRounds:number;independentDomains:number;stopReason:string;adversarialReview:boolean};
}
export interface ResearchDiscoveryProvider {
  discover(request:ResearchRequest):Promise<DiscoveredSource[]>;
  inspect(source:DiscoveredSource,request:ResearchRequest):Promise<InspectedSource>;
  synthesize(request:ResearchRequest,sources:InspectedSource[]):Promise<{
    findings:ResearchEvidencePack["findings"]; disagreements:string[]; gaps:string[];
  }>;
}
export interface ResearchDiscoveryService {
  investigate(request:ResearchRequest):Promise<ResearchEvidencePack>;
  discoverMedia(request:ResearchRequest & {media:NonNullable<ResearchRequest["media"]>}):Promise<InspectedSource[]>;
}

const STUDIO_RESEARCH_LENSES:Record<StudioId,string>={
  film:"Film and video: cinematic language, shot composition, scene structure, editing grammar, camera and lighting techniques, production design, locations, footage references, continuity, post-production workflows, distribution and film rights.",
  music:"Music: genre history, composition, harmony, rhythm, instrumentation, arrangement, production techniques, sound references, music markets, distribution, sampling and licensing rights.",
  books:"Books and writing: subject expertise, primary literature, historical and cultural context, genre conventions, reader expectations, publishing formats, editorial standards, markets and publishing rights.",
  voice:"Storytelling and voice: narrative craft, oral traditions, character voice, dialogue, performance, dialect context, vocal technique, narration references and audio-story markets.",
  games:"Game creation: game genres, mechanics, core loops, controls, level design, progression, balancing, engines, APIs, accessibility, player research, monetisation models, platform requirements, competitors and publishing marketplaces.",
  marketing:"Marketing: audience segments, customer needs, demand signals, competitor positioning, campaign examples, platform algorithms and policies, distribution channels, conversion evidence, pricing and creator/business marketplaces.",
  characters:"Character design: anatomy and shape language, visual styles, costume and prop references, cultural/historical context, personality frameworks, archetypes, expression, canon consistency and character IP opportunities.",
  audio:"Audio production: real-world recordings, ambience, foley, sound effects, memes and trend sounds, audio formats, recording and mixing techniques, sound libraries, provenance, licences and commercial use.",
  animation:"Animation: movement principles, timing, key poses, rigging, 2D/3D workflows, rendering, visual effects, software and formats, reference footage, production pipelines and distribution.",
  comedy:"Comedy and entertainment: comic structures, timing, formats, audience response, cultural context, sketch and stand-up references, platform trends, performance and monetisation routes.",
  audiobooks:"Audiobooks: narration standards, pronunciation, chapter structure, accessibility, audio mastering, distribution platforms, publishing requirements, royalty models and rights.",
  research:"Cross-disciplinary research: define the question, inspect independent sources, compare primary evidence, challenge assumptions, resolve contradictions and report uncertainty."
};
export function studioResearchGuidance(studioId:StudioId):string{return STUDIO_RESEARCH_LENSES[studioId];}

function domainKey(url:string):string{try{const host=new URL(url).hostname.toLowerCase().replace(/^www\./,"");const parts=host.split(".");const multiSuffix=new Set(["co.uk","org.uk","ac.uk","gov.uk","com.au","net.au","org.au","co.ke","or.ke","ac.ke","go.ke","com.br","com.mx","co.nz","co.za"]);const suffix=parts.slice(-2).join(".");return parts.length>=3&&multiSuffix.has(suffix)?parts.slice(-3).join("."):parts.slice(-2).join(".");}catch{return "";}}
function validateCandidate(source:DiscoveredSource):boolean{return Boolean(source.id&&source.title?.trim()&&source.url?.startsWith("https://")&&domainKey(source.url));}
function independentCount(sources:InspectedSource[]):number{return new Set(sources.map(source=>domainKey(source.url)).filter(Boolean)).size;}
function canonicalUrl(url:string):string{return url.split("#")[0].replace(/\/$/,"").toLowerCase();}
function researchLimits(request:ResearchRequest){
  const depth=request.depth||"standard";
  return depth==="quick"?{rounds:1,sources:8,required:1}:depth==="exhaustive"?{rounds:4,sources:40,required:Math.max(5,request.requireIndependentSources||5)}:depth==="deep"?{rounds:3,sources:30,required:Math.max(4,request.requireIndependentSources||4)}:{rounds:2,sources:18,required:Math.max(3,request.requireIndependentSources||3)};
}
function qualityChecks(sources:InspectedSource[]){
 return [
  {name:"actual_source_inspection",passed:sources.length>0&&sources.every(s=>s.inspected&&s.inspectedText.trim().length>0),detail:"Every retained source has inspected page content, not just a search snippet."},
  {name:"source_identity",passed:sources.every(s=>Boolean(s.publisher||s.author||s.sourceType!=="unknown")),detail:"Publisher identity is recorded where available."},
  {name:"reuse_rights_disclosed",passed:sources.every(s=>s.rights.status!=="unknown"),detail:"Unknown reuse rights remain explicit and are never treated as permission."}
 ];
}

/**
 * Adaptive, gap-driven research loop. Each round synthesizes the evidence gathered so far;
 * the next search is directed at unanswered questions, conflicting claims and counterevidence.
 * It is bounded by explicit source/round limits to avoid runaway provider cost.
 */
export function createResearchDiscoveryService(provider:ResearchDiscoveryProvider):ResearchDiscoveryService{
 async function inspectRound(request:ResearchRequest,known:Set<string>,remaining:number):Promise<InspectedSource[]>{
  if(remaining<=0)return [];
  const candidates=(await provider.discover(request)).filter(validateCandidate).sort((a,b)=>b.candidateRelevance-a.candidateRelevance);
  const fresh=candidates.filter(source=>!known.has(canonicalUrl(source.url))).slice(0,Math.min(10,remaining));
  fresh.forEach(source=>known.add(canonicalUrl(source.url)));
  const inspected=await Promise.all(fresh.map(source=>provider.inspect(source,request)));
  return inspected.filter(source=>source.inspected&&source.inspectedText.trim().length>0);
 }
 return {
  async investigate(original){
   const lens=studioResearchGuidance(original.studioId);
   const base:ResearchRequest={...original,purpose:[original.purpose,lens].filter(Boolean).join("\nSpecialist research lens: ")};
   const limits=researchLimits(base),known=new Set<string>(),sources:InspectedSource[]=[];
   let synthesis:{findings:ResearchEvidencePack["findings"];disagreements:string[];gaps:string[]}={findings:[],disagreements:[],gaps:["Research has not yet run."]};
   let rounds=0,stopReason="Evidence sufficiency reached.";
   for(let round=0;round<limits.rounds;round++){
    const remaining=limits.sources-sources.length;
    if(remaining<=0){stopReason="Source budget reached.";break;}
    const gaps=round===0?[]:synthesis.gaps;
    const conflicts=round===0?[]:synthesis.disagreements;
    const followupTask=round===0?base.task:[
      base.task,
      "This is a follow-up evidence round. Do not repeat the initial search.",
      "Investigate these unresolved questions and missing evidence: "+gaps.join(" | "),
      "Actively seek independent counterevidence and explanations for these disagreements: "+conflicts.join(" | "),
      "Find primary or authoritative sources where possible. Return only new relevant sources."
    ].join("\n");
    const request:ResearchRequest={...base,task:followupTask};
    const found=await inspectRound(request,known,remaining);
    rounds++;
    if(found.length)sources.push(...found);
    const next=await provider.synthesize(base,sources);
    synthesis=next;
    const domains=independentCount(sources);
    const claimLinked=next.findings.filter(item=>item.sourceIds.length>0&&item.sourceIds.every(id=>sources.some(s=>s.id===id)));
    const enough=claimLinked.length>0&&domains>=limits.required&&next.gaps.length===0;
    if(enough){stopReason="Source diversity and evidence-gap checks met.";break;}
    if(round>0&&found.length===0){stopReason="No new independent sources were discovered for the remaining gaps.";break;}
    if(round===limits.rounds-1)stopReason="Maximum adaptive research rounds reached.";
   }
   const required=limits.required,distinct=independentCount(sources),checks=qualityChecks(sources),gaps=[...synthesis.gaps];
   if(distinct<required)gaps.push("Only "+distinct+" independent source domains were inspected; "+required+" were targeted.");
   if(checks.some(check=>!check.passed))gaps.push("One or more source quality checks did not pass.");
   return {request:base,sources,findings:synthesis.findings.filter(item=>item.sourceIds.length>0&&item.sourceIds.every(id=>sources.some(s=>s.id===id))),disagreements:synthesis.disagreements,gaps:[...new Set(gaps)],completedAt:new Date().toISOString(),investigation:{rounds,searchRounds:rounds,independentDomains:distinct,stopReason,adversarialReview:rounds>1}};
  },
  async discoverMedia(request){
   const lens=studioResearchGuidance(request.studioId);
   const scoped={...request,purpose:[request.purpose,lens].filter(Boolean).join("\nSpecialist media discovery lens: ")};
   const sources=(await inspectRound(scoped,new Set(),24)).sort((a,b)=>b.candidateRelevance-a.candidateRelevance);
   const expected=request.media.kind;
   return sources.filter(source=>{
    if(source.mediaType!==expected)return false;
    if(request.media.durationSeconds){const actual=source.mediaMetadata?.durationSeconds,target=request.media.durationSeconds;if(!actual||Math.abs(actual-target)>Math.max(3,Math.round(target*0.1)))return false;}
    return source.inspectionChecks.every(check=>check.passed);
   });
  }
 };
}

export async function researchForStudio(service:ResearchDiscoveryService|undefined,request:ResearchRequest):Promise<{status:"completed"|"unavailable";evidence?:ResearchEvidencePack;message?:string}>{
 if(!service)return {status:"unavailable",message:"The shared NYX Research & Discovery service is not connected in this runtime. This studio must not claim research was completed."};
 return {status:"completed",evidence:await service.investigate(request)};
}
