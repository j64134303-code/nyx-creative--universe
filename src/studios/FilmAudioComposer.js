const clamp = (value, min, max) => Math.max(min, Math.min(max, Number(value) || 0));

function writeWav(buffer) {
  const channels = buffer.numberOfChannels;
  const frames = buffer.length;
  const sampleRate = buffer.sampleRate;
  const bytesPerSample = 2;
  const dataSize = frames * channels * bytesPerSample;
  const bytes = new ArrayBuffer(44 + dataSize);
  const view = new DataView(bytes);
  const write = (offset, value) => { for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i)); };
  write(0, "RIFF"); view.setUint32(4, 36 + dataSize, true); write(8, "WAVE");
  write(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, channels, true); view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * bytesPerSample, true);
  view.setUint16(32, channels * bytesPerSample, true); view.setUint16(34, 16, true);
  write(36, "data"); view.setUint32(40, dataSize, true);
  let offset = 44;
  for (let frame = 0; frame < frames; frame++) {
    for (let channel = 0; channel < channels; channel++) {
      const sample = clamp(buffer.getChannelData(channel)[frame], -1, 1);
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([bytes], { type: "audio/wav" });
}

function makeNoise(context, seconds, colour = "pink") {
  const length = Math.max(1, Math.floor(context.sampleRate * seconds));
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    last = colour === "brown" ? (last + 0.02 * white) / 1.02 : colour === "pink" ? (last * 0.96 + white * 0.04) : white;
    data[i] = colour === "white" ? white : last * 3.2;
  }
  return buffer;
}

function envelope(context, node, start, duration, peak, attack = 0.04, release = 0.2) {
  const gain = context.createGain();
  const safeDuration = Math.max(0.012, duration);
  const safeAttack = Math.min(Math.max(0.004, attack), safeDuration * 0.42);
  const safeRelease = Math.min(Math.max(0.004, release), safeDuration * 0.42);
  const peakTime = start + safeAttack;
  const releaseTime = Math.max(peakTime, start + safeDuration - safeRelease);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), peakTime);
  gain.gain.setValueAtTime(Math.max(0.0002, peak), releaseTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + safeDuration);
  node.connect(gain); gain.connect(context.destination);
  return gain;
}

function addTone(context, frequency, start, duration, peak, type = "sine", detune = 0) {
  if (!Number.isFinite(duration) || duration < 0.025) return;
  const oscillator = context.createOscillator();
  oscillator.type = type; oscillator.frequency.setValueAtTime(frequency, start); oscillator.detune.value = detune;
  envelope(context, oscillator, start, duration, peak, 0.08, Math.min(1.2, duration * 0.35));
  oscillator.start(start); oscillator.stop(start + duration + 0.02);
}

function addNoise(context, colour, start, duration, peak, filterType, frequency) {
  const source = context.createBufferSource();
  source.buffer = makeNoise(context, duration + 0.05, colour);
  const filter = context.createBiquadFilter(); filter.type = filterType; filter.frequency.value = frequency;
  source.connect(filter);
  envelope(context, filter, start, duration, peak, 0.25, Math.min(1.8, duration * 0.4));
  source.start(start); source.stop(start + duration);
}

function composeMusic(context, duration, prompt) {
  const sad = /sad|sorrow|grief|melanch|loss|emotional/i.test(prompt);
  const tense = /tense|suspense|thrill|dark|rage|defiant|battle|action/i.test(prompt);
  const joyful = /fun|comedy|funny|happy|playful|festive|uplift|celebrat/i.test(prompt);
  const bpm = tense ? 104 : joyful ? 112 : 76;
  const beat = 60 / bpm;
  const scale = sad ? [0, 3, 7, 10] : tense ? [0, 1, 7, 8] : joyful ? [0, 4, 7, 11] : [0, 5, 7, 10];
  const roots = sad ? [45, 41, 48, 43] : tense ? [38, 39, 34, 41] : joyful ? [48, 53, 55, 50] : [45, 48, 41, 43];
  const totalBars = Math.ceil(duration / (beat * 4));
  for (let bar = 0; bar < totalBars; bar++) {
    const root = roots[bar % roots.length];
    const start = bar * beat * 4;
    for (let note = 0; note < 4; note++) {
      const time = start + note * beat;
      if (time >= duration) break;
      const semitone = scale[note % scale.length];
      const freq = 440 * Math.pow(2, (root + semitone - 69) / 12);
      addTone(context, freq / 2, time, Math.min(beat * 1.8, duration - time), 0.045, "triangle");
      addTone(context, freq, time, Math.min(beat * 0.9, duration - time), 0.035, "sine", -4);
      addTone(context, freq * 2, time + beat * 0.08, Math.min(beat * 0.55, duration - time), 0.012, "sine", 4);
    }
    const chordTime = start;
    for (const interval of [0, scale[1], scale[2]]) {
      const freq = 440 * Math.pow(2, (root + interval - 69) / 12);
      addTone(context, freq, chordTime, Math.min(beat * 3.8, duration - chordTime), 0.018, "sawtooth", interval === 0 ? -3 : 3);
    }
  }
  // Gentle pulse and low percussion give the generated cue a usable rhythm bed.
  for (let time = 0; time < duration; time += beat) {
    const kick = context.createOscillator(); kick.type = "sine";
    kick.frequency.setValueAtTime(95, time); kick.frequency.exponentialRampToValueAtTime(38, time + 0.13);
    envelope(context, kick, time, 0.18, tense ? 0.11 : 0.065, 0.005, 0.12);
    kick.start(time); kick.stop(time + 0.2);
    if (Math.round(time / beat) % 2 === 1) addNoise(context, "white", time, 0.055, 0.012, "highpass", 4500);
  }
  addNoise(context, "pink", 0, duration, 0.009, "lowpass", 900);
}

