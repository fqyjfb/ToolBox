import React, { useEffect, useRef } from 'react';
import { clamp, mulberry32, chapterFloat, getChapterMetrics, getScroller, getSceneRoot, isCoarsePointer, setSkyVars, clearStageVars, sizeCanvas, stormAt, clearAt, type SkyStops, type HazeStops } from '../stageUtils';
import './StormStage.css';

interface StormStageProps {
  /** 仅当整数章节变化时回调，供章节导航 aria-current 使用 */
  onActiveChapterChange?: (active: number) => void;
  /** 手机端降低画布分辨率与几何密度，Web / 桌面端保持默认 1 */
  densityScale?: number;
}

type RGB = [number, number, number];
interface Point { x: number; y: number; }
interface LeafCluster { r1: number; r2: number; styleIdx: number; }
interface Branch { x0: number; y0: number; x1: number; y1: number; ang: number; level: number; w: number; clusters?: LeafCluster[]; }
interface Tree { branches: Branch[]; phase: number; freq: number; lean: number; }
interface TreeItem { x: number; y: number; tree: Tree; }
interface ForestCfg { n: number; hMin: number; hMax: number; base: number; col: RGB; alpha: number; sway: number; depth: number; }
interface ForestLayer { cfg: ForestCfg; trees: TreeItem[]; strokeStyle: string; leafStyles: string[]; }
interface Leaf { x: number; y: number; vx: number; vy: number; r: number; ph: number; a: number; }
interface RidgeCfg { base: number; amp: number; col: RGB; alpha: number; freq: number; phase: number; }
interface Ridge { cfg: RidgeCfg; pts: Point[]; }
interface Bird { x: number; y: number; size: number; vx: number; ph: number; flap: number; a: number; }
interface Bolt { main: Point[]; forks: Point[][]; age: number; dur: number; flicker: number[]; }
interface Ripple { x: number; y: number; age: number; max: number; }
interface TexCache { key: string; canvas: HTMLCanvasElement; }
interface BeamTex { key: string; main: HTMLCanvasElement; side: HTMLCanvasElement; }

