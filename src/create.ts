import { applyFilter } from './applyFilter';
import { toBlob, readSize } from './loadImage';
import type { CreateOptions, CreateResult, FilterSettings, ImageInput } from './types';

/**
 * 靜態圖美顏：傳 URL / Blob / File。
 * 省略 `filter` 時原圖直通、不跑 WebGL。
 */
export async function create(
  image: ImageInput,
  filter?: FilterSettings,
  options?: CreateOptions,
): Promise<CreateResult> {
  const blob = await toBlob(image);
  if (filter === undefined) {
    const { width, height } = await readSize(blob);
    return { blob, width, height, filtered: false };
  }
  const r = await applyFilter(blob, filter, options);
  return { blob: r.blob, width: r.width, height: r.height, filtered: true, faces: r.faces };
}