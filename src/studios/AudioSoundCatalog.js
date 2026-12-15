const LAYERS=[
 "wind","leaves","birds","insects","frogs","laughter","water","river","ocean","rain","thunder","fire","crowd","traffic","engine","machine",
 "dog","cat","horse","lion","elephant","monkey","frog","owl","wolf","hyena","cow","goat","sheep","snake","eagle","chicken","pig","hippo","zebra",
 "footsteps","heartbeat","breathing","door","glass","metal","clock","alarm","impact","riser","whoosh","explosion","laser","magic","drone",
 "guitar","piano","strings","brass","flute","crystal","bells","bass","drums","synth","applause","voice_texture"
];
export const SOUND_DESIGN_LAYERS=LAYERS.map(id=>({id,label:id.replace(/[_-]/g," ").replace(/\b\w/g,c=>c.toUpperCase())}));
export const SOUND_DESIGN_MOODS=["suspense","fear","sadness","joy","excitement","confusion","regret","memory","mystery","wonder","triumph","loneliness","relief","neutral"];
