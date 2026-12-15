import type { FilterSettings } from '../types';

const EYE_R = [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246];
const EYE_L = [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466];

const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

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

export type WarpField = { Dx: Float32Array; Dy: Float32Array; w: number; h: number; lim: number };

type LM = { x: number; y: number; z?: number };

export function shapeOn(S: FilterSettings): boolean {
  return (
    !!S.shape.on &&
    (['small', 'slim', 'vline', 'narrow', 'chin', 'eye', 'nose'] as const).some((k) => S.shape[k] !== 0)
  );
}

export function computeWarp(
  faces: unknown[],
  w: number,
  h: number,
  S: FilterSettings,
): WarpField | null {
  if (!shapeOn(S) || !(faces as LM[][]).length) return null;
  const k = S.fmaster.op / 100;
  if (k <= 0) return null;
  const A: Record<string, number> = {};
  for (const x of ['small', 'slim', 'vline', 'narrow', 'chin', 'eye', 'nose'] as const) {
    A[x] = (S.shape[x] / 100) * k;
  }
  const rs = 0.6 + (0.8 * S.shape.range) / 100;
  const n = w * h;
  const Dx = new Float32Array(n);
  const Dy = new Float32Array(n);
  const ax = new Float32Array(n);
  const ay = new Float32Array(n);
  const af = new Float32Array(n);

  const group = (list: number[][]) => {
    let x0 = w,
      y0 = h,
      x1 = 0,
      y1 = 0;
    for (const [cx, cy, tx0, ty0, r] of list) {
      let tx = tx0,
        ty = ty0;
      const tl = Math.hypot(tx, ty);
      if (tl < 1e-3 || r < 2) continue;
      const kk = Math.min(1, (0.3 * r) / tl);
      tx *= kk;
      ty *= kk;
      const t2 = tx * tx + ty * ty;
      const r2 = r * r;
      const xa = Math.max(0, Math.floor(cx - r));
      const xb = Math.min(w - 1, Math.ceil(cx + r));
      const ya = Math.max(0, Math.floor(cy - r));
      const yb = Math.min(h - 1, Math.ceil(cy + r));
      x0 = Math.min(x0, xa);
      x1 = Math.max(x1, xb);
      y0 = Math.min(y0, ya);
      y1 = Math.max(y1, yb);
      for (let y = ya; y <= yb; y++) {
        for (let x = xa; x <= xb; x++) {
          const d2 = (x - cx) ** 2 + (y - cy) ** 2;
          if (d2 >= r2) continue;
          const q = r2 - d2;
          const f = (q / (q + t2)) ** 2;
          const i = y * w + x;
          ax[i] += f * tx;
          ay[i] += f * ty;
          af[i] += f;
        }
      }
    }
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * w + x;
        if (af[i] > 0) {
          const m = Math.max(1, af[i]);
          Dx[i] -= ax[i] / m;
          Dy[i] -= ay[i] / m;
          ax[i] = ay[i] = af[i] = 0;
        }
      }
    }
  };

  for (const lm of faces as LM[][]) {
    const p = lm.map((q) => [q.x * w, q.y * h]);
    const fw = dist(p[234], p[454]);
    const fh = dist(p[10], p[152]);
    let u = [p[10][0] - p[152][0], p[10][1] - p[152][1]];
    const ul = Math.hypot(u[0], u[1]);
    u = [u[0] / ul, u[1] / ul];
    const r = [-u[1], u[0]];
    const pr = (a: number[], b: number[]) => (a[0] - b[0]) * r[0] + (a[1] - b[1]) * r[1];
    const mid = [(p[234][0] + p[454][0]) / 2, (p[234][1] + p[454][1]) / 2];
    const dl = Math.abs(pr(p[1], p[234]));
    const dr = Math.abs(pr(p[454], p[1]));
    const dm = (dl + dr) / 2 || 1;
    const side = (c: number[]) => {
      const sg = Math.sign(pr(c, mid)) || 1;
      const vis = Math.pow(Math.min(1, Math.max(0.3, (pr(c, mid) < 0 ? dl : dr) / dm)), 1.5);
      return [-sg, vis] as const;
    };
    const inward = (ids: number[], ws: number[], amt: number, rad: number, up = 0) =>
      ids.map((id, j) => {
        const c = p[id];
        const [sg, vis] = side(c);
        const m = amt * ws[j % ws.length] * vis;
        return [c[0], c[1], (r[0] * sg + u[0] * up) * m, (r[1] * sg + u[1] * up) * m, rad] as number[];
      });
    if (A.slim) {
      group(
        inward(
          [234, 93, 132, 58, 172, 136, 150, 149, 176, 454, 323, 361, 288, 397, 365, 379, 378, 400],
          [0.5, 0.8, 1, 1, 1, 0.8, 0.6, 0.4, 0.3],
          fw * 0.05 * A.slim,
          fw * 0.22 * rs,
        ),
      );
    }
    if (A.narrow) {
      group(inward([127, 234, 93, 356, 454, 323], [0.7, 1, 0.7], fw * 0.035 * A.narrow, fw * 0.2 * rs));
    }
    if (A.vline) {
      group(
        inward(
          [172, 136, 150, 149, 176, 148, 397, 365, 379, 378, 400, 377],
          [1, 1, 0.8, 0.6, 0.4, 0.2],
          fw * 0.045 * A.vline,
          fw * 0.18 * rs,
          0.35,
        ),
      );
    }
    if (A.chin) {
      group(
        [
          [152, 1],
          [148, 0.7],
          [377, 0.7],
          [176, 0.4],
          [400, 0.4],
        ].map(([id, wt]) => [
          p[id][0],
          p[id][1],
          -u[0] * fh * 0.05 * A.chin * wt,
          -u[1] * fh * 0.05 * A.chin * wt,
          fw * 0.25 * rs,
        ]),
      );
    }
    if (A.nose) {
      const nc = p[4];
      group(
        [
          [129, 1],
          [358, 1],
          [98, 0.6],
          [327, 0.6],
        ].map(([id, wt]) => {
          const c = p[id];
          const sg = -Math.sign(pr(c, nc)) || 1;
          const m = fw * 0.025 * A.nose * wt;
          return [c[0], c[1], r[0] * sg * m, r[1] * sg * m, fw * 0.08 * rs];
        }),
      );
    }
    if (A.small) {
      const c = p[1];
      const rad = Math.max(fw, fh) * 0.95 * rs;
      const a = 0.13 * A.small;
      const xa = Math.max(0, Math.floor(c[0] - rad));
      const xb = Math.min(w - 1, Math.ceil(c[0] + rad));
      const ya = Math.max(0, Math.floor(c[1] - rad));
      const yb = Math.min(h - 1, Math.ceil(c[1] + rad));
      for (let y = ya; y <= yb; y++) {
        for (let x = xa; x <= xb; x++) {
          const dx = x - c[0];
          const dy = y - c[1];
          const d = Math.hypot(dx, dy) / rad;
          if (d >= 1) continue;
          const g = a * (1 - d * d) ** 2;
          const i = y * w + x;
          Dx[i] += dx * g;
          Dy[i] += dy * g;
        }
      }
    }
    if (A.eye) {
      const ec = (ring: number[], iris: number) =>
        lm.length > iris
          ? p[iris]
          : ring.reduce((s, i) => [s[0] + p[i][0] / ring.length, s[1] + p[i][1] / ring.length], [0, 0]);
      for (const [ring, iris] of [
        [EYE_R, 468],
        [EYE_L, 473],
      ] as const) {
        const c = ec(ring, iris);
        const ew = dist(p[ring === EYE_R ? 33 : 362], p[ring === EYE_R ? 133 : 263]);
        const rad = ew * 0.85 * rs;
        const a = 0.22 * A.eye;
        const [, vis] = side(c);
        const aa = a * vis;
        const xa = Math.max(0, Math.floor(c[0] - rad));
        const xb = Math.min(w - 1, Math.ceil(c[0] + rad));
        const ya = Math.max(0, Math.floor(c[1] - rad));
        const yb = Math.min(h - 1, Math.ceil(c[1] + rad));
        for (let y = ya; y <= yb; y++) {
          for (let x = xa; x <= xb; x++) {
            const dx = x - c[0];
            const dy = y - c[1];
            const d = Math.hypot(dx, dy) / rad;
            if (d >= 1) continue;
            const sc = 1 - aa * (1 - d * d) ** 2;
            const i = y * w + x;
            Dx[i] += dx * (sc - 1);
            Dy[i] += dy * (sc - 1);
          }
        }
      }
    }
  }
  let fwm = 0;
  for (const lm of faces as LM[][]) {
    fwm = Math.max(fwm, dist([lm[234].x * w, lm[234].y * h], [lm[454].x * w, lm[454].y * h]));
  }
  blur(Dx, w, h, fwm * 0.025);
  blur(Dy, w, h, fwm * 0.025);
  const minDet = (sc: number) => {
    let m = 1;
    for (let y = 1; y < h - 1; y += 1) {
      for (let x = 1; x < w - 1; x += 1) {
        const i = y * w + x;
        if (Dx[i] === 0 && Dy[i] === 0) continue;
        const a = 1 + (sc * (Dx[i + 1] - Dx[i - 1])) / 2;
        const b = (sc * (Dx[i + w] - Dx[i - w])) / 2;
        const c = (sc * (Dy[i + 1] - Dy[i - 1])) / 2;
        const d = 1 + (sc * (Dy[i + w] - Dy[i - w])) / 2;
        const v = a * d - b * c;
        if (v < m) m = v;
      }
    }
    return m;
  };
  let lim = 1;
  if (minDet(1) < 0.45) {
    let lo = 0,
      hi = 1;
    for (let k = 0; k < 7; k++) {
      const md = (lo + hi) / 2;
      if (minDet(md) < 0.45) hi = md;
      else lo = md;
    }
    lim = lo;
    for (let i = 0; i < w * h; i++) {
      Dx[i] *= lim;
      Dy[i] *= lim;
    }
  }
  return { Dx, Dy, w, h, lim };
}

