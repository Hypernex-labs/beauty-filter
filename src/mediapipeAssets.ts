/** MediaPipe 靜態檔：相對於套件根目錄的 node_modules（dev 在 src/、build 在 dist/ 皆適用） */
export function mediapipeAssetUrl(packageDir: string, file: string): string {
  return new URL(`../node_modules/@mediapipe/${packageDir}/${file}`, import.meta.url).href;
}