import type { FilterSettings } from '../types';

/** 與 韓系美顏前處理.html GROUPS 預設值一致 */
export const DEFAULT_SETTINGS: FilterSettings = {
  fmaster: { on: 1, op: 100 },
  shape: { on: 1, small: 0, slim: 0, vline: 0, narrow: 0, chin: 0, eye: 0, nose: 0, range: 50 },
  mask: { on: 1, size: 50, feather: 70 },
  light: { on: 1, amt: 40, keep: 50 },
  white: { on: 1, wb: 30, dy: 40, mid: 30, pink: 20 },
  smooth: { on: 1, amt: 50, rad: 45, tex: 50 },
  blem: { on: 1, spot: 50, red: 30, dark: 40 },
  shine: { on: 1, amt: 40, thr: 50 },
  lip: { on: 1, amt: 30, hue: 30, even: 30 },
  gmaster: { on: 1, op: 100 },
  gdof: { on: 1, bg: 0, sharp: 0, edge: 40, bokeh: 30, grad: 0 },
  gtone: { on: 1, exp: 0, mid: 0, con: 0, sh: 0, hl: 0 },
  gcolor: { on: 1, wb: 0, temp: 0, tint: 0, dy: 0, sat: 0 },
  gblur: { on: 1, rad: 0 },
  gfilm: {
    on: 1,
    fade: 0,
    shHue: 53,
    shAmt: 0,
    hiHue: 8,
    hiAmt: 0,
    prot: 60,
    halo: 0,
    haloR: 50,
    vig: 0,
    vigR: 50,
    grain: 0,
    grainS: 30,
  },
  glayer: { on: 1, mode: 0, blend: 0 },
};

export type SettingRange = [number, number];

/** 各滑桿／選單合法範圍（min 可為負，如 chin / gtone） */
export const SETTING_RANGES: Record<keyof FilterSettings, Record<string, SettingRange>> = {
  fmaster: { on: [0, 1], op: [0, 100] },
  shape: {
    on: [0, 1],
    small: [0, 100],
    slim: [0, 100],
    vline: [0, 100],
    narrow: [0, 100],
    chin: [-100, 100],
    eye: [0, 100],
    nose: [0, 100],
    range: [0, 100],
  },
  mask: { on: [0, 1], size: [0, 100], feather: [0, 100] },
  light: { on: [0, 1], amt: [0, 100], keep: [0, 100] },
  white: { on: [0, 1], wb: [0, 100], dy: [0, 100], mid: [0, 100], pink: [0, 100] },
  smooth: { on: [0, 1], amt: [0, 100], rad: [0, 100], tex: [0, 100] },
  blem: { on: [0, 1], spot: [0, 100], red: [0, 100], dark: [0, 100] },
  shine: { on: [0, 1], amt: [0, 100], thr: [0, 100] },
  lip: { on: [0, 1], amt: [0, 100], hue: [0, 100], even: [0, 100] },
  gmaster: { on: [0, 1], op: [0, 100] },
  gdof: { on: [0, 1], bg: [0, 100], sharp: [-100, 100], edge: [0, 100], bokeh: [0, 100], grad: [0, 100] },
  gtone: { on: [0, 1], exp: [-100, 100], mid: [-100, 100], con: [-100, 100], sh: [0, 100], hl: [0, 100] },
  gcolor: { on: [0, 1], wb: [0, 100], temp: [-100, 100], tint: [-100, 100], dy: [0, 100], sat: [-100, 100] },
  gblur: { on: [0, 1], rad: [0, 100] },
  gfilm: {
    on: [0, 1],
    fade: [0, 100],
    shHue: [0, 100],
    shAmt: [0, 100],
    hiHue: [0, 100],
    hiAmt: [0, 100],
    prot: [0, 100],
    halo: [0, 100],
    haloR: [0, 100],
    vig: [0, 100],
    vigR: [0, 100],
    grain: [0, 100],
    grainS: [0, 100],
  },
  glayer: { on: [0, 1], mode: [0, 1], blend: [0, 5] },
};

export function normalizeSettings(patch: Partial<FilterSettings> | FilterSettings): FilterSettings {
  const o = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as FilterSettings;
  for (const g of Object.keys(patch) as (keyof FilterSettings)[]) {
    const pg = patch[g];
    if (!pg || !o[g]) continue;
    const ranges = SETTING_RANGES[g];
    for (const k of Object.keys(pg)) {
      if (!(k in o[g])) continue;
      const v = pg[k];
      if (typeof v !== 'number') continue;
      const r = k === 'on' ? ([0, 1] as SettingRange) : ranges[k];
      if (!r) continue;
      (o[g] as Record<string, number>)[k] = Math.max(r[0], Math.min(r[1], Math.round(v)));
    }
  }
  return o;
}