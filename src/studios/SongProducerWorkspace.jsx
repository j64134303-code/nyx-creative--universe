import React, { useEffect, useRef, useState } from "react";
import { saveProjectAsset, listProjectAssets, verifyProjectAudioAsset, verifySavedAudioAsset, verifySavedDocumentAsset } from "./ProjectAssets";
import { runStudioRequest } from "./StudioEngine";
import { confirmStudioAssetHandoff } from "./StudioAssetHandoff.js";
import { generateArrangement } from "./BeatMakerEngine";
import { createMusicTimingPlan } from "./MusicCompositionEngine";
import { connectSunoMcp, finishSunoMcpAuthorization, reconnectSunoMcp, disconnectSunoMcp, getSunoAccountUsage, generateSunoSong, waitForSunoSongs, readPendingSunoIds, savePendingSunoIds, clearPendingSunoIds } from "./SunoMcpClient";

const RATE = 44100;
const clamp = (n, min, max) => Math.min(max, Math.max(min, Number.isFinite(Number(n)) ? Number(n) : min));

function encodeStereoWav(buffer) {
  const channels = 2, frames = buffer.length, sampleRate = Number(buffer.sampleRate) || RATE;
  const bytes = new Uint8Array(44 + frames * channels * 2), view = new DataView(bytes.buffer);
  const put = (offset, value) => { for (let i = 0; i < value.length; i++) bytes[offset + i] = value.charCodeAt(i); };
  put(0, "RIFF"); view.setUint32(4, bytes.length - 8, true); put(8, "WAVE");
  put(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, channels, true); view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * 2, true); view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true); put(36, "data"); view.setUint32(40, frames * channels * 2, true);
  const left = buffer.getChannelData(0), right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
  for (let i = 0; i < frames; i++) {
    view.setInt16(44 + i * 4, Math.round(clamp(left[i], -1, 1) * 32767), true);
    view.setInt16(46 + i * 4, Math.round(clamp(right[i], -1, 1) * 32767), true);
  }
  return new Blob([bytes], { type: "audio/wav" });
}

async function decodeAudioBlob(blob, targetSampleRate = RATE) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) throw new Error("This browser does not support audio decoding.");
  let context;
  try { context = new Ctx({ sampleRate: targetSampleRate }); }
  catch { context = new Ctx(); }
  try { return await context.decodeAudioData(await blob.arrayBuffer()); }
  finally { await context.close().catch(() => {}); }
}

function analyseVocal(buffer) {
  const mono = buffer.getChannelData(0), stride = Math.max(1, Math.floor(buffer.sampleRate / 11025));
  const samples = [];
  for (let i = 0; i < mono.length; i += stride) samples.push(mono[i]);
  const rate = buffer.sampleRate / stride;
  let crossings = 0;
  for (let i = 1; i < samples.length; i++) if (samples[i - 1] <= 0 && samples[i] > 0) crossings++;
  const averagePitchHz = samples.length ? Number((crossings * rate / samples.length).toFixed(1)) : 0;
  const windowSize = Math.max(1, Math.floor(rate * 0.01)), envelope = [];
  for (let i = 0; i + windowSize < samples.length; i += windowSize) {
    let energy = 0;
    for (let j = 0; j < windowSize; j++) energy += samples[i + j] * samples[i + j];
    envelope.push(Math.sqrt(energy / windowSize));
  }
  let bestLag = 0, bestScore = -Infinity;
  for (let lag = 34; lag <= Math.min(109, Math.floor(envelope.length / 2)); lag++) {
    let score = 0, count = 0;
    for (let i = lag; i < envelope.length; i++) { score += envelope[i] * envelope[i - lag]; count++; }
    score = count ? score / count : 0;
    if (score > bestScore) { bestScore = score; bestLag = lag; }
  }
  const candidate = bestLag ? Math.round(6000 / bestLag) : 0;
  return { detectedBpm: candidate >= 55 && candidate <= 180 ? candidate : 0, averagePitchHz };
}

async function renderVocalInstrumentalMix(vocalBuffer, backingBuffer) {
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!Offline) throw new Error("This browser does not support offline audio mixing.");
  const duration = Math.max(vocalBuffer.duration, backingBuffer.duration);
  // Long mixes use 22.05 kHz to stay within mobile memory limits; short mixes retain up to 44.1 kHz.
  const sampleRate = duration > 90 ? 22050 : Math.min(44100, Math.max(22050, Math.min(vocalBuffer.sampleRate, backingBuffer.sampleRate)));
  const frames = Math.ceil(duration * sampleRate);
  const offline = new Offline(2, frames, sampleRate);
  const compressor = offline.createDynamicsCompressor();
  compressor.threshold.value = -18; compressor.knee.value = 20;
  compressor.ratio.value = 3; compressor.attack.value = 0.008; compressor.release.value = 0.18;
  compressor.connect(offline.destination);
  const add = (decoded, gainValue) => {
    const source = offline.createBufferSource(), gain = offline.createGain();
    // Let Web Audio resample the original decoded buffer instead of allocating a second full-size copy.
    source.buffer = decoded; gain.gain.value = gainValue;
    source.connect(gain); gain.connect(compressor); source.start(0);
  };
  // Both sources aligned at project start; no hidden timing offset is applied.
  add(backingBuffer, 0.78); add(vocalBuffer, 1);
  return offline.startRendering();
}

