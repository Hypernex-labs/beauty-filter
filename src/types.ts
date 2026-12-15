/** 與 kbeauty.json / 韓系美顏前處理.html 同結構；各數值多為 0–100，on 為 0 | 1 */
export type FilterGroup = Record<string, number>;

export type FilterSettings = {
  fmaster: FilterGroup;
  shape: FilterGroup;
  mask: FilterGroup;
  light: FilterGroup;
  white: FilterGroup;
  smooth: FilterGroup;
  blem: FilterGroup;
  shine: FilterGroup;
  lip: FilterGroup;
  gmaster: FilterGroup;
  gdof: FilterGroup;
  gtone: FilterGroup;
  gcolor: FilterGroup;
  gblur: FilterGroup;
  gfilm: FilterGroup;
  glayer: FilterGroup;
};

export type ImageInput = string | Blob | File;

export type CreateOptions = {
  /** 自拍水平翻轉（僅在有濾鏡、瀏覽器處理時有效） */
  userFlip?: boolean;
};

export type CreateResult = {
  blob: Blob;
  width: number;
  height: number;
  /** 是否有跑美顏濾鏡 */
  filtered: boolean;
  faces?: number;
};

/** 僅臉部美顏群組（向後相容舊版 JSON） */
export type LegacyFaceFilterSettings = Pick<
  FilterSettings,
  'mask' | 'light' | 'white' | 'smooth' | 'blem' | 'shine' | 'lip'
>;