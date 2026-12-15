import kbeautyRaw from './kbeauty.json';
import { mergeSettingsPatch } from '../engine/merge';
import type { FilterSettings, LegacyFaceFilterSettings } from '../types';

/** 內建濾鏡：檔名即 id，新增濾鏡時在此 export */
export const kbeauty = mergeSettingsPatch(kbeautyRaw as LegacyFaceFilterSettings);

export const filters = {
  kbeauty,
} as const satisfies Record<string, FilterSettings>;

export type FilterId = keyof typeof filters;