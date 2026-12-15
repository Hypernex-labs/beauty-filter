import { BeautyEngine } from './engine/beautyEngine';
import type { CreateOptions, FilterSettings } from './types';

export type RunKBeautyOptions = CreateOptions & {
  jpegQuality?: number;
};

export async function runKBeauty(
  file: Blob,
  settings: FilterSettings,
  options: RunKBeautyOptions = {},
): Promise<{ blob: Blob; width: number; height: number; faces: number }> {
  const engine = new BeautyEngine(settings);
  return engine.processFile(file, {
    userFlip: options.userFlip,
    jpegQuality: options.jpegQuality ?? 0.92,
  });
}