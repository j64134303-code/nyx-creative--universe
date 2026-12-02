import React, { useEffect, useMemo, useRef, useState } from "react";

const clamp = (value, min, max) => Math.max(min, Math.min(max, Number(value) || min));

export default function FilmTimelineEditor({ assets = [], musicSettings = {}, projectId = "", onSaveExport, autoCommand = null, onAutoResult, hidden = false }) {
  const [clips, setClips] = useState([]);
  const [musicId, setMusicId] = useState("");
  const [audioTracks, setAudioTracks] = useState([]);
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [captions, setCaptions] = useState([]);
  const [aspectRatio, setAspectRatio] = useState("9:16");
  const [resolution, setResolution] = useState("720");
  const [colour, setColour] = useState("natural");
  const [transition, setTransition] = useState("fade");
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState("");
  const [renderedUrl, setRenderedUrl] = useState("");
  const [renderedExtension, setRenderedExtension] = useState("webm");
  const [beatBpm, setBeatBpm] = useState(null);
  const [beatMessage, setBeatMessage] = useState("");
  const [analysingBeat, setAnalysingBeat] = useState(false);
  const [error, setError] = useState("");
  const [loadedStorageKey, setLoadedStorageKey] = useState("");
  const [autoExportId, setAutoExportId] = useState("");
  const lastAutoCommandRef = useRef("");
  const storageKey = "nyx-film-timeline-v2-" + (projectId || "unassigned");
  const canvasRef = useRef(null);
  const previewVideoRef = useRef(null);
  const imageAssets = useMemo(() => assets.filter(a => a.asset_type === "image" && a.signedUrl), [assets]);
  const videoAssets = useMemo(() => assets.filter(a => a.asset_type === "video" && a.signedUrl), [assets]);
  const audioAssets = useMemo(() => assets.filter(a => a.asset_type === "audio" && a.signedUrl), [assets]);
  const playableAssets = useMemo(() => [...imageAssets, ...videoAssets], [imageAssets, videoAssets]);
  const duration = clips.reduce((sum, clip) => sum + Math.max(0.5, clip.end - clip.start), 0);

  useEffect(() => {
    setLoadedStorageKey("");
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "{}");
      setClips(Array.isArray(saved.clips) ? saved.clips : []);
      setMusicId(typeof saved.musicId === "string" ? saved.musicId : "");
      setAudioTracks(Array.isArray(saved.audioTracks) ? saved.audioTracks : []);
      setTitle(typeof saved.title === "string" ? saved.title : "");
      setSubtitle(typeof saved.subtitle === "string" ? saved.subtitle : "");
      setCaptions(Array.isArray(saved.captions) ? saved.captions.filter(item => Number.isFinite(item.start) && Number.isFinite(item.end) && typeof item.text === "string").slice(0, 100) : []);
      setAspectRatio(["9:16", "16:9", "1:1"].includes(saved.aspectRatio) ? saved.aspectRatio : "9:16");
      setResolution(["720", "1080"].includes(saved.resolution) ? saved.resolution : "720");
      setColour(["natural", "warm", "cool", "mono", "vivid"].includes(saved.colour) ? saved.colour : "natural");
    } catch {
      setClips([]);
    }
    setLoadedStorageKey(storageKey);
  }, [storageKey]);

  useEffect(() => {
    if (loadedStorageKey !== storageKey) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify({ clips, musicId, audioTracks, title, subtitle, captions, aspectRatio, resolution, colour }));
    } catch {}
  }, [loadedStorageKey, storageKey, clips, musicId, audioTracks, title, subtitle, captions, aspectRatio, resolution, colour]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return undefined;
    const width = Number(resolution);
    const height = aspectRatio === "16:9" ? Math.round(width * 9 / 16) : aspectRatio === "1:1" ? width : Math.round(width * 16 / 9);
    canvas.width = width;
    canvas.height = height;
    ctx.fillStyle = "#050408";
    ctx.fillRect(0, 0, width, height);
    const clip = clips[0];
    const asset = clip && assets.find(item => item.id === clip.id);
    if (!asset?.signedUrl) return undefined;
    let media;
    let cancelled = false;
    const draw = source => {
      if (cancelled) return;
      const sw = source.videoWidth || source.naturalWidth || width;
      const sh = source.videoHeight || source.naturalHeight || height;
      const scale = Math.max(width / sw, height / sh);
      const dw = sw * scale;
      const dh = sh * scale;
      const filters = { natural: "none", warm: "sepia(0.22) saturate(1.12)", cool: "saturate(0.92) hue-rotate(12deg)", mono: "grayscale(1)", vivid: "saturate(1.35) contrast(1.08)" };
      ctx.filter = filters[colour] || "none";
      ctx.drawImage(source, (width - dw) / 2, (height - dh) / 2, dw, dh);
      ctx.filter = "none";
      if (title.trim() || subtitle.trim()) {
        const band = Math.round(height * 0.16);
        ctx.fillStyle = "rgba(0,0,0,.46)";
        ctx.fillRect(0, height - band, width, band);
        ctx.fillStyle = "#fff";
        ctx.textAlign = "center";
        if (title.trim()) { ctx.font = `bold ${Math.round(width * 0.055)}px Arial`; ctx.fillText(title.trim().slice(0, 64), width / 2, height - band * (subtitle.trim() ? 0.60 : 0.48), width - 60); }
        if (subtitle.trim()) { ctx.font = `${Math.round(width * 0.032)}px Arial`; ctx.fillText(subtitle.trim().slice(0, 120), width / 2, height - band * 0.24, width - 60); }
      }
    };
    if (asset.asset_type === "image") {
      media = new Image();
      media.crossOrigin = "anonymous";
      media.onload = () => draw(media);
      media.src = asset.signedUrl;
    } else {
      media = document.createElement("video");
      media.crossOrigin = "anonymous";
      media.muted = true;
      media.playsInline = true;
      media.preload = "auto";
      media.onloadedmetadata = () => {
        if (Number(clip.start) > 0) media.currentTime = Number(clip.start);
        else if (media.readyState >= 2) draw(media);
      };
      media.onloadeddata = () => { if (Number(clip.start) <= 0) draw(media); };
      media.onseeked = () => draw(media);
      media.src = asset.signedUrl;
    }
    return () => {
      cancelled = true;
      if (media instanceof HTMLVideoElement) { media.pause(); media.removeAttribute("src"); media.load(); }
      else if (media) media.onload = null;
    };
  }, [clips, assets, aspectRatio, resolution, colour, title, subtitle]);

  function addClip(asset) {
    setClips(current => current.some(c => c.id === asset.id) ? current : [
      ...current,
      { id: asset.id, segmentId: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), start: 0, end: asset.asset_type === "image" ? 4 : 5, transition: "fade" }
    ]);
    setMessage("");
  }
  function updateClip(segmentId, key, value) {
    setClips(current => current.map(c => {
      if ((c.segmentId || c.id) !== segmentId) return c;
      const asset = assets.find(a => a.id === c.id);
      const next = { ...c, [key]: value };
      if (key === "start") next.end = Math.max(Number(next.end), Number(value) + 0.5);
      if (key === "end") next.end = Math.max(Number(value), Number(c.start) + 0.5);
      if (asset?.asset_type === "image" && key === "end") next.end = clamp(value, Number(c.start) + 0.5, 120);
      return next;
    }));
  }

  function splitClip(segmentId) {
    setClips(current => {
      const index = current.findIndex(c => (c.segmentId || c.id) === segmentId);
      if (index < 0) return current;
      const clip = current[index];
      const midpoint = (Number(clip.start) + Number(clip.end)) / 2;
      if (midpoint - Number(clip.start) < 0.25 || Number(clip.end) - midpoint < 0.25) return current;
      const makeId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      const first = { ...clip, segmentId: makeId(), end: midpoint };
      const second = { ...clip, segmentId: makeId(), start: midpoint, transition: "cut" };
      return [...current.slice(0, index), first, second, ...current.slice(index + 1)];
    });
  }
  function addAudioTrack(type = "music") {
    const firstAudio = audioAssets[0];
    if (!firstAudio) { setError("Upload an audio file to this project first."); return; }
    setAudioTracks(current => [...current, { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), assetId: firstAudio.id, type, startAt: 0, inPoint: 0, outPoint: null, volume: type === "music" ? 35 : 85, fadeIn: 0, fadeOut: 0 }]);
    if (type === "music") setMusicId(firstAudio.id);
    setError("");
  }
  function updateAudioTrack(id, key, value) {
    setAudioTracks(current => current.map(track => track.id === id ? { ...track, [key]: value } : track));
    const target = audioTracks.find(track => track.id === id);
    if (target && (target.type === "music" || (key === "type" && value === "music")) && (key === "assetId" || key === "type")) setMusicId(key === "assetId" ? value : target.assetId);
  }
  function moveClip(index, direction) {
    setClips(current => {
      const next = [...current];
      const target = index + direction;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const waitFor = (element, eventName) => new Promise((resolve, reject) => {
    if ((eventName === "canplay" && element.readyState >= 3) || (eventName === "loadedmetadata" && element.readyState >= 1) || (eventName === "load" && element.complete)) { resolve(); return; }
    const timer = setTimeout(() => reject(new Error("A media file took too long to load. Try a smaller file or check your connection.")), 20000);
    element.addEventListener(eventName, () => { clearTimeout(timer); resolve(); }, { once: true });
    element.addEventListener("error", () => { clearTimeout(timer); reject(new Error("NYX could not read one of the selected media files. Try re-uploading it.")); }, { once: true });
  });


  async function analyseAndSyncBeats() {
    const music = assets.find(asset => asset.id === musicId);
    if (!music?.signedUrl) { setError("Choose an uploaded audio track first."); return; }
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) { setError("Audio analysis is not supported in this browser."); return; }
    setAnalysingBeat(true); setError(""); setBeatMessage("Analysing the selected audio…");
    let context;
    try {
      const response = await fetch(music.signedUrl);
      if (!response.ok) throw new Error("NYX could not load the selected audio file.");
      const buffer = await response.arrayBuffer();
      context = new AudioContextClass();
      const audio = await context.decodeAudioData(buffer);
      const channel = audio.getChannelData(0);
      const sampleRate = audio.sampleRate;
      const hop = Math.max(1, Math.floor(sampleRate * 0.1));
      const energy = [];
      for (let i = 0; i < channel.length; i += hop) {
        let sum = 0;
        const end = Math.min(channel.length, i + hop);
        for (let j = i; j < end; j += 4) sum += channel[j] * channel[j];
        energy.push(Math.sqrt(sum / Math.max(1, Math.ceil((end - i) / 4))));
      }
      const mean = energy.reduce((a,b) => a+b, 0) / Math.max(1, energy.length);
      const envelope = energy.map(v => Math.max(0, v - mean));
      let bestLag = 0, bestScore = -Infinity;
      for (let bpm = 70; bpm <= 180; bpm++) {
        const lag = Math.round(600 / bpm);
        let score = 0;
        for (let i = lag; i < envelope.length; i++) score += envelope[i] * envelope[i-lag];
        if (score > bestScore) { bestScore = score; bestLag = lag; }
      }
      const bpm = Math.round(600 / bestLag);
      if (!Number.isFinite(bpm) || !bestLag || bestScore <= 0) throw new Error("NYX could not detect a reliable beat. You can still edit the clip timings manually.");
      setBeatBpm(bpm);
      const secondsPerBeat = 60 / bpm;
      const beatAlignedClips = clips.map((clip, index) => {
        const asset = assets.find(a => a.id === clip.id);
        const beatsPerClip = index === clips.length - 1 ? 4 : 2;
        const target = secondsPerBeat * beatsPerClip;
        const maxDuration = asset?.asset_type === "image" ? 120 : Math.max(target, Number(clip.end) - Number(clip.start));
        return { ...clip, end: Number(clip.start) + Math.min(target, maxDuration), transition: "fade" };
      });
      setClips(beatAlignedClips);
      setBeatMessage("Estimated " + bpm + " BPM. Clip lengths are aligned to 2-beat cuts (final clip 4 beats). Preview and adjust before export.");
    } catch (err) {
      setError(err.message || "NYX could not analyse this audio.");
      setBeatMessage("");
    } finally {
      if (context) await context.close().catch(() => {});
      setAnalysingBeat(false);
    }
  }

  async function exportVideo() {
    if (!clips.length) { setError("Add at least one photo or video to the timeline."); return; }
    if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) {
      setError("This browser does not support in-browser video export. Try the latest Chrome on Android or desktop Chrome.");
      return;
    }
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!ctx) { setError("The video preview canvas is unavailable."); return; }
    const mimeType = ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find(type => MediaRecorder.isTypeSupported(type));
    if (!mimeType) { setError("This browser cannot export a supported WebM video format."); return; }

    setExporting(true); setProgress(0); setError(""); setMessage("Preparing your timeline…");
    let audioContext;
    let audioSources = [];
    let stream;
    let recorder;
    let raf = 0;
    try {
      const width = Number(resolution);
      const height = aspectRatio === "16:9" ? Math.round(width * 9 / 16) : aspectRatio === "1:1" ? width : Math.round(width * 16 / 9);
      canvas.width = width;
      canvas.height = height;
      stream = canvas.captureStream(30);
      const prepared = [];
      for (const clip of clips) {
        const asset = assets.find(a => a.id === clip.id);
        if (!asset?.signedUrl) continue;
        if (asset.asset_type === "image") {
          const img = new Image();
          img.crossOrigin = "anonymous";
          img.src = asset.signedUrl;
          await (img.decode ? img.decode() : waitFor(img, "load"));
          prepared.push({ clip, asset, element: img });
        } else {
          const video = document.createElement("video");
          video.crossOrigin = "anonymous";
          video.src = asset.signedUrl;
          video.preload = "auto";
          video.muted = true;
          video.playsInline = true;
          await waitFor(video, "loadedmetadata");
          const max = Number.isFinite(video.duration) ? video.duration : 120;
          const start = clamp(clip.start, 0, Math.max(0, max - 0.5));
          const end = clamp(clip.end, start + 0.5, max);
          prepared.push({ clip: { ...clip, start, end }, asset, element: video });
        }
      }
      if (!prepared.length) throw new Error("No usable photos or videos were found in the timeline.");
      const total = prepared.reduce((sum, item) => {
        const sourceDuration = Math.max(0.5, item.clip.end - item.clip.start);
        const rate = item.asset.asset_type === "video" ? clamp(item.clip.playbackRate || 1, 0.25, 4) : 1;
        return sum + sourceDuration / rate;
      }, 0);
      const effectiveAudioTracks = audioTracks.length ? audioTracks : (musicId ? [{ id: "legacy-music", assetId: musicId, type: "music", startAt: 0, inPoint: 0, outPoint: null, volume: 35, fadeIn: Number(musicSettings.fadeIn) || 0, fadeOut: Number(musicSettings.fadeOut) || 0 }] : []);
      if (effectiveAudioTracks.length) {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) throw new Error("This browser does not support audio mixing for video export.");
        audioContext = new AudioContextClass();
        await audioContext.resume();
        const destination = audioContext.createMediaStreamDestination();
        for (const track of effectiveAudioTracks) {
          const asset = assets.find(item => item.id === track.assetId);
          if (!asset?.signedUrl) continue;
          const response = await fetch(asset.signedUrl);
          if (!response.ok) throw new Error("NYX could not load audio: " + (asset.file_name || "selected track"));
          const audioBuffer = await audioContext.decodeAudioData(await response.arrayBuffer());
          const source = audioContext.createBufferSource();
          const gain = audioContext.createGain();
          const offset = clamp(track.inPoint || 0, 0, Math.max(0, audioBuffer.duration - 0.05));
          const available = Math.max(0.05, audioBuffer.duration - offset);
          const startAt = clamp(track.startAt || 0, 0, Math.max(0, total - 0.05));
          const requestedDuration = track.outPoint == null ? available : Math.max(0.05, Number(track.outPoint) - offset);
          const clipDuration = Math.min(available, requestedDuration, Math.max(0.05, total - startAt));
          const level = clamp(track.volume ?? 80, 0, 100) / 100;
          const fadeIn = Math.min(clipDuration, Math.max(0, Number(track.fadeIn) || 0));
          const fadeOut = Math.min(clipDuration, Math.max(0, Number(track.fadeOut) || 0));
          const startTime = audioContext.currentTime + startAt;
          gain.gain.setValueAtTime(fadeIn ? 0 : level, startTime);
          if (fadeIn) gain.gain.linearRampToValueAtTime(level, startTime + fadeIn);
          if (fadeOut) {
            gain.gain.setValueAtTime(level, Math.max(startTime + fadeIn, startTime + clipDuration - fadeOut));
            gain.gain.linearRampToValueAtTime(0, startTime + clipDuration);
          }
          source.buffer = audioBuffer;
          source.connect(gain);
          gain.connect(destination);
          source.start(startTime, offset, clipDuration);
          audioSources.push(source);
        }
        destination.stream.getAudioTracks().forEach(track => stream.addTrack(track));
      }
      recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 4500000 });
      const chunks = [];
      recorder.ondataavailable = event => { if (event.data?.size) chunks.push(event.data); };
      const finished = new Promise((resolve, reject) => {
        recorder.onstop = () => resolve();
        recorder.onerror = () => reject(new Error("The browser stopped the video export unexpectedly."));
      });
      recorder.start(500);


      const drawFrame = (item, elapsed, nextItem, fade, timelineTime = 0) => {
        const element = item.element;
        ctx.fillStyle = "#050408";
        ctx.fillRect(0, 0, width, height);
        const sourceWidth = element.videoWidth || element.naturalWidth || width;
        const sourceHeight = element.videoHeight || element.naturalHeight || height;
        const scale = Math.max(width / sourceWidth, height / sourceHeight);
        const dw = sourceWidth * scale;
        const dh = sourceHeight * scale;
        const filters = { natural: "none", warm: "sepia(0.22) saturate(1.12)", cool: "saturate(0.92) hue-rotate(12deg)", mono: "grayscale(1)", vivid: "saturate(1.35) contrast(1.08)" };
        ctx.filter = filters[colour] || "none";
        ctx.globalAlpha = 1;
        ctx.drawImage(element, (width - dw) / 2, (height - dh) / 2, dw, dh);
        ctx.filter = "none";
        if (nextItem && fade > 0) {
          const next = nextItem.element;
          const nw = next.videoWidth || next.naturalWidth || width;
          const nh = next.videoHeight || next.naturalHeight || height;
          const ns = Math.max(width / nw, height / nh);
          const nextWidth = nw * ns;
          const nextHeight = nh * ns;
          const nextX = (width - nextWidth) / 2;
          const nextY = (height - nextHeight) / 2;
          const transitionType = item.clip.transition || "fade";
          ctx.save();
          if (transitionType === "wipe") {
            ctx.beginPath();
            ctx.rect(0, 0, width * fade, height);
            ctx.clip();
            ctx.drawImage(next, nextX, nextY, nextWidth, nextHeight);
          } else if (transitionType === "zoom") {
            const zoom = 1 + (1 - fade) * 0.12;
            ctx.globalAlpha = fade;
            ctx.drawImage(next, width / 2 - nextWidth * zoom / 2, height / 2 - nextHeight * zoom / 2, nextWidth * zoom, nextHeight * zoom);
          } else {
            ctx.globalAlpha = fade;
            ctx.drawImage(next, nextX, nextY, nextWidth, nextHeight);
          }
          ctx.restore();
        }
        if (title.trim() || subtitle.trim()) {
          const bandHeight = Math.round(height * 0.16);
          ctx.fillStyle = "rgba(0,0,0,.46)";
          ctx.fillRect(0, height - bandHeight, width, bandHeight);
          ctx.fillStyle = "#ffffff";
          ctx.textAlign = "center";
          if (title.trim()) {
            ctx.font = `bold ${Math.round(width * 0.055)}px Arial`;
            ctx.fillText(title.trim().slice(0, 64), width / 2, height - bandHeight * (subtitle.trim() ? 0.60 : 0.48), width - 60);
          }
          if (subtitle.trim()) {
            ctx.font = `${Math.round(width * 0.032)}px Arial`;
            ctx.fillText(subtitle.trim().slice(0, 120), width / 2, height - bandHeight * 0.24, width - 60);
          }
        }
        const activeCaption = captions.find(caption => timelineTime >= caption.start && timelineTime < caption.end);
        if (activeCaption?.text) {
          const captionText = String(activeCaption.text).slice(0, 180);
          const captionY = Math.round(height * 0.82);
          ctx.save();
          ctx.font = `bold ${Math.round(width * 0.038)}px Arial`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          const maxWidth = width * 0.88;
          const words = captionText.split(/\\s+/);
          const lines = [];
          let line = "";
          for (const word of words) {
            const candidate = line ? line + " " + word : word;
            if (ctx.measureText(candidate).width > maxWidth && line) { lines.push(line); line = word; }
            else line = candidate;
          }
          if (line) lines.push(line);
          const visibleLines = lines.slice(0, 3);
          const lineHeight = Math.round(width * 0.05);
          const boxHeight = visibleLines.length * lineHeight + 22;
          ctx.fillStyle = "rgba(0,0,0,.72)";
          ctx.fillRect(width * 0.04, captionY - boxHeight / 2, width * 0.92, boxHeight);
          ctx.fillStyle = "#fff";
          visibleLines.forEach((captionLine, index) => ctx.fillText(captionLine, width / 2, captionY - ((visibleLines.length - 1) * lineHeight) / 2 + index * lineHeight, maxWidth));
          ctx.restore();
        }
      };

      let elapsedTotal = 0;
      const transitionSeconds = beatBpm ? Math.min(1, 60 / beatBpm) : 0.6;
      for (let index = 0; index < prepared.length; index++) {
        const item = prepared[index];
        const nextItem = prepared[index + 1];
        const playbackRate = item.asset.asset_type === "video" ? clamp(item.clip.playbackRate || 1, 0.25, 4) : 1;
        const length = Math.max(0.5, (item.clip.end - item.clip.start) / playbackRate);
        if (item.asset.asset_type === "video") {
          item.element.playbackRate = playbackRate;
          item.element.currentTime = item.clip.start;
          await new Promise(resolve => {
            if (item.element.readyState >= 2) resolve();
            else item.element.addEventListener("seeked", resolve, { once: true });
          });
          await item.element.play();
        }
        const started = performance.now();
        await new Promise(resolve => {
          const tick = now => {
            const local = Math.min(length, (now - started) / 1000);

            if (item.asset.asset_type === "video" && item.element.currentTime < item.clip.start + local) {
              // Video playback advances independently; this guard only keeps the timeline clock monotonic.
            }
            if (nextItem && nextItem.asset.asset_type === "video" && local > length - transitionSeconds && nextItem.element.paused) {
              nextItem.element.currentTime = nextItem.clip.start;
              nextItem.element.playbackRate = clamp(nextItem.clip.playbackRate || 1, 0.25, 4);
              nextItem.element.play().catch(() => {});
            }
            const fade = nextItem && item.clip.transition !== "cut" ? clamp((local - (length - transitionSeconds)) / transitionSeconds, 0, 1) : 0;
            drawFrame(item, local, nextItem, fade, elapsedTotal + local);
            const pct = Math.min(99, Math.round(((elapsedTotal + local) / total) * 100));
            setProgress(pct);
            if (local < length) raf = requestAnimationFrame(tick);
            else resolve();
          };
          raf = requestAnimationFrame(tick);
        });
        if (item.asset.asset_type === "video") item.element.pause();
        elapsedTotal += length;
      }
      recorder.stop();
      await finished;
      const blob = new Blob(chunks, { type: mimeType });
      if (!blob.size) throw new Error("The export produced an empty file. Try a shorter edit.");
      const url = URL.createObjectURL(blob);
      const fileExtension = mimeType.includes("mp4") ? "mp4" : "webm";
      const fileName = `nyx-edit-${Date.now()}.${fileExtension}`;
      setRenderedUrl(url);
      setRenderedExtension(fileExtension);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setProgress(100);
      let savedMessage = "";
      if (onSaveExport && typeof File !== "undefined") {
        try {
          await onSaveExport(new File([blob], fileName, { type: mimeType }));
          savedMessage = " It was also saved to this NYX project's Files.";
        } catch (saveError) {
          savedMessage = " Download succeeded, but saving to Project Files failed: " + (saveError.message || "upload error") + ". Keep the downloaded copy.";
        }
      }
      const successMessage = "Your edited video has been exported as " + fileExtension.toUpperCase() + ". Open your phone Downloads to play or share it." + savedMessage;
      setMessage(successMessage);
      if (autoCommand?.id && autoExportId) onAutoResult?.({ id: autoCommand.id, success: true, message: successMessage, videoUrl: url, fileName, mimeType });
    } catch (err) {
      if (recorder?.state && recorder.state !== "inactive") recorder.stop();
      const failureMessage = err.message || "NYX could not export this edit.";
      setError(failureMessage);
      if (autoCommand?.id && autoExportId) onAutoResult?.({ id: autoCommand.id, success: false, message: failureMessage });
    } finally {
      cancelAnimationFrame(raf);
      audioSources.forEach(source => { try { source.stop(); } catch {} });
      if (stream) stream.getTracks().forEach(track => track.stop());
      if (audioContext) await audioContext.close().catch(() => {});
      setExporting(false);
    }
  }

  useEffect(() => {
    if (!autoCommand?.id || lastAutoCommandRef.current === autoCommand.id) return;
    lastAutoCommandRef.current = autoCommand.id;
    const promptWords = String(autoCommand.prompt || "").toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ").split(/\s+/)
      .filter(word => word.length > 3 && !["make", "film", "video", "with", "from", "that", "this", "into", "real", "footage", "clips"].includes(word));
    const visualAssets = assets
      .filter(asset => ["image", "video"].includes(asset.asset_type) && asset.signedUrl)
      .map(asset => {
        const fileName = String(asset.file_name || "").toLowerCase();
        const relevance = promptWords.reduce((score, word) => score + (fileName.includes(word) ? 1 : 0), 0);
        return { asset, relevance };
      })
      .sort((a, b) => b.relevance - a.relevance ||
        String(a.asset.created_at || "").localeCompare(String(b.asset.created_at || "")))
      .slice(0, 24)
      .map(item => item.asset);
    if (!visualAssets.length) {
      onAutoResult?.({ id: autoCommand.id, success: false, message: "I couldn't find uploaded photos or videos in the selected NYX project. Add your footage first, then ask me to edit it." });
      return;
    }
    const prompt = String(autoCommand.prompt || "").toLowerCase();
    const fastPaced = /energetic|exciting|fast.?paced|action|beat.?sync|quick cuts/.test(prompt);
    const cinematic = /cinematic|documentary|travel film|film look|storytelling/.test(prompt);
    const defaultClipDuration = fastPaced ? 2.8 : cinematic ? 5.5 : 4;
    const nextClips = visualAssets.map((asset, index) => {
      const baseDuration = clamp(autoCommand.clipDuration || (asset.asset_type === "image" ? defaultClipDuration : Math.max(defaultClipDuration, 5)), 1, 30);
      // Conversational trim commands apply to the opening of the first clip
      // and the ending of the final clip; intermediate clips stay untouched.
      const start = asset.asset_type === "video" && index === 0
        ? Math.max(0, Number(autoCommand.trimStartSeconds) || 0)
        : 0;
      const endTrim = asset.asset_type === "video" && index === visualAssets.length - 1
        ? Math.max(0, Number(autoCommand.trimEndSeconds) || 0)
        : 0;
      return {
        id: asset.id,
        segmentId: "nyx-auto-" + autoCommand.id + "-" + index,
        start,
        end: start + Math.max(0.5, baseDuration - endTrim),
        playbackRate: asset.asset_type === "video" ? clamp(autoCommand.playbackRate || 1, 0.25, 4) : 1,
        transition: index === 0 ? "cut" : (autoCommand.transition || (cinematic ? "zoom" : "fade"))
      };
    });
    setClips(nextClips);
    const availableAudio = assets.filter(asset => asset.asset_type === "audio" && asset.signedUrl);
    const classifyAudio = asset => {
      const name = String(asset.file_name || "").toLowerCase();
      if (/\b(dialogue|voice.?over|voiceover|narration|speech|adr)\b/.test(name)) return "dialogue";
      if (/\b(sfx|sound.?effect|foley|impact|whoosh|ambience|ambient|wind|rain|thunder|crowd|footsteps)\b/.test(name)) return "sfx";
      if (/\b(music|song|soundtrack|score|beat|instrumental|bgm)\b/.test(name)) return "music";
      return availableAudio.length === 1 ? "music" : "sfx";
    };
    const orderedAudio = availableAudio
      .map(asset => ({ asset, type: classifyAudio(asset) }))
      .sort((a, b) => ({ music: 0, dialogue: 1, sfx: 2 }[a.type] || 0) - ({ music: 0, dialogue: 1, sfx: 2 }[b.type] || 0));
    const nextAudioTracks = orderedAudio.slice(0, 8).map(({ asset, type }, index) => ({
      id: "nyx-auto-audio-" + autoCommand.id + "-" + index,
      assetId: asset.id,
      type,
      startAt: 0,
      inPoint: 0,
      outPoint: null,
      volume: type === "music"
        ? clamp(autoCommand.musicVolume ?? 32, 0, 100)
        : type === "dialogue" ? 90 : 72,
      fadeIn: type === "music" ? 1.5 : 0.15,
      fadeOut: type === "music" ? 2 : 0.3
    }));
    setAudioTracks(nextAudioTracks);
    const firstMusic = nextAudioTracks.find(track => track.type === "music");
    if (firstMusic) setMusicId(firstMusic.assetId);
    else setMusicId("");
    if (autoCommand.title) setTitle(autoCommand.title);
    if (autoCommand.subtitle) setSubtitle(autoCommand.subtitle);
    if (Array.isArray(autoCommand.captions)) setCaptions(autoCommand.captions.filter(item => Number.isFinite(item.start) && Number.isFinite(item.end) && item.end > item.start && typeof item.text === "string").slice(0, 100));
    if (autoCommand.aspectRatio) setAspectRatio(autoCommand.aspectRatio);
    if (autoCommand.colour) setColour(autoCommand.colour);
    if (autoCommand.resolution) setResolution(autoCommand.resolution);
    setAutoExportId(autoCommand.id);
    setMessage("NYX is assembling your uploaded media and preparing the video preview…");
  }, [autoCommand?.id, assets]);

  useEffect(() => {
    if (!autoExportId || !clips.length) return undefined;
    const commandId = autoExportId;
    const timer = setTimeout(() => {
      setAutoExportId("");
      exportVideo().then(() => {
        // exportVideo reports the actual result through the callback below.
      });
    }, 250);
    return () => clearTimeout(timer);
  }, [autoExportId, clips]);

  return (
    <section className="nyx-timeline-editor" style={hidden ? { display: "none" } : undefined}>
      <div className="nyx-media-assets-head">
        <div><strong>NYX Video Editor · Working timeline</strong><small>{clips.length} clips · {duration.toFixed(1)} seconds</small></div>
        <span className="nyx-editor-ready">Browser render</span>
      </div>
      <p className="nyx-editor-help">Build a video timeline, mix separate music, dialogue and sound-effect tracks, add titles and colour looks, then export MP4 when your browser supports it or WebM otherwise.</p>
      <div className="nyx-editor-export-options">
        <label>Frame <select value={aspectRatio} onChange={e => setAspectRatio(e.target.value)}><option value="9:16">Vertical · 9:16</option><option value="16:9">Landscape · 16:9</option><option value="1:1">Square · 1:1</option></select></label>
        <label>Resolution <select value={resolution} onChange={e => setResolution(e.target.value)}><option value="720">720 px</option><option value="1080">1080 px</option></select></label>
        <label>Colour <select value={colour} onChange={e => setColour(e.target.value)}><option value="natural">Natural</option><option value="warm">Warm</option><option value="cool">Cool</option><option value="mono">Black & white</option><option value="vivid">Vivid</option></select></label>
      </div>
      <div className="nyx-editor-preview">
        <canvas ref={canvasRef} width="360" height="640" aria-label="Video render canvas" />
      </div>
      <div className="nyx-editor-library">
        <strong>Available photos & videos</strong>
        {playableAssets.length === 0 && <small>Upload photos or videos to this project's media library first.</small>}
        {playableAssets.map(asset => <button type="button" key={asset.id} onClick={() => addClip(asset)} disabled={clips.some(c => c.id === asset.id)}>＋ {asset.file_name}</button>)}
      </div>
      <div className="nyx-editor-track">
        <strong>Timeline clips</strong>
        {!clips.length && <small>Your clips will appear here in playback order.</small>}
        {clips.map((clip, index) => {
          const asset = assets.find(a => a.id === clip.id);
          const segmentId = clip.segmentId || clip.id;
          return <div className="nyx-editor-clip" key={segmentId}>
            <div><b>{index + 1}. {asset?.file_name || "Media clip"}</b><button type="button" onClick={() => splitClip(segmentId)} disabled={clip.end - clip.start < 0.5}>Split</button><button type="button" onClick={() => setClips(items => items.filter(item => (item.segmentId || item.id) !== segmentId))}>Remove</button></div>
            <div className="nyx-editor-clip-controls">
              <label>In (s)<input type="number" min="0" step="0.1" value={clip.start} onChange={e => updateClip(segmentId, "start", Math.max(0, Number(e.target.value) || 0))} /></label>
              <label>Out (s)<input type="number" min={Number(clip.start) + 0.5} step="0.1" value={clip.end} onChange={e => updateClip(segmentId, "end", Math.max(Number(clip.start) + 0.5, Number(e.target.value) || 0.5))} /></label>
              <label>Speed<select value={clip.playbackRate || 1} onChange={e => updateClip(segmentId, "playbackRate", Number(e.target.value))}><option value="0.25">0.25×</option><option value="0.5">0.5× slow</option><option value="0.75">0.75×</option><option value="1">1× normal</option><option value="1.5">1.5×</option><option value="2">2×</option></select></label>
              <label>Transition<select value={clip.transition} onChange={e => updateClip(segmentId, "transition", e.target.value)}><option value="cut">Cut</option><option value="fade">Crossfade</option><option value="wipe">Wipe</option><option value="zoom">Zoom</option></select></label>
              <button type="button" onClick={() => moveClip(index, -1)} disabled={index === 0}>↑</button>
              <button type="button" onClick={() => moveClip(index, 1)} disabled={index === clips.length - 1}>↓</button>
            </div>
          </div>;
        })}
      </div>
      {renderedUrl && <div className="nyx-editor-output"><strong>Latest rendered video</strong><video src={renderedUrl} controls playsInline /><a href={renderedUrl} download={`nyx-edited-video.${renderedExtension}`}>Download edited video</a></div>}
      <div className="nyx-editor-export">
        <div className="nyx-editor-audio-mixer">
          <div className="nyx-editor-audio-heading"><strong>Audio mixer · Separate tracks</strong><small>{audioTracks.length} audio tracks</small></div>
          <div className="nyx-editor-audio-add">
            <button type="button" onClick={() => addAudioTrack("music")} disabled={!audioAssets.length}>＋ Music</button>
            <button type="button" onClick={() => addAudioTrack("dialogue")} disabled={!audioAssets.length}>＋ Dialogue / voice</button>
            <button type="button" onClick={() => addAudioTrack("sfx")} disabled={!audioAssets.length}>＋ Sound effect</button>
          </div>
          {!audioAssets.length && <small>Upload music, dialogue or sound effects to this project to add audio tracks.</small>}
          {audioTracks.map((track, index) => {
            const selected = audioAssets.find(asset => asset.id === track.assetId);
            return <div className="nyx-editor-audio-track" key={track.id}>
              <div className="nyx-editor-audio-track-head">
                <b>{index + 1}. {track.type === "sfx" ? "Sound effect" : track.type === "dialogue" ? "Dialogue / voice" : "Music"}</b>
                <button type="button" onClick={() => setAudioTracks(current => current.filter(item => item.id !== track.id))}>Remove</button>
              </div>
              <label>Audio file<select value={track.assetId} onChange={e => updateAudioTrack(track.id, "assetId", e.target.value)}>{audioAssets.map(asset => <option key={asset.id} value={asset.id}>{asset.file_name}</option>)}</select></label>
              <div className="nyx-editor-audio-grid">
                <label>Track type<select value={track.type} onChange={e => updateAudioTrack(track.id, "type", e.target.value)}><option value="music">Music</option><option value="dialogue">Dialogue / voice</option><option value="sfx">Sound effect</option></select></label>
                <label>Starts at (s)<input type="number" min="0" step="0.1" value={track.startAt} onChange={e => updateAudioTrack(track.id, "startAt", Math.max(0, Number(e.target.value) || 0))} /></label>
                <label>Audio in (s)<input type="number" min="0" step="0.1" value={track.inPoint} onChange={e => updateAudioTrack(track.id, "inPoint", Math.max(0, Number(e.target.value) || 0))} /></label>
                <label>Audio out (s)<input type="number" min="0" step="0.1" placeholder="Full file" value={track.outPoint ?? ""} onChange={e => updateAudioTrack(track.id, "outPoint", e.target.value === "" ? null : Math.max(0.1, Number(e.target.value) || 0.1))} /></label>
                <label>Volume · {track.volume}%<input type="range" min="0" max="100" value={track.volume} onChange={e => updateAudioTrack(track.id, "volume", Number(e.target.value))} /></label>
                <label>Fade in (s)<input type="number" min="0" step="0.1" value={track.fadeIn} onChange={e => updateAudioTrack(track.id, "fadeIn", Math.max(0, Number(e.target.value) || 0))} /></label>
                <label>Fade out (s)<input type="number" min="0" step="0.1" value={track.fadeOut} onChange={e => updateAudioTrack(track.id, "fadeOut", Math.max(0, Number(e.target.value) || 0))} /></label>
              </div>
              {selected && <small>{selected.file_name}</small>}
            </div>;
          })}
        </div>
        <button type="button" onClick={analyseAndSyncBeats} disabled={analysingBeat || !musicId}>{analysingBeat ? "Analysing beats…" : "Analyse music & sync clip cuts"}</button>
        {beatBpm && <small className="nyx-editor-beat">Detected tempo: approximately {beatBpm} BPM</small>}
        {beatMessage && <p className="nyx-editor-message">{beatMessage}</p>}
        <label>On-screen title<input value={title} onChange={e => setTitle(e.target.value)} placeholder="Optional video title" /></label>
        <label>Subtitle / lower caption<input value={subtitle} onChange={e => setSubtitle(e.target.value)} placeholder="Optional subtitle or caption" /></label>
        <button type="button" onClick={exportVideo} disabled={exporting || !clips.length}>{exporting ? "Rendering video…" : "Render & export video"}</button>
        {exporting && <div className="nyx-editor-progress"><span style={{ width: progress + "%" }} /></div>}
        {message && <p className="nyx-editor-message">{message}</p>}
        {error && <p className="nyx-media-error">{error}</p>}
      </div>
    </section>
  );
}
