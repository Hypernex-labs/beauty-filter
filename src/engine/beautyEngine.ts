import type { FilterSettings } from '../types';
import { mergeSettings } from './merge';
import { normalizeSettings } from '../settings/defaults';
import { decodeBitmap, bakePhoto } from './decode';
import { detectFaces, initFaceMesh, setFaceMeshLive } from './faceMesh';
import { buildMasks, stats } from './masks';
import { buildSegImageData, runSelfieSegmentation } from './segmentation';
import {
  FS_BIL,
  FS_BRIGHT,
  FS_COMP,
  FS_DISC,
  FS_DOF,
  FS_DOWN,
  FS_FILM,
  FS_FIN,
  FS_GAUSS,
  FS_GLOB,
  FS_PM,
  FS_WARP,
  VS,
} from './shaders';
import { computeWarp, shapeOn, warpedFaces, type WarpField } from './warp';

type Fbo = { f: WebGLFramebuffer; t: WebGLTexture; w: number; h: number };

type GpuState = {
  w: number;
  h: number;
  tO: WebGLTexture | null;
  tI: WebGLTexture | null;
  tK: WebGLTexture | null;
  tKw: number;
  tKh: number;
  tS?: WebGLTexture | null;
  tD?: WebGLTexture | null;
  bt: Fbo;
  bil: Fbo;
  fx: Fbo;
  gy: Fbo;
  dof: Fbo;
  wp: Fbo;
  fl: Fbo;
  lv: (Fbo | { t: WebGLTexture; w: number; h: number })[];
  blur: Record<string, Fbo>;
  tM?: WebGLTexture;
  tL?: WebGLTexture;
};

type Landmark = { x: number; y: number; z?: number };

type FaceCache = {
  faces: unknown[];
  dw: number;
  dh: number;
};

export type BeautyEngineOptions = {
  canvas?: HTMLCanvasElement;
};

export type RenderFrameOptions = {
  clean?: boolean;
  split?: number;
  maskMode?: boolean;
  /** 按住原圖：split 設為 >1 顯示原圖 */
  holding?: boolean;
};

export class BeautyEngine {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private P: Record<string, WebGLProgram & { u?: Record<string, WebGLUniformLocation | null> }>;
  private src: HTMLCanvasElement;
  private sctx: CanvasRenderingContext2D;
  private dc: HTMLCanvasElement;
  private dctx: CanvasRenderingContext2D;
  private mc: HTMLCanvasElement;
  private mctx: CanvasRenderingContext2D;
  private G: GpuState | null = null;
  private bilDirty = true;
  private maskDirty = false;
  private warpDirty = false;
  private segDirty = false;
  private last: FaceCache | null = null;
  private settings: FilterSettings;
  private W: WarpField | null = null;
  private segRaw: Float32Array | null = null;
  private segFor = -1;
  private imgId = 0;
  private st = {
    w: 0,
    h: 0,
    faceW: 0,
    noFace: 1,
    mean: 0.55,
    wbg: [1, 1, 1] as [number, number, number],
    faces: 0,
  };

  constructor(settings: FilterSettings | Partial<FilterSettings>, options: BeautyEngineOptions = {}) {
    this.settings = normalizeSettings(settings);
    this.canvas = options.canvas ?? document.createElement('canvas');
    const gl = this.canvas.getContext('webgl2', {
      preserveDrawingBuffer: true,
      premultipliedAlpha: false,
      antialias: false,
    });
    if (!gl) throw new Error('WebGL2 is required');
    this.gl = gl;
    this.P = this.initPrograms();
    this.src = document.createElement('canvas');
    this.sctx = this.src.getContext('2d')!;
    this.dc = document.createElement('canvas');
    this.dctx = this.dc.getContext('2d', { willReadFrequently: true })!;
    this.mc = document.createElement('canvas');
    this.mctx = this.mc.getContext('2d', { willReadFrequently: true })!;
  }

