import type { FilterSettings } from '../types';

const OVAL = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152,
  148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
];
const EYE_R = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246];
const EYE_L = [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466];
const BROW_R = [70, 63, 105, 66, 107, 55, 65, 52, 53, 46];
const BROW_L = [300, 293, 334, 296, 336, 285, 295, 282, 283, 276];
const LIP_O = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146];
const LIP_I = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95];
const LID_R = [33, 7, 163, 144, 145, 153, 154, 155, 133];
const LID_L = [362, 382, 381, 380, 374, 373, 390, 249, 263];

type LM = { x: number; y: number };

const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function path(ctx: CanvasRenderingContext2D, pts: number[][]) {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
  ctx.closePath();
}

function blur(a: Float32Array, w: number, h: number, r: number) {
  r = Math.round(r);
  if (r < 1) return a;
  const t = new Float32Array(a.length);
  const n = 2 * r + 1;
  for (let it = 0; it < 2; it++) {
    for (let y = 0; y < h; y++) {
      const o = y * w;
      let s = 0;
      for (let i = -r; i <= r; i++) s += a[o + Math.min(w - 1, Math.max(0, i))];
      for (let x = 0; x < w; x++) {
        t[o + x] = s / n;
        s += a[o + Math.min(w - 1, x + r + 1)] - a[o + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) s += t[Math.min(h - 1, Math.max(0, i)) * w + x];
      for (let y = 0; y < h; y++) {
        a[y * w + x] = s / n;
        s += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x];
      }
    }
  }
  return a;
}

function layer(
  mctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  fn: () => void,
) {
  mctx.fillStyle = '#000';
  mctx.fillRect(0, 0, w, h);
  mctx.fillStyle = '#fff';
  mctx.strokeStyle = '#fff';
  mctx.lineJoin = 'round';
  fn();
  const d = mctx.getImageData(0, 0, w, h).data;
  const a = new Float32Array(w * h);
  for (let i = 0; i < a.length; i++) a[i] = d[i * 4] / 255;
  return a;
}

export function buildMasks(
  mctx: CanvasRenderingContext2D,
  faces: unknown[],
  w: number,
  h: number,
  settings: FilterSettings,
) {
  const mc = mctx.canvas;
  mc.width = w;
  mc.height = h;
  const F = (faces as LM[][]).map((lm) => {
    const p = lm.map((q) => [q.x * w, q.y * h]);
    return {
      p,
      fw: dist(p[234], p[454]),
      ew: (dist(p[33], p[133]) + dist(p[362], p[263])) / 2,
    };
  });
  const fw = Math.max(...F.map((f) => f.fw));
  const ew = Math.max(...F.map((f) => f.ew));
  const kz = settings.mask.size / 50;
  const fe = settings.mask.feather / 100;
  const big = ({ p }: (typeof F)[0]) => {
    const ip = OVAL.map((i) => p[i]);
    const c = ip.reduce((s, q) => [s[0] + q[0] / ip.length, s[1] + q[1] / ip.length], [0, 0]);
    let u = [p[10][0] - p[152][0], p[10][1] - p[152][1]];
    const ul = Math.hypot(u[0], u[1]);
    u = [u[0] / ul, u[1] / ul];
    const r = [-u[1], u[0]];
    return ip.map((q) => {
      const d = [q[0] - c[0], q[1] - c[1]];
      let x = d[0] * r[0] + d[1] * r[1];
      let y = d[0] * u[0] + d[1] * u[1];
      x *= 1 + 0.1 * kz;
      y *= y > 0 ? 1 + 0.25 * kz : 1 + 0.85 * kz;
      return [c[0] + x * r[0] + y * u[0], c[1] + x * r[1] + y * u[1]];
    });
  };
  const area = layer(mctx, w, h, () => {
    for (const f of F) {
      path(mctx, big(f));
      mctx.fill();
    }
  });
  const prot = layer(mctx, w, h, () => {
    for (const { p, fw: tfw } of F) {
      for (const [ix, lw] of [
        [EYE_R, 0.035],
        [EYE_L, 0.035],
        [BROW_R, 0.025],
        [BROW_L, 0.025],
        [LIP_O, 0.015],
      ] as [number[], number][]) {
        path(
          mctx,
          ix.map((i) => p[i]),
        );
        mctx.fill();
        mctx.lineWidth = tfw * lw;
        mctx.stroke();
      }
      for (const i of [79, 309]) {
        mctx.beginPath();
        mctx.arc(p[i][0], p[i][1], tfw * 0.024, 0, 7);
        mctx.fill();
      }
    }
  });
  const lip = layer(mctx, w, h, () => {
    for (const { p } of F) {
      path(
        mctx,
        LIP_O.map((i) => p[i]),
      );
      mctx.fill();
    }
    mctx.fillStyle = '#000';
    for (const { p } of F) {
      path(
        mctx,
        LIP_I.map((i) => p[i]),
      );
      mctx.fill();
    }
  });
  const eye = layer(mctx, w, h, () => {
    for (const { p, ew: tew } of F) {
      const dn = [p[152][0] - p[10][0], p[152][1] - p[10][1]];
      const dl = Math.hypot(dn[0], dn[1]);
      const v = [dn[0] / dl, dn[1] / dl];
      for (const lid of [LID_R, LID_L]) {
        const pts = lid.map((i) => p[i]);
        const cx = pts.reduce((s, q) => s + q[0], 0) / pts.length;
        const top = pts.map((q) => [q[0] + v[0] * tew * 0.12, q[1] + v[1] * tew * 0.12]);
        const bot = pts
          .map((q) => [cx + (q[0] - cx) * 0.8 + v[0] * tew * 0.62, q[1] + v[1] * tew * 0.62])
          .reverse();
        path(mctx, top.concat(bot));
        mctx.fill();
      }
    }
  });
  const inner = layer(mctx, w, h, () => {
    for (const { p } of F) {
      path(
        mctx,
        OVAL.map((i) => p[i]),
      );
      mctx.fill();
    }
  });
  const oval = Float32Array.from(area);
  blur(area, w, h, fw * (0.03 + 0.13 * fe));
  blur(oval, w, h, fw * (0.06 + 0.16 * fe));
  blur(prot, w, h, fw * 0.02);
  blur(lip, w, h, fw * 0.007);
  blur(eye, w, h, ew * 0.18);
  const skin = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) skin[i] = area[i] * (1 - prot[i]);
  const img = new ImageData(w, h);
  const d = img.data;
  for (let i = 0; i < w * h; i++) {
    d[i * 4] = skin[i] * 255;
    d[i * 4 + 1] = lip[i] * 255;
    d[i * 4 + 2] = eye[i] * 255;
    d[i * 4 + 3] = oval[i] * 255;
  }
  return { img, skin, oval: inner, fw };
}

