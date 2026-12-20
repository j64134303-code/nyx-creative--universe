
export const STUDIO_REGISTRY = [
  {
    id: "film",
    name: "Film & Video Studio",
    category: "Visual Production",
    purpose: "Lead end-to-end film development and production: story, pre-production, filming, post-production, sound, quality audits and delivery. Keep creator chat and voice direction as the primary control interface.",
    capabilities: [
      "Film concepts, story bibles, screenplays and scene breakdowns",
      "Character, cast, location, costume, prop and production design coordination",
      "Storyboards, shot lists, schedules, budgets and call-sheet planning",
      "Cinematography, camera, lens, lighting and blocking plans",
      "Video production, reference management, render tracking and version control",
      "Picture editing, multi-layer compositing, clip transforms, opacity, blend modes, motion presets, trimming, splitting and transitions",
      "Colour correction, grading controls, titles, timed captions, audio mixing, dialogue, Foley, ambience and sound design",
      "Editable project snapshots, local autosave, undo/redo, preview, render and export delivery",
      "Continuity, story, visual, audio, technical, rights and delivery audits",
      "Subtitles, trailers, promotional assets and final delivery planning"
    ],
    research: [
      "Film references",
      "Genres and visual styles",
      "Locations and settings",
      "Audience research",
      "Cinematography techniques"
    ],
    collaborators: ["characters", "books", "research", "animation", "audio", "music", "voice"],
    production: "Film development, project planning, a browser-based multi-track timeline, layered image/video compositing, basic motion and blend effects, audio mixing, captions, local autosave, undo/redo and browser export are built into NYX. Advanced GPU effects, professional colour scopes, motion tracking, keying/rotoscoping, high-end codec pipelines and AI image/video generation require compatible connected engines. Verify every render and export before reporting completion."
  },
  {
    id: "music",
    name: "Music Studio",
    category: "Audio Production",
    purpose: "Create original music, beats, songs and sound compositions.",
    capabilities: [
      "Songwriting and complete lyric structures",
      "Complete song production",
      "AI-sung full-song generation through official Suno MCP when connected",
      "Verified Suno song-reference handoff into Project Files",
      "Vocal recording and vocal-take import",
      "Beat creation",
      "Melody and arrangement",
      "Genre exploration",
      "Lyrics and composition",
      "Music production planning"
    ],
    research: [
      "Music genres",
      "Regional music styles",
      "Instruments",
      "Production techniques",
      "Musical trends"
    ],
    collaborators: ["audio", "voice", "film", "marketing"],
    production: "Includes original beat and four-stem instrumental composition, genre-aware automatic tempo and song-duration planning in 4/4, editable rhythm patterns, key/scale/chord/mood controls, stereo WAV mix and separate rhythm, bass, chord and melody stems. The Song Producer saves original lyrics and can use the official Suno MCP after the user separately authorizes Suno inside NYX; Suno generates two sung takes per request using the user's Suno credits, and NYX saves verified song-reference links in Project Files. The Suno audio remains in the Suno library until a download credit is available; NYX must not claim a local audio file was saved when only a link exists. A native fallback records or imports a real sung vocal take, decodes and verifies it, then aligns and mixes it with the backing arrangement into a verified stereo PCM WAV. Browser-generated arrangements are currently limited to 64 bars and a maximum three-minute render ceiling, with actual duration depending on tempo and bar count. Vocal naturalness depends on Suno's output and is not guaranteed; spoken narration is never substituted for singing. Local mix/mastering presets are available; automatic note-by-note pitch correction and a full professional DAW workflow remain unsupported."
  },
  {
    id: "books",
    name: "Books & Storytelling Studio",
    category: "Writing",
    purpose: "Create, develop, edit and prepare books and stories for publication.",
    capabilities: [
      "Book writing",
      "Story development",
      "Chapter planning",
      "Editing and proofreading",
      "Worldbuilding",
      "Publishing preparation"
    ],
    research: [
      "Facts and subject research",
      "Historical references",
      "Genres and audiences",
      "Writing styles",
      "Publishing requirements"
    ],
    collaborators: ["characters", "voice", "audiobooks", "marketing"],
    production: "Includes a chapter editor, manuscript export, EPUB ebook packaging, TXT/Markdown export and NYX Project Files storage. Storefront publishing and print distribution require authorized publisher integrations."
  },
  {
    id: "voice",
    name: "Voice Studio",
    category: "Voice Production",
    purpose: "Develop and produce expressive voices for narration and characters.",
    capabilities: [
      "Voice direction",
      "Character voice design",
      "Accent and delivery descriptions",
      "Dialogue performance planning",
      "Voice sample workflows",
      "Narration"
    ],
    research: [
      "Accent references",
      "Voice styles",
      "Character delivery",
      "Pronunciation",
      "Performance techniques"
    ],
    collaborators: ["books", "audiobooks", "film", "characters", "audio"],
    production: "Includes chapter and character voice narration through the connected Groq Orpheus speech engine, with WAV export and project storage. Voice cloning or identity replication is not provided by this engine."
  },
  {
    id: "games",
    name: "Game Development Studio",
    category: "Interactive Production",
    purpose: "Lead end-to-end creation of games and interactive entertainment across genres, scales, worlds and platforms. Turn movies, television series, songs, music videos, documentaries, books, real histories, dreams and original imaginations into playable experiences. Accept natural-language ideas, invent missing mechanics and coordinate specialist studios only when the project genuinely needs them.",
    capabilities: [
      "Broad genre creation: action, adventure, open-world, RPG, shooter, tactical combat, survival, horror, stealth, racing, sports, simulation, strategy, sandbox, puzzle, rhythm, music, mystery, detective, fighting, management, life simulation, cooperative and multiplayer",
      "Creative Adaptation & Imagination: transform movies, television series, songs, music videos, documentaries, books, comics, podcasts, historical events, artwork, dreams and creator imaginations into playable games",
      "Adaptation directions: interactive retellings, expanded universes, alternate timelines, play-as-character, survival under source-world rules, investigations, rhythm experiences, educational simulations and original inspired-by worlds",
      "Translate source themes, tone, emotional arcs, facts and creator intent into player roles, world rules, scenes, choices, objectives, mechanics and multiple endings",
      "Interactive entertainment: cinematic games, interactive films, episodic series, song-driven experiences, fictional-universe adaptations and experimental formats",
      "World and level design: cities, interiors, landscapes, islands, planets, dungeons, arenas, streaming worlds and interactive ecosystems",
      "Characters and creatures: player characters, NPCs, animals, monsters, aliens, personalities, relationships, AI behaviours and progression",
      "Creative assets: fictional weapons, equipment, vehicles, aircraft, ships, props, architecture, clothing, UI, effects, 2D art, 3D models, materials, rigging and animation",
      "Game systems: movement, combat, stealth, survival, crafting, physics, destruction, dialogue, branching choices, quests, missions, inventory, economies, save systems and accessibility",
      "Engineering: game architecture, engine selection, scripting, rendering, input, physics, AI, networking, optimization, automated checks and platform packaging",
      "Delivery: separate playable preview, keyboard/touch/controller instructions, installation guide, release notes, project files and platform-specific export",
      "Commercialization: store research, publishing checklists, store-page copy, screenshots, trailers, pricing models, DLC planning, launch campaigns and verified sales analytics"
    ],
    research: [
      "Genre conventions and player expectations",
      "Game engines, rendering and platform requirements",
      "Audience and market research",
      "Comparable releases and current storefront requirements",
      "Licensing, third-party assets and adaptation permissions",
      "Source-specific research and fact checks for documentaries and history; theme and mood analysis for songs; adaptation-rights checks for protected movies, series, books and music",
      "Accessibility, age ratings, privacy and monetization rules"
    ],
    collaborators: ["characters", "animation", "music", "audio", "books", "voice", "film", "marketing", "research"],
    production: "Owns the full game project from concept through testing, playable delivery and publishing preparation. The built-in HTML5 Canvas path can create browser prototypes; 3D, large-world, online multiplayer, native mobile/desktop and console releases require compatible engine adapters, SDKs, infrastructure and verified builds. Never label a design document or 2D prototype as a finished 3D/native release. Every deliverable includes player instructions and a publishing handoff; actual marketplace submission requires creator authorization and platform accounts."
  },
  {
    id: "marketing",
    name: "Marketing & Creative Campaign Studio",
    category: "Marketing",
    purpose: "Develop marketing strategies, campaigns and creative promotional material.",
    capabilities: [
      "Campaign planning",
      "Brand storytelling",
      "Advertising concepts",
      "Social media content",
      "Audience targeting",
      "Content calendars"
    ],
    research: [
      "Competitor research",
      "Audience behaviour",
      "Market trends",
      "Platform research",
      "Brand positioning"
    ],
    collaborators: ["film", "music", "books", "characters", "audio"],
    production: "Includes editable seven-day campaign calendars, copy drafts, Markdown/CSV export and project storage. Posting, ad spend and analytics require authorized platform connections."
  },
  {
    id: "characters",
    name: "Character Creation Studio",
    category: "Creative Design",
    purpose: "Create and develop any original character or being for any creative medium, with coherent identity, design, behaviour and continuity.",
    capabilities: [
      "Human, animal, mythical, supernatural, mechanical, alien, hybrid and entirely original non-human characters",
      "Dragons, ghosts, spirits, gods, monsters, shapeshifters, robots and intelligent non-living entities",
      "Character bibles: identity, origin, anatomy, scale, appearance, abilities, limits and vulnerabilities",
      "Personality, psychology, needs, fears, motivations, values and internal conflict",
      "Backstories, cultures, species rules, relationships, dialogue and character arcs",
      "Voice, movement, expressions, visual design and reference-sheet briefs",
      "Continuity tracking across films, books, games, animation and audio drama",
      "Production-ready briefs for illustration, image generation, animation, prosthetics and VFX"
    ],
    research: [
      "Visual references",
      "Character archetypes",
      "Cultural and historical context",
      "Genre conventions",
      "Audience expectations"
    ],
    collaborators: ["books", "film", "games", "animation", "voice"],
    production: "Visual character rendering requires a connected image-generation service."
  },
  {
    id: "audio",
    name: "Audio Production Studio",
    category: "Audio Production",
    purpose: "Create, edit and organize sound for creative projects.",
    capabilities: [
      "Sound effects planning",
      "Sound design",
      "Audio editing",
      "Mixing direction",
      "Background ambience",
      "Audio post-production"
    ],
    research: [
      "Sound references",
      "Recording techniques",
      "Audio styles",
      "Acoustic environments",
      "Production methods"
    ],
    collaborators: ["film", "music", "voice", "animation", "audiobooks"],
    production: "Creates standalone sound effects and soundscapes from genuine reusable licensed recordings, imports and verifies source assets, preserves creator/licence attribution, and mixes saved tracks into WAV with per-track gain, pan, mute, fades, timing and playback controls. It never silently substitutes synthetic audio for requested real-world recordings. Live recording, spectral editing, advanced noise reduction and professional mastering are not yet supported."
  },
  {
    id: "animation",
    name: "Animation Studio",
    category: "Visual Production",
    purpose: "Develop animated stories, characters and visual sequences.",
    capabilities: [
      "Animation concepts",
      "Character movement",
      "Scene planning",
      "Storyboards",
      "Motion direction",
      "Animation production planning"
    ],
    research: [
      "Animation styles",
      "Movement references",
      "Visual techniques",
      "Character design",
      "Audience trends"
    ],
    collaborators: ["characters", "film", "music", "audio", "voice"],
    production: "Includes live 2D Canvas animation previews and short WebM recording/export. Rigged character animation, 3D scenes and long-form rendering require a compatible animation engine."
  },
  {
    id: "comedy",
    name: "Comedy Studio",
    category: "Writing & Performance",
    purpose: "Develop original comedy, humour and entertaining performances.",
    capabilities: [
      "Comedy writing",
      "Sketch development",
      "Funny dialogue",
      "Character-based humour",
      "Stand-up material",
      "Comedy scripts"
    ],
    research: [
      "Comedy genres",
      "Audience humour",
      "Cultural context",
      "Performance references",
      "Comedy formats"
    ],
    collaborators: ["film", "books", "characters", "voice", "marketing"],
    production: "Recorded performances require connected audio or video tools."
  },
  {
    id: "audiobooks",
    name: "Audiobook Production Studio",
    category: "Audio Publishing",
    purpose: "Turn written books into polished, chapter-based audiobooks.",
    capabilities: [
      "Book preparation",
      "Chapter production",
      "Narrator selection",
      "Distinct character voices",
      "Pronunciation direction",
      "Audio quality planning",
      "Export preparation"
    ],
    research: [
      "Narration styles",
      "Voice references",
      "Pronunciation research",
      "Audiobook standards",
      "Audience preferences"
    ],
    collaborators: ["books", "voice", "audio", "characters"],
    production: "Includes chapter narration through the connected speech engine, WAV chapter storage and complete audiobook assembly/export. Publisher-specific mastering and distribution require authorized integrations."
  },
  {
    id: "research",
    name: "Research & Discovery Studio",
    category: "Research",
    purpose: "Discover reliable information and creative references for every studio.",
    capabilities: [
      "Web research",
      "Source evaluation",
      "Reference discovery",
      "Trend analysis",
      "Fact checking",
      "Creative direction research"
    ],
    research: [
      "Reliable sources",
      "Industry developments",
      "Creative references",
      "Audience insights",
      "Evidence and facts"
    ],
    collaborators: [
      "film", "music", "books", "voice", "games",
      "marketing", "characters", "audio", "animation",
      "comedy", "audiobooks"
    ],
    production: "Includes a universal live research action for studio-specific web, image, video, audio, news and document discovery when the configured research provider is available. Source access and downloadable media rights are verified separately."
  }
];