  setSettings(s: FilterSettings | Partial<FilterSettings>, opts?: { maskOnly?: boolean }) {
    const prev = this.settings;
    const next = mergeSettings(prev, s as Partial<FilterSettings>);
    this.settings = next;
    if (
      opts?.maskOnly ||
      prev.mask.size !== next.mask.size ||
      prev.mask.feather !== next.mask.feather
    ) {
      this.maskDirty = true;
    }
    if (prev.smooth.rad !== next.smooth.rad) this.bilDirty = true;
    const shapeKeys = ['small', 'slim', 'vline', 'narrow', 'chin', 'eye', 'nose', 'range'] as const;
    if (
      prev.fmaster.op !== next.fmaster.op ||
      shapeKeys.some((k) => prev.shape[k] !== next.shape[k])
    ) {
      this.warpDirty = true;
    }
    if (prev.gdof.edge !== next.gdof.edge) this.segDirty = true;
  }

  getFaces(): number {
    return this.st.faces;
  }

  private initPrograms() {
    const gl = this.gl;
    const prog = (fs: string) => {
      const p = gl.createProgram()!;
      for (const [ty, src] of [
        [gl.VERTEX_SHADER, VS],
        [gl.FRAGMENT_SHADER, fs],
      ] as const) {
        const s = gl.createShader(ty)!;
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
          throw new Error(gl.getShaderInfoLog(s) ?? 'shader compile failed');
        }
        gl.attachShader(p, s);
      }
      gl.bindAttribLocation(p, 0, 'p');
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        throw new Error(gl.getProgramInfoLog(p) ?? 'link failed');
      }
      (p as WebGLProgram & { u: Record<string, WebGLUniformLocation | null> }).u = {};
      return p as WebGLProgram & { u: Record<string, WebGLUniformLocation | null> };
    };
    const P = {
      down: prog(FS_DOWN),
      gauss: prog(FS_GAUSS),
      bil: prog(FS_BIL),
      fin: prog(FS_FIN),
      glob: prog(FS_GLOB),
      comp: prog(FS_COMP),
      bright: prog(FS_BRIGHT),
      film: prog(FS_FILM),
      pm: prog(FS_PM),
      disc: prog(FS_DISC),
      dof: prog(FS_DOF),
      warp: prog(FS_WARP),
    };
    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    return P;
  }

  private mkTex(w: number, h: number, src?: TexImageSource | ImageData, flipY = true) {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [a, v] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ] as const) {
      gl.texParameteri(gl.TEXTURE_2D, a, v);
    }
    if (src) {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flipY);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    return t;
  }

  private uploadTex(
    existing: WebGLTexture | null,
    w: number,
    h: number,
    src: TexImageSource | ImageData,
    prevW = 0,
    prevH = 0,
  ): WebGLTexture {
    const gl = this.gl;
    if (existing && prevW === w && prevH === h) {
      gl.bindTexture(gl.TEXTURE_2D, existing);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      if (src instanceof ImageData) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, src);
      } else {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, src);
      }
      return existing;
    }
    if (existing) gl.deleteTexture(existing);
    return this.mkTex(w, h, src);
  }

  private setCanvasSize(canvas: HTMLCanvasElement, w: number, h: number) {
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  }

  private mkFbo(w: number, h: number): Fbo {
    const gl = this.gl;
    const t = this.mkTex(w, h, undefined, false);
    const f = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { f, t, w, h };
  }

  private freeFbo(x: Fbo | null | undefined) {
    if (!x) return;
    this.gl.deleteFramebuffer(x.f);
    this.gl.deleteTexture(x.t);
  }

  private fboAt(key: string, L: Fbo): Fbo {
    const G = this.G!;
    let f = G.blur[key];
    if (!f || f.w !== L.w || f.h !== L.h) {
      this.freeFbo(f);
      f = G.blur[key] = this.mkFbo(L.w, L.h);
    }
    return f;
  }

  private run(
    p: WebGLProgram & { u?: Record<string, WebGLUniformLocation | null> },
    out: Fbo | null,
    texs: Record<string, WebGLTexture>,
    unis: Record<string, number | number[]>,
  ) {
    const gl = this.gl;
    gl.useProgram(p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, out ? out.f : null);
    gl.viewport(0, 0, out ? out.w : this.canvas.width, out ? out.h : this.canvas.height);
    let i = 0;
    for (const n in texs) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, texs[n]);
      const loc = (p.u![n] ??= gl.getUniformLocation(p, n));
      if (loc) gl.uniform1i(loc, i);
      i++;
    }
    for (const n in unis) {
      const v = unis[n];
      const l = (p.u![n] ??= gl.getUniformLocation(p, n));
      if (!l) continue;
      if (typeof v === 'number') gl.uniform1f(l, v);
      else if (v.length === 2) gl.uniform2f(l, v[0], v[1]);
      else gl.uniform3f(l, v[0], v[1], v[2]);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private ensure(w: number, h: number) {
    if (this.G && this.G.w === w && this.G.h === h) return;
    const gl = this.gl;
    if (this.G) {
      if (this.G.tO) gl.deleteTexture(this.G.tO);
      if (this.G.tK) gl.deleteTexture(this.G.tK);
      if (this.G.tS) gl.deleteTexture(this.G.tS);
      if (this.G.tD) gl.deleteTexture(this.G.tD);
      for (const k of ['bt', 'bil', 'fx', 'gy', 'dof', 'wp', 'fl'] as const) {
        this.freeFbo(this.G[k]);
      }
      for (const f of this.G.lv.slice(1)) {
        if ('f' in f) this.freeFbo(f as Fbo);
      }
      for (const f of Object.values(this.G.blur)) this.freeFbo(f);
    }
    const G: GpuState = {
      w,
      h,
      tO: null,
      tI: null,
      tK: null,
      tKw: 0,
      tKh: 0,
      bt: this.mkFbo(w, h),
      bil: this.mkFbo(w, h),
      fx: this.mkFbo(w, h),
      gy: this.mkFbo(w, h),
      dof: this.mkFbo(w, h),
      wp: this.mkFbo(w, h),
      fl: this.mkFbo(w, h),
      lv: [null as unknown as Fbo],
      blur: {},
    };
    let lw = w;
    let lh = h;
    while (Math.min(lw, lh) >= 16) {
      lw = Math.ceil(lw / 2);
      lh = Math.ceil(lh / 2);
      G.lv.push(this.mkFbo(lw, lh));
    }
    this.G = G;
    this.bilDirty = true;
  }

  private blurLevel(k: number, key: string, st = 1): WebGLTexture {
    const G = this.G!;
    const L = G.lv[k] as Fbo;
    const a = G.blur[key + 'a'];
    const b = G.blur[key];
    if (!a || a.w !== L.w) {
      if (a) this.freeFbo(a);
      if (b) this.freeFbo(b);
      G.blur[key + 'a'] = this.mkFbo(L.w, L.h);
      G.blur[key] = this.mkFbo(L.w, L.h);
      return this.blurLevel(k, key, st);
    }
    let s = L.t;
    for (let i = 0; i < 2; i++) {
      this.run(this.P.gauss, G.blur[key + 'a'], { t: s }, { d: [(st / L.w), 0] });
      this.run(this.P.gauss, G.blur[key], { t: G.blur[key + 'a'].t }, { d: [0, st / L.h] });
      s = G.blur[key].t;
    }
    return s;
  }

  private prep() {
    const G = this.G!;
    const K = G.lv.length - 1;
    const tIn = G.tI ?? G.tO!;
    G.lv[0] = { t: tIn, w: G.w, h: G.h };
    for (let k = 1; k <= K; k++) {
      const s = G.lv[k - 1] as { t: WebGLTexture; w: number; h: number };
      this.run(this.P.down, G.lv[k] as Fbo, { t: s.t }, { px: [1 / s.w, 1 / s.h] });
    }
    const kM = Math.max(1, Math.min(K - 1, Math.round(Math.log2(this.st.faceW / 160))));
    const kL = Math.max(kM + 1, Math.min(K, Math.round(Math.log2(this.st.faceW / 24))));
    G.tM = this.blurLevel(kM, 'm');
    G.tL = this.blurLevel(kL, 'l');
    this.bilDirty = true;
  }

  private bil() {
    const G = this.G!;
    const S = this.settings;
    const src = G.tI ?? G.tO!;
    const r = (this.st.faceW * (0.004 + (0.026 * S.smooth.rad) / 100)) / 8;
    this.run(this.P.bil, G.bt, { t: src }, { d: [r / G.w, 0], sr: 0.08 });
    this.run(this.P.bil, G.bil, { t: G.bt.t }, { d: [0, r / G.h], sr: 0.08 });
    this.bilDirty = false;
  }

  private dofOn(): boolean {
    return !!this.settings.gdof.on && this.settings.gdof.bg > 0;
  }

  private applyWarp() {
    this.warpDirty = false;
    const gl = this.gl;
    const G = this.G!;
    this.W =
      this.last && this.last.faces.length
        ? computeWarp(this.last.faces, this.last.dw, this.last.dh, this.settings)
        : null;
    if (G.tD) {
      gl.deleteTexture(G.tD);
      G.tD = null;
    }
    if (this.W && G.tO) {
      const { w, h, Dx, Dy } = this.W;
      const d = new Float32Array(w * h * 2);
      for (let y = 0; y < h; y++) {
        const ry = h - 1 - y;
        for (let x = 0; x < w; x++) {
          const i = y * w + x;
          const o = (ry * w + x) * 2;
          d[o] = Dx[i] / w;
          d[o + 1] = -Dy[i] / h;
        }
      }
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      for (const [a, v] of [
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
        [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      ] as const) {
        gl.texParameteri(gl.TEXTURE_2D, a, v);
      }
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, w, h, 0, gl.RG, gl.FLOAT, d);
      G.tD = t;
      this.run(this.P.warp, G.wp, { t: G.tO, tD: G.tD }, {});
      G.tI = G.wp.t;
    } else {
      G.tI = G.tO;
    }
  }

  private buildSeg() {
    this.segDirty = false;
    const G = this.G;
    if (!G || !this.segRaw || this.segFor !== this.imgId) return;
    const w = this.last?.dw ?? this.dc.width;
    const h = this.last?.dh ?? this.dc.height;
    const img = buildSegImageData(this.segRaw, w, h, this.settings.gdof.edge, this.W);
    if (G.tS) this.gl.deleteTexture(G.tS);
    G.tS = this.mkTex(w, h, img);
  }

  private remask() {
    this.maskDirty = false;
    if (!this.last?.faces.length || !this.G) return;
    const m = buildMasks(
      this.mctx,
      warpedFaces(this.last.faces, this.W),
      this.last.dw,
      this.last.dh,
      this.settings,
    );
    this.gl.deleteTexture(this.G.tK!);
    this.G.tK = this.mkTex(this.last.dw, this.last.dh, m.img);
    this.G.tKw = this.last.dw;
    this.G.tKh = this.last.dh;
  }

  renderFrame(opts?: RenderFrameOptions) {
    const G = this.G;
    if (!G?.tK) return;
    if (this.warpDirty) {
      this.applyWarp();
      this.prep();
      this.maskDirty = true;
      this.segDirty = true;
    }
    if (this.bilDirty) this.bil();
    if (this.maskDirty) this.remask();
    if (this.segDirty) this.buildSeg();

    const S = this.settings;
    const v = (g: keyof FilterSettings, k: string) =>
      S[g].on ? (S[g][k] as number) / 100 : 0;
    const maskV = !opts?.clean && opts?.maskMode ? 1 : 0;
    const wbg = this.st.wbg.map((x) => 1 + (x - 1) * v('white', 'wb'));

    this.run(
      this.P.fin,
      G.fx,
      {
        tO: G.tI ?? G.tO!,
        tB: G.bil.t,
        tM: G.tM!,
        tL: G.tL!,
        tK: G.tK,
      },
      {
        uFO: S.fmaster.op / 100,
        uMode: maskV,
        uNoFace: this.st.noFace,
        uMean: this.st.mean,
        uWB: wbg,
        lA: v('light', 'amt'),
        lK: S.light.keep / 100,
        dy: v('white', 'dy'),
        mb: v('white', 'mid'),
        pk: v('white', 'pink'),
        sA: v('smooth', 'amt'),
        sT: S.smooth.tex / 100,
        bS: v('blem', 'spot'),
        bR: v('blem', 'red'),
        bD: v('blem', 'dark'),
        oA: v('shine', 'amt'),
        oT: 0.03 + (0.12 * S.shine.thr) / 100,
        pA: v('lip', 'amt'),
        pH: S.lip.hue / 100,
        pE: v('lip', 'even'),
      },
    );

    let top = G.fx.t;
    if (!maskV && this.dofOn() && this.segFor === this.imgId && G.tS) {
      const d = S.gdof;
      const K = G.lv.length - 1;
      const Rb = (d.bg / 100) * 0.03 * Math.max(G.w, G.h);
      this.run(this.P.down, G.lv[1] as Fbo, { t: G.fx.t }, { px: [1 / G.w, 1 / G.h] });
      const shT = this.blurLevel(1, 'sh', 1);
      this.run(this.P.pm, G.gy, { tA: G.fx.t, tS: G.tS }, {});
      const kB = Math.max(1, Math.min(K, Math.round(Math.log2(Rb / 10))));
      const kS = Math.max(1, Math.min(K, Math.round(Math.log2(Rb / 20))));
      let sp: { t: WebGLTexture; w: number; h: number } = { t: G.gy.t, w: G.w, h: G.h };
      for (let i = 1; i <= kB; i++) {
        this.run(this.P.down, G.lv[i] as Fbo, { t: sp.t }, { px: [1 / sp.w, 1 / sp.h] });
        sp = G.lv[i] as Fbo;
      }
      const disc = (k: number, r: number, key: string) => {
        const L = G.lv[k] as Fbo;
        const f = this.fboAt(key, L);
        this.run(this.P.disc, f, { t: L.t }, {
          px: [1 / L.w, 1 / L.h],
          R: Math.max(1, r / 2 ** k),
          bk: d.bokeh / 100,
        });
        return f.t;
      };
      const ds = disc(kS, Rb / 2, 'ds');
      const db = disc(kB, Rb, 'db');
      this.run(
        this.P.dof,
        G.dof,
        { tF: G.fx.t, tS: G.tS, tSh: shT, tB1: ds, tB2: db },
        { sh: d.sharp / 100, grad: d.grad / 100 },
      );
      top = G.dof.t;
    }

    const gu = {
      ex: v('gtone', 'exp'),
      md: v('gtone', 'mid'),
      cn: v('gtone', 'con'),
      sh: v('gtone', 'sh'),
      hl: v('gtone', 'hl'),
      tp: v('gcolor', 'temp'),
      ti: v('gcolor', 'tint'),
      gy: v('gcolor', 'dy'),
      sa: v('gcolor', 'sat'),
      wb: v('gcolor', 'wb'),
    };
    const fv = (k: string) => (S.gfilm.on ? (S.gfilm[k] as number) / 100 : 0);
    const fm = { fd: fv('fade'), shA: fv('shAmt'), hiA: fv('hiAmt') };
    if (
      !maskV &&
      (Object.values(gu).some((x) => x !== 0) || Object.values(fm).some((x) => x !== 0))
    ) {
      this.run(
        this.P.glob,
        G.gy,
        { tA: top, tL: G.tL!, tK: G.tK },
        {
          ...gu,
          ...fm,
          shH: S.gfilm.shHue / 100,
          hiH: S.gfilm.hiHue / 100,
          pr: S.gfilm.prot / 100,
          uNF: this.st.noFace,
          uWB: this.st.wbg.map((x) => 1 + (x - 1) * gu.wb),
        },
      );
      top = G.gy.t;
    }

    const br = v('gblur', 'rad');
    if (!maskV && br > 0) {
      const sig = br ** 1.5 * 0.035 * Math.max(G.w, G.h);
      const K = G.lv.length - 1;
      const k = Math.max(1, Math.min(K, Math.ceil(Math.log2(sig / 6))));
      let s: { t: WebGLTexture; w: number; h: number } = { t: top, w: G.w, h: G.h };
      for (let i = 1; i <= k; i++) {
        this.run(this.P.down, G.lv[i] as Fbo, { t: s.t }, { px: [1 / s.w, 1 / s.h] });
        s = G.lv[i] as Fbo;
      }
      top = this.blurLevel(k, 'g', Math.max(0.3, sig / 2 ** k / 2.5));
    }

    const ha = fv('halo');
    const vg = fv('vig');
    const gr = fv('grain');
    if (!maskV && (ha || vg || gr)) {
      let hT = top;
      if (ha) {
        const K = G.lv.length - 1;
        const sig = (0.008 + (0.05 * S.gfilm.haloR) / 100) * Math.max(G.w, G.h);
        const k = Math.max(1, Math.min(K, Math.ceil(Math.log2(sig / 6))));
        this.run(this.P.bright, G.lv[1] as Fbo, { t: top }, { px: [0.5 / G.w, 0.5 / G.h] });
        let sp = G.lv[1] as Fbo;
        for (let i = 2; i <= k; i++) {
          this.run(this.P.down, G.lv[i] as Fbo, { t: sp.t }, { px: [1 / sp.w, 1 / sp.h] });
          sp = G.lv[i] as Fbo;
        }
        hT = this.blurLevel(k, 'hl', Math.max(0.3, sig / 2 ** k / 2.5));
      }
      this.run(
        this.P.film,
        G.fl,
        { tA: top, tH: hT },
        {
          res: [G.w, G.h],
          ha,
          vg,
          vr: S.gfilm.vigR / 100,
          gr,
          gs: Math.max(
            1,
            (0.5 + (3.5 * S.gfilm.grainS) / 100) * (Math.max(G.w, G.h) / 1600),
          ),
          uH: ha ? 1 : 0,
        },
      );
      top = G.fl.t;
    }

    let uSplit = -1;
    if (!opts?.clean) {
      if (opts?.holding) uSplit = 1.01;
      else if (opts?.split != null && opts.split >= 0) uSplit = opts.split;
    }

    this.run(
      this.P.comp,
      null,
      { tO: G.tO!, tF: G.fx.t, tG: top },
      {
        uSplit,
        uMaskV: maskV,
        uCopy: S.glayer.mode,
        uBlend: S.glayer.blend,
        uGO: S.gmaster.op / 100,
      },
    );
  }

  async processFile(
    file: Blob,
    opts?: { userFlip?: boolean; jpegQuality?: number },
  ): Promise<{ blob: Blob; width: number; height: number; faces: number }> {
    await initFaceMesh();
    const gl = this.gl;
    const cap = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE));
    const { bmp, orient } = await decodeBitmap(file);
    const { w, h } = bakePhoto(bmp, orient, !!opts?.userFlip, cap, this.src);
    bmp.close?.();
    return this.processSourceCanvas(w, h, opts?.jpegQuality ?? 0.92);
  }

  async processSourceElement(
    el: CanvasImageSource,
    w: number,
    h: number,
    opts?: { jpegQuality?: number; runDetect?: boolean },
  ): Promise<{ blob?: Blob; faces: number }> {
    await initFaceMesh();
    this.prepareFrame(el, w, h);
    const faces =
      opts?.runDetect !== false ? await this.detectAndMask(w, h, { track: false }) : this.st.faces;
    this.uploadAndPrep(w, h);
    this.renderFrame({ clean: true });
    let blob: Blob | undefined;
    if (opts?.jpegQuality != null) {
      blob = await new Promise((r) =>
        this.canvas.toBlob((b) => r(b!), 'image/jpeg', opts.jpegQuality),
      );
    }
    this.renderFrame();
    return { blob, faces };
  }

  prepareFrame(el: CanvasImageSource, w: number, h: number) {
    this.setCanvasSize(this.src, w, h);
    this.sctx.setTransform(1, 0, 0, 1, 0, 0);
    this.sctx.drawImage(el, 0, 0, w, h);
  }

  async updateFrame(detect = false) {
    const w = this.src.width;
    const h = this.src.height;
    if (w < 2 || h < 2) return;
    if (detect) await this.detectAndMask(w, h, { track: true });
    else {
      if (this.warpDirty) {
        this.applyWarp();
        this.prep();
      }
    }
    this.uploadAndPrep(w, h);
    this.renderFrame();
  }

  async detectAndMask(
    fullW: number,
    fullH: number,
    opts?: { track?: boolean },
  ): Promise<number> {
    const track = !!opts?.track;
    setFaceMeshLive(track);
    const ds = Math.min(1, (track ? 640 : 1024) / Math.max(fullW, fullH));
    const dw = Math.round(fullW * ds);
    const dh = Math.round(fullH * ds);
    this.setCanvasSize(this.dc, dw, dh);
    this.dctx.drawImage(this.src, 0, 0, dw, dh);
    const faces = (await detectFaces(this.dc)) as Landmark[][];
    this.last = { faces, dw, dh };

    this.imgId++;
    if (this.G?.tS) {
      this.gl.deleteTexture(this.G.tS);
      this.G.tS = null;
    }
    this.segRaw = null;
    this.W = null;

    if (this.dofOn()) {
      this.segRaw = await runSelfieSegmentation(this.dc, this.imgId, () => this.imgId);
      this.segFor = this.segRaw ? this.imgId : -1;
    }

    this.warpDirty = shapeOn(this.settings);
    this.applyWarp();

    if (this.segRaw) this.buildSeg();

    let m = null;
    this.st.noFace = faces.length ? 0 : 1;
    if (faces.length) {
      m = buildMasks(this.mctx, warpedFaces(faces, this.W), dw, dh, this.settings);
      this.st.faceW = m.fw / ds;
    } else {
      this.st.faceW = 0.35 * Math.min(fullW, fullH);
    }
    const s = stats(this.dctx, dw, dh, m);
    this.st.wbg = s.wbg as [number, number, number];
    this.st.mean = s.mean;
    this.st.faces = faces.length;
    this.st.w = fullW;
    this.st.h = fullH;

    if (!this.G) this.ensure(fullW, fullH);
    const G = this.G!;
    G.tK = this.uploadTex(
      G.tK,
      dw,
      dh,
      m ? m.img : new ImageData(dw, dh),
      G.tKw,
      G.tKh,
    );
    G.tKw = dw;
    G.tKh = dh;
    this.maskDirty = false;
    this.bilDirty = true;
    return faces.length;
  }

  uploadAndPrep(w: number, h: number) {
    this.setCanvasSize(this.canvas, w, h);
    this.st.w = w;
    this.st.h = h;
    this.ensure(w, h);
    const G = this.G!;
    G.tO = this.uploadTex(G.tO, w, h, this.src, G.w, G.h);
    if (!G.tI) G.tI = G.tO;
    if (!this.W) G.tI = G.tO;
    this.prep();
  }

  private async processSourceCanvas(w: number, h: number, jpegQuality: number) {
    this.setCanvasSize(this.canvas, w, h);
    this.st.w = w;
    this.st.h = h;
    this.ensure(w, h);
    const G = this.G!;
    G.tO = this.uploadTex(G.tO, w, h, this.src, G.w, G.h);
    await this.detectAndMask(w, h, { track: false });
    this.uploadAndPrep(w, h);
    this.renderFrame({ clean: true });
    const blob = await new Promise<Blob>((r) =>
      this.canvas.toBlob((b) => r(b!), 'image/jpeg', jpegQuality),
    );
    this.renderFrame();
    return { blob, width: w, height: h, faces: this.st.faces };
  }
}