import type { IntentFrame, StudioId } from "./contracts.ts";
import { STUDIO_IDS } from "./studio-catalog.ts";

const INTENTS=new Set(["find_existing","create_new","edit_existing","research","explain","diagnose","manage_project","mixed"]);
const DELIVERABLES=new Set(["video","image","audio","music","document","manuscript","game","animation","campaign","research_report","dataset","project","other"]);
const VERIFICATIONS=new Set(["metadata","content","source","rights","decode","playback","reopen","human_review"]);
const CONSTRAINT_KINDS=new Set(["must","must_not","prefer"]);
const CONSTRAINT_SOURCES=new Set(["explicit","context","policy"]);

export interface IntentValidationIssue {path:string;message:string}

/** Deterministic boundary between model interpretation and any executable planning. */
export function inspectIntentFrame(value:unknown):IntentValidationIssue[]{
 const issues:IntentValidationIssue[]=[];
 const add=(path:string,message:string)=>issues.push({path,message});
 if(!value||typeof value!=="object"||Array.isArray(value))return [{path:"intent",message:"The interpreted request must be a JSON object."}];
 const frame=value as Partial<IntentFrame>;
 if(typeof frame.goal!=="string"||!frame.goal.trim()||frame.goal.length>8000)add("goal","A concise, non-empty goal of at most 8,000 characters is required.");
 if(typeof frame.preserveVerbatim!=="string"||!frame.preserveVerbatim.trim()||frame.preserveVerbatim.length>20000)add("preserveVerbatim","The creator's original request must be preserved, up to 20,000 characters.");
 if(typeof frame.intent!=="string"||!INTENTS.has(frame.intent))add("intent","The intent classification is not supported.");
 if(frame.entryStudioId!==undefined&&!STUDIO_IDS.includes(frame.entryStudioId as StudioId))add("entryStudioId","The active studio identifier is not recognized.");
 if(!Number.isFinite(frame.confidence)||Number(frame.confidence)<0||Number(frame.confidence)>1)add("confidence","Confidence must be a number from 0 to 1.");
 if(!Array.isArray(frame.requestedDeliverables))add("requestedDeliverables","Requested deliverables must be an array.");
 else frame.requestedDeliverables.forEach((item,index)=>{
  if(!item||typeof item!=="object"||!DELIVERABLES.has(item.kind)||typeof item.description!=="string"||!item.description.trim())add("requestedDeliverables["+index+"]","Each deliverable needs a supported kind and a meaningful description.");
  if(item?.quantity!==undefined&&(!Number.isInteger(item.quantity)||item.quantity<1||item.quantity>100))add("requestedDeliverables["+index+"].quantity","Quantity must be a whole number from 1 to 100.");
 });
 if(!Array.isArray(frame.constraints))add("constraints","Constraints must be an array.");
 else frame.constraints.forEach((item,index)=>{
  if(!item||!CONSTRAINT_KINDS.has(item.kind)||typeof item.statement!=="string"||!item.statement.trim()||!CONSTRAINT_SOURCES.has(item.source))add("constraints["+index+"]","Each constraint needs a valid kind, statement and source.");
 });
 if(!Array.isArray(frame.acceptanceCriteria))add("acceptanceCriteria","Acceptance criteria must be an array.");
 else{
  const ids=new Set<string>();
  frame.acceptanceCriteria.forEach((item,index)=>{
   if(!item||typeof item.id!=="string"||!item.id.trim()||ids.has(item.id)||typeof item.description!=="string"||!item.description.trim()||!VERIFICATIONS.has(item.verification)||typeof item.required!=="boolean")add("acceptanceCriteria["+index+"]","Each acceptance criterion needs a unique ID, description, supported verification method and required flag.");
   else ids.add(item.id);
  });
 }
 if(!Array.isArray(frame.ambiguity))add("ambiguity","Ambiguity notes must be an array.");
 else frame.ambiguity.forEach((item,index)=>{
  if(!item||typeof item.question!=="string"||!item.question.trim()||typeof item.whyEssential!=="string"||!item.whyEssential.trim())add("ambiguity["+index+"]","Each ambiguity item must explain the question and why its answer is essential.");
 });
 if(frame.projectContext!==undefined){
  const context=frame.projectContext;
  if(!context||typeof context.projectId!=="string"||!context.projectId.trim()||!Array.isArray(context.relevantFacts)||context.relevantFacts.some(fact=>typeof fact!=="string"))add("projectContext","Project context must contain a project ID and string facts.");
 }
 return issues;
}

export function assertValidIntentFrame(value:unknown):asserts value is IntentFrame{
 const issues=inspectIntentFrame(value);
 if(issues.length)throw new Error("NYX could not safely validate the interpreted request: "+issues.map(issue=>issue.path+": "+issue.message).join(" "));
}
