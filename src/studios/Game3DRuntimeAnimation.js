export function sampleGame3DRuntimeAnimationLayers(mesh, object = {}, frame = 0, targetFrameRate = 60) {
  const clips = Array.isArray(mesh?.animations) ? mesh.animations : [];
  const definitions = Array.isArray(object.animationLayers) && object.animationLayers.length
    ? object.animationLayers.slice(0, 8)
    : [{ clipName: object.animationClip || clips[0]?.name, weight: 1 }];
  const layers = [];
  for (const definition of definitions) {
    const clipName = String(definition?.clipName || definition?.name || "");
    const clip = clips.find(item => item.name === clipName);
    const weight = Math.max(0, Math.min(100, Number(definition?.weight ?? 1)));
    if (!clip || weight <= 0) continue;
    const frameCount = Array.isArray(clip.frames) ? clip.frames.length : 0;
    const fps = Math.max(0.01, Number(clip.fps) || 1);
    const time = Math.max(0, Number(frame) / Math.max(1, Number(targetFrameRate) || 60) * Math.max(0, Math.min(4, Number(definition?.timeScale ?? 1) || 1)) + (Number(definition?.timeOffset) || 0));
    const rawIndex = Math.floor(time * fps);
    const frameIndex = frameCount
      ? definition?.loop === false ? Math.max(0, Math.min(frameCount - 1, rawIndex)) : rawIndex % frameCount
      : 0;
    layers.push({ clip, clipName: clip.name, weight, frameIndex });
  }
  if (!layers.length && clips.length) {
    const clip = clips.find(item => item.name === object.animationClip) || clips[0];
    layers.push({ clip, clipName: clip.name, weight: 1, frameIndex: Array.isArray(clip.frames) && clip.frames.length ? Math.floor((Number(frame) / Math.max(1, Number(targetFrameRate) || 60)) * (Number(clip.fps) || 1)) % clip.frames.length : 0 });
  }
  const total = layers.reduce((sum, layer) => sum + layer.weight, 0);
  return total > 0 ? layers.map(layer => ({ ...layer, weight: layer.weight / total })) : [];
}

export function blendGame3DRuntimeFloatArrays(layers = []) {
  const valid = (Array.isArray(layers) ? layers : []).filter(layer =>
    layer?.data && Number.isFinite(Number(layer.weight)) && Number(layer.weight) > 0
  );
  if (!valid.length) return null;
  const length = valid[0].data.length;
  if (!Number.isInteger(length) || length <= 0 || valid.some(layer => layer.data.length !== length)) return null;
  const total = valid.reduce((sum, layer) => sum + Number(layer.weight), 0);
  if (!(total > 0)) return null;
  const output = new Float32Array(length);
  for (const layer of valid) {
    const weight = Number(layer.weight) / total;
    for (let index = 0; index < length; index++) output[index] += Number(layer.data[index]) * weight;
  }
  return output;
}
