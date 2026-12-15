function isHttpUrl(s: string): boolean {
  return /^https?:\/\//i.test(s);
}

/** 網址下載或直接使用 Blob / File */
export async function toBlob(image: import('./types').ImageInput): Promise<Blob> {
  if (typeof image === 'string') {
    if (!isHttpUrl(image)) {
      throw new Error('圖片網址需為 http(s) URL');
    }
    const res = await fetch(image);
    if (!res.ok) throw new Error(`下載失敗 ${res.status}: ${image}`);
    return await res.blob();
  }
  if (image instanceof Blob) return image;
  throw new Error('不支援的圖片類型');
}

export async function readSize(blob: Blob): Promise<{ width: number; height: number }> {
  if (typeof createImageBitmap === 'undefined') {
    return { width: 0, height: 0 };
  }
  const bmp = await createImageBitmap(blob);
  const size = { width: bmp.width, height: bmp.height };
  bmp.close();
  return size;
}