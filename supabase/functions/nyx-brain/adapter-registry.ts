import type { StudioAdapter, StudioId } from "./contracts.ts";
import { STUDIO_IDS, listCapabilities, findCapability } from "./studio-catalog.ts";

const adapters = new Map<StudioId, StudioAdapter>();

export function registerStudioAdapter(adapter: StudioAdapter): void {
  if (!STUDIO_IDS.includes(adapter.studioId)) throw new Error(`Unknown NYX studio: ${adapter.studioId}`);
  if (!adapter.version?.trim()) throw new Error(`Adapter ${adapter.studioId} must declare a version.`);
  if (typeof adapter.validate!=="function" || typeof adapter.execute!=="function" || typeof adapter.verify!=="function" || typeof adapter.classifyFailure!=="function" || typeof adapter.plan!=="function") throw new Error(`Adapter ${adapter.studioId} is missing a required execution contract.`);
  if (adapters.has(adapter.studioId)) throw new Error(`Adapter ${adapter.studioId} is already registered.`);
  const capabilityIds = new Set<string>();
  for (const capability of adapter.capabilities) {
    if (capability.studioId !== adapter.studioId) throw new Error(`Capability ${capability.id} belongs to another studio.`);
    if (capability.availability !== "implemented") throw new Error(`Capability ${capability.id} cannot be registered as executable until its adapter has been verified.`);
    const charter=findCapability(capability.id);
    if (!charter || charter.studioId !== adapter.studioId) throw new Error(`Capability ${capability.id} is not in the authoritative NYX studio catalogue.`);
    if (capability.operationKinds.some(action=>!charter.operationKinds.includes(action))) throw new Error(`Adapter ${adapter.studioId} claims an operation outside the approved capability charter.`);
    if (capability.outputKinds.some(kind=>!charter.outputKinds.includes(kind))) throw new Error(`Adapter ${adapter.studioId} claims an output outside the approved capability charter.`);
    if (capabilityIds.has(capability.id)) throw new Error(`Duplicate capability ${capability.id}.`);
    capabilityIds.add(capability.id);
  }
  adapters.set(adapter.studioId, adapter);
}

export function getStudioAdapter(studioId: StudioId): StudioAdapter | undefined {
  return adapters.get(studioId);
}

export function listRegisteredAdapters(): StudioId[] {
  return STUDIO_IDS.filter(id => adapters.has(id));
}

export function assertAdapterCanRun(studioId: StudioId, capabilityId: string): StudioAdapter {
  const adapter = adapters.get(studioId);
  if (!adapter) throw new Error(`Studio ${studioId} has no verified NYX Brain adapter yet.`);
  if (!adapter.capabilities.some(capability => capability.id === capabilityId)) {
    throw new Error(`Studio ${studioId} does not expose capability ${capabilityId}.`);
  }
  return adapter;
}

/** Runtime capability truth: only capabilities owned by a registered adapter are executable. */
export function getRuntimeCapability(capabilityId: string) {
  const charter=listCapabilities().find(item=>item.id===capabilityId);
  if(!charter) return undefined;
  const adapter=adapters.get(charter.studioId);
  const registered=adapter?.capabilities.find(item=>item.id===capabilityId);
  if(!registered) return {...charter,availability:"planned" as const,availabilityEvidence:"No verified runtime adapter is registered."};
  return {...charter,...registered,availability:"implemented" as const,availabilityEvidence:"Registered adapter "+adapter!.version+" exposes this capability."};
}

export function listRuntimeCapabilities() {
  return listCapabilities().map(capability=>getRuntimeCapability(capability.id)!);
}