function sampleD(W: WarpField, x: number, y: number) {
  const xi = Math.max(0, Math.min(W.w - 1, Math.round(x)));
  const yi = Math.max(0, Math.min(W.h - 1, Math.round(y)));
  const i = yi * W.w + xi;
  return [W.Dx[i], W.Dy[i]] as const;
}

export function warpedFaces(faces: unknown[], W: WarpField | null): unknown[] {
  if (!W) return faces;
  return (faces as LM[][]).map((lm) =>
    lm.map((q) => {
      const sx = q.x * W.w;
      const sy = q.y * W.h;
      let x = sx;
      let y = sy;
      for (let k = 0; k < 4; k++) {
        const d = sampleD(W, x, y);
        x = sx - d[0];
        y = sy - d[1];
      }
      return { x: x / W.w, y: y / W.h, z: q.z };
    }),
  );
}

export function warpArr(a: Float32Array, w: number, h: number, W: WarpField | null): Float32Array {
  if (!W) return a;
  const o = new Float32Array(a.length);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const sx = Math.max(0, Math.min(w - 1.001, x + W.Dx[i]));
      const sy = Math.max(0, Math.min(h - 1.001, y + W.Dy[i]));
      const x0 = sx | 0;
      const y0 = sy | 0;
      const fx = sx - x0;
      const fy = sy - y0;
      const j = y0 * w + x0;
      o[i] =
        (a[j] * (1 - fx) + a[j + 1] * fx) * (1 - fy) +
        (a[j + w] * (1 - fx) + a[j + w + 1] * fx) * fy;
    }
  }
  return o;
}