export type MaskPack = ReturnType<typeof buildMasks>;

function skinLike(r: number, g: number, b: number) {
  const cb = 128 - 43.03 * r - 84.47 * g + 127.5 * b;
  const cr = 128 + 127.5 * r - 106.77 * g - 20.73 * b;
  return cb > 77 && cb < 127 && cr > 133 && cr < 173;
}

export function stats(
  dctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  m: Pick<MaskPack, 'skin' | 'oval'> | null,
) {
  const d = dctx.getImageData(0, 0, w, h).data;
  let R = 0,
    Gs = 0,
    B = 0,
    n = 0,
    fs = 0,
    fn = 0,
    aR = 0,
    aG = 0,
    aB = 0,
    an = 0;
  for (let i = 0; i < w * h; i++) {
    const r = d[i * 4] / 255;
    const g = d[i * 4 + 1] / 255;
    const b = d[i * 4 + 2] / 255;
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    if (l < 0.06 || l > 0.96) continue;
    aR += r;
    aG += g;
    aB += b;
    an++;
    const sk = skinLike(r, g, b);
    if (m) {
      if (m.oval[i] > 0.5 && sk) {
        fs += l;
        fn++;
      }
      if (m.skin[i] < 0.1 && !sk) {
        R += r;
        Gs += g;
        B += b;
        n++;
      }
    } else if (!sk) {
      R += r;
      Gs += g;
      B += b;
      n++;
    } else {
      fs += l;
      fn++;
    }
  }
  if (n < 500) {
    R = aR;
    Gs = aG;
    B = aB;
    n = an;
  }
  const avg = (R + Gs + B) / 3;
  let gains = [avg / R, avg / Gs, avg / B].map((x) => Math.min(1.2, Math.max(0.85, x || 1)));
  const ln = 0.2126 * gains[0] + 0.7152 * gains[1] + 0.0722 * gains[2];
  gains = gains.map((x) => x / ln);
  return { wbg: gains, mean: fn ? Math.min(0.85, (fs / fn) * 1.03) : 0.55 };
}