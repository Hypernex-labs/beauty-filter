export async function readOrient(file: Blob): Promise<number> {
  try {
    const buf = await file.slice(0, 131072).arrayBuffer();
    const v = new DataView(buf);
    if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return 1;
    let p = 2;
    while (p + 4 < v.byteLength) {
      if (v.getUint8(p) !== 0xff) break;
      const m = v.getUint8(p + 1);
      const len = v.getUint16(p + 2);
      if (m === 0xe1 && len >= 8) {
        const s = p + 4;
        if (s + 10 < v.byteLength && v.getUint32(s) === 0x45786966 && v.getUint16(s + 4) === 0) {
          const tiff = s + 6;
          const little = v.getUint16(tiff) === 0x4949;
          const g16 = (o: number) => v.getUint16(o, little);
          const g32 = (o: number) => v.getUint32(o, little);
          const ifd = tiff + g32(tiff + 4);
          if (ifd + 2 > v.byteLength) break;
          const n = g16(ifd);
          for (let i = 0; i < n; i++) {
            const e = ifd + 2 + i * 12;
            if (e + 12 > v.byteLength) break;
            if (g16(e) === 0x0112) return g16(e + 8) || 1;
          }
        }
      }
      if (m === 0xda) break;
      p += 2 + len;
    }
  } catch {
    /* ignore */
  }
  return 1;
}

export function bakePhoto(
  bmp: ImageBitmap,
  orient: number,
  flip: boolean,
  cap: number,
  target: HTMLCanvasElement,
): { w: number; h: number } {
  const ctx = target.getContext('2d')!;
  let o = orient | 0;
  if (o < 1 || o > 8) o = 1;
  if (flip) o = [0, 2, 1, 4, 3, 6, 5, 8, 7][o];
  const rw = bmp.width;
  const rh = bmp.height;
  const swap = o >= 5;
  let w = swap ? rh : rw;
  let h = swap ? rw : rh;
  const sc = Math.min(1, cap / Math.max(w, h));
  w = Math.round(w * sc);
  h = Math.round(h * sc);
  target.width = w;
  target.height = h;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  switch (o) {
    case 2:
      ctx.transform(-1, 0, 0, 1, w, 0);
      break;
    case 3:
      ctx.transform(-1, 0, 0, -1, w, h);
      break;
    case 4:
      ctx.transform(1, 0, 0, -1, 0, h);
      break;
    case 5:
      ctx.transform(0, 1, 1, 0, 0, 0);
      break;
    case 6:
      ctx.transform(0, 1, -1, 0, w, 0);
      break;
    case 7:
      ctx.transform(0, -1, -1, 0, w, h);
      break;
    case 8:
      ctx.transform(0, -1, 1, 0, 0, h);
      break;
  }
  ctx.drawImage(bmp, 0, 0, swap ? h : w, swap ? w : h);
  ctx.restore();
  return { w, h };
}

export async function decodeBitmap(file: Blob): Promise<{ bmp: ImageBitmap; orient: number }> {
  let bmp: ImageBitmap;
  let orient = await readOrient(file);
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'none' });
  } catch {
    try {
      bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      orient = 1;
    } catch {
      bmp = await createImageBitmap(file);
    }
  }
  if (orient >= 5 && bmp.height > bmp.width) orient = 1;
  return { bmp, orient };
}