export default function SongProducerWorkspace({ projectId, onProjectSaved, onOperationCompleted, onOperationFailed, execution }) {
  const handled = useRef("");
  const recorder = useRef(null), stream = useRef(null), chunks = useRef([]);
  const [title, setTitle] = useState("Untitled song"), [lyrics, setLyrics] = useState("");
  const [genre, setGenre] = useState("afrobeat"), [mood, setMood] = useState("emotional");
  const [songSubject, setSongSubject] = useState("");
  const [songLanguage, setSongLanguage] = useState("English");
  const [songVocal, setSongVocal] = useState("Female lead");
  const [songBriefReady, setSongBriefReady] = useState(false);
  const [savedLyricsAsset, setSavedLyricsAsset] = useState(null), [savedLyricsText, setSavedLyricsText] = useState("");
  const [minutes, setMinutes] = useState(2.5), [backing, setBacking] = useState(null), [backingUrl, setBackingUrl] = useState("");
  const [vocalBlob, setVocalBlob] = useState(null), [vocalName, setVocalName] = useState(""), [savedVocal, setSavedVocal] = useState(null);
  const [analysis, setAnalysis] = useState(null), [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [status, setStatus] = useState("");
  const [mixUrl, setMixUrl] = useState(""), [vocalUrl, setVocalUrl] = useState("");
  const [manualMode, setManualMode] = useState(false), [songParameters, setSongParameters] = useState({});
  const [sunoSession, setSunoSession] = useState(null), [sunoConnected, setSunoConnected] = useState(false);
  const [sunoUsage, setSunoUsage] = useState(null), [sunoSongs, setSunoSongs] = useState([]);
  const [sunoPendingIds, setSunoPendingIds] = useState(() => readPendingSunoIds()), [sunoBusy, setSunoBusy] = useState(false);
  const [sunoStatus, setSunoStatus] = useState(""), [sunoError, setSunoError] = useState("");
  const sunoSessionRef = useRef(null), sunoPopupRef = useRef(null);

  const refreshSunoUsage = async session => {
    const usage = await getSunoAccountUsage(session.client);
    const account = usage?.suno_account || usage?.data?.suno_account || usage?.account || usage?.data?.account || usage;
    setSunoUsage(account || null);
    return account;
  };

  useEffect(() => {
    let active = true;
    reconnectSunoMcp().then(async session => {
      if (!active || !session) return;
      sunoSessionRef.current = session; setSunoSession(session); setSunoConnected(true);
      setSunoStatus("Suno is connected to NYX.");
      try { await refreshSunoUsage(session); } catch { if (active) setSunoStatus("Suno is connected, but NYX could not read the current credit balance."); }
    }).catch(() => {
      if (active) setSunoStatus("Your Suno connection needs to be refreshed. Connect Suno again.");
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const handleSunoOAuthCallback = async event => {
      if (event.origin !== "https://nyx-creative--universe.pages.dev" || event.source !== sunoPopupRef.current || event.data?.type !== "nyx-suno-oauth-callback") return;
      const pending = sunoSessionRef.current;
      if (!pending) { setSunoError("The Suno sign-in session expired. Please connect Suno again."); return; }
      setSunoBusy(true); setSunoError(""); setSunoStatus("Finishing secure Suno authorization…");
      try {
        const connected = await finishSunoMcpAuthorization(pending, event.data.search);
        sunoSessionRef.current = connected; setSunoSession(connected); setSunoConnected(true);
        setSunoStatus("Suno is connected to NYX.");
        sunoPopupRef.current = null;
        await refreshSunoUsage(connected);
      } catch (err) {
        setSunoError(err.message || "NYX could not finish Suno authorization.");
        setSunoStatus("");
      } finally { setSunoBusy(false); }
    };
    window.addEventListener("message", handleSunoOAuthCallback);
    return () => window.removeEventListener("message", handleSunoOAuthCallback);
  }, []);

  useEffect(() => () => {
    if (stream.current) stream.current.getTracks().forEach(track => track.stop());
    if (mixUrl) URL.revokeObjectURL(mixUrl);
    if (vocalUrl) URL.revokeObjectURL(vocalUrl);
  }, [mixUrl, vocalUrl]);

  const saveLyricsDocument = async (textValue = lyrics, titleValue = title, genreValue = genre, moodValue = mood) => {
    const cleanLyrics = String(textValue || "").trim();
    if (!cleanLyrics) throw new Error("NYX did not provide complete song lyrics. The song cannot be marked complete without them.");
    if (savedLyricsAsset?.metadata?.handoffReady === true && savedLyricsText === cleanLyrics && savedLyricsAsset.signedUrl) return savedLyricsAsset;
    const safeTitle = String(titleValue || "untitled-song").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "untitled-song";
    const document = [
      "# " + String(titleValue || "Untitled song"),
      "",
      "Genre: " + genreValue + " · Mood: " + moodValue,
      "",
      "## Original lyrics",
      "",
      cleanLyrics,
      "",
      "## Production note",
      "Lyrics saved by NYX Song Producer. The sung result is saved as a verified NYX audio file or a verified external Suno song reference."
    ].join("\n");
    const file = new File([document], safeTitle + "-lyrics.md", { type: "text/markdown" });
    const asset = await saveProjectAsset({
      projectId, studioId: "music", file, assetType: "document",
      metadata: { deliverableType: "song-lyrics-document", title: titleValue, genre: genreValue, mood: moodValue, studioExecutionId: execution?.id || null, studioOperation: "produce_song" }
    });
    await confirmStudioAssetHandoff(onProjectSaved, asset, execution?.id);
    const registered = await verifySavedDocumentAsset(asset, document);
    if (registered.metadata?.contentVerified !== true || registered.metadata?.handoffReady !== true || !registered.signedUrl) throw new Error("NYX could not verify the saved lyrics document in Project Files.");
    setSavedLyricsAsset(registered); setSavedLyricsText(cleanLyrics);
    return registered;
  };


  const createSongFromBrief = async () => {
    const subject = String(songSubject || "").trim();
    if (!subject) { setError("Tell NYX what the song should be about first."); return; }
    setBusy(true); setError(""); setStatus("Writing your song from the creative brief…");
    try {
      const brief = [
        "Write complete original, singable song lyrics using this approved creative brief.",
        "Genre: " + genre + ". Mood: " + mood + ". Subject/story: " + subject + ".",
        "Language: " + songLanguage + ". Vocal direction: " + songVocal + ".",
        "Create a memorable original hook, Verse 1, Chorus, Verse 2, Bridge and Final Chorus/Outro.",
        "Write enough complete lyrics for about 2–3 minutes. Do not invent a different subject or change the requested language.",
        "Return full lyrics in a Music Studio write_song/create_lyrics operation and/or a lyric deliverable, plus a suitable title."
      ].join("\n");
      const result = await runStudioRequest({
        studioId: "music", universalMode: false, message: brief,
        history: [], projectId: projectId || null,
        workspaceContext: "Song Producer creative intake confirmed by the creator. Generate complete lyrics only. Do not generate audio or call external providers."
      });
      const operation = (result?.executionPlan?.operations || []).find(item =>
        item?.studioId === "music" && ["write_song", "create_lyrics", "produce_song"].includes(item.operation)
      );
      const params = operation?.parameters || {};
      const deliverable = (result?.deliverables || []).find(item =>
        /lyric|song/i.test(String(item?.type || "") + " " + String(item?.title || "")) &&
        [item?.content, item?.text, item?.markdown, item?.body].some(value => typeof value === "string" && value.trim())
      );
      const fullLyrics = [
        params.lyrics, params.content, params.script, deliverable?.content,
        deliverable?.text, deliverable?.markdown, deliverable?.body,
        /(?:verse\s*1|chorus|bridge)/i.test(String(result?.response || "")) ? result.response : ""
      ].find(value => typeof value === "string" && value.trim()) || "";
      if (!fullLyrics.trim()) throw new Error("NYX did not return complete lyrics. Your song brief is still here; try again.");
      setTitle(String(params.title || deliverable?.title || "Untitled song"));
      setLyrics(fullLyrics);
      setSongParameters({ ...params, genre, mood, language: songLanguage, vocalDirection: songVocal });
      setSongBriefReady(true);
      setStatus("Your lyrics are ready. Review them, then choose when to generate the sung takes.");
    } catch (err) {
      setError(err.message || "NYX could not write the song from this brief.");
      setStatus("");
    } finally { setBusy(false); }
  };

  const connectSuno = async () => {
    setSunoError("");
    if (window.location.origin !== "https://nyx-creative--universe.pages.dev") {
      setSunoError("Open the production NYX link to connect Suno. Preview links cannot use the registered Suno callback.");
      return;
    }
    setSunoStatus("Opening secure Suno sign-in…");
    const popup = window.open("about:blank", "nyx-suno-oauth", "popup,width=520,height=720");
    if (!popup) {
      setSunoError("NYX could not open the Suno sign-in window. Allow popups for NYX, then try again.");
      setSunoStatus("");
      return;
    }
    sunoPopupRef.current = popup;
    setSunoBusy(true);
    try {
      const session = await connectSunoMcp(popup);
      sunoSessionRef.current = session; setSunoSession(session);
      if (session.authRequired) {
        setSunoStatus("Finish signing in to Suno in the popup. NYX will complete the connection when you return.");
      } else {
        setSunoConnected(true); setSunoStatus("Suno is connected to NYX.");
        popup.close(); sunoPopupRef.current = null;
        await refreshSunoUsage(session);
      }
    } catch (err) {
      popup.close(); sunoPopupRef.current = null;
      setSunoError(err.message || "NYX could not connect to the official Suno service.");
      setSunoStatus("");
    } finally { setSunoBusy(false); }
  };

  const disconnectSuno = async () => {
    try { await disconnectSunoMcp(sunoSessionRef.current); } catch { /* local disconnect still proceeds */ }
    sunoSessionRef.current = null; setSunoSession(null); setSunoConnected(false);
    setSunoUsage(null); setSunoSongs([]); setSunoPendingIds([]); clearPendingSunoIds();
    setSunoStatus("Suno disconnected from this NYX browser session."); setSunoError("");
  };

  const saveSunoReferenceDocument = async (rawSongs, ids, lyricsAsset, waited = {}) => {
    const entries = (Array.isArray(rawSongs) ? rawSongs : []).map((song, index) => ({
      id: song.id || song.clip_id || song.song_id || ids[index] || "",
      title: song.title || (title + " — Take " + (index + 1)),
      url: song.song_url || song.songUrl || song.url || song.audio_url || "",
      status: String(song.status || waited.status || "streaming").toLowerCase()
    })).filter(song => {
      const playableStatus = !song.status || ["streaming", "complete", "completed", "ready", "success", "succeeded"].includes(song.status);
      try {
        const url = new URL(song.url);
        return playableStatus && url.protocol === "https:" && (url.hostname === "suno.com" || url.hostname.endsWith(".suno.com") || url.hostname === "suno.ai" || url.hostname.endsWith(".suno.ai"));
      } catch { return false; }
    });
    if (!entries.length) throw new Error("Suno has not returned a playable song link yet. Check the generation status again shortly.");
    const normalizedStatus = entries.every(song => ["complete", "completed", "ready", "success", "succeeded"].includes(song.status)) ? "complete" : "streaming";
    const urls = entries.map(song => song.url);
    const safeTitle = String(title || "suno-song").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "suno-song";
    const document = [
      "# " + title,
      "",
      "Provider: Suno official MCP",
      "Genre: " + genre + " · Mood: " + mood + " · Language: " + songLanguage + " · Vocal direction: " + songVocal,
      "Status: " + normalizedStatus,
      "",
      "## Generated takes",
      ...entries.flatMap((song, index) => ["", "### Take " + (index + 1), "Song ID: " + song.id, "Status: " + song.status, "Listen: " + song.url]),
      "",
      "## Original lyrics",
      "",
      lyrics,
      "",
      "## NYX storage note",
      "Suno saved the playable audio in the connected Suno library. NYX saved and verified these song links in Project Files. A local audio file has not been downloaded into NYX."
    ].join("\n");
    const file = new File([document], safeTitle + "-suno-song-reference.md", { type: "text/markdown" });
    const asset = await saveProjectAsset({
      projectId, studioId: "music", file, assetType: "document",
      metadata: {
        deliverableType: "suno-song-reference", externalProvider: "Suno",
        externalSongUrls: urls, externalSongIds: entries.map(song => song.id).filter(Boolean),
        sunoStatus: normalizedStatus, title, genre, mood,
        studioExecutionId: execution?.id || null, studioOperation: "produce_song"
      }
    });
    await confirmStudioAssetHandoff(onProjectSaved, asset, execution?.id);
    const verified = await verifySavedDocumentAsset(asset, document);
    if (verified.metadata?.contentVerified !== true || verified.metadata?.handoffReady !== true || !verified.signedUrl) {
      throw new Error("Suno generated the song, but NYX could not verify its Project Files reference.");
    }
    setSunoSongs(entries); setSunoPendingIds([]); clearPendingSunoIds();
    setSunoStatus("Suno generated " + entries.length + " playable take link(s). NYX saved and verified the references in Project Files.");
    onOperationCompleted?.({
      studioId: "music", operation: "produce_song", executionId: execution?.id,
      finishedSongVerified: true, externalSongReferenceVerified: true,
      assetIds: [lyricsAsset?.id, verified.id].filter(Boolean)
    });
    return verified;
  };

  const generateWithSuno = async () => {
    const session = sunoSessionRef.current;
    if (!session?.connected || !session.client) { setSunoError("Connect your Suno account to NYX first."); return; }
    if (!String(lyrics || "").trim()) { setSunoError("The song needs complete lyrics before Suno can sing it."); return; }
    setSunoBusy(true); setSunoError(""); setSunoStatus("Saving lyrics and sending the song to Suno…");
    try {
      const lyricsAsset = await saveLyricsDocument(lyrics, title, genre, mood);
      const bpm = Number(songParameters.bpm) || 100;
      const style = [
        genre, mood, "expressive natural lead singing", "human-like vocal phrasing",
        "breath-aware lines", "clear consonants", "dynamic verse and chorus delivery",
        "subtle natural timing and pitch variation", "organic musical performance",
        "natural breath sounds and subtle vocal imperfections", "avoid robotic, spoken-word, heavily autotuned or overprocessed delivery",
        songParameters.vocalDirection || songParameters.vocalStyle || "",
        "tempo around " + bpm + " BPM"
      ].filter(Boolean).join(", ");
      const result = await generateSunoSong(session.client, {
        title, lyrics, style,
        durationSeconds: Number(songParameters.durationSeconds) || Math.round(minutes * 60),
        vocalGender: songParameters.vocalGender || songParameters.voiceGender
      });
      setSunoPendingIds(result.ids || []); savePendingSunoIds(result.ids || []);
      const songs = result.songs || [];
      setSunoSongs(songs);
      const hasPlayableLink = songs.some(song => song.song_url || song.songUrl || song.url || song.audio_url);
      if (hasPlayableLink) {
        await saveSunoReferenceDocument(songs, result.ids || [], lyricsAsset, result.waited || {});
      } else {
        setSunoStatus(result.waitError ? "Suno accepted the generation request. NYX could not check status yet; use Check Suno status shortly. No new generation is needed." : "Suno is still generating your takes. Use Check Suno status shortly; NYX has not marked the song complete.");
      }
      try { await refreshSunoUsage(session); } catch { /* generation result remains valid if usage refresh fails */ }
    } catch (err) {
      setSunoError(err.message || "Suno could not generate this song.");
      setSunoStatus("");
    } finally { setSunoBusy(false); }
  };

  const checkSunoStatus = async () => {
    const session = sunoSessionRef.current;
    if (!session?.client || !sunoPendingIds.length) return;
    setSunoBusy(true); setSunoError(""); setSunoStatus("Checking Suno generation status…");
    try {
      const result = await waitForSunoSongs(session.client, sunoPendingIds);
      const songs = result.songs || [];
      setSunoSongs(songs);
      if (songs.some(song => song.song_url || song.songUrl || song.url || song.audio_url)) {
        const lyricsAsset = await saveLyricsDocument(lyrics, title, genre, mood);
        await saveSunoReferenceDocument(songs, sunoPendingIds, lyricsAsset, result.waited || {});
      } else {
        setSunoStatus("Suno is still processing the takes. Check again shortly.");
      }
    } catch (err) {
      setSunoError(err.message || "NYX could not check Suno generation status.");
      setSunoStatus("");
    } finally { setSunoBusy(false); }
  };

  const useNativeRecording = async () => {
    setManualMode(true); setBusy(true); setError(""); setStatus("Building the native backing arrangement…");
    try {
      await buildBacking(songParameters);
      setStatus("Backing track saved and verified. Record or import your sung vocal to finish the song.");
    } catch (err) {
      setError(err.message || "Backing arrangement failed.");
      onOperationFailed?.({ studioId: "music", operation: "produce_song", executionId: execution?.id, error: err.message || "Backing arrangement failed." });
    } finally { setBusy(false); }
  };

  const buildBacking = async (parameters = {}) => {
    if (!projectId) throw new Error("Open or create a NYX project first.");
    const nextGenre = String(parameters.genre || genre).toLowerCase();
    const nextMood = String(parameters.mood || mood).toLowerCase();
    const songTitle = String(parameters.title || title || "Untitled song");
    const songLyrics = String(parameters.lyrics || parameters.script || lyrics || "").trim();
    if (!songLyrics) throw new Error("NYX did not provide complete lyrics for this song.");
    setTitle(songTitle); setLyrics(songLyrics);
    await saveLyricsDocument(songLyrics, songTitle, nextGenre, nextMood);
    const target = clamp(parameters.durationMinutes ?? minutes, 0.25, 3);
    const timing = createMusicTimingPlan({ genre: nextGenre, mood: nextMood, targetMinutes: target, durationSeconds: Number(parameters.durationSeconds) || undefined });
    const result = generateArrangement({
      genre: nextGenre, mood: nextMood, bpm: Number(parameters.bpm) || timing.bpm,
      bars: Number(parameters.bars) || timing.bars, key: parameters.key || "C",
      scale: parameters.scale || "minor", progression: parameters.progression || "emotional",
      mastering: parameters.mastering || "clean", humanize: 0.08, variation: true
    });
    const file = new File([result.blob], "nyx-song-backing-" + nextGenre + "-" + result.bpm + "bpm.wav", { type: "audio/wav" });
    const saved = await saveProjectAsset({
      projectId, studioId: "music", file, assetType: "audio",
      metadata: { deliverableType: "instrumental-arrangement-mix-wav", title: songTitle, genre: nextGenre, mood: nextMood, bpm: result.bpm, bars: result.bars, durationSeconds: result.durationSeconds, sampleRate: result.sampleRate, channels: 2, createdBy: "NYX Song Producer", studioExecutionId: execution?.id || null, studioOperation: "produce_song" }
    });
    await confirmStudioAssetHandoff(onProjectSaved, saved, execution?.id);
    const verified = await verifyProjectAudioAsset(saved);
    const registered = await confirmStudioAssetHandoff(onProjectSaved, verified, execution?.id);
    setBacking(registered); setBackingUrl(registered.signedUrl || ""); setGenre(nextGenre); setMood(nextMood); setMinutes(target);
    return registered;
  };

  useEffect(() => {
    if (!execution?.id || execution.studioId !== "music" || handled.current === execution.id) return;
    const op = (execution.plan?.operations || []).find(item => item.studioId === "music" && ["produce_song", "write_song", "create_lyrics"].includes(item.operation));
    if (!op) return;
    handled.current = execution.id;
    const p = op.parameters || {};
    const lyricAsset = (execution.output?.deliverables || []).find(item => item.studioId === "music" && typeof item.content === "string" && /lyric|song/i.test(String(item.type || "") + " " + String(item.title || "")));
    setTitle(String(p.title || lyricAsset?.title || "Untitled song"));
    setLyrics(String(p.lyrics || p.script || lyricAsset?.content || ""));
    setSongParameters(p);
    setSongBriefReady(Boolean(String(p.lyrics || p.script || lyricAsset?.content || "").trim()));
    if (p.provider === "manual") {
      setManualMode(true); setBusy(true); setStatus("Creating and saving the native backing arrangement…");
      buildBacking(p).then(() => setStatus("Backing track saved and verified. Record or import a sung vocal take to finish the song."))
        .catch(err => { setError(err.message || "Backing arrangement failed."); onOperationFailed?.({ studioId: "music", operation: "produce_song", executionId: execution.id, error: err.message || "Backing arrangement failed." }); })
        .finally(() => setBusy(false));
    } else {
      setManualMode(false);
      setStatus(String(p.lyrics || p.script || lyricAsset?.content || "").trim()
        ? "Connect Suno to generate the complete AI-sung song, or choose the native recording workflow."
        : "Choose your song style and story below. NYX will write the lyrics after you confirm the brief.");
    }
  }, [execution, projectId, onProjectSaved, onOperationFailed]);

  const startRecording = async () => {
    setError(""); setStatus("");
    if (!projectId) { setError("Open or create a NYX project before recording."); return; }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") { setError("Microphone recording is unavailable in this browser; import a vocal file instead."); return; }
    try {
      const activeStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      stream.current = activeStream; chunks.current = [];
      const type = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/webm"].find(value => MediaRecorder.isTypeSupported?.(value));
      const activeRecorder = new MediaRecorder(activeStream, type ? { mimeType: type } : undefined);
      activeRecorder.ondataavailable = event => { if (event.data?.size) chunks.current.push(event.data); };
      activeRecorder.onstop = () => {
        const blob = new Blob(chunks.current, { type: activeRecorder.mimeType || "audio/webm" });
        setVocalBlob(blob); setVocalName("Recorded vocal take"); setSavedVocal(null); setRecording(false);
        activeStream.getTracks().forEach(track => track.stop()); stream.current = null;
        setStatus(blob.size ? "Vocal take recorded. Save and mix it when ready." : "The recording was empty; please try again.");
      };
      recorder.current = activeRecorder; activeRecorder.start(250); setRecording(true);
      setStatus("Recording. Sing your lyrics over the backing track, then stop the take.");
    } catch (err) { setError(err.message || "Microphone access was denied or unavailable."); }
  };

  const importVocal = event => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!String(file.type || "").startsWith("audio/")) { setError("Choose an audio file for the sung vocal take."); return; }
    setVocalBlob(file); setVocalName(file.name); setSavedVocal(null); setAnalysis(null); setError("");
    setStatus("Vocal take selected. NYX will decode it before saving.");
  };

  const saveVocal = async () => {
    if (savedVocal?.asset?.metadata?.playbackVerified === true && savedVocal.asset.signedUrl) return savedVocal;
    if (!vocalBlob || !projectId) throw new Error("Record or import a sung vocal take first.");
    const decoded = await decodeAudioBlob(vocalBlob, 22050), measured = analyseVocal(decoded);
    const extension = vocalBlob.type.includes("wav") ? ".wav" : vocalBlob.type.includes("ogg") ? ".ogg" : ".webm";
    const file = new File([vocalBlob], "nyx-song-vocal-take-" + Date.now() + extension, { type: vocalBlob.type || "audio/webm" });
    const saved = await saveProjectAsset({
      projectId, studioId: "music", file, assetType: "audio",
      metadata: { deliverableType: "song-vocal-recording", title, sourceName: vocalName, detectedBpm: measured.detectedBpm, averagePitchHz: measured.averagePitchHz, durationSeconds: decoded.duration, analysisSampleRate: decoded.sampleRate, studioExecutionId: execution?.id || null, studioOperation: "produce_song" }
    });
    await confirmStudioAssetHandoff(onProjectSaved, saved, execution?.id);
    const verified = await verifySavedAudioAsset(saved);
    const registered = await confirmStudioAssetHandoff(onProjectSaved, verified, execution?.id);
    if (registered.metadata?.playbackVerified !== true || !registered.signedUrl) throw new Error("NYX saved the vocal but could not verify playback.");
    setAnalysis(measured);
    setSavedVocal({ asset: registered });
    if (vocalUrl) URL.revokeObjectURL(vocalUrl);
    setVocalUrl(URL.createObjectURL(vocalBlob));
    return { asset: registered };
  };

  const finishSong = async () => {
    setError(""); setStatus(""); setBusy(true);
    try {
      if (!projectId) throw new Error("Open or create a NYX project first.");
      let backingAsset = backing;
      if (!backingAsset) {
        const assets = await listProjectAssets({ projectId, studioId: "music" });
        backingAsset = assets.find(asset => asset.metadata?.deliverableType === "instrumental-arrangement-mix-wav" && asset.metadata?.playbackVerified === true);
        if (backingAsset) { setBacking(backingAsset); setBackingUrl(backingAsset.signedUrl || ""); }
      }
      if (!backingAsset?.signedUrl) throw new Error("Create and verify the backing arrangement before mixing vocals.");
      if (backingAsset.signedUrl) setBackingUrl(backingAsset.signedUrl);
      const lyricsAsset = await saveLyricsDocument(lyrics, title, genre, mood);
      const vocal = await saveVocal();
      const [backingResponse, vocalResponse] = await Promise.all([fetch(backingAsset.signedUrl), fetch(vocal.asset.signedUrl)]);
      if (!backingResponse.ok || !vocalResponse.ok) throw new Error("NYX could not reopen both saved audio sources.");
      const targetSampleRate = Math.max(Number(backingAsset.metadata?.durationSeconds) || 0, Number(vocal.asset.metadata?.durationSeconds) || 0) > 90 ? 22050 : 44100;
      const [backingBuffer, vocalBuffer] = await Promise.all([decodeAudioBlob(await backingResponse.blob(), targetSampleRate), decodeAudioBlob(await vocalResponse.blob(), targetSampleRate)]);
      const rendered = await renderVocalInstrumentalMix(vocalBuffer, backingBuffer);
      const wav = encodeStereoWav(rendered);
      const file = new File([wav], "nyx-finished-song.wav", { type: "audio/wav" });
      const saved = await saveProjectAsset({
        projectId, studioId: "music", file, assetType: "audio",
        metadata: { deliverableType: "finished-song-mix-wav", title, genre, mood, channels: 2, sampleRate: rendered.sampleRate, sourceAssetIds: [backingAsset.id, vocal.asset.id], timing: "both sources aligned at project start; no timing offset", pitchCorrection: "Automatic note-by-note pitch correction is not enabled; the recorded vocal is preserved without artificial correction.", productionMethod: "OfflineAudioContext vocal-plus-instrumental stereo mix with dynamics compression", studioExecutionId: execution?.id || null, studioOperation: "produce_song" }
      });
      await confirmStudioAssetHandoff(onProjectSaved, saved, execution?.id);
      const verified = await verifyProjectAudioAsset(saved);
      const registered = await confirmStudioAssetHandoff(onProjectSaved, verified, execution?.id);
      if (registered.metadata?.playbackVerified !== true || !registered.signedUrl) throw new Error("The finished song was saved but could not be playback-verified.");
      if (mixUrl) URL.revokeObjectURL(mixUrl);
      setMixUrl(URL.createObjectURL(wav));
      setStatus("Finished vocal-plus-instrumental WAV saved and playback-verified in Project Files.");
      onOperationCompleted?.({ studioId: "music", operation: "produce_song", executionId: execution?.id, finishedSongVerified: true, assetIds: [lyricsAsset.id, backingAsset.id, vocal.asset.id, registered.id] });
    } catch (err) {
      setError(err.message || "NYX could not finish the song.");
      onOperationFailed?.({ studioId: "music", operation: "produce_song", executionId: execution?.id, error: err.message || "Song production failed." });
    } finally { setBusy(false); }
  };

  const downloadCredits = sunoUsage?.download_credits_remaining == null ? null : Number(sunoUsage.download_credits_remaining);
  const remainingCredits = sunoUsage?.credits_remaining == null ? null : Number(sunoUsage.credits_remaining);
  return <section className="nyx-song-producer" aria-label="Automatic song producer">
    <h2>Automatic Song Producer</h2>
    <p>First shape the song with NYX. Once you confirm the brief, NYX writes the lyrics and prepares the production.</p>
    {!songBriefReady && <section className="nyx-song-intake" aria-label="Song creative brief">
      <h3>What kind of song are we making?</h3>
      <label>Song style<select value={genre} onChange={event => setGenre(event.target.value)}>
        <option value="afrobeat">Afrobeats</option><option value="amapiano">Amapiano</option><option value="R&B">R&amp;B</option><option value="hip-hop">Hip-hop / Rap</option><option value="pop">Pop</option><option value="gospel">Gospel</option><option value="reggae">Reggae</option><option value="dancehall">Dancehall</option><option value="soul">Soul</option><option value="acoustic">Acoustic</option><option value="electronic">Electronic</option><option value="other">Experimental / other</option>
      </select></label>
      <label>What should the song be about?<textarea value={songSubject} onChange={event => setSongSubject(event.target.value)} placeholder="Love, heartbreak, ambition, a personal story…" rows={3} /></label>
      <label>Mood<select value={mood} onChange={event => setMood(event.target.value)}>
        <option value="emotional">Emotional</option><option value="romantic">Romantic</option><option value="uplifting">Uplifting</option><option value="energetic">Energetic</option><option value="dark">Dark / intense</option><option value="happy">Happy</option><option value="chill">Chill</option><option value="confident">Confident / empowering</option><option value="melancholic">Melancholic</option><option value="playful">Playful</option>
      </select></label>
      <label>Language<select value={songLanguage} onChange={event => setSongLanguage(event.target.value)}>
        <option>English</option><option>Swahili</option><option>Sheng</option><option>English + Swahili</option><option>English + Sheng</option><option>Other / specify in story</option>
      </select></label>
      <label>Vocal direction<select value={songVocal} onChange={event => setSongVocal(event.target.value)}>
        <option>Female lead</option><option>Male lead</option><option>Duet</option><option>Group vocals</option><option>Surprise me</option>
      </select></label>
      <button type="button" disabled={busy || !songSubject.trim()} onClick={createSongFromBrief}>{busy ? "Writing your song…" : "Create my song from this brief"}</button>
      <small>You can refine the lyrics before authorizing any sung generation. NYX will not spend Suno credits at this step.</small>
    </section>}
    {songBriefReady && <>
    <label>Song title<input value={title} onChange={event => setTitle(event.target.value)} /></label>
    <label>Lyrics<textarea value={lyrics} onChange={event => setLyrics(event.target.value)} placeholder="Verses, chorus and bridge…" /></label>

    <section className="nyx-suno-connection" aria-label="Suno AI singer">
      <h3>Suno AI singer</h3>
      <p>Each Suno generation creates two takes and uses credits from your Suno account. NYX asks Suno to use expressive phrasing, natural dynamics and non-robotic vocal delivery.</p>
      {sunoConnected ? <>
        <p role="status">Suno connected to NYX{remainingCredits != null && Number.isFinite(remainingCredits) ? " · " + remainingCredits + " generation credits remaining" : ""}.</p>
        <button type="button" disabled={sunoBusy || busy || sunoPendingIds.length > 0} onClick={generateWithSuno}>{sunoBusy ? "Generating with Suno…" : "Generate two sung takes with Suno"}</button>
        <button type="button" disabled={sunoBusy} onClick={disconnectSuno}>Disconnect Suno</button>
        {downloadCredits === 0 && <p>There are currently no Suno download credits available. NYX can save and verify the Suno song links in Project Files, but cannot copy the MP3/WAV into NYX until Suno allows a download.</p>}
      </> : <button type="button" disabled={sunoBusy} onClick={connectSuno}>{sunoBusy ? "Connecting…" : "Connect Suno to NYX"}</button>}
      {sunoPendingIds.length > 0 && <button type="button" disabled={!sunoConnected || sunoBusy} onClick={checkSunoStatus}>Check Suno generation status</button>}
      {sunoSongs.map((song, index) => {
        const url = song.url || song.song_url || song.songUrl || song.audio_url;
        return url ? <p key={song.id || song.clip_id || index}><a href={url} target="_blank" rel="noreferrer">Listen to Suno take {index + 1}</a></p> : null;
      })}
      {sunoError && <p role="alert">{sunoError}</p>}
      {sunoStatus && <p role="status">{sunoStatus}</p>}
    </section>

    {!manualMode && <button type="button" disabled={busy || sunoBusy || sunoPendingIds.length > 0} onClick={useNativeRecording}>Use native backing and vocal recording instead</button>}
    {manualMode && <section className="nyx-native-song-recording" aria-label="Native song recording workflow">
      <h3>NYX native recording workflow</h3>
      <p>This route creates a backing track, records or imports your actual singing, and saves a playback-verified stereo WAV. It does not synthesize an AI singer.</p>
      {backingUrl && <div><p>Backing arrangement</p><audio controls preload="metadata" src={backingUrl} /></div>}
      <label>Import a sung vocal<input type="file" accept="audio/*" onChange={importVocal} /></label>
      <button type="button" disabled={busy || recording} onClick={startRecording}>Record vocal</button>
      <button type="button" disabled={!recording} onClick={() => recorder.current?.stop()}>Stop recording</button>
      <button type="button" disabled={busy || recording || !vocalBlob} onClick={finishSong}>{busy ? "Producing…" : "Mix and save finished song"}</button>
      {vocalUrl && <audio controls src={vocalUrl} />}
      {mixUrl && <><audio controls src={mixUrl} /><a href={mixUrl} download="nyx-finished-song.wav">Download finished WAV</a></>}
      {analysis && <p>Vocal analysis · estimated {analysis.detectedBpm || "unknown"} BPM · average pitch estimate {analysis.averagePitchHz || "unknown"} Hz.</p>}
      {error && <p role="alert">{error}</p>}{status && <p role="status">{status}</p>}
    </section>}
    </>}
  </section>;
}
