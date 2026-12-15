import type { FaceMesh as FaceMeshInstance, NormalizedLandmarkListList } from '@mediapipe/face_mesh';
import { mediapipeAssetUrl } from '../mediapipeAssets';

type FaceMeshCtor = new (config: { locateFile: (file: string) => string }) => FaceMeshInstance;

/**
 * MediaPipe 的 face_mesh.js 是 IIFE，會把 FaceMesh 掛在 window。
 * Vite/Rolldown 生產包會把無 ESM export 的 side-effect import 丟掉，
 * 所以改成以 asset URL + classic script 載入，避免 `this` 在 ESM 裡是 undefined。
 */
const FACE_MESH_JS = mediapipeAssetUrl('face_mesh', 'face_mesh.js');

let loadPromise: Promise<FaceMeshCtor> | null = null;

function readCtor(): FaceMeshCtor | undefined {
  return (globalThis as { FaceMesh?: FaceMeshCtor }).FaceMesh;
}

function loadClassicScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const marker = 'mediapipe-face-mesh';
    const existing = document.querySelector<HTMLScriptElement>(`script[data-${marker}="1"]`);
    if (existing) {
      if (readCtor()) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => reject(new Error(`MediaPipe FaceMesh failed to load: ${src}`)),
        { once: true },
      );
      return;
    }

    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.dataset.mediapipeFaceMesh = '1';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`MediaPipe FaceMesh failed to load: ${src}`));
    document.head.appendChild(script);
  });
}

export function loadFaceMeshCtor(): Promise<FaceMeshCtor> {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    const already = readCtor();
    if (already) return already;
    await loadClassicScript(FACE_MESH_JS);
    const ctor = readCtor();
    if (!ctor) {
      throw new Error('MediaPipe FaceMesh failed to load');
    }
    return ctor;
  })().catch((error) => {
    loadPromise = null;
    throw error;
  });
  return loadPromise;
}

export type { FaceMeshInstance, NormalizedLandmarkListList };