function composeSoundscape(context, duration, prompt) {
  const text = String(prompt || "");
  if (/\\b(tone|hum|drone|low background)\\b/i.test(text)) {
    addTone(context, 110, 0, duration, 0.012, "sine");
    addTone(context, 220, 0, duration, 0.004, "sine", 3);
  }
  addNoise(context, "pink", 0, duration, 0.026, "lowpass", /indoor|room|house|home/i.test(text) ? 420 : 1250);
  if (/rain|storm|thunder/i.test(text)) {
    addNoise(context, "white", 0, duration, 0.045, "lowpass", 3200);
    for (let t = 3; t < duration; t += 11) addTone(context, 48 + Math.random() * 15, t, 2.4, 0.06, "sawtooth");
  }
  if (/wind|forest|outdoor|savannah|nature|street|road|city/i.test(text)) {
    addNoise(context, "brown", 0, duration, 0.035, "lowpass", 700);
    for (let t = 1.5; t < duration; t += 5.5) addNoise(context, "pink", t, 1.6, 0.012, "bandpass", 1800);
  }
  if (/crowd|protest|march|market|people/i.test(text)) {
    addNoise(context, "pink", 0, duration, 0.045, "bandpass", 950);
    for (let t = 0.8; t < duration; t += 2.8) addTone(context, 180 + Math.random() * 90, t, 0.35, 0.018, "triangle");
  }
  if (/gate|door|knock|metal|lock|fence/i.test(text)) {
    for (let t = 0.6; t < duration; t += 8) {
      addTone(context, 740, t, 0.08, 0.09, "square");
      addTone(context, 310, t + 0.07, 0.22, 0.065, "triangle");
      addNoise(context, "white", t + 0.05, 0.18, 0.035, "bandpass", 1800);
    }
  }
  if (/siren|police|emergency/i.test(text)) {
    for (let t = 0; t < duration; t += 5) {
      const osc = context.createOscillator(); osc.type = "sawtooth";
      osc.frequency.setValueAtTime(650, t); osc.frequency.linearRampToValueAtTime(980, t + 1.2);
      osc.frequency.linearRampToValueAtTime(650, t + 2.4);
      envelope(context, osc, t, 2.5, 0.035, 0.08, 0.35); osc.start(t); osc.stop(t + 2.55);
    }
  }
  if (/footstep|walking|running/i.test(text)) {
    for (let t = 0.4; t < duration; t += 0.62) {
      addNoise(context, "brown", t, 0.13, 0.045, "lowpass", 420);
      addTone(context, 72, t, 0.09, 0.035, "sine");
    }
  }
  if (/bird|wildlife|animal|savannah/i.test(text)) {
    for (let t = 1; t < duration; t += 4.5) {
      addTone(context, 1450 + Math.random() * 700, t, 0.16, 0.012, "sine");
      addTone(context, 1900 + Math.random() * 500, t + 0.18, 0.2, 0.01, "sine");
    }
  }
  if (/fire|flame|burn/i.test(text)) addNoise(context, "white", 0, duration, 0.025, "highpass", 1800);
  if (/water|ocean|river|waterfall/i.test(text)) addNoise(context, "pink", 0, duration, 0.04, "lowpass", 1800);
}

export async function createFilmAudioFile({ kind = "music", prompt = "", durationSeconds = 30, commandId = "" } = {}) {
  const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if (!Offline) throw new Error("This browser does not support offline audio synthesis. NYX can still search licensed audio.");
  const duration = clamp(durationSeconds, 0.5, 300);
  const sampleRate = 24000;
  const frames = Math.ceil(duration * sampleRate);
  const context = new Offline(1, frames, sampleRate);
  if (kind === "music") composeMusic(context, duration, String(prompt));
  else composeSoundscape(context, duration, String(prompt));
  const rendered = await context.startRendering();
  const blob = writeWav(rendered);
  const safeKind = kind === "music" ? "original-score" : "original-soundscape";
  const safeId = String(commandId || Date.now().toString(36)).replace(/[^a-z0-9-]/gi, "").slice(0, 32);
  return new File([blob], "nyx-" + safeKind + "-" + safeId + ".wav", { type: "audio/wav" });
}
