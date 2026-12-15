import { DEFAULT_SETTINGS, normalizeSettings, SETTING_RANGES } from '../settings/defaults';
import type { FilterSettings } from '../types';

export { DEFAULT_SETTINGS, normalizeSettings, SETTING_RANGES };

export function cloneSettings(s: FilterSettings): FilterSettings {
  return JSON.parse(JSON.stringify(s));
}

/** 舊版僅七群組 JSON 也可合併；缺欄位補預設值 */
export function mergeSettings(
  base: FilterSettings,
  patch: Partial<FilterSettings>,
): FilterSettings {
  const o = cloneSettings(base);
  for (const g of Object.keys(patch) as (keyof FilterSettings)[]) {
    const pg = patch[g];
    if (!pg || !o[g]) continue;
    const ranges = SETTING_RANGES[g];
    const target = o[g] as Record<string, number>;
    for (const k in pg) {
      if (!(k in target) || typeof pg[k] !== 'number') continue;
      const r = k === 'on' ? ([0, 1] as const) : ranges[k];
      if (!r) continue;
      target[k] = Math.max(r[0], Math.min(r[1], Math.round(pg[k]!)));
    }
  }
  return o;
}

export function mergeSettingsPatch(patch: Partial<FilterSettings>): FilterSettings {
  return mergeSettings(DEFAULT_SETTINGS, patch);
}