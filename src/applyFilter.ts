import type { CreateOptions, FilterSettings } from './types';
import { runKBeauty } from './runKBeauty';

/** 瀏覽器端美顏（WebGL + Face Mesh），由 index.html 邏輯抽出後實作於 runKBeauty */
export async function applyFilter(
  file: Blob,
  settings: FilterSettings,
  options?: CreateOptions,
) {
  return runKBeauty(file, settings, options);
}