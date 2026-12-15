import { mediapipeAssetUrl } from '../mediapipeAssets';
import { warpArr, type WarpField } from './warp';

type SegInstance = {
  setOptions(opts: { modelSelection: number; selfieMode: boolean }): void;
  onResults(cb: (r: { segmentationMask: CanvasImageSource }) => void): void;
  initialize(): Promise<void>;
  send(opts: { image: CanvasImageSource }): Promise<void>;
};

type SegCtor = new (config: { locateFile: (file: string) => string }) => SegInstance;

const SEG_JS = mediapipeAssetUrl('selfie_segmentation', 'selfie_segmentation.js');

const SEG_ASSETS: Record<string, string> = {
  'selfie_segmentation.binarypb': mediapipeAssetUrl(
    'selfie_segmentation',
    'selfie_segmentation.binarypb',
  ),
  'selfie_segmentation_solution_simd_wasm_bin.js': mediapipeAssetUrl(
    'selfie_segmentation',
    'selfie_segmentation_solution_simd_wasm_bin.js',
  ),
  'selfie_segmentation_solution_simd_wasm_bin.wasm': mediapipeAssetUrl(
    'selfie_segmentation',
    'selfie_segmentation_solution_simd_wasm_bin.wasm',
  ),
};

function locateFile(file: string): string {
  const url = SEG_ASSETS[file];
  if (!url) throw new Error(`Unknown selfie_segmentation asset: ${file}`);
  return url;
}

let loadPromise: Promise<SegCtor> | null = null;

function readCtor(): SegCtor | undefined {
  return (globalThis as { SelfieSegmentation?: SegCtor }).SelfieSegmentation;
}

function loadClassicScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const marker = 'mediapipe-selfie-seg';
    const existing = document.querySelector<HTMLScriptElement>(`script[data-${marker}="1"]`);
    if (existing) {
      if (readCtor()) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => reject(new Error(`SelfieSegmentation failed to load: ${src}`)),
        { once: true },
      );
      return;
    }
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.dataset.mediapipeSelfieSeg = '1';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`SelfieSegmentation failed to load: ${src}`));
    document.head.appendChild(script);
  });
}

async function loadSegCtor(): Promise<SegCtor> {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    const already = readCtor();
    if (already) return already;
    await loadClassicScript(SEG_JS);
    const ctor = readCtor();
    if (!ctor) throw new Error('SelfieSegmentation failed to load');
    return ctor;
  })().catch((e) => {
    loadPromise = null;
    throw e;
  });
  return loadPromise;
}

let initP: Promise<SegInstance | null> | null = null;

export async function initSelfieSegmentation(): Promise<SegInstance | null> {
  if (initP) return initP;
  initP = (async () => {
    try {
      const Ctor = await loadSegCtor();
      const x = new Ctor({ locateFile });
      x.setOptions({ modelSelection: 0, selfieMode: false });
      await x.initialize();
      return x;
    } catch {
      return null;
    }
  })();
  return initP;
}

const sc2 = document.createElement('canvas');
const sctx2 = sc2.getContext('2d', { willReadFrequently: true })!;

export async function runSelfieSegmentation(
  dc: HTMLCanvasElement,
  imgId: number,
  currentImgId: () => number,
): Promise<Float32Array | null> {
  const x = await initSelfieSegmentation();
  if (!x) return null;
  let frameRes: { segmentationMask: CanvasImageSource } | undefined;
  x.onResults((r: { segmentationMask: CanvasImageSource }) => {
    frameRes = r;
  });
  await x.send({ image: dc });
  if (imgId !== currentImgId() || frameRes === undefined) return null;
  const w = dc.width;
  const h = dc.height;
  sc2.width = w;
  sc2.height = h;
  sctx2.clearRect(0, 0, w, h);
  sctx2.drawImage(frameRes.segmentationMask, 0, 0, w, h);
  const d = sctx2.getImageData(0, 0, w, h).data;
  const raw = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) raw[i] = d[i * 4 + 3] / 255;
  return raw;
}

function blur(a: Float32Array, w: number, h: number, r: number) {
  r = Math.round(r);
  if (r < 1) return a;
  const t = new Float32Array(a.length);
  const n = 2 * r + 1;
  for (let it = 0; it < 2; it++) {
    for (let y = 0; y < h; y++) {
      const o = y * w;
      let s = 0;
      for (let i = -r; i <= r; i++) s += a[o + Math.min(w - 1, Math.max(0, i))];
      for (let x = 0; x < w; x++) {
        t[o + x] = s / n;
        s += a[o + Math.min(w - 1, x + r + 1)] - a[o + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) s += t[Math.min(h - 1, Math.max(0, i)) * w + x];
      for (let y = 0; y < h; y++) {
        a[y * w + x] = s / n;
        s += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x];
      }
    }
  }
  return a;
}

export function buildSegImageData(
  segRaw: Float32Array,
  w: number,
  h: number,
  edgePct: number,
  W: WarpField | null,
): ImageData {
  const n = w * h;
  const M = Math.max(w, h);
  const sm = (x: number) => (x <= 0.35 ? 0 : x >= 0.65 ? 1 : (x - 0.35) / 0.3);
  const sr = warpArr(segRaw, w, h, W);
  const subj = new Float32Array(n);
  const dil = Float32Array.from(sr);
  const near = Float32Array.from(sr);
  for (let i = 0; i < n; i++) subj[i] = sm(sr[i]);
  blur(subj, w, h, M * (0.002 + (0.018 * edgePct) / 100));
  blur(dil, w, h, M * 0.012);
  blur(near, w, h, M * 0.12);
  let mx = 0;
  for (let i = 0; i < n; i++) if (near[i] > mx) mx = near[i];
  mx = mx || 1;
  const img = new ImageData(w, h);
  const q = img.data;
  for (let i = 0; i < n; i++) {
    const dv = dil[i];
    const wv = dv <= 0.02 ? 1 : dv >= 0.15 ? 0 : 1 - (dv - 0.02) / 0.13;
    q[i * 4] = subj[i] * 255;
    q[i * 4 + 1] = wv * 255;
    q[i * 4 + 2] = Math.min(1, near[i] / mx) * 255;
    q[i * 4 + 3] = 255;
  }
  return img;
}