const STUDIO_RESEARCH_GUIDANCE = {
  film: ["Current film and television releases, trailers and audience discussion", "Filmmaking techniques, camera language, production design, editing patterns, VFX and sound workflows", "Short-form video trends, trailer formats, platform-native editing styles and creator video formats", "Genre conventions, comparable films, audience expectations and distribution context", "Rights-cleared visual, music and footage references; distinguish inspiration from reusable assets"],
  music: ["Real released songs, artists, labels, producers and official release information", "TikTok sounds, Instagram Reels audio and other platform-native trending audio, with direct links and observed dates when verifiable", "Sound IDs, original audio, remixes, sped-up/slowed versions and user-generated audio must be distinguished", "Regional and global genre movement, charts, playlists, new releases and creator discovery", "Music licensing, platform use restrictions, territory, commercial-use limits and attribution requirements"],
  books: ["Current publishing and reading trends, genres, comparable titles and readership", "Author interviews, publisher catalogues, literary awards and credible reviews", "Writing craft, narrative structures, editorial standards and publishing routes", "Audience communities, reading platforms and discoverability trends"],
  voice: ["Voice acting and narration techniques, casting references and performance methods", "Accent and pronunciation references from reliable linguistic or cultural sources", "Current voice technology, consent, identity protection and commercial usage rights", "Platform trends in narration, character voices and spoken-word content"],
  games: ["Current game releases, player communities, genres and market trends", "Gameplay systems, level design, accessibility and user-experience research", "Game engines, technical workflows, platform requirements and developer documentation", "Community trends, creator content, streaming formats and monetization context"],
  marketing: ["Current platform trends, creator formats, hashtags and campaign examples with dates", "TikTok, Instagram, YouTube and other platform official creator/business guidance", "Audience behaviour, competitor campaigns, brand positioning and market evidence", "Viral formats and sound trends with source links; avoid unsupported performance claims", "Advertising rules, disclosures, copyright, music usage and platform policy"],
  characters: ["Character archetypes, psychology and believable motivation research", "Cultural, historical and occupational references grounded in credible sources", "Visual design references, costume, material culture and era-appropriate details", "Current character design trends and audience reception, clearly separated from original invention"],
  audio: ["Real sound libraries, field-recording references and sound-design techniques", "Audio post-production, mixing, mastering, spatial audio and technical standards", "Current audio tools, workflows and industry developments", "Licensing and usage terms for sound effects, samples and recordings"],
  animation: ["Animation techniques, movement studies, visual styles and production pipelines", "Current animation releases, studios, tools and industry developments", "Character rigging, storyboarding, layout, compositing and render workflows", "Audience and platform trends for short-form and long-form animation"],
  comedy: ["Current comedy formats, sketch structures, stand-up and entertainment trends", "Audience and cultural context, with care around regional differences", "Platform-native short comedy, recurring formats and creator trends", "Comedy writing, timing, performance and production references"],
  audiobooks: ["Audiobook market trends, narration styles and listener preferences", "Publisher and platform specifications, distribution and accessibility standards", "Pronunciation, performance, chapter mastering and audio quality guidance", "Narrator rights, voice consent, licensing and commercial distribution"],
  research: ["Reliable primary sources, fact checking, evidence evaluation and source triangulation", "Current developments, trend discovery and creative-industry intelligence", "Audience, cultural, technical and market research tailored to the requesting studio"]
};

export function getStudio(studioId) {
  const studio = STUDIO_REGISTRY.find(item => item.id === studioId);
  if (!studio) return null;
  return {
    ...studio,
    research: [
      ...(studio.research || []),
      ...(STUDIO_RESEARCH_GUIDANCE[studio.id] || [])
    ]
  };
}

export function getStudioNames() {
  return STUDIO_REGISTRY.map(studio => ({
    id: studio.id,
    name: studio.name
  }));
}

export function getStudioCollaborators(studioId) {
  const studio = getStudio(studioId);

  if (!studio) return [];

  return studio.collaborators
    .map(id => getStudio(id))
    .filter(Boolean);
}
