const clamp = (value, min, max) => Math.min(max, Math.max(min, Number.isFinite(Number(value)) ? Number(value) : min));
const copy = value => JSON.parse(JSON.stringify(value));

export function createGame2_5DScene({
  width = 960,
  height = 540,
  camera = {},
  layers = [],
  objects = []
} = {}) {
  const scene = {
    version: 1,
    width: clamp(width, 1, 16384),
    height: clamp(height, 1, 16384),
    camera: {
      x: Number.isFinite(Number(camera.x)) ? Number(camera.x) : 0,
      y: Number.isFinite(Number(camera.y)) ? Number(camera.y) : 0,
      focalLength: clamp(camera.focalLength ?? 520, 1, 100000),
      zoom: clamp(camera.zoom ?? 1, 0.05, 20)
    },
    layers: (Array.isArray(layers) && layers.length ? layers : [
      { id: "background", depth: 800, parallax: 0.15, visible: true },
      { id: "far", depth: 400, parallax: 0.4, visible: true },
      { id: "world", depth: 0, parallax: 1, visible: true },
      { id: "foreground", depth: -120, parallax: 1.12, visible: true }
    ]).map((layer, index) => ({
      id: String(layer.id || "layer-" + index).slice(0, 100),
      depth: clamp(layer.depth ?? 0, -100000, 100000),
      parallax: clamp(layer.parallax ?? 1, 0, 4),
      visible: layer.visible !== false
    })),
    objects: (Array.isArray(objects) ? objects : []).map((object, index) => ({
      id: String(object.id || "object-" + index).slice(0, 120),
      x: clamp(object.x, -1000000, 1000000),
      y: clamp(object.y, -1000000, 1000000),
      z: clamp(object.z ?? 0, -100000, 100000),
      layer: String(object.layer || "world").slice(0, 100),
      width: clamp(object.width ?? object.w ?? 32, 0, 10000),
      height: clamp(object.height ?? object.h ?? 32, 0, 10000),
      visible: object.visible !== false,
      payload: object.payload && typeof object.payload === "object" ? copy(object.payload) : null
    }))
  };
  const layerFor = id => scene.layers.find(layer => layer.id === id) || scene.layers.find(layer => layer.id === "world") || scene.layers[0];
  const project = object => {
    const layer = layerFor(object.layer);
    const depth = clamp(object.z + layer.depth, -scene.camera.focalLength + 1, 100000);
    const perspective = scene.camera.focalLength / (scene.camera.focalLength + depth);
    const scale = perspective * scene.camera.zoom;
    return {
      id: object.id,
      layer: layer.id,
      world: { x: object.x, y: object.y, z: object.z },
      screen: {
        x: scene.width / 2 + (object.x - scene.camera.x) * scale * layer.parallax,
        y: scene.height / 2 + (object.y - scene.camera.y) * scale - depth * 0.12,
        scale
      },
      width: object.width * scale,
      height: object.height * scale,
      depth,
      visible: object.visible && layer.visible,
      payload: object.payload
    };
  };
  const api = {
    snapshot() { return copy(scene); },
    projectPoint(point = {}) {
      return project({
        id: String(point.id || "point"),
        x: point.x,
        y: point.y,
        z: point.z,
        layer: point.layer || "world",
        width: point.width || 0,
        height: point.height || 0,
        visible: point.visible !== false
      });
    },
    renderFrame() {
      return scene.objects.filter(object => object.visible && layerFor(object.layer)?.visible)
        .map(project)
        .sort((a, b) => b.depth - a.depth || a.screen.y - b.screen.y || a.id.localeCompare(b.id));
    },
    renderToCanvas(context, { resolveAsset = () => null, clear = true, background = "#080a12" } = {}) {
      if (!context || typeof context.save !== "function" || typeof context.drawImage !== "function") {
        return { ok: false, reason: "2-5d-renderer-requires-canvas-2d-context" };
      }
      const canvas = context.canvas;
      if (!canvas) return { ok: false, reason: "2-5d-renderer-requires-canvas" };
      const scaleX = canvas.width / scene.width;
      const scaleY = canvas.height / scene.height;
      const frame = api.renderFrame();
      context.save();
      context.setTransform(scaleX, 0, 0, scaleY, 0, 0);
      if (clear) {
        context.fillStyle = background;
        context.fillRect(0, 0, scene.width, scene.height);
      }
      let drawn = 0;
      for (const item of frame) {
        const visual = item.payload?.visual || item.payload || {};
        const x = item.screen.x - item.width / 2;
        const y = item.screen.y - item.height / 2;
        const image = visual.assetId ? resolveAsset(visual.assetId, item) : null;
        context.save();
        context.globalAlpha = clamp(visual.opacity ?? 1, 0, 1);
        if (image && typeof context.drawImage === "function") {
          context.drawImage(image, x, y, item.width, item.height);
        } else {
          const kind = String(visual.kind || visual.type || "rect").toLowerCase();
          context.fillStyle = String(visual.color || "#9aa4b2");
          context.strokeStyle = String(visual.stroke || "transparent");
          context.lineWidth = clamp(visual.lineWidth ?? 1, 0, 100);
          if (kind === "ellipse" || kind === "circle" || kind === "character") {
            context.beginPath();
            context.ellipse(item.screen.x, item.screen.y, Math.max(1, item.width / 2), Math.max(1, item.height / 2), 0, 0, Math.PI * 2);
            context.fill();
            if (visual.stroke) context.stroke();
          } else if (kind === "polygon" && Array.isArray(visual.points) && visual.points.length >= 3) {
            context.beginPath();
            visual.points.forEach((point, index) => {
              const px = item.screen.x + clamp(point.x, -10000, 10000) * item.screen.scale;
              const py = item.screen.y + clamp(point.y, -10000, 10000) * item.screen.scale;
              if (index === 0) context.moveTo(px, py); else context.lineTo(px, py);
            });
            context.closePath();
            context.fill();
            if (visual.stroke) context.stroke();
          } else {
            context.fillRect(x, y, Math.max(1, item.width), Math.max(1, item.height));
            if (visual.stroke) context.strokeRect(x, y, item.width, item.height);
          }
          if (visual.label) {
            context.fillStyle = String(visual.labelColor || "#ffffff");
            context.font = String(visual.font || "14px sans-serif");
            context.textAlign = "center";
            context.fillText(String(visual.label).slice(0, 100), item.screen.x, y - 6);
          }
        }
        if (visual.light && Number(visual.light.radius) > 0) {
          const radius = clamp(visual.light.radius * item.screen.scale, 1, 2000);
          const glow = context.createRadialGradient(item.screen.x, item.screen.y, 0, item.screen.x, item.screen.y, radius);
          glow.addColorStop(0, String(visual.light.color || "rgba(255,220,150,.3)"));
          glow.addColorStop(1, "rgba(0,0,0,0)");
          context.globalCompositeOperation = "screen";
          context.fillStyle = glow;
          context.beginPath();
          context.arc(item.screen.x, item.screen.y, radius, 0, Math.PI * 2);
          context.fill();
        }
        context.restore();
        drawn++;
      }
      context.restore();
      return { ok: true, drawn, width: canvas.width, height: canvas.height, dimension: "2.5d" };
    },
    moveCamera(x, y, zoom = scene.camera.zoom) {
      scene.camera.x = clamp(x, -1000000, 1000000);
      scene.camera.y = clamp(y, -1000000, 1000000);
      scene.camera.zoom = clamp(zoom, 0.05, 20);
      return copy(scene.camera);
    },
    setLayerVisibility(layerId, visible) {
      const layer = scene.layers.find(item => item.id === layerId);
      if (!layer) return { ok: false, reason: "unknown-layer" };
      layer.visible = Boolean(visible);
      return { ok: true, layer: copy(layer) };
    },
    updateObject(id, patch = {}) {
      const object = scene.objects.find(item => item.id === id);
      if (!object || !patch || typeof patch !== "object" || Array.isArray(patch)) return { ok: false, reason: "unknown-object-or-invalid-patch" };
      for (const key of ["x", "y", "z", "width", "height"]) if (key in patch) object[key] = clamp(patch[key], key === "z" ? -100000 : -1000000, key === "z" ? 100000 : 1000000);
      if ("layer" in patch) object.layer = String(patch.layer).slice(0, 100);
      if ("visible" in patch) object.visible = Boolean(patch.visible);
      if ("payload" in patch) object.payload = patch.payload && typeof patch.payload === "object" ? copy(patch.payload) : null;
      return { ok: true, object: copy(object) };
    },
    save() { return { schemaVersion: 1, scene: api.snapshot() }; },
    load(payload) {
      if (!payload || payload.schemaVersion !== 1 || !payload.scene || payload.scene.version !== 1 ||
        !Array.isArray(payload.scene.layers) || !Array.isArray(payload.scene.objects) ||
        !Number.isFinite(Number(payload.scene.width)) || !Number.isFinite(Number(payload.scene.height))) {
        return { ok: false, reason: "invalid-or-unsupported-2-5d-scene-save" };
      }
      const restored = createGame2_5DScene(payload.scene);
      Object.assign(scene, restored.snapshot());
      return { ok: true, snapshot: api.snapshot() };
    }
  };
  return api;
}
