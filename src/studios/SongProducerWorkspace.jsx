import React, { useEffect, useRef, useState } from "react";
import { saveProjectAsset, verifyProjectAudioAsset } from "./ProjectAssets";
import { confirmStudioAssetHandoff } from "./StudioAssetHandoff.js";

function encodeWav(buffer) {
  const channels = 2;
  const frames = buffer.length;
  const bytes = new ArrayBuffer(44 + frames * channels * 2);
  const view = new DataView(bytes);
  const put = (offset, value) => { for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i)); };
  put(0, "RIFF"); view.setUint32(4, 36 + frames * channels * 2, true); put(8, "WAVE");
  put(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, channels, true); view.setUint32(24, buffer.sampleRate, true);
  view.setUint32(28, buffer.sampleRate * channels * 2, true); view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true); put(36, "data"); view.setUint32(40, frames * channels * 2, true);
  let offset = 44;
  for (let i = 0; i < frames; i++) for (let channel = 0; channel < channels; channel++) {
    const source = buffer.getChannelData(Math.min(channel, buffer.numberOfChannels - 1));
    const value = Math.max(-1, Math.min(1, source[i] || 0));
    view.setInt16(offset, Math.round(value * 32767), true); offset += 2;
  }
  return new Blob([bytes], { type: "audio/wav" });
}

function analyseVoice(buffer) {
  const sampleRate = buffer.sampleRate;
  const mono = new Float32Array(buffer.length);
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const source = buffer.getChannelData(channel);
    for (let i = 0; i < source.length; i++) mono[i] += source[i] / buffer.numberOfChannels;
  }
  const frameSize = Math.max(1024, Math.floor(sampleRate * 0.04));
  const hop = Math.max(256, Math.floor(frameSize / 2), Math.floor(mono.length / 180));
  const midiCounts = new Map();
  let pitchSum = 0, pitchCount = 0;
  for (let start = 0; start + frameSize < mono.length; start += hop) {
    let energy = 0;
    for (let i = 0; i < frameSize; i++) energy += mono[start + i] * mono[start + i];
    if (energy / frameSize < 0.000025) continue;
    const minLag = Math.floor(sampleRate / 420), maxLag = Math.min(Math.floor(sampleRate / 75), frameSize - 1);
    let bestLag = -1, bestCorrelation = 0;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let cross = 0, a = 0, b = 0;
      for (let i = 0; i < frameSize - lag; i += 2) {
        const x = mono[start + i], y = mono[start + i + lag];
        cross += x * y; a += x * x; b += y * y;
      }
      const correlation = cross / Math.sqrt(Math.max(1e-12, a * b));
      if (correlation > bestCorrelation) { bestCorrelation = correlation; bestLag = lag; }
    }
    if (bestLag > 0 && bestCorrelation > 0.72) {
      const hz = sampleRate / bestLag;
      const midi = Math.round(69 + 12 * Math.log2(hz / 440));
      midiCounts.set(midi, (midiCounts.get(midi) || 0) + 1);
      pitchSum += hz; pitchCount++;
    }
  }
  const energyHop = Math.max(1, Math.floor(sampleRate * 0.01));
  const envelope = [];
  for (let start = 0; start + energyHop < mono.length; start += energyHop) {
    let sum = 0;
    for (let i = 0; i < energyHop; i++) sum += mono[start + i] * mono[start + i];
    envelope.push(Math.sqrt(sum / energyHop));
  }
  const onset = envelope.map((value, i) => Math.max(0, value - (envelope[i - 1] || 0)));
  let bestBpm = null, bestScore = 0;
  for (let bpm = 60; bpm <= 180; bpm++) {
    const lag = Math.round(6000 / bpm);
    let score = 0;
    for (let i = lag; i < onset.length; i++) score += onset[i] * onset[i - lag];
    if (score > bestScore) { bestScore = score; bestBpm = bpm; }
  }
  const topNote = [...midiCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const noteNames = ["C","C♯","D","D♯","E","F","F♯","G","G♯","A","A♯","B"];
  return {
    durationSeconds: buffer.duration,
    detectedBpm: bestScore > 0 ? bestBpm : null,
    averagePitchHz: pitchCount ? Math.round(pitchSum / pitchCount) : null,
    mostFrequentNote: Number.isFinite(topNote) ? noteNames[((topNote % 12) + 12) % 12] : null,
    pitchFrames: pitchCount
  };
}

