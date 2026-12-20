/**
 * Automatic song timing for NYX Music.
 * Keeps musical tempo and duration decisions deterministic and editable.
 */
const GENRE_TEMPO = Object.freeze({
  "hip-hop": 92, trap: 140, house: 124, amapiano: 112, afrobeat: 108,
  drill: 142, reggae: 78, rock: 118, rnb: 82, "drum-and-bass": 174,
  techno: 130, jazz: 116, pop: 112, gospel: 96, "afro-house": 122,
  dancehall: 100, reggaeton: 96, "k-pop": 120, funk: 108, disco: 120,
  phonk: 140, dubstep: 140, "uk-garage": 132, "jersey-club": 140,
  gengetone: 104, benga: 116, taarab: 92, country: 104, metal: 140,
  punk: 160, blues: 84, soul: 88, latin: 104
});
const MOOD_TEMPO_SHIFT = Object.freeze({
  emotional: -8, cinematic: -12, uplifting: 8, dark: -4,
  soulful: -6, energetic: 12, dreamy: -14
});
const clamp = (value, min, max) => Math.min(max, Math.max(min, Number.isFinite(Number(value)) ? Number(value) : min));

export function createMusicTimingPlan({
  genre = "hip-hop", mood = "emotional", targetMinutes = 3,
  durationSeconds, requestedBpm, autoTempo = true
} = {}) {
  const normalizedGenre = String(genre).toLowerCase();
  const normalizedMood = String(mood).toLowerCase();
  const base = GENRE_TEMPO[normalizedGenre] || 100;
  const inferred = clamp(base + (MOOD_TEMPO_SHIFT[normalizedMood] || 0), 50, 200);
  const bpm = autoTempo && !(Number(requestedBpm) > 0)
    ? inferred
    : clamp(Number(requestedBpm) || inferred, 50, 200);
  // The current browser renderer is intentionally capped at three minutes.
  // Longer songs require a streaming/off-device render path to avoid large mobile buffers.
  const seconds = clamp(Number(durationSeconds) > 0
    ? Number(durationSeconds)
    : clamp(Number(targetMinutes) || 2, 0.25, 3) * 60, 15, 180);
  const secondsPerBar = 240 / bpm;
  const bars = clamp(Math.round(seconds / secondsPerBar), 1, 64);
  const actualSeconds = bars * secondsPerBar;
  const sections = bars >= 56
    ? [
        { name: "Intro", bars: 4 }, { name: "Verse 1", bars: 12 },
        { name: "Chorus 1", bars: 8 }, { name: "Verse 2", bars: 12 },
        { name: "Chorus 2", bars: 8 }, { name: "Bridge", bars: 4 },
        { name: "Final chorus", bars: 8 }, { name: "Outro", bars: Math.max(0, bars - 56) }
      ].filter(section => section.bars > 0)
    : bars >= 16
      ? [{ name: "Intro", bars: 4 }, { name: "Main section", bars: bars - 8 }, { name: "Outro", bars: 4 }]
      : [{ name: "Loop", bars }];
  return Object.freeze({
    bpm, bars, seconds: Number(actualSeconds.toFixed(2)),
    minutes: Number((actualSeconds / 60).toFixed(2)),
    timeSignature: "4/4", secondsPerBar: Number(secondsPerBar.toFixed(3)),
    genre: normalizedGenre, mood: normalizedMood, sections
  });
}
