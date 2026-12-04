// RIFE v4.9 neural frame interpolation for NYX Film Studio.
// The model runs on-device; WebGPU is preferred and WASM is the compatibility fallback.
const RIFE_MODEL_URL = "https://huggingface.co/edgetools/rife/resolve/main/rife49.onnx";
const ORT_VERSION = "1.22.0";
const ORT_WASM_BASE = "https://cdn.jsdelivr.net/npm/onnxruntime-web@" + ORT_VERSION + "/dist/";

export function padRifeDimensions(width, height, multiple = 32) {
  const safeWidth = Math.max(1, Math.floor(Number(width) || 1));
  const safeHeight = Math.max(1, Math.floor(Number(height) || 1));
  const size = Math.max(1, Math.floor(Number(multiple) || 32));
  return {
    width: safeWidth,
    height: safeHeight,
    paddedWidth: Math.ceil(safeWidth / size) * size,
    paddedHeight: Math.ceil(safeHeight / size) * size
  };
}

export function rgbaToRifeTensor(rgba, width, height, paddedWidth, paddedHeight) {
  if (!rgba || rgba.length < width * height * 4) throw new Error("RIFE received an incomplete video frame.");
  const plane = paddedWidth * paddedHeight;
  const tensor = new Float32Array(plane * 3);
  for (let y = 0; y < paddedHeight; y++) {
    const sourceY = Math.min(height - 1, y);
    for (let x = 0; x < paddedWidth; x++) {
      const sourceX = Math.min(width - 1, x);
      const source = (sourceY * width + sourceX) * 4;
      const target = y * paddedWidth + x;
      tensor[target] = rgba[source] / 255;
      tensor[plane + target] = rgba[source + 1] / 255;
      tensor[plane * 2 + target] = rgba[source + 2] / 255;
    }
  }
  return tensor;
}

export function rifeTensorToRgba(tensor, width, height, paddedWidth, paddedHeight) {
  const plane = paddedWidth * paddedHeight;
  if (!tensor || tensor.length < plane * 3) throw new Error("RIFE returned an incomplete interpolated frame.");
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const source = y * paddedWidth + x;
    const target = (y * width + x) * 4;
    rgba[target] = Math.round(Math.max(0, Math.min(1, tensor[source])) * 255);
    rgba[target + 1] = Math.round(Math.max(0, Math.min(1, tensor[plane + source])) * 255);
    rgba[target + 2] = Math.round(Math.max(0, Math.min(1, tensor[plane * 2 + source])) * 255);
    rgba[target + 3] = 255;
  }
  return rgba;
}

export async function createRifeInterpolator(options = {}) {
  const ort = await import("onnxruntime-web/webgpu");
  ort.env.wasm.wasmPaths = ORT_WASM_BASE;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  const modelUrl = options.modelUrl || RIFE_MODEL_URL;
  let session;
  let backend = "webgpu";
  try {
    session = await ort.InferenceSession.create(modelUrl, {
      executionProviders: ["webgpu"],
      graphOptimizationLevel: "all"
    });
  } catch (gpuError) {
    backend = "wasm";
    session = await ort.InferenceSession.create(modelUrl, {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all"
    });
  }
  let disposed = false;
  let inFlight = false;
  return {
    backend,
    async interpolate(previous, current, width, height, timestep = 0.5) {
      if (disposed || inFlight) return null;
      inFlight = true;
      try {
        const dims = padRifeDimensions(width, height);
        const first = rgbaToRifeTensor(previous, dims.width, dims.height, dims.paddedWidth, dims.paddedHeight);
        const second = rgbaToRifeTensor(current, dims.width, dims.height, dims.paddedWidth, dims.paddedHeight);
        const feeds = {
          img0: new ort.Tensor("float32", first, [1, 3, dims.paddedHeight, dims.paddedWidth]),
          img1: new ort.Tensor("float32", second, [1, 3, dims.paddedHeight, dims.paddedWidth]),
          timestep: new ort.Tensor("float32", Float32Array.of(Math.max(0, Math.min(1, Number(timestep) || 0.5))), [1])
        };
        const result = await session.run(feeds);
        const output = result.output || result[session.outputNames[0]];
        return {
          data: rifeTensorToRgba(output?.data, dims.width, dims.height, dims.paddedWidth, dims.paddedHeight),
          width: dims.width,
          height: dims.height
        };
      } finally {
        inFlight = false;
      }
    },
    async dispose() {
      if (disposed) return;
      disposed = true;
      await session.release?.();
    }
  };
}