export default function SongProducerWorkspace({ projectId, onProjectSaved, executionId }) {
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);\n  const sourceRef = useRef("microphone");
  const audioContextRef = useRef(null);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [audioFile, setAudioFile] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  useEffect(() => () => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
    streamRef.current?.getTracks().forEach(track => track.stop());
    audioContextRef.current?.close().catch(() => {});
  }, []);

  const inspect = async blob => {
    setError(""); setStatus("Analysing vocal recording…");
    const context = new (window.AudioContext || window.webkitAudioContext)();
    audioContextRef.current = context;
    try {
      const decoded = await context.decodeAudioData(await blob.arrayBuffer());
      if (decoded.duration > 600) throw new Error("Vocal recordings are limited to ten minutes per take.");
      const result = analyseVoice(decoded);
      const wav = encodeWav(decoded);
      setAnalysis(result);
      setAudioFile(new File([wav], "nyx-vocal-take.wav", { type: "audio/wav" }));
      setStatus("Vocal take analysed. NYX detected timing and pitch information; save the take to this project.");
    } finally {
      await context.close().catch(() => {});
      audioContextRef.current = null;
    }
  };

  const startRecording = async () => {
    setError(""); setStatus("");
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        throw new Error("This browser does not support microphone recording. Upload an audio file instead.");
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      streamRef.current = stream; chunksRef.current = []; sourceRef.current = "microphone";
      const preferred = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/webm"].find(type => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, preferred ? { mimeType: preferred } : undefined);
      recorderRef.current = recorder;
      recorder.ondataavailable = event => { if (event.data?.size) chunksRef.current.push(event.data); };
      recorder.onerror = () => setError("The microphone recording failed. Try again or upload a recording.");
      recorder.onstop = async () => {
        stream.getTracks().forEach(track => track.stop()); streamRef.current = null;
        try {
          const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
          if (!blob.size) throw new Error("The microphone did not produce an audio recording.");
          await inspect(blob);
        } catch (err) { setError(err.message || "NYX could not analyse this recording."); setStatus(""); }
      };
      recorder.start(250); setRecording(true); setStatus("Recording your vocal…");
    } catch (err) { setError(err.message || "NYX could not access the microphone."); }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
    setRecording(false);
  };

  const chooseFile = async event => {\n    sourceRef.current = "uploaded_audio";
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("audio/")) { setError("Choose an audio recording."); return; }
    if (file.size > 50 * 1024 * 1024) { setError("This recording exceeds NYX's 50 MB project upload limit."); return; }
    try { await inspect(file); } catch (err) { setError(err.message || "NYX could not analyse this audio file."); setStatus(""); }
  };

  const saveTake = async () => {
    if (!audioFile || !projectId) { setError("A recording and an active NYX project are required."); return; }
    setBusy(true); setError(""); setStatus("Saving and verifying your vocal take…");
    try {
      const asset = await saveProjectAsset({
        projectId, studioId: "music", file: audioFile, assetType: "audio",
        metadata: { deliverableType: "song-vocal-recording", createdFromSongProducer: true, analysis, source: sourceRef.current, productionRunId: executionId || null }
      });
      const verified = await verifyProjectAudioAsset(asset);
      await confirmStudioAssetHandoff(onProjectSaved, verified, executionId || undefined);
      setStatus("Your vocal take is saved in this project's NYX Project Files and passed WAV playback verification.");
    } catch (err) { setError(err.message || "NYX could not save and verify your vocal take."); setStatus(""); }
    finally { setBusy(false); }
  };

  return <section className="nyx-song-producer" aria-label="Automatic song producer">
    <style>{`
      .nyx-song-producer{margin:12px;padding:14px;border:1px solid #60447a;border-radius:14px;background:#120d1a;color:#eee6f7}
      .nyx-song-producer h2{font-size:16px;margin:0 0 6px}.nyx-song-producer p{font-size:12px;line-height:1.5;color:#b9a9c9;margin:0 0 12px}
      .nyx-song-producer button,.nyx-song-producer label.upload{border:1px solid #60447a;border-radius:8px;padding:10px 12px;margin:5px 7px 5px 0;background:#241832;color:#f2e8ff;font-size:12px;display:inline-block}
      .nyx-song-producer button.primary{background:#7137a5}.nyx-song-producer button:disabled{opacity:.5}
      .nyx-song-producer input[type=file]{display:none}.nyx-song-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:10px 0}
      .nyx-song-metrics div{padding:9px;border:1px solid #49365f;border-radius:8px;background:#0b0712}.nyx-song-metrics strong{display:block;font-size:15px}.nyx-song-metrics span{font-size:10px;color:#b9a9c9}
      .nyx-song-status{font-size:11px;color:#b9edc9;margin-top:8px}.nyx-song-error{font-size:11px;color:#ffb4c5;margin-top:8px}
      @media(max-width:390px){.nyx-song-metrics{grid-template-columns:1fr 1fr}}
    `}</style>
    <h2>Automatic Song Producer · Vocal Studio</h2>
    <p>Record your own voice or upload a vocal take. NYX converts it to a project WAV, analyses the tempo and vocal pitch, and saves a verified recording. Your voice is never replaced or fabricated.</p>
    <button className="primary" type="button" disabled={recording || busy || !projectId} onClick={startRecording}>Record vocals</button>
    <button type="button" disabled={!recording} onClick={stopRecording}>Stop recording</button>
    <label className="upload" htmlFor="nyx-song-vocal-upload">Upload vocals</label>
    <input id="nyx-song-vocal-upload" type="file" accept="audio/*" onChange={chooseFile}/>
    {analysis && <div className="nyx-song-metrics">
      <div><strong>{analysis.detectedBpm ? analysis.detectedBpm + " BPM" : "—"}</strong><span>Estimated vocal tempo</span></div>
      <div><strong>{analysis.mostFrequentNote || "—"}</strong><span>Most frequent pitch note</span></div>
      <div><strong>{analysis.durationSeconds.toFixed(1)}s</strong><span>Take duration</span></div>
    </div>}
    {audioFile && <button className="primary" type="button" disabled={busy || !projectId} onClick={saveTake}>{busy ? "Saving…" : "Save verified vocal take"}</button>}
    {status && <div className="nyx-song-status" role="status">{status}</div>}
    {error && <div className="nyx-song-error" role="alert">{error}</div>}
    <p>Pitch and tempo analysis are active. Automatic pitch correction, vocal harmonies and final vocal mastering are not yet connected, so NYX will not claim those stages are complete.</p>
  </section>;
}
