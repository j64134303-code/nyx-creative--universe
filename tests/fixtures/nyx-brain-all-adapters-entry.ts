import {registerStudioAdapter,listRegisteredAdapters,listRuntimeCapabilities} from "../../supabase/functions/nyx-brain/adapter-registry.ts";
import {combineStudioAdapters} from "../../supabase/functions/nyx-brain/composite-adapter.ts";
import {createStudioArtifactAdapters} from "../../supabase/functions/nyx-brain/studio-artifact-adapters.ts";
import {createFilmTimelineAdapter} from "../../supabase/functions/nyx-brain/film-timeline-adapter.ts";
import {createFilmRetrievalAdapter} from "../../supabase/functions/nyx-brain/film-retrieval-adapter.ts";
import {createAudioRetrievalAdapter} from "../../supabase/functions/nyx-brain/audio-retrieval-adapter.ts";
import {createAudioProductionAdapter,createMusicMasteringAdapter} from "../../supabase/functions/nyx-brain/audio-production-adapters.ts";
import {createMusicCompositionAdapter} from "../../supabase/functions/nyx-brain/nyx-creative-audio-adapters.ts";
import {createMusicSongwritingAdapter} from "../../supabase/functions/nyx-brain/music-songwriting-adapter.ts";
import {createBookEpubAdapter} from "../../supabase/functions/nyx-brain/book-epub-adapter.ts";
import {createMarketingVisualAdapter} from "../../supabase/functions/nyx-brain/marketing-visual-adapter.ts";
import {createCharacterReferenceAdapter} from "../../supabase/functions/nyx-brain/character-reference-adapter.ts";
import {create2DMotionAdapter,createRigged3DSceneAdapter} from "../../supabase/functions/nyx-brain/animation-production-adapters.ts";
import {create3DModelAdapter} from "../../supabase/functions/nyx-brain/3d-model-adapter.ts";
import {createVoiceAdapter} from "../../supabase/functions/nyx-brain/voice-adapter.ts";
import {createAudiobookAdapter} from "../../supabase/functions/nyx-brain/nyx-audiobook-adapter.ts";
import {createResearchAdapter} from "../../supabase/functions/nyx-brain/research-adapter.ts";
const artifacts=createStudioArtifactAdapters();
const byStudio=new Map(artifacts.map(adapter=>[adapter.studioId,adapter]));
const adapters=[
 combineStudioAdapters(createFilmRetrievalAdapter(),byStudio.get("film"),createFilmTimelineAdapter()),
 combineStudioAdapters(createMusicCompositionAdapter(),createMusicSongwritingAdapter(),createMusicMasteringAdapter()),
 combineStudioAdapters(byStudio.get("books"),createBookEpubAdapter()),
 createVoiceAdapter("test-provider-key"),
 byStudio.get("games"),combineStudioAdapters(byStudio.get("marketing"),createMarketingVisualAdapter()),
 combineStudioAdapters(byStudio.get("characters"),createCharacterReferenceAdapter()),
 combineStudioAdapters(createAudioRetrievalAdapter(),createAudioProductionAdapter()),
 combineStudioAdapters(create3DModelAdapter(),create2DMotionAdapter(),createRigged3DSceneAdapter()),
 byStudio.get("comedy"),createAudiobookAdapter(),createResearchAdapter()
];
for(const adapter of adapters)registerStudioAdapter(adapter);
export const registered=listRegisteredAdapters();
export const capabilities=listRuntimeCapabilities();