/* 序章阴郁将雨 → 云涌压城 → 骤雨倾盆 → 雷鸣裂空 → 雨霁微光 */
const SKY: SkyStops = [
  [[9, 16, 26], [17, 29, 42], [30, 45, 58]],
  [[8, 14, 24], [14, 24, 36], [24, 36, 48]],
  [[7, 12, 20], [12, 20, 31], [20, 30, 42]],
  [[5, 9, 17], [10, 17, 28], [18, 27, 40]],
  [[14, 22, 34], [28, 42, 56], [48, 64, 76]],
];
const HAZE_NEUTRAL: HazeStops = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
const FOREST_CFG: ForestCfg[] = [
  { n: 26, hMin: .14, hMax: .24, base: .78, col: [28, 44, 58], alpha: .82, sway: .55, depth: 2 },
  { n: 20, hMin: .22, hMax: .36, base: .86, col: [16, 28, 40], alpha: .94, sway: 1.0, depth: 3 },
  { n: 14, hMin: .34, hMax: .54, base: .96, col: [8, 15, 24], alpha: 1.0, sway: 1.5, depth: 3 },
];
const RIDGE_CFG: RidgeCfg[] = [
  { base: .60, amp: .085, col: [24, 39, 54], alpha: .72, freq: 3.0, phase: 1.1 },
  { base: .66, amp: .070, col: [16, 28, 41], alpha: .84, freq: 4.4, phase: 2.7 },
  { base: .72, amp: .055, col: [10, 18, 28], alpha: .94, freq: 5.8, phase: 4.3 },
];
const LEAF_STYLE_BUCKETS = 256;
const DUST_SEEDS = Array.from({ length: 18 }, (_, d) => ({
  h1: hash01(d * 17.3 + 5),
  h2: hash01(d * 31.7 + 9),
  h3: hash01(d * 53.1 + 2),
}));
const boltSeedRnd = mulberry32(0x57a17);
let cloudTexCache: TexCache | null = null;
let beamTexCache: BeamTex | null = null;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function hash01(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/* 值噪声 + FBM：乌云密度场与山脊起伏 */
function vnoise(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash01(xi * 127.1 + yi * 311.7);
  const b = hash01((xi + 1) * 127.1 + yi * 311.7);
  const c = hash01(xi * 127.1 + (yi + 1) * 311.7);
  const d = hash01((xi + 1) * 127.1 + (yi + 1) * 311.7);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(x: number, y: number, oct: number): number {
  let s = 0;
  let amp = .5;
  let f = 1;
  let norm = 0;
  for (let i = 0; i < oct; i++) {
    s += vnoise(x * f, y * f) * amp;
    norm += amp;
    f *= 2;
    amp *= .5;
  }
  return s / norm;
}

/* 模块级确定性云贴图：key 含尺寸与种子，挂载 / resize 不再重算 FBM */
function getCloudTex(w: number, h: number, seed = 0): HTMLCanvasElement {
  const key = `${w}x${h}@${seed}`;
  if (cloudTexCache?.key === key) return cloudTexCache.canvas;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const data = img.data;
  const ox = seed * 13.7;
  const oy = seed * 7.3;
  for (let y = 0; y < h; y++) {
    const ny = y / h;
    for (let x = 0; x < w; x++) {
      const nx = x / w;
      const warp = fbm(nx * 3.1 + 4.2 + ox, ny * 3.1 + 2.7 + oy, 3);
      const n = fbm(nx * 4.6 + warp * .9 + ox, ny * 4.6 - warp * .7 + oy, 4);
      const n2 = fbm(nx * 9.2 - 3.1 + ox, ny * 9.2 + 1.4 + oy, 3);
      /* 上缘翻卷浓密、下缘渐散的积雨云密度 */
      const band = clamp((.78 - ny) / .78, 0, 1);
      const a = clamp((n * 1.1 + n2 * .35 - .36) * band * 1.7, 0, 1);
      const shade = clamp(n * .8 + n2 * .2, 0, 1);
      const idx = (y * w + x) * 4;
      data[idx] = Math.round(lerp(26, 92, shade));
      data[idx + 1] = Math.round(lerp(38, 108, shade));
      data[idx + 2] = Math.round(lerp(52, 126, shade));
      data[idx + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  cloudTexCache = { key, canvas };
  return canvas;
}

/* 终章丁达尔光柱：一次性预渲染模糊(22px)贴图，透明度曲线改由 globalAlpha 驱动 */
function getBeamTex(w: number, h: number): BeamTex {
  const key = `${w}x${h}@blur22`;
  if (beamTexCache?.key === key) return beamTexCache;
  const make = (draw: (ctx: CanvasRenderingContext2D) => void): HTMLCanvasElement => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.filter = 'blur(22px)';
      draw(ctx);
      ctx.filter = 'none';
    }
    return canvas;
  };
  const main = make((ctx) => {
    const lg = ctx.createLinearGradient(w * .78, -h * .08, w * .62, h * .95);
    lg.addColorStop(0, 'rgba(220,240,255,0.220)');
    lg.addColorStop(.45, 'rgba(186,222,246,0.120)');
    lg.addColorStop(1, 'rgba(150,196,226,0)');
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.moveTo(w * .74, -h * .10);
    ctx.lineTo(w * .82, -h * .10);
    ctx.lineTo(w * .76, h * .96);
    ctx.lineTo(w * .54, h * .96);
    ctx.closePath();
    ctx.fill();
  });
  const side = make((ctx) => {
    const lg = ctx.createLinearGradient(w * .88, -h * .08, w * .80, h * .78);
    lg.addColorStop(0, 'rgba(226,244,255,0.130)');
    lg.addColorStop(1, 'rgba(150,196,226,0)');
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.moveTo(w * .86, -h * .10);
    ctx.lineTo(w * .90, -h * .10);
    ctx.lineTo(w * .86, h * .80);
    ctx.lineTo(w * .76, h * .80);
    ctx.closePath();
    ctx.fill();
  });
  beamTexCache = { key, main, side };
  return beamTexCache;
}

/* 单棵树的骨架：主干 + 对称/错落分枝，风力下顶端位移与高度平方成正比 */
function buildTree(rnd: () => number, h: number, depth: number, density: number): Tree {
  const branches: Branch[] = [];
  const grow = (x0: number, y0: number, len: number, ang: number, level: number) => {
    branches.push({
      x0, y0, x1: x0 + Math.sin(ang) * len, y1: y0 - Math.cos(ang) * len,
      ang, level, w: Math.max(.6, (depth - level) * 1.15),
    });
    if (level <= 0) return;
    const n = level >= 2 ? 2 : (rnd() < .7 ? 2 : 1);
    for (let i = 0; i < n; i++) {
      const side = (i - (n - 1) / 2) * 2 + (rnd() - .5) * .6;
      grow(
        x0 + Math.sin(ang) * len,
        y0 - Math.cos(ang) * len,
        len * (.62 + rnd() * .16),
        ang + side * (.32 + rnd() * .22),
        level - 1,
      );
    }
  };
  grow(0, 0, h * .40, (rnd() - .5) * .10, depth);
  const phase = rnd() * 6.283;
  /* 叶簇哈希只依赖 (phase, 枝序号, 簇序号)，建树时一次预计算 */
  for (let i = 0; i < branches.length; i++) {
    const B = branches[i];
    if (B.level > 1) continue;
    const full = B.level === 0 ? 5 : 3;
    const n = density < 1 ? Math.max(1, Math.round(full * density)) : full;
    const clusters: LeafCluster[] = [];
    for (let j = 0; j < n; j++) {
      const r1 = hash01(phase * 97 + i * 13 + j * 7);
      clusters.push({
        r1,
        r2: hash01(phase * 53 + i * 29 + j * 17),
        styleIdx: clamp(Math.floor(r1 * LEAF_STYLE_BUCKETS), 0, LEAF_STYLE_BUCKETS - 1),
      });
    }
    B.clusters = clusters;
  }
  return { branches, phase, freq: .9 + rnd() * .6, lean: (rnd() - .5) * .12 };
}

function subdivide(pts: Point[], disp: number, rnd: () => number): Point[] {
  const out: Point[] = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    out.push(
      { x: (a.x + b.x) / 2 + (rnd() - .5) * disp, y: (a.y + b.y) / 2 + (rnd() - .5) * disp * .35 },
      b,
    );
  }
  return out;
}

/* 递归中点位移生成主干与 2~3 条分叉，起点偏向画面两侧避开中央卡片 */
function makeBolt(bw: number, bh: number): Bolt {
  const rnd = mulberry32(Math.floor(boltSeedRnd() * 1e6));
  const side = rnd() < .5 ? -1 : 1;
  const x0 = bw * (.5 + side * (.28 + rnd() * .16));
  const y0 = bh * (.02 + rnd() * .08);
  const x1 = x0 + (rnd() - .5) * bw * .12;
  const y1 = bh * (.62 + rnd() * .18);
  let main: Point[] = [{ x: x0, y: y0 }, { x: x1, y: y1 }];
  for (let k = 0; k < 5; k++) main = subdivide(main, bw * .09 / (k + 1), rnd);
  const forks: Point[][] = [];
  for (let f = 0; f < 3; f++) {
    const idx = Math.floor(main.length * (.25 + rnd() * .55));
    const p = main[idx];
    const dir = rnd() < .5 ? -1 : 1;
    let branch: Point[] = [
      p,
      { x: p.x + dir * bw * (.06 + rnd() * .12), y: Math.min(bh * .88, p.y + bh * (.16 + rnd() * .2)) },
    ];
    for (let j = 0; j < 3; j++) branch = subdivide(branch, bw * .04 / (j + 1), rnd);
    forks.push(branch);
  }
  return { main, forks, age: 0, dur: .42, flicker: [1, .25, .9, .12, .65] };
}

/** 风暴舞台：翻卷乌云 → 三层林海与远山 → 分形闪电 → 雨雾 / 雨霁微光，与雪镜共用 snow.min.js 雨幕 */
const StormStage: React.FC<StormStageProps> = ({ onActiveChapterChange, densityScale = 1 }) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const cloudsRef = useRef<HTMLCanvasElement>(null);
  const forestRef = useRef<HTMLCanvasElement>(null);
  const boltsRef = useRef<HTMLCanvasElement>(null);
  const mistRef = useRef<HTMLCanvasElement>(null);
  const callbackRef = useRef(onActiveChapterChange);
  callbackRef.current = onActiveChapterChange;

  useEffect(() => {
    const stage = stageRef.current;
    const root = getSceneRoot(stage);
    if (!root || !stage) return;
    const scroller = getScroller(stage);
    const reducedMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reduced = reducedMQ.matches;

    const density = densityScale < 1 ? clamp(densityScale, .35, 1) : 1;
    const dprCap = density < 1 ? 1.5 : 2;
    const scaleN = (n: number) => Math.max(1, Math.round(n * density));
    const maxRipples = density < 1 ? Math.max(8, Math.round(28 * density)) : 28;
    const animRnd = mulberry32(20261230);
    const cloudTex = getCloudTex(300, 180);
    let cctx: CanvasRenderingContext2D | null = null;
    let fctx: CanvasRenderingContext2D | null = null;
    let bctx: CanvasRenderingContext2D | null = null;
    let mctx: CanvasRenderingContext2D | null = null;
    let vw = window.innerWidth;
    let vh = window.innerHeight;
    let forestLayers: ForestLayer[] = [];
    let lastForestStyleKey = '';
    let leaves: Leaf[] = [];
    let ridges: Ridge[] = [];
    let birds: Bird[] = [];
    let ripples: Ripple[] = [];
    let bolt: Bolt | null = null;
    let boltsDrawn = false;
    let nextBolt = 2.2;
    let flash = 0;
    let lastFlashStr = '';
    let storm = 0;
    let clearAmt = 0;

    let ptrX = 0;
    let ptx = 0;
    let scrollP = 0;
    let sp = 0;
    let gust = 0;
    let nextGust = 2.5;
    let loopRafId = 0;
    let scrollRafId = 0;
    let lastT = 0;
    let ticking = false;
    let resizeTimer = 0;
    let lastKey = '';
    let lastActive = -1;

    const resizeCanvases = () => {
      vw = window.innerWidth;
      vh = window.innerHeight;
      cctx = sizeCanvas(cloudsRef.current, dprCap);
      fctx = sizeCanvas(forestRef.current, dprCap);
      bctx = sizeCanvas(boltsRef.current, dprCap);
      mctx = sizeCanvas(mistRef.current, dprCap);
      /* 画布重设尺寸会重置 2D 上下文状态，线帽 / 线连接只需在此设一次 */
      if (fctx) fctx.lineCap = 'round';
      if (bctx) {
        bctx.lineCap = 'round';
        bctx.lineJoin = 'round';
      }
    };

    const buildForest = () => {
      forestLayers = FOREST_CFG.map((cfg, L) => {
        const rnd = mulberry32(1700 + L * 131);
        const trees: TreeItem[] = [];
        const n = density < 1 ? scaleN(cfg.n) : cfg.n;
        const span = Math.max(1, n - 1);
        const depth = density < 1 ? Math.max(1, cfg.depth - 1) : cfg.depth;
        for (let i = 0; i < n; i++) {
          trees.push({
            x: (i + (rnd() - .5) * .7) / span * vw * 1.16 - vw * .08,
            y: vh * cfg.base + (rnd() - .5) * vh * .03,
            tree: buildTree(rnd, vh * lerp(cfg.hMin, cfg.hMax, rnd()), depth, density),
          });
        }
        return { cfg, trees, strokeStyle: '', leafStyles: new Array(LEAF_STYLE_BUCKETS) };
      });
      const lr = mulberry32(8841);
      leaves = [];
      for (let k = 0; k < scaleN(26); k++) {
        leaves.push({
          x: lr() * vw, y: vh * (.55 + lr() * .45),
          vx: 40 + lr() * 90, vy: -8 + lr() * 22,
          r: 1.4 + lr() * 2.4, ph: lr() * 6.283, a: .18 + lr() * .34,
        });
      }
      ridges = RIDGE_CFG.map((cfg) => {
        const pts: Point[] = [];
        const n = density < 1 ? Math.max(24, Math.round(96 * density)) : 96;
        for (let i = 0; i <= n; i++) {
          const u = i / n;
          const relief = fbm(u * cfg.freq + cfg.phase, cfg.phase, 4) * .78
            + Math.sin(u * cfg.freq * 2.1 + cfg.phase) * .14
            + Math.sin(u * cfg.freq * 4.7) * .05 - .45;
          pts.push({ x: u * 1.2 - .1, y: cfg.base - relief * cfg.amp * 2 });
        }
        return { cfg, pts };
      });
      const br = mulberry32(6103);
      birds = [];
      for (let b = 0; b < 9; b++) {
        birds.push({
          x: br() * vw, y: vh * (.30 + br() * .24),
          size: 8 + br() * 6, vx: 24 + br() * 32,
          ph: br() * 6.283, flap: 5 + br() * 4, a: .42 + br() * .30,
        });
      }
      lastForestStyleKey = '';
    };

    /* 按层缓存笔画 / 簇叶基色串，仅在闪电强度变化时插值一次 */
    const syncForestStyles = (fl: number) => {
      const key = fl > .02 ? fl.toFixed(3) : 'base';
      if (key === lastForestStyleKey) return;
      lastForestStyleKey = key;
      const light = key === 'base' ? 0 : fl;
      for (const layer of forestLayers) {
        const C = layer.cfg;
        const col: RGB = light > 0
          ? [
            Math.round(lerp(C.col[0], 150, light * .75)),
            Math.round(lerp(C.col[1], 190, light * .75)),
            Math.round(lerp(C.col[2], 225, light * .75)),
          ]
          : C.col;
        const rgb = col.join(',');
        layer.strokeStyle = `rgba(${rgb},${C.alpha})`;
        for (let i = 0; i < LEAF_STYLE_BUCKETS; i++) {
          layer.leafStyles[i] = `rgba(${rgb},${C.alpha * (.70 + (i + .5) / LEAF_STYLE_BUCKETS * .28)})`;
        }
      }
    };

    const drawClouds = (t: number, scroll: number) => {
      if (!cctx) return;
      cctx.clearRect(0, 0, vw, vh);
      const s = storm;
      const lift = 1 - s * .10;
      const drift = reduced ? 0 : t * (6 + s * 10);
      const py = -scroll * vh * .06;
      const zoom = 1 + scroll * .05;
      cctx.save();
      cctx.globalAlpha = .55 + s * .40;
      const x1 = -vw * .12 + (drift % (vw * .24)) - vw * .06;
      cctx.drawImage(cloudTex, x1, -vh * .14 + py, vw * 1.30 * zoom, vh * (.92 * lift) * zoom);
      cctx.globalAlpha = .30 + s * .34;
      const x2 = -vw * .06 - (drift * .62 % (vw * .24));
      cctx.drawImage(cloudTex, x2, -vh * .20 + py * 1.3, vw * 1.24 * zoom, vh * (.84 * lift) * zoom);
      if (flash > .02) {
        cctx.globalCompositeOperation = 'screen';
        cctx.globalAlpha = flash * .42;
        cctx.fillStyle = 'rgba(180,220,255,1)';
        cctx.fillRect(0, 0, vw, vh * .62);
      }
      cctx.restore();
    };

    const drawTree = (item: TreeItem, layer: ForestLayer, t: number, s: number, fw: number) => {
      if (!fctx) return;
      const T = item.tree;
      const C = layer.cfg;
      const wind = (.28 + s * .95) * C.sway;
      const bend = Math.sin(t * T.freq + T.phase) * .035 * wind
        + Math.sin(t * 2.3 + T.phase * .5) * .014 * wind
        + gust * .10 * wind + T.lean;
      const widthScale = fw / 1440 + .35;
      fctx.save();
      fctx.translate(item.x, item.y);
      fctx.rotate(bend);
      fctx.strokeStyle = layer.strokeStyle;
      for (let i = 0; i < T.branches.length; i++) {
        const B = T.branches[i];
        fctx.lineWidth = B.w * widthScale;
        fctx.beginPath();
        fctx.moveTo(B.x0, B.y0);
        fctx.lineTo(B.x1, B.y1);
        fctx.stroke();
        /* 层叠簇叶：末端多簇错落交叠成饱满树冠，随风微颤 */
        if (B.clusters) {
          const n = B.clusters.length;
          const swayLeaf = Math.sin(t * 2.6 + T.phase + i * .7) * (1.2 + s * 3.0);
          for (let j = 0; j < n; j++) {
            const cl = B.clusters[j];
            const u = .35 + (j + .5) / n * .65;
            const lx = lerp(B.x0, B.x1, u) + swayLeaf * u;
            const ly = lerp(B.y0, B.y1, u);
            const rw = (B.level === 0 ? 7.5 : 10.0) + cl.r1 * 4.5 + s * 1.2;
            const rh = 3.6 + cl.r2 * 2.6;
            fctx.fillStyle = layer.leafStyles[cl.styleIdx];
            fctx.beginPath();
            fctx.ellipse(lx + (cl.r1 - .5) * 5, ly + (cl.r2 - .5) * 4, rw, rh, B.ang * .35 + (cl.r2 - .5) * .55, 0, 6.283);
            fctx.fill();
          }
        }
      }
      fctx.restore();
    };

    const drawRidges = (fl: number, scroll: number) => {
      if (!fctx) return;
      for (let r = 0; r < ridges.length; r++) {
        const R = ridges[r];
        const C = R.cfg;
        const px = -(ptx * (r + 1) * vw * .003);
        const py = -scroll * vh * (.08 + r * .035);
        const col = fl > .02
          ? [Math.round(lerp(C.col[0], 118, fl * .55)), Math.round(lerp(C.col[1], 152, fl * .55)), Math.round(lerp(C.col[2], 188, fl * .55))]
          : C.col;
        const rgb = col.join(',');
        const g = fctx.createLinearGradient(0, vh * (C.base - C.amp * 1.6), 0, vh * 1.5);
        g.addColorStop(0, `rgba(${rgb},${C.alpha})`);
        g.addColorStop(1, `rgba(${rgb},${C.alpha * .88})`);
        fctx.save();
        fctx.translate(px, py);
        fctx.fillStyle = g;
        fctx.beginPath();
        fctx.moveTo(R.pts[0].x * vw, vh * 1.5);
        for (let i = 0; i < R.pts.length; i++) fctx.lineTo(R.pts[i].x * vw, R.pts[i].y * vh);
        fctx.lineTo(R.pts[R.pts.length - 1].x * vw, vh * 1.5);
        fctx.closePath();
        fctx.fill();
        if (fl > .02) {
          fctx.strokeStyle = `rgba(186,222,248,${(fl * .34).toFixed(3)})`;
          fctx.lineWidth = 1.1;
          fctx.beginPath();
          for (let j = 0; j < R.pts.length; j++) {
            if (j === 0) fctx.moveTo(R.pts[j].x * vw, R.pts[j].y * vh);
            else fctx.lineTo(R.pts[j].x * vw, R.pts[j].y * vh);
          }
          fctx.stroke();
        }
        fctx.restore();
      }
    };

    const drawBirds = (t: number, dt: number, s: number) => {
      if (!fctx) return;
      fctx.save();
      for (const b of birds) {
        if (!reduced) {
          b.x -= (b.vx + gust * 52 + s * 28) * dt;
          b.y += Math.sin(t * 1.7 + b.ph) * 7 * dt;
          if (b.x < -30) { b.x = vw + 24; b.y = vh * (.34 + animRnd() * .24); }
        }
        const wing = Math.sin(t * b.flap + b.ph);
        const lift = wing * b.size * .52;
        const a = b.a * (.72 + .28 * Math.sin(t * 2 + b.ph));
        fctx.strokeStyle = `rgba(138,170,192,${a.toFixed(3)})`;
        fctx.lineWidth = Math.max(1.2, b.size * .20);
        fctx.beginPath();
        fctx.moveTo(b.x - b.size, b.y - lift);
        fctx.quadraticCurveTo(b.x - b.size * .4, b.y - b.size * .28 - lift * .3, b.x, b.y);
        fctx.quadraticCurveTo(b.x + b.size * .4, b.y - b.size * .28 - lift * .3, b.x + b.size, b.y - lift);
        fctx.stroke();
      }
      fctx.restore();
    };

    const drawForest = (t: number, dt: number, scroll: number) => {
      if (!fctx) return;
      const s = storm;
      const fl = flash;
      fctx.clearRect(0, 0, vw, vh);
      drawRidges(fl, scroll);
      syncForestStyles(fl);
      for (let L = 0; L < forestLayers.length; L++) {
        const layer = forestLayers[L];
        const C = layer.cfg;
        const px = -(ptrX * (L + 1) * vw * .008);
        const py = -scroll * vh * (.16 + L * .10);
        fctx.save();
        fctx.translate(px, py);
        for (const item of layer.trees) drawTree(item, layer, t, s, vw);
        /* 连绵的地面林线剪影，遮住树根、底边超画避免视差露白 */
        const gb = fctx.createLinearGradient(0, vh * (C.base - .04), 0, vh * 1.5);
        gb.addColorStop(0, `rgba(${C.col.join(',')},0)`);
        gb.addColorStop(.32, `rgba(${C.col.join(',')},${C.alpha})`);
        gb.addColorStop(1, `rgba(${C.col.join(',')},${C.alpha})`);
        fctx.fillStyle = gb;
        fctx.beginPath();
        fctx.moveTo(-vw * .1, vh * 1.5);
        for (let gx = -vw * .1; gx <= vw * 1.1; gx += 24) {
          const gy = vh * C.base + Math.sin(gx * .012 + L * 2) * (4 + L * 2) + Math.cos(gx * .031) * 3;
          fctx.lineTo(gx, gy);
        }
        fctx.lineTo(vw * 1.1, vh * 1.5);
        fctx.closePath();
        fctx.fill();
        fctx.restore();
      }
      fctx.save();
      fctx.translate(0, -scroll * vh * .36);
      if (!reduced) {
        for (const lf of leaves) {
          lf.x += (lf.vx + gust * 60 + s * 40) * dt;
          lf.y += (lf.vy + Math.sin(t * 3 + lf.ph) * 18) * dt;
          if (lf.x > vw + 10) { lf.x = -10; lf.y = vh * (.55 + animRnd() * .45); }
          if (lf.y < vh * .4) lf.y = vh * (.4 + animRnd() * .5);
          const la = lf.a * (.55 + .45 * Math.sin(t * 2 + lf.ph));
          fctx.save();
          fctx.translate(lf.x, lf.y);
          fctx.rotate(t * 2.4 + lf.ph);
          fctx.fillStyle = `rgba(150,176,190,${la.toFixed(3)})`;
          fctx.beginPath();
          fctx.ellipse(0, 0, lf.r * 1.5, lf.r * .55, 0, 0, 6.283);
          fctx.fill();
          fctx.restore();
        }
      }
      drawBirds(t, dt, s);
      fctx.restore();
    };

    const strokeBolt = (pts: Point[], width: number, color: string) => {
      if (!bctx) return;
      bctx.strokeStyle = color;
      bctx.lineWidth = width;
      bctx.beginPath();
      bctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) bctx.lineTo(pts[i].x, pts[i].y);
      bctx.stroke();
      boltsDrawn = true;
    };

    const drawBolts = (dt: number) => {
      if (!bctx) return;
      flash = Math.max(0, flash - dt * 3.6);
      const flashStr = (flash * flash * .62).toFixed(3);
      if (flashStr !== lastFlashStr) {
        root.style.setProperty('--lf-flash', flashStr);
        lastFlashStr = flashStr;
      }
      /* 无闪电且画布已清空时跳过 clearRect */
      if (flash === 0 && !bolt && !boltsDrawn) return;
      bctx.clearRect(0, 0, vw, vh);
      boltsDrawn = false;
      if (reduced) return;
      if (!bolt) {
        nextBolt -= dt * (.4 + storm * 1.6);
        if (nextBolt <= 0) {
          bolt = makeBolt(vw, vh);
          flash = .85 + Math.random() * .15;
          nextBolt = (3.2 + Math.random() * 5.5) / (.5 + storm * 1.4);
          window.Snow?.lightning?.(.7 + Math.random() * .3);
        }
        return;
      }
      bolt.age += dt;
      const p = bolt.age / bolt.dur;
      if (p >= 1) { bolt = null; return; }
      const fi = Math.min(bolt.flicker.length - 1, Math.floor(p * bolt.flicker.length));
      const intensity = bolt.flicker[fi] * (1 - p * .55);
      if (intensity < .05) return;
      bctx.save();
      bctx.globalCompositeOperation = 'screen';
      strokeBolt(bolt.main, 9, `rgba(130,196,255,${(intensity * .20).toFixed(3)})`);
      strokeBolt(bolt.main, 3.2, `rgba(200,232,255,${(intensity * .52).toFixed(3)})`);
      strokeBolt(bolt.main, 1.2, `rgba(246,252,255,${(intensity * .96).toFixed(3)})`);
      for (const fork of bolt.forks) {
        strokeBolt(fork, 3.2, `rgba(150,208,255,${(intensity * .14).toFixed(3)})`);
        strokeBolt(fork, .9, `rgba(228,244,255,${(intensity * .60).toFixed(3)})`);
      }
      bctx.restore();
      flash = Math.max(flash, intensity * .7);
    };

    const drawMist = (t: number, dt: number, scroll: number) => {
      if (!mctx) return;
      const s = storm;
      const myShift = -scroll * vh * .42;
      mctx.clearRect(0, 0, vw, vh);
      /* 谷间横向漂移的柔和水雾带 */
      for (let i = 0; i < 3; i++) {
        const mx = vw * (.2 + i * .32) + Math.sin(t * (.12 + i * .04) + i) * vw * .12;
        const my = vh * (.68 + i * .075) + myShift;
        const rx = vw * (.34 + i * .05);
        const ry = vh * (.07 + i * .012);
        const g = mctx.createRadialGradient(mx, my, 0, mx, my, rx);
        const a = (.05 + s * .10) * (1 - i * .12);
        g.addColorStop(0, `rgba(176,208,228,${a.toFixed(3)})`);
        g.addColorStop(1, 'rgba(150,186,210,0)');
        mctx.fillStyle = g;
        mctx.save();
        mctx.translate(mx, my);
        mctx.scale(1, ry / rx);
        mctx.beginPath();
        mctx.arc(0, 0, rx, 0, 6.283);
        mctx.fill();
        mctx.restore();
      }
      /* 地面雨涟漪：随雨势生成、扩散、淡出 */
      if (!reduced && s > .25) {
        if (ripples.length < maxRipples && animRnd() < s * .9) {
          ripples.push({ x: animRnd() * vw, y: vh * (.86 + animRnd() * .14), age: 0, max: .5 + animRnd() * .5 });
        }
        for (let k = ripples.length - 1; k >= 0; k--) {
          const rp = ripples[k];
          rp.age += dt;
          if (rp.age >= rp.max) { ripples.splice(k, 1); continue; }
          const p = rp.age / rp.max;
          const ra = (1 - p) * .22 * s;
          mctx.strokeStyle = `rgba(196,228,246,${ra.toFixed(3)})`;
          mctx.lineWidth = .9;
          mctx.beginPath();
          mctx.ellipse(rp.x, rp.y + myShift, 2 + p * 16, (2 + p * 16) * .28, 0, 0, 6.283);
          mctx.stroke();
        }
      }
      /* 终章雨霁：云隙裂开，斜落两缕微光（丁达尔光柱）与光中浮尘 */
      if (clearAmt > .02) {
        const ca = clearAmt * (.90 + .10 * Math.sin(t * .6));
        const beams = getBeamTex(vw, vh);
        mctx.save();
        mctx.globalCompositeOperation = 'screen';
        mctx.globalAlpha = ca;
        mctx.drawImage(beams.main, 0, 0, vw, vh);
        mctx.drawImage(beams.side, 0, 0, vw, vh);
        mctx.globalAlpha = 1;
        for (let d = 0; d < DUST_SEEDS.length; d++) {
          const seed = DUST_SEEDS[d];
          const dy = (seed.h2 + t * .012 * (.5 + seed.h3)) % 1;
          const dx = .60 + dy * .20 + (seed.h1 - .5) * .16 * (1 - dy * .3);
          const da = ca * (.10 + .24 * seed.h3) * Math.sin(Math.PI * dy) * (.6 + .4 * Math.sin(t * 1.4 + d));
          mctx.fillStyle = `rgba(232,246,255,${da.toFixed(3)})`;
          mctx.beginPath();
          mctx.arc(vw * dx, vh * (1 - dy * .86), .6 + seed.h1 * 1.2, 0, 6.283);
          mctx.fill();
        }
        mctx.restore();
      }
    };

    const drawStatic = () => {
      drawClouds(0, sp);
      drawForest(0, 0, sp);
      drawBolts(0);
      drawMist(0, 0, sp);
    };

    const loop = (t: number) => {
      if (reduced || document.hidden) { loopRafId = 0; return; }
      const dt = lastT ? Math.min((t - lastT) / 1000, .05) : .016;
      lastT = t;
      const ts = t / 1000;
      ptx += (ptrX - ptx) * Math.min(1, dt * 4);
      sp += (scrollP - sp) * Math.min(1, dt * 6);
      nextGust -= dt;
      if (nextGust <= 0) {
        gust = (.35 + animRnd() * .65) * (.3 + storm);
        nextGust = 1.4 + animRnd() * 3.2;
      }
      gust *= Math.pow(.35, dt);
      drawClouds(ts, sp);
      drawForest(ts, dt, sp);
      drawBolts(dt);
      drawMist(ts, dt, sp);
      loopRafId = window.requestAnimationFrame(loop);
    };

    const startLoop = () => {
      if (!reduced && !loopRafId) { lastT = 0; loopRafId = window.requestAnimationFrame(loop); }
    };

    const update = () => {
      /* 集中读：章节几何与滚动尺寸均取自缓存 / 单次读取 */
      const metrics = getChapterMetrics(root);
      const y = scroller ? scroller.scrollTop : window.scrollY;
      const viewH = scroller ? scroller.clientHeight : window.innerHeight;
      const maxScroll = Math.max(1, (scroller ? scroller.scrollHeight : document.documentElement.scrollHeight) - viewH);
      const c = chapterFloat(metrics, y, viewH);
      /* 集中写：CSS 令牌仍保留供 WebHome.css 消费，JS 侧直接按同公式派生 */
      lastKey = setSkyVars(root, c, SKY, HAZE_NEUTRAL, 0, lastKey, { storm: true });
      storm = stormAt(c);
      clearAmt = clearAt(c);
      scrollP = clamp(y / maxScroll, 0, 1);
      if (reduced) { sp = scrollP; drawStatic(); }
      const active = clamp(Math.round(c), 0, Math.max(0, metrics.sections.length - 1));
      if (active !== lastActive) {
        /* 进入「雷鸣」章时主动触发一次闪电，呼应叙事 */
        if (active === 3 && lastActive !== 3 && !reduced) {
          bolt = makeBolt(vw, vh);
          flash = 1;
          window.Snow?.lightning?.(.85);
        }
        lastActive = active;
        callbackRef.current?.(active);
      }
    };

    const request = () => {
      if (ticking) return;
      ticking = true;
      scrollRafId = window.requestAnimationFrame(() => {
        ticking = false;
        scrollRafId = 0;
        update();
      });
    };

    const onPointerMove = (e: PointerEvent) => {
      if (isCoarsePointer()) return;
      ptrX = (e.clientX / vw - .5) * 2;
    };

    const rebuildAll = () => {
      resizeCanvases();
      ripples = [];
      boltsDrawn = false;
      buildForest();
      nextBolt = 1.6 + Math.random() * 2;
      update();
      if (reduced) drawStatic();
    };

    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(rebuildAll, 150);
    };

    const onMotionChange = (e: MediaQueryListEvent) => {
      reduced = e.matches;
      if (reduced) {
        if (loopRafId) { window.cancelAnimationFrame(loopRafId); loopRafId = 0; }
        if (scrollRafId) { window.cancelAnimationFrame(scrollRafId); scrollRafId = 0; }
        update();
      } else {
        update();
        startLoop();
      }
    };

    const onVisibility = () => { if (!document.hidden) startLoop(); };

    rebuildAll();
    startLoop();

    (scroller ?? window).addEventListener('scroll', request, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibility);
    reducedMQ.addEventListener?.('change', onMotionChange);

    return () => {
      window.clearTimeout(resizeTimer);
      if (loopRafId) window.cancelAnimationFrame(loopRafId);
      if (scrollRafId) window.cancelAnimationFrame(scrollRafId);
      (scroller ?? window).removeEventListener('scroll', request);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
      reducedMQ.removeEventListener?.('change', onMotionChange);
      cctx = null;
      fctx = null;
      bctx = null;
      mctx = null;
      forestLayers = [];
      leaves = [];
      ridges = [];
      birds = [];
      ripples = [];
      bolt = null;
      stage.querySelectorAll('canvas').forEach((cv) => { cv.width = 0; cv.height = 0; });
      clearStageVars(root);
    };
  }, [densityScale]);

  return (
    <div className="st-stage" ref={stageRef} aria-hidden="true">
      <div className="st-sky" />
      <canvas className="st-clouds" ref={cloudsRef} />
      <canvas className="st-forest" ref={forestRef} />
      <canvas className="st-bolts" ref={boltsRef} />
      <canvas className="st-mist" ref={mistRef} />
      <div className="st-flash" />
      <div className="st-grain" />
      <div className="st-vignette" />
    </div>
  );
};

export default StormStage;
