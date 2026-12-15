import { BeautyEngine } from './engine/beautyEngine';
import { initFaceMesh } from './engine/faceMesh';
import { kbeauty } from './filters';
import type { FilterSettings } from './types';

export type GetUserMediaBeautyOptions = {
  /** 美顏參數；省略用內建 `kbeauty`；傳 `null` 則只有鏡頭、不跑濾鏡 */
  filter?: FilterSettings | null;
  mirror?: boolean;
  constraints?: MediaStreamConstraints;
  canvas?: HTMLCanvasElement;
  /** 人臉偵測最小間隔；預設 0＝上一輪結束就立刻再偵測 */
  detectIntervalMs?: number;
  /** 即時預覽最長邊；超過則縮小後再跑濾鏡。拍照仍用鏡頭原尺寸 */
  previewMaxEdge?: number;
};

export type BeautyMediaStream = {
  stream: MediaStream;
  video: HTMLVideoElement;
  canvas: HTMLCanvasElement;
  filtered: boolean;
  setFilter(filter: FilterSettings | null | undefined): void;
  setMirror(mirror: boolean): void;
  capture(quality?: number): Promise<Blob>;
  captureStream(frameRate?: number): MediaStream;
  stop(): void;
};

const defaultVideo: MediaTrackConstraints = {
  facingMode: 'user',
  width: { ideal: 1280 },
  height: { ideal: 720 },
};

const DEFAULT_DETECT_INTERVAL_MS = 0;
const DEFAULT_PREVIEW_MAX_EDGE = 1920;

function setCanvasSize(canvas: HTMLCanvasElement, w: number, h: number) {
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
}

function previewSize(vw: number, vh: number, maxEdge: number) {
  const edge = Math.max(vw, vh);
  if (edge <= maxEdge) return { w: vw, h: vh };
  const s = maxEdge / edge;
  return { w: Math.round(vw * s), h: Math.round(vh * s) };
}

export async function getUserMediaBeauty(
  options: GetUserMediaBeautyOptions = {},
): Promise<BeautyMediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('getUserMedia is not available');
  }

  const constraints: MediaStreamConstraints = options.constraints ?? {
    video: defaultVideo,
    audio: false,
  };
  const stream = await navigator.mediaDevices.getUserMedia(constraints);
  const video = document.createElement('video');
  video.playsInline = true;
  video.muted = true;
  video.autoplay = true;
  video.srcObject = stream;
  await video.play();

  let mirror = options.mirror !== false;
  let hasFilter = options.filter !== null;
  let settings: FilterSettings = options.filter ?? kbeauty;
  const detectIntervalMs = options.detectIntervalMs ?? DEFAULT_DETECT_INTERVAL_MS;
  const previewMaxEdge = options.previewMaxEdge ?? DEFAULT_PREVIEW_MAX_EDGE;

  const canvas = options.canvas ?? document.createElement('canvas');
  const scratch = document.createElement('canvas');
  let engine: BeautyEngine | null = null;

  const ensureEngine = () => {
    if (!hasFilter) {
      engine = null;
      return;
    }
    if (!engine) {
      engine = new BeautyEngine(settings, {
        canvas,
      });
    } else {
      engine.setSettings(settings);
    }
  };
  ensureEngine();

  const drawMirror = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (mirror) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, w, h);
  };

  let raf = 0;
  let stopped = false;
  let lastDetect = 0;
  let detectBusy = false;

  const tick = () => {
    if (stopped) return;
    raf = requestAnimationFrame(tick);
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (vw < 2 || vh < 2) return;

    const { w: pw, h: ph } = previewSize(vw, vh, previewMaxEdge);
    setCanvasSize(scratch, pw, ph);
    drawMirror(scratch.getContext('2d')!, pw, ph);

    if (!hasFilter || !engine) {
      setCanvasSize(canvas, pw, ph);
      drawMirror(canvas.getContext('2d')!, pw, ph);
      return;
    }

    engine.prepareFrame(scratch, pw, ph);
    void engine.updateFrame(false);

    const now = performance.now();
    if (!detectBusy && now - lastDetect >= detectIntervalMs) {
      detectBusy = true;
      lastDetect = now;
      const live = engine;
      void live
        .detectAndMask(pw, ph, { track: true })
        .then(() => {
          if (!stopped && hasFilter) live.renderFrame();
        })
        .finally(() => {
          detectBusy = false;
        });
    }
  };

  await initFaceMesh();
  raf = requestAnimationFrame(tick);

  return {
    stream,
    video,
    canvas,
    get filtered() {
      return hasFilter;
    },
    setFilter(filter) {
      if (filter === null) {
        hasFilter = false;
        engine = null;
        return;
      }
      hasFilter = true;
      settings = filter ?? kbeauty;
      ensureEngine();
      lastDetect = 0;
    },
    setMirror(m) {
      mirror = m;
    },
    async capture(quality = 0.92) {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (vw < 2) throw new Error('Video not ready');
      setCanvasSize(scratch, vw, vh);
      drawMirror(scratch.getContext('2d')!, vw, vh);
      if (!hasFilter || !engine) {
        setCanvasSize(canvas, vw, vh);
        drawMirror(canvas.getContext('2d')!, vw, vh);
        return new Promise((resolve, reject) => {
          canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), 'image/jpeg', quality);
        });
      }
      const { blob } = await engine.processSourceElement(scratch, vw, vh, {
        jpegQuality: quality,
      });
      return blob!;
    },
    captureStream(frameRate) {
      return canvas.captureStream(frameRate);
    },
    stop() {
      stopped = true;
      cancelAnimationFrame(raf);
      for (const t of stream.getTracks()) t.stop();
      video.srcObject = null;
    },
  };
}
