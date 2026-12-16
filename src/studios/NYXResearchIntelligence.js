// Shared NYX research intelligence adapters. The creator speaks naturally;
// the requesting studio supplies context, never a special trigger phrase.
export const NYX_RESEARCH_ADAPTERS = {
 film:{name:"Film & Video",focus:"story and period accuracy, locations, visual references, cinematography, shot design, footage, production design, news and audience context"},
 music:{name:"Music",focus:"artists, genres, regional music, instruments, production techniques, releases, sound references, trends and licensing"},
 books:{name:"Books & Writing",focus:"historical and factual accuracy, source texts, authors, publishers, comparable titles, literary research and publishing standards"},
 voice:{name:"Storytelling & Voice",focus:"pronunciation, languages, accents, oral histories, vocal performance, narration, cultural context and consent"},
 games:{name:"Game Creation",focus:"game mechanics, player research, worldbuilding, technical documentation, comparable games, maps, history and player communities"},
 marketing:{name:"Marketing",focus:"audiences, competitors, current trends, creator formats, platform guidance, campaigns, market evidence and advertising rules"},
 characters:{name:"Character Studio",focus:"anatomy, psychology, culture, history, clothing, materials, professions, environments and visual reference"},
 audio:{name:"Audio Production",focus:"field recordings, sound libraries, acoustics, instruments, ambience, sound design, technical standards and licences"},
 animation:{name:"Animation",focus:"movement studies, anatomy, visual styles, animation methods, storyboards, rigging, compositing and production workflows"},
 comedy:{name:"Comedy & Entertainment",focus:"comedy formats, cultural context, sketch and performance references, timing, public creator work and audience response"},
 audiobooks:{name:"Audiobook Production",focus:"publisher requirements, narration, pronunciation, mastering, accessibility, audiobook platforms and listener preferences"},
 research:{name:"Research & Discovery",focus:"broad source discovery, source evaluation, cross-checking, primary evidence and synthesis for the creator's goal"}
};
export function getNYXResearchAdapter(studioId){
 return NYX_RESEARCH_ADAPTERS[studioId] || NYX_RESEARCH_ADAPTERS.research;
}
