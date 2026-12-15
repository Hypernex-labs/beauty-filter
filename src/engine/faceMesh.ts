import { mediapipeAssetUrl } from '../mediapipeAssets';
import { loadFaceMeshCtor, type FaceMeshInstance, type NormalizedLandmarkListList } from './mediapipeFaceMesh';

/**
 * WASM / model 由 npm 套件提供，bundler 當成靜態資源（不走 CDN）。
 * 只打包 SIMD 版：現在瀏覽器（Chrome 91+、Firefox 89+、Safari 16.4+）都支援 WASM SIMD，
 * 可少帶一份約 6MB 的 fallback。
 */
const ASSETS: Record<string, string> = {
  'face_mesh.binarypb': mediapipeAssetUrl('face_mesh', 'face_mesh.binarypb'),
  'face_mesh_solution_packed_assets.data': mediapipeAssetUrl(
    'face_mesh',
    'face_mesh_solution_packed_assets.data',
  ),
  'face_mesh_solution_packed_assets_loader.js': mediapipeAssetUrl(
    'face_mesh',
    'face_mesh_solution_packed_assets_loader.js',
  ),
  'face_mesh_solution_simd_wasm_bin.data': mediapipeAssetUrl(
    'face_mesh',
    'face_mesh_solution_simd_wasm_bin.data',
  ),
  'face_mesh_solution_simd_wasm_bin.js': mediapipeAssetUrl(
    'face_mesh',
    'face_mesh_solution_simd_wasm_bin.js',
  ),
  'face_mesh_solution_simd_wasm_bin.wasm': mediapipeAssetUrl(
    'face_mesh',
    'face_mesh_solution_simd_wasm_bin.wasm',
  ),
};

function locateFile(file: string): string {
  const url = ASSETS[file];
  if (!url) {
    throw new Error(
      `Unknown MediaPipe asset: ${file}. This build ships WASM SIMD only (Chrome 91+, Firefox 89+, Safari 16.4+).`,
    );
  }
  return url;
}

let fm: FaceMeshInstance | null = null;
let fmRes: { multiFaceLandmarks?: NormalizedLandmarkListList } | null = null;
let ready: Promise<void> | null = null;

export function initFaceMesh(): Promise<void> {
  if (ready) return ready;
  ready = (async () => {
    const FaceMesh = await loadFaceMeshCtor();
    fm = new FaceMesh({ locateFile });
    fm.setOptions({
      maxNumFaces: 6,
      refineLandmarks: true,
      minDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5,
      selfieMode: false,
    });
    fm.onResults((r: { multiFaceLandmarks?: NormalizedLandmarkListList }) => {
      fmRes = r;
    });
    await fm.initialize();
    const blank = document.createElement('canvas');
    blank.width = blank.height = 64;
    blank.getContext('2d')!.fillRect(0, 0, 64, 64);
    await fm.send({ image: blank });
  })().catch((err) => {
    fm = null;
    ready = null;
    throw err;
  });
  return ready;
}

/** 即時預覽關閉 iris refine 以加快每幀追蹤；靜態拍照再開 */
export function setFaceMeshLive(live: boolean): void {
  fm?.setOptions({
    maxNumFaces: 6,
    refineLandmarks: !live,
    minDetectionConfidence: live ? 0.4 : 0.5,
    minTrackingConfidence: live ? 0.3 : 0.5,
    selfieMode: false,
  });
}

export async function detectFaces(image: HTMLCanvasElement): Promise<unknown[]> {
  await initFaceMesh();
  if (!fm) return [];
  fmRes = null;
  try {
    await fm.send({ image });
    const landmarks = fmRes as { multiFaceLandmarks?: NormalizedLandmarkListList } | null;
    return landmarks?.multiFaceLandmarks ?? [];
  } catch {
    return [];
  }
}