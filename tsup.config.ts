import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts', 'src/filters/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  splitting: false,
  sourcemap: true,
  clean: true,
  external: ['@mediapipe/face_mesh', '@mediapipe/selfie_segmentation'],
});