import React, { useEffect, useRef } from 'react';
import { clamp, mulberry32, chapterFloat, getScroller, setSkyVars, clearStageVars, type SkyStops, type HazeStops } from '../stageUtils';
import './BloomStage.css';

interface BloomStageProps {
  /** 仅当整数章节变化时回调，供章节导航 aria-current 使用 */
  onActiveChapterChange?: (active: number) => void;
}

type RGB = [number, number, number];
interface Point { x: number; y: number; }
interface CloudPuff { tex: HTMLCanvasElement; flip: number; stretch: number; x: number; y: number; scale: number; alpha: number; sp: number; dir: number; }
interface HillCfg { base: number; amp: number; col: RGB; alpha: number; freq: number; phase: number; }
interface Hill { cfg: HillCfg; pts: Point[]; }
interface FlowerCfg { n: number; hMin: number; hMax: number; base: number; size: number; sway: number; alpha: number; leaf: RGB; ground: RGB; }
interface Flower {
  x: number; y: number; h: number; w: number; size: number; kind: number; petals: number;
  col: RGB; core: RGB; phase: number; freq: number; lean: number; bend: number; spin: number;
  bud: boolean; hasLeaf: boolean;
}
interface FlowerLayer { cfg: FlowerCfg; flowers: Flower[]; tint: RGB[]; }
interface ForeBloom {
  x: number; y: number; h: number; size: number; kind: number; petals: number;
  col: RGB; core: RGB; phase: number; freq: number; lean: number; spin: number;
}
interface Bokeh { x: number; y: number; r: number; ph: number; a: number; vx: number; vy: number; }
interface GrassBand { x: number; y: number; rx: number; ry: number; warm: boolean; a: number; ph: number; }
interface GroundBlade { x: number; y: number; h: number; lean: number; tone: number; col: RGB; phase: number; freq: number; w: number; }
interface FallenPetal { x: number; y: number; r: number; rot: number; col: RGB; a: number; flip: number; phase: number; freq: number; }
interface GroundBloom { x: number; y: number; h: number; size: number; col: RGB; core: RGB; kind: number; phase: number; freq: number; lean: number; }
interface Butterfly {
  x: number; y: number; size: number; ang: number; turnPh: number; turnFreq: number;
  wanderPh: number; speed: number; flap: number; ph: number; glideFreq: number; glidePh: number;
  col: RGB; rest: number; nextRest: number;
}

/* 序章清朗蓝天 → 盛放晴空 → 花信暖阳 */
const SKY: SkyStops = [
  [[104, 184, 238], [176, 222, 248], [244, 244, 232]],
  [[96, 180, 238], [170, 220, 248], [242, 242, 228]],
  [[88, 176, 238], [164, 218, 248], [246, 236, 222]],
  [[98, 182, 238], [172, 220, 248], [246, 238, 220]],
  [[122, 194, 240], [196, 226, 242], [255, 232, 198]],
];
const HAZE_NEUTRAL: HazeStops = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
/* 花色按远近分层：远层低饱和青紫、中层粉珊瑚、近层桃粉与碎金 */
const PALETTES: RGB[][] = [
  [[236, 168, 196], [248, 196, 214], [202, 188, 232], [255, 220, 196]],
  [[250, 128, 168], [255, 178, 132], [252, 210, 110], [196, 152, 232]],
  [[255, 96, 148], [255, 120, 116], [255, 190, 68], [255, 146, 196]],
];
const HILL_CFG: HillCfg[] = [
  { base: .62, amp: .075, col: [156, 196, 186], alpha: .62, freq: 2.6, phase: 1.1 },
  { base: .68, amp: .058, col: [120, 178, 152], alpha: .76, freq: 3.8, phase: 2.9 },
  { base: .74, amp: .042, col: [88, 154, 118], alpha: .90, freq: 5.1, phase: 4.5 },
];
const FLOWER_CFG: FlowerCfg[] = [
  { n: 230, hMin: .045, hMax: .115, base: .79, size: 4.0, sway: .55, alpha: .82, leaf: [112, 166, 110], ground: [140, 194, 132] },
  { n: 170, hMin: .085, hMax: .19, base: .87, size: 6.2, sway: 1.0, alpha: .94, leaf: [86, 148, 92], ground: [108, 174, 100] },
  { n: 110, hMin: .14, hMax: .30, base: .97, size: 9.4, sway: 1.5, alpha: 1.0, leaf: [62, 126, 74], ground: [76, 148, 78] },
];
const CLOUD_CFG = [
  { n: 5, yMin: .02, yMax: .14, sMin: .13, sMax: .21, a: .52, sp: 3 },
  { n: 4, yMin: .08, yMax: .22, sMin: .20, sMax: .32, a: .72, sp: 6 },
  { n: 3, yMin: .16, yMax: .28, sMin: .30, sMax: .44, a: .86, sp: 10 },
];
const PETAL_COLS: RGB[] = [
  [255, 138, 180], [255, 184, 132], [255, 216, 112], [216, 170, 242],
  [255, 106, 152], [255, 238, 228], [255, 162, 200], [244, 198, 230],
];
const GROUND_BLOOM_COLS: RGB[] = [[255, 250, 240], [255, 224, 150], [255, 180, 205], [236, 210, 248], [255, 208, 176]];
const BFLY_COLS: RGB[] = [[255, 146, 184], [255, 206, 104], [190, 152, 240], [255, 130, 116], [255, 232, 148], [150, 200, 250]];

function lerp(a: number, b: number, t: number): number { return a + (b - a) * t; }
function ss(a: number, b: number, x: number): number { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
function mixRgb(a: RGB, b: RGB, t: number): RGB {
  return [Math.round(lerp(a[0], b[0], t)), Math.round(lerp(a[1], b[1], t)), Math.round(lerp(a[2], b[2], t))];
}
function hash01(n: number): number { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

/* 值噪声 + FBM：云霞与丘陵起伏 */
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

/* 按繁盛度把花色由清淡调向饱满明艳 */
function tintCol(base: RGB, b: number): RGB {
  return [
    Math.round(lerp(lerp(base[0], 250, .30), base[0], b)),
    Math.round(lerp(lerp(base[1], 224, .30), base[1], b)),
    Math.round(lerp(lerp(base[2], 234, .30), base[2], b)),
  ];
}

/* 预生成体积积云：连续高斯势场 + domain-warped FBM 侵蚀 + Beer-Lambert 自阴影 */
function buildCloudPuff(seed: number): HTMLCanvasElement {
  const rnd = mulberry32(seed);
  const canvas = document.createElement('canvas');
  const W = 280;
  const H = 140;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  const data = img.data;
  const type = Math.floor(rnd() * 5);
  const cx = W * .5;
  const baseY = H * .74;
  const span = lerp(96, 136, rnd());
  const lobes: Array<{ x: number; y: number; rx: number; ry: number; amp: number }> = [];
  const lobeN = 5 + Math.floor(rnd() * 4);
  for (let i = 0; i < lobeN; i++) {
    const u = (i / (lobeN - 1) - .5) * 2;
    const env = Math.pow(Math.max(0, 1 - u * u), .62);
    let lx = cx + u * span * (.72 + rnd() * .28) + (rnd() - .5) * 14;
    const hScale = type === 1 ? .55 : (type === 0 ? 1.25 : 1);
    let ly = baseY - env * lerp(22, 52, rnd()) * hScale - rnd() * 12;
    if (type === 2) lx += (u > 0 ? 10 : -5);
    if (type === 3 && Math.abs(u) < .3) ly -= lerp(12, 26, rnd());
    lobes.push({ x: lx, y: ly, rx: lerp(32, 62, rnd()), ry: lerp(20, 40, rnd()), amp: lerp(.82, 1.24, rnd()) });
  }
  lobes.push({ x: cx, y: baseY - 7, rx: span * .94, ry: 17, amp: 1.05 });
  let minX = W;
  let maxX = 0;
  let minY = H;
  let maxY = 0;
  for (const LB of lobes) {
    minX = Math.min(minX, LB.x - LB.rx * 1.5);
    maxX = Math.max(maxX, LB.x + LB.rx * 1.5);
    minY = Math.min(minY, LB.y - LB.ry * 1.5);
    maxY = Math.max(maxY, LB.y + LB.ry * 1.5);
  }
  minX = Math.max(0, minX - 22);
  maxX = Math.min(W, maxX + 22);
  minY = Math.max(0, minY - 22);
  maxY = Math.min(H, maxY + 22);
  const field = (x: number, y: number) => {
    let s = 0;
    for (const L of lobes) {
      const dx = (x - L.x) / L.rx;
      const dy = (y - L.y) / L.ry;
      s += L.amp * Math.exp(-(dx * dx + dy * dy) * 1.32);
    }
    return s;
  };
  /* 快速整数哈希 + 值噪声（仅供云纹理预生成） */
  const fh = (ix: number, iy: number) => {
    let n = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
  };
  const vn = (x: number, y: number) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const a = fh(xi, yi);
    const b = fh(xi + 1, yi);
    const cc = fh(xi, yi + 1);
    const d = fh(xi + 1, yi + 1);
    return a + (b - a) * u + (cc - a) * v + (a - b - cc + d) * u * v;
  };
  const fb = (x: number, y: number, oct: number) => {
    let s = 0;
    let amp = .5;
    let f = 1;
    let norm = 0;
    for (let i = 0; i < oct; i++) {
      s += vn(x * f, y * f) * amp;
      norm += amp;
      f *= 2;
      amp *= .5;
    }
    return s / norm;
  };
  const ox = (seed % 97) * .61;
  const oy = (seed % 53) * .83;
  const lx = .55;
  const ly = -.83;
  for (let y = 0; y < H; y++) {
    const floorY = baseY + (vn(y * .06 + ox, oy) - .5) * 6;
    const floorMask = 1 - ss(floorY - 3, floorY + 9, y);
    if (floorMask < .005) continue;
    for (let x = Math.max(4, minX | 0); x < Math.min(W - 4, maxX | 0); x++) {
      const margin = Math.min(x, W - 1 - x, y, H - 1 - y);
      if (margin < 4) continue;
      if (field(x, y) < .30) continue;
      const wx = (fb(x / 34 + ox, y / 34 + oy, 2) - .5) * 22;
      const wy = (fb(x / 34 + ox + 7.3, y / 34 + oy + 2.1, 2) - .5) * 16;
      const b = field(x + wx, y + wy);
      const n1 = fb(x / 38 + ox, y / 38 + oy, 4);
      let d = b + (n1 - .5) * 1.10 - .40;
      if (d <= .02) continue;
      d += (fb(x / 10 + ox * 2, y / 10 + oy * 2, 2) - .5) * .28;
      const cov = ss(.02, .38, d);
      const sx = x + lx * 17;
      const sy = y + ly * 17;
      const tau = Math.max(0, field(sx, sy) + (fb(sx / 38 + ox, sy / 38 + oy, 2) - .5) * 1.1 - .40);
      const trans = Math.exp(-tau * 1.35);
      const hgt = ss(baseY, H * .18, y);
      const light = clamp(trans * .70 + hgt * .36 + .10, 0, 1);
      const idx = (y * W + x) * 4;
      data[idx] = Math.round(lerp(166, 255, light));
      data[idx + 1] = Math.round(lerp(195, 254, light));
      data[idx + 2] = Math.round(lerp(224, 250, light));
      data[idx + 3] = Math.round(cov * floorMask * ss(4, 12, margin) * 245);
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/* 五种花型混种：0 雏菊 / 1 蔷薇 / 2 风铃 / 3 绣球 / 4 蝴蝶花 */
function drawBlossom(
  ctx: CanvasRenderingContext2D, x: number, y: number, size: number, num: number,
  col: RGB, core: RGB, spin: number, alpha: number, kind: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(spin);
  const rgb = col.join(',');
  const coreRgb = core.join(',');
  const k = kind | 0;
  if (k === 0) {
    const dn = Math.max(8, num + 4);
    for (let p = 0; p < dn; p++) {
      ctx.save();
      ctx.rotate(p / dn * 6.283);
      ctx.fillStyle = `rgba(${rgb},${(alpha * (.84 + .16 * Math.sin(p * 2.3))).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(0, -size * .72, size * .19, size * .72, 0, 0, 6.283);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = `rgba(${coreRgb},${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(0, 0, size * .30, 0, 6.283);
    ctx.fill();
  } else if (k === 1) {
    for (let q = 0; q < 5; q++) {
      ctx.save();
      ctx.rotate(q / 5 * 6.283);
      ctx.fillStyle = `rgba(${rgb},${(alpha * (.88 + .12 * Math.sin(q * 1.9))).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(0, -size * .56, size * .46, size * .54, 0, 0, 6.283);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = `rgba(${coreRgb},${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(0, 0, size * .20, 0, 6.283);
    ctx.fill();
    ctx.fillStyle = `rgba(150,72,96,${(alpha * .55).toFixed(3)})`;
    for (let s = 0; s < 5; s++) {
      ctx.beginPath();
      ctx.arc(Math.cos(s * 1.257) * size * .34, Math.sin(s * 1.257) * size * .34, size * .06, 0, 6.283);
      ctx.fill();
    }
  } else if (k === 2) {
    for (let t = 0; t < 3; t++) {
      const off = (t - 1) * size * .34;
      ctx.fillStyle = `rgba(${rgb},${(alpha * (.82 + .12 * (t === 1 ? 1 : 0))).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(off - size * .30, -size * .55);
      ctx.quadraticCurveTo(off, size * .95, off + size * .30, -size * .55);
      ctx.quadraticCurveTo(off, -size * .25, off - size * .30, -size * .55);
      ctx.fill();
    }
    ctx.fillStyle = `rgba(${coreRgb},${(alpha * .7).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(0, -size * .15, size * .14, 0, 6.283);
    ctx.fill();
  } else if (k === 3) {
    const clusters = [[0, 0], [-.55, -.3], [.55, -.3], [-.5, .45], [.5, .45], [0, -.62]];
    for (let c2 = 0; c2 < clusters.length; c2++) {
      const bx = clusters[c2][0] * size * .85;
      const by = clusters[c2][1] * size * .85;
      for (let f2 = 0; f2 < 4; f2++) {
        ctx.save();
        ctx.translate(bx, by);
        ctx.rotate(f2 / 4 * 6.283 + c2);
        ctx.fillStyle = `rgba(${rgb},${(alpha * (.72 + .18 * Math.sin(c2 * 2 + f2))).toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(0, -size * .18, size * .15, size * .21, 0, 0, 6.283);
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = `rgba(${coreRgb},${(alpha * .6).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(bx, by, size * .07, 0, 6.283);
      ctx.fill();
    }
  } else {
    for (let u = 0; u < 2; u++) {
      ctx.save();
      ctx.rotate((u === 0 ? -1 : 1) * .62);
      ctx.fillStyle = `rgba(${rgb},${(alpha * .90).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(0, -size * .60, size * .34, size * .60, 0, 0, 6.283);
      ctx.fill();
      ctx.restore();
    }
    for (let d2 = 0; d2 < 3; d2++) {
      ctx.save();
      ctx.rotate(Math.PI + (d2 - 1) * .55);
      ctx.fillStyle = `rgba(${rgb},${(alpha * (.74 + .12 * Math.abs(d2 - 1))).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(0, -size * .56, size * .30, size * .56, 0, 0, 6.283);
      ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = `rgba(${coreRgb},${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(0, 0, size * .20, 0, 6.283);
    ctx.fill();
  }
  ctx.fillStyle = `rgba(255,252,236,${(alpha * .62).toFixed(3)})`;
  ctx.beginPath();
  ctx.arc(-size * .06, -size * .06, size * .09, 0, 6.283);
  ctx.fill();
  ctx.restore();
}

function sizeCanvas(canvas: HTMLCanvasElement | null): CanvasRenderingContext2D | null {
  if (!canvas) return null;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext('2d');
  ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

/** 繁花舞台：日光云霞 → 远山与多层摇曳花田 → 蝶影置顶层 → 花雾与终章薄金暖阳 */
const BloomStage: React.FC<BloomStageProps> = ({ onActiveChapterChange }) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const glowskyRef = useRef<HTMLCanvasElement>(null);
  const meadowRef = useRef<HTMLCanvasElement>(null);
  const mistRef = useRef<HTMLCanvasElement>(null);
  const flutterRef = useRef<HTMLCanvasElement>(null);
  const callbackRef = useRef(onActiveChapterChange);
  callbackRef.current = onActiveChapterChange;

  useEffect(() => {
    const root = stageRef.current?.closest('.web-home') as HTMLElement | null;
    if (!root) return;
    const sections = Array.from(document.querySelectorAll<HTMLElement>('.lf-chapter'));
    const scroller = getScroller(stageRef.current);
    const reducedMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reduced = reducedMQ.matches;

    const gctx = sizeCanvas(glowskyRef.current);
    const ectx = sizeCanvas(meadowRef.current);
    const mctx = sizeCanvas(mistRef.current);
    const flctx = sizeCanvas(flutterRef.current);
    const cloudPuffs: HTMLCanvasElement[] = [];
    let clouds: CloudPuff[] = [];
    let hills: Hill[] = [];
    let flowerLayers: FlowerLayer[] = [];
    let foreBlooms: ForeBloom[] = [];
    let bokeh: Bokeh[] = [];
    let grassBands: GrassBand[] = [];
    let groundBlades: GroundBlade[] = [];
    let fallenPetals: FallenPetal[] = [];
    let groundBlooms: GroundBloom[] = [];
    let butterflies: Butterfly[] = [];

    let bloom = 0;
    let warmAmt = 0;
    let ptrX = 0;
    let ptx = 0;
    let scrollP = 0;
    let sp = 0;
    let gust = 0;
    let loopRafId = 0;
    let scrollRafId = 0;
    let lastT = 0;
    let ticking = false;
    let resizeTimer = 0;
    let lastKey = '';
    let lastActive = -1;

    const w = () => window.innerWidth;
    const h = () => window.innerHeight;

    const buildClouds = () => {
      const rnd = mulberry32(3107);
      clouds = [];
      let ti = 0;
      for (let L = 0; L < CLOUD_CFG.length; L++) {
        const C = CLOUD_CFG[L];
        for (let i = 0; i < C.n; i++) {
          clouds.push({
            tex: cloudPuffs[(ti++) % cloudPuffs.length],
            flip: rnd() < .5 ? -1 : 1,
            stretch: .86 + rnd() * .30,
            x: (i + rnd()) / C.n * 1.4,
            y: lerp(C.yMin, C.yMax, rnd()),
            scale: lerp(C.sMin, C.sMax, rnd()),
            alpha: C.a * (.82 + rnd() * .18),
            sp: C.sp * (.8 + rnd() * .4),
            dir: L === 1 ? -1 : 1,
          });
        }
      }
    };

    const buildGroundDetail = () => {
      const ew = w();
      const eh = h();
      const gr = mulberry32(8631);
      grassBands = [];
      for (let i = 0; i < 7; i++) {
        grassBands.push({
          x: (i + gr() * .7) / 7 * ew * 1.24 - ew * .12,
          y: eh * (.98 + gr() * .52),
          rx: ew * (.14 + gr() * .20),
          ry: eh * (.05 + gr() * .07),
          warm: gr() < .55,
          a: .10 + gr() * .14,
          ph: gr() * 6.283,
        });
      }
      groundBlades = [];
      for (let i = 0; i < 380; i++) {
        const tone = gr();
        groundBlades.push({
          x: (gr() * 1.24 - .12) * ew,
          y: eh * (.93 + gr() * .66),
          h: (12 + gr() * 34) * (eh / 900 + .35),
          lean: (gr() - .5) * .42,
          tone,
          col: mixRgb([54, 116, 64], [158, 202, 118], tone),
          phase: gr() * 6.283,
          freq: .7 + gr() * .6,
          w: (1.0 + gr() * 1.5) * (ew / 1440 + .5),
        });
      }
      fallenPetals = [];
      for (let i = 0; i < 260; i++) {
        const depth = gr();
        fallenPetals.push({
          x: (gr() * 1.26 - .13) * ew,
          y: eh * (.60 + depth * .94),
          r: (2.2 + gr() * 4.6) * (.55 + depth * .75) * (eh / 900 + .4),
          rot: gr() * 6.283,
          col: PETAL_COLS[Math.floor(gr() * PETAL_COLS.length)],
          a: (.46 + gr() * .46) * (.65 + depth * .35),
          flip: gr() < .5 ? 1 : -1,
          phase: gr() * 6.283,
          freq: .5 + gr() * .7,
        });
      }
      groundBlooms = [];
      for (let i = 0; i < 86; i++) {
        groundBlooms.push({
          x: (gr() * 1.24 - .12) * ew,
          y: eh * (.90 + gr() * .68),
          h: (8 + gr() * 18) * (eh / 900 + .35),
          size: (2.6 + gr() * 3.2) * (eh / 900 + .4),
          col: GROUND_BLOOM_COLS[Math.floor(gr() * GROUND_BLOOM_COLS.length)],
          core: [255, 214, 120],
          kind: gr() < .55 ? 0 : 1,
          phase: gr() * 6.283,
          freq: .8 + gr() * .5,
          lean: (gr() - .5) * .3,
        });
      }
    };

    const buildMeadow = () => {
      const ew = w();
      const eh = h();
      hills = HILL_CFG.map((cfg) => {
        const pts: Point[] = [];
        const n = 96;
        for (let i = 0; i <= n; i++) {
          const u = i / n;
          const relief = fbm(u * cfg.freq + cfg.phase, cfg.phase, 4) * .76
            + Math.sin(u * cfg.freq * 2.2 + cfg.phase) * .16 - .42;
          pts.push({ x: u * 1.2 - .1, y: cfg.base - relief * cfg.amp * 1.8 });
        }
        return { cfg, pts };
      });
      flowerLayers = FLOWER_CFG.map((cfg, L) => {
        const rnd = mulberry32(2300 + L * 173);
        const flowers: Flower[] = [];
        for (let k = 0; k < cfg.n; k++) {
          const c0 = PALETTES[L][Math.floor(rnd() * PALETTES[L].length)];
          flowers.push({
            x: (k + (rnd() - .5) * 1.05) / (cfg.n - 1) * ew * 1.16 - ew * .08,
            y: eh * cfg.base + (rnd() - .5) * eh * .045,
            h: eh * lerp(cfg.hMin, cfg.hMax, rnd()),
            w: Math.max(.8, (1.1 + L * .45) * (ew / 1440 + .45)),
            size: cfg.size * (.62 + rnd() * .82) * (eh / 900 + .35),
            kind: Math.floor(rnd() * 5),
            petals: 5 + Math.floor(rnd() * 4),
            col: c0,
            core: rnd() < .5 ? [255, 228, 150] : [255, 242, 206],
            phase: rnd() * 6.283,
            freq: .85 + rnd() * .65,
            lean: (rnd() - .5) * .34,
            bend: 0,
            spin: rnd() * 6.283,
            bud: rnd() < .20,
            hasLeaf: rnd() < .72,
          });
        }
        return { cfg, flowers, tint: PALETTES[L] };
      });
      const fr = mulberry32(7193);
      foreBlooms = [];
      for (let f = 0; f < 7; f++) {
        foreBlooms.push({
          x: (f + .3 + fr() * .4) / 7 * ew * 1.2 - ew * .1,
          y: eh * (1.02 + fr() * .14),
          h: eh * (.30 + fr() * .22),
          size: (24 + fr() * 20) * (eh / 900 + .3),
          kind: Math.floor(fr() * 5),
          petals: 6 + Math.floor(fr() * 3),
          col: PALETTES[2][Math.floor(fr() * PALETTES[2].length)],
          core: [255, 232, 168],
          phase: fr() * 6.283,
          freq: .8 + fr() * .4,
          lean: (fr() - .5) * .20,
          spin: fr() * 6.283,
        });
      }
      const br = mulberry32(4421);
      bokeh = [];
      for (let d = 0; d < 16; d++) {
        bokeh.push({
          x: br() * ew, y: eh * (.40 + br() * .55),
          r: 3 + br() * 9, ph: br() * 6.283, a: .06 + br() * .14,
          vx: (br() - .5) * 5, vy: -3 - br() * 7,
        });
      }
      buildGroundDetail();
    };

    const buildButterflies = () => {
      const flw = w();
      const flh = h();
      const rnd = mulberry32(9137);
      butterflies = [];
      for (let i = 0; i < 9; i++) {
        butterflies.push({
          x: rnd() * flw, y: flh * (.40 + rnd() * .44),
          size: 9 + rnd() * 8,
          ang: (rnd() - .5) * 2.4,
          turnPh: rnd() * 6.283, turnFreq: .32 + rnd() * .52,
          wanderPh: rnd() * 6.283,
          speed: 24 + rnd() * 32,
          flap: 3.0 + rnd() * 2.1, ph: rnd() * 6.283,
          glideFreq: .38 + rnd() * .34, glidePh: rnd() * 6.283,
          col: BFLY_COLS[i % BFLY_COLS.length],
          rest: 0, nextRest: 2 + rnd() * 5,
        });
      }
    };

    const drawGlowsky = (t: number, scroll: number) => {
      if (!gctx) return;
      const gw = w();
      const gh = h();
      gctx.clearRect(0, 0, gw, gh);
      const py = -scroll * gh * .05;
      const sunX = gw * (.74 + Math.sin(t * .05) * .015);
      const sunY = gh * (.20 - warmAmt * .03);
      const sunR = Math.min(gw, gh) * (.42 + warmAmt * .14);
      const sg = gctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, sunR);
      sg.addColorStop(0, `rgba(255,250,218,${(.30 + bloom * .10 + warmAmt * .26).toFixed(3)})`);
      sg.addColorStop(.42, `rgba(255,236,200,${(.12 + bloom * .05 + warmAmt * .10).toFixed(3)})`);
      sg.addColorStop(1, 'rgba(255,224,180,0)');
      gctx.fillStyle = sg;
      gctx.fillRect(0, 0, gw, gh);
      for (const c of clouds) {
        const cx = ((c.x + (reduced ? 0 : t * c.sp * c.dir / Math.max(gw, 1))) % 1.4 + 1.4) % 1.4;
        const px = (cx - .2) * gw;
        const py2 = c.y * gh + py;
        const cw2 = gw * c.scale;
        const ch2 = cw2 * (c.tex.height / c.tex.width) * c.stretch;
        gctx.save();
        gctx.globalAlpha = c.alpha;
        gctx.translate(px, py2);
        gctx.scale(c.flip, 1);
        gctx.drawImage(c.tex, -cw2 / 2, -ch2 / 2, cw2, ch2);
        if (warmAmt > .02) {
          gctx.globalCompositeOperation = 'screen';
          gctx.globalAlpha = c.alpha * warmAmt * .22;
          gctx.drawImage(c.tex, -cw2 / 2, -ch2 / 2, cw2, ch2);
        }
        gctx.restore();
      }
    };

    const drawGroundDetail = (t: number, scroll: number) => {
      if (!ectx) return;
      const ew = w();
      const eh = h();
      const px = -(ptx * 3 * ew * .007);
      const py = -scroll * eh * .35;
      ectx.save();
      ectx.translate(px, py);
      for (const B of grassBands) {
        const col = B.warm ? '196,222,138' : '44,112,62';
        const a = B.a * (.85 + .15 * Math.sin(t * .35 + B.ph)) * (B.warm ? (1 + warmAmt * .65) : 1);
        const bg = ectx.createRadialGradient(B.x, B.y, 0, B.x, B.y, B.rx);
        bg.addColorStop(0, `rgba(${col},${a.toFixed(3)})`);
        bg.addColorStop(1, `rgba(${col},0)`);
        ectx.fillStyle = bg;
        ectx.save();
        ectx.translate(B.x, B.y);
        ectx.scale(1, B.ry / B.rx);
        ectx.beginPath();
        ectx.arc(0, 0, B.rx, 0, 6.283);
        ectx.fill();
        ectx.restore();
      }
      for (const G of groundBlades) {
        const bend = Math.sin(t * G.freq + G.phase) * (.06 + bloom * .05) + gust * .14 + G.lean;
        const tipX = G.x + Math.sin(bend) * G.h;
        const tipY = G.y - Math.cos(bend) * G.h;
        ectx.strokeStyle = `rgba(${G.col.join(',')},${(.42 + G.tone * .38).toFixed(3)})`;
        ectx.lineWidth = G.w;
        ectx.lineCap = 'round';
        ectx.beginPath();
        ectx.moveTo(G.x, G.y);
        ectx.quadraticCurveTo(G.x + Math.sin(bend) * G.h * .35, G.y - G.h * .55, tipX, tipY);
        ectx.stroke();
      }
      const petalAmt = .62 + warmAmt * .38;
      for (const P of fallenPetals) {
        const pc = tintCol(P.col, bloom);
        const pa = P.a * petalAmt;
        const pr = P.r * (1 + Math.sin(t * P.freq + P.phase) * .035);
        const wob = Math.sin(t * P.freq + P.phase) * .10;
        ectx.save();
        ectx.translate(P.x, P.y);
        ectx.rotate(P.rot + wob);
        ectx.scale(1, P.flip);
        const rgb2 = pc.join(',');
        ectx.fillStyle = `rgba(32,84,48,${(pa * .18).toFixed(3)})`;
        ectx.beginPath();
        ectx.ellipse(1, 1.6, pr * 1.15, pr * .60, 0, 0, 6.283);
        ectx.fill();
        const pg = ectx.createLinearGradient(-pr, -pr * .6, pr, pr * .6);
        pg.addColorStop(0, `rgba(${rgb2},${(pa * .78).toFixed(3)})`);
        pg.addColorStop(1, `rgba(${rgb2},${pa.toFixed(3)})`);
        ectx.fillStyle = pg;
        ectx.beginPath();
        ectx.moveTo(-pr * .95, 0);
        ectx.bezierCurveTo(-pr * .85, -pr * .82, -pr * .18, -pr * 1.02, 0, -pr * .68);
        ectx.bezierCurveTo(pr * .18, -pr * 1.02, pr * .85, -pr * .82, pr * .95, 0);
        ectx.bezierCurveTo(pr * .72, pr * .78, -pr * .72, pr * .78, -pr * .95, 0);
        ectx.closePath();
        ectx.fill();
        ectx.strokeStyle = `rgba(255,252,246,${(pa * .42).toFixed(3)})`;
        ectx.lineWidth = .55;
        ectx.beginPath();
        ectx.moveTo(-pr * .62, 0);
        ectx.lineTo(pr * .40, -pr * .06);
        ectx.stroke();
        ectx.restore();
      }
      for (const B2 of groundBlooms) {
        const bend2 = Math.sin(t * B2.freq + B2.phase) * (.05 + bloom * .04) + gust * .10 + B2.lean;
        const tx = B2.x + Math.sin(bend2) * B2.h;
        const ty = B2.y - Math.cos(bend2) * B2.h;
        ectx.strokeStyle = 'rgba(72,132,78,.62)';
        ectx.lineWidth = 1;
        ectx.lineCap = 'round';
        ectx.beginPath();
        ectx.moveTo(B2.x, B2.y);
        ectx.lineTo(tx, ty);
        ectx.stroke();
        drawBlossom(ectx, tx, ty, B2.size, 5, B2.col, B2.core, B2.phase, .78, B2.kind);
      }
      ectx.restore();
    };

    const drawHills = (scroll: number) => {
      if (!ectx) return;
      const ew = w();
      const eh = h();
      for (let r = 0; r < hills.length; r++) {
        const H = hills[r];
        const C = H.cfg;
        const py = -scroll * eh * (.07 + r * .03);
        const col = mixRgb(C.col, [172, 210, 166], bloom * .16);
        const g = ectx.createLinearGradient(0, eh * (C.base - C.amp * 1.6), 0, eh * 1.5);
        g.addColorStop(0, `rgba(${col.join(',')},${C.alpha})`);
        g.addColorStop(1, `rgba(${col.join(',')},${C.alpha * .94})`);
        ectx.save();
        ectx.translate(-(ptx * (r + 1) * ew * .0025), py);
        ectx.fillStyle = g;
        ectx.beginPath();
        ectx.moveTo(H.pts[0].x * ew, eh * 1.5);
        for (const p of H.pts) ectx.lineTo(p.x * ew, p.y * eh);
        ectx.lineTo(H.pts[H.pts.length - 1].x * ew, eh * 1.5);
        ectx.closePath();
        ectx.fill();
        ectx.restore();
      }
    };

    const drawMeadow = (t: number, dt: number, scroll: number) => {
      if (!ectx) return;
      const ew = w();
      const eh = h();
      ectx.clearRect(0, 0, ew, eh);
      drawHills(scroll);
      const s = bloom;
      for (let L = 0; L < flowerLayers.length; L++) {
        const layer = flowerLayers[L];
        const C = layer.cfg;
        const px = -(ptx * (L + 1) * ew * .007);
        const py = -scroll * eh * (.15 + L * .10);
        ectx.save();
        ectx.translate(px, py);
        const leafRgb = C.leaf.join(',');
        for (let i = 0; i < layer.flowers.length; i++) {
          const F = layer.flowers[i];
          /* 阻尼弹簧：阵风 + 持续风驱动花茎弯折，风过回弹 */
          const target = Math.sin(t * F.freq + F.phase) * (.045 + s * .085) * C.sway
            + Math.sin(t * 2.1 + F.phase * .6) * .018 * C.sway
            + gust * .20 * C.sway + F.lean;
          F.bend += (target - F.bend) * Math.min(1, dt * 3.2);
          const tipX = F.x + Math.sin(F.bend) * F.h;
          const tipY = F.y - Math.cos(F.bend) * F.h;
          ectx.strokeStyle = `rgba(${leafRgb},${(C.alpha * .92).toFixed(3)})`;
          ectx.lineWidth = F.w;
          ectx.lineCap = 'round';
          ectx.beginPath();
          ectx.moveTo(F.x, F.y);
          ectx.quadraticCurveTo(F.x + Math.sin(F.bend) * F.h * .32, F.y - F.h * .56, tipX, tipY);
          ectx.stroke();
          if (F.hasLeaf) {
            const lx = F.x + Math.sin(F.bend) * F.h * .48;
            const ly = F.y - F.h * .46;
            const lside = (i % 2 ? 1 : -1);
            ectx.fillStyle = `rgba(${leafRgb},${(C.alpha * .80).toFixed(3)})`;
            ectx.beginPath();
            ectx.ellipse(lx + lside * F.size * .42, ly, F.size * .52, F.size * .18, lside * -.45 + F.bend, 0, 6.283);
            ectx.fill();
          }
          const open = clamp(.55 + s * .55, .55, 1) * (F.bud ? .52 : 1);
          const col = tintCol(F.col, s);
          drawBlossom(ectx, tipX, tipY, F.size * open, F.petals, col, F.core, F.spin + F.bend * .5, C.alpha, F.kind);
        }
        /* 连绵草地基底：遮住花根、底边超画避免视差露白 */
        const gb = ectx.createLinearGradient(0, eh * (C.base - .03), 0, eh * 1.5);
        gb.addColorStop(0, `rgba(${C.ground.join(',')},0)`);
        gb.addColorStop(.34, `rgba(${C.ground.join(',')},${C.alpha})`);
        gb.addColorStop(1, `rgba(${C.ground.join(',')},${C.alpha})`);
        ectx.fillStyle = gb;
        ectx.beginPath();
        ectx.moveTo(-ew * .1, eh * 1.5);
        for (let gx = -ew * .1; gx <= ew * 1.1; gx += 26) {
          const gy = eh * C.base + Math.sin(gx * .010 + L * 2) * (5 + L * 2) + Math.cos(gx * .027) * 3;
          ectx.lineTo(gx, gy);
        }
        ectx.lineTo(ew * 1.1, eh * 1.5);
        ectx.closePath();
        ectx.fill();
        ectx.restore();
      }
      drawGroundDetail(t, scroll);
      /* 前景柔焦大花与花间金色光斑 */
      ectx.save();
      ectx.translate(0, -scroll * eh * .36);
      ectx.filter = 'blur(3.5px)';
      for (const B of foreBlooms) {
        const bt = Math.sin(t * B.freq + B.phase) * (.05 + s * .08) + gust * .16 + B.lean;
        const bx = B.x + Math.sin(bt) * B.h;
        const by = B.y - Math.cos(bt) * B.h;
        ectx.strokeStyle = 'rgba(62,126,74,.55)';
        ectx.lineWidth = 3.2;
        ectx.lineCap = 'round';
        ectx.beginPath();
        ectx.moveTo(B.x, B.y + eh * .1);
        ectx.quadraticCurveTo(B.x + Math.sin(bt) * B.h * .3, B.y - B.h * .5, bx, by);
        ectx.stroke();
        drawBlossom(ectx, bx, by, B.size, B.petals, tintCol(B.col, s), B.core, B.spin + bt * .4, .62, B.kind);
      }
      ectx.filter = 'none';
      if (!reduced) {
        for (const bo of bokeh) {
          bo.x += (bo.vx + gust * 10) * dt;
          bo.y += bo.vy * dt;
          if (bo.y < eh * .32) { bo.y = eh * (.92 + Math.random() * .1); bo.x = Math.random() * ew; }
          if (bo.x < -12) bo.x = ew + 12;
          if (bo.x > ew + 12) bo.x = -12;
          const ba = bo.a * (.6 + .4 * Math.sin(t * 1.3 + bo.ph)) * (.5 + bloom * .5);
          const bg = ectx.createRadialGradient(bo.x, bo.y, 0, bo.x, bo.y, bo.r);
          bg.addColorStop(0, `rgba(255,236,188,${ba.toFixed(3)})`);
          bg.addColorStop(1, 'rgba(255,220,170,0)');
          ectx.fillStyle = bg;
          ectx.beginPath();
          ectx.arc(bo.x, bo.y, bo.r, 0, 6.283);
          ectx.fill();
        }
      }
      ectx.restore();
    };

    /* 蝶影层：多频随机游走 + 振翅脉冲速度 + 偶发悬停 + 分层蝶翼 */
    const drawFlutter = (t: number, dt: number, scroll: number) => {
      if (!flctx) return;
      const flw = w();
      const flh = h();
      flctx.clearRect(0, 0, flw, flh);
      const a0 = bloom * (.55 + .45 * Math.sin(clamp(bloom, 0, 1) * Math.PI));
      if (a0 < .02) return;
      flctx.save();
      flctx.translate(0, -scroll * flh * .12);
      for (const B of butterflies) {
        let resting = false;
        const glide = ss(.10, .72, Math.sin(t * B.glideFreq + B.glidePh));
        const flapPhase = t * B.flap + B.ph;
        const beat = Math.abs(Math.sin(flapPhase));
        if (!reduced) {
          const turn = Math.sin(t * B.turnFreq + B.turnPh) * .95
            + Math.sin(t * B.turnFreq * .43 + B.wanderPh) * .62
            + Math.cos(t * 1.73 + B.ph) * .14;
          B.ang += turn * dt * .9;
          B.nextRest -= dt;
          if (B.nextRest <= 0) { B.rest = .5 + Math.random() * 1.1; B.nextRest = 3 + Math.random() * 5; }
          resting = B.rest > 0;
          if (resting) B.rest -= dt;
          const pulse = (.55 + .45 * beat) * (1 - glide * .42);
          const v = B.speed * pulse * (resting ? .05 : 1);
          B.x += Math.cos(B.ang) * v * dt + gust * 14 * dt;
          B.y += Math.sin(B.ang) * v * dt * .60 + Math.sin(t * 1.3 + B.ph) * 6 * dt * (resting ? .15 : 1);
          if (B.x < -30) { B.x = flw + 20; B.ang = Math.PI + (Math.random() - .5); }
          if (B.x > flw + 30) { B.x = -20; B.ang = (Math.random() - .5); }
          if (B.y < flh * .26) { B.y = flh * .26; B.ang = Math.abs(B.ang) * .5; }
          if (B.y > flh * .88) { B.y = flh * .88; B.ang = -Math.abs(B.ang) * .5; }
        }
        const wing = resting
          ? (.54 + .16 * beat)
          : lerp(.14 + .86 * beat, .72 + .06 * Math.sin(flapPhase * .5), glide);
        const a = a0 * (resting ? .85 : (.72 + .28 * Math.sin(t * 1.5 + B.ph)));
        const rgb = B.col.join(',');
        const S = B.size;
        const bob = resting ? 0 : Math.sin(flapPhase) * (1 - glide) * S * .07;
        flctx.save();
        flctx.translate(B.x, B.y + bob);
        flctx.rotate(B.ang + Math.PI / 2 + Math.sin(t * B.turnFreq + B.turnPh) * .12);
        for (let side = -1; side <= 1; side += 2) {
          const g = flctx.createLinearGradient(0, 0, side * S * 1.25 * wing, -S * .75);
          g.addColorStop(0, `rgba(${rgb},${(a * .92).toFixed(3)})`);
          g.addColorStop(1, `rgba(${rgb},${(a * .62).toFixed(3)})`);
          flctx.fillStyle = g;
          flctx.beginPath();
          flctx.moveTo(0, -S * .12);
          flctx.quadraticCurveTo(side * S * .95 * wing, -S * 1.05, side * S * 1.20 * wing, -S * .42);
          flctx.quadraticCurveTo(side * S * 1.05 * wing, S * .18, 0, S * .12);
          flctx.closePath();
          flctx.fill();
          flctx.fillStyle = `rgba(${rgb},${(a * .70).toFixed(3)})`;
          flctx.beginPath();
          flctx.moveTo(0, S * .05);
          flctx.quadraticCurveTo(side * S * .78 * wing, S * .12, side * S * .68 * wing, S * .78);
          flctx.quadraticCurveTo(side * S * .34 * wing, S * 1.02, 0, S * .30);
          flctx.closePath();
          flctx.fill();
          flctx.fillStyle = `rgba(255,250,240,${(a * .72).toFixed(3)})`;
          flctx.beginPath();
          flctx.arc(side * S * .86 * wing, -S * .48, Math.max(.7, S * .11 * wing), 0, 6.283);
          flctx.arc(side * S * .48 * wing, S * .60, Math.max(.6, S * .08 * wing), 0, 6.283);
          flctx.fill();
          flctx.strokeStyle = `rgba(90,44,68,${(a * .26).toFixed(3)})`;
          flctx.lineWidth = .6;
          flctx.beginPath();
          flctx.moveTo(0, -S * .05);
          flctx.lineTo(side * S * .95 * wing, -S * .45);
          flctx.stroke();
        }
        flctx.strokeStyle = `rgba(64,34,52,${(a * .78).toFixed(3)})`;
        flctx.lineWidth = Math.max(.9, S * .12);
        flctx.lineCap = 'round';
        flctx.beginPath();
        flctx.moveTo(0, -S * .42);
        flctx.lineTo(0, S * .62);
        flctx.stroke();
        flctx.lineWidth = .6;
        flctx.beginPath();
        flctx.moveTo(0, -S * .42);
        flctx.quadraticCurveTo(-S * .18, -S * .72, -S * .30, -S * .78);
        flctx.moveTo(0, -S * .42);
        flctx.quadraticCurveTo(S * .18, -S * .72, S * .30, -S * .78);
        flctx.stroke();
        flctx.restore();
      }
      flctx.restore();
    };

    /* 花雾层：谷间流动花香薄雾 + 终章斜阳丁达尔光柱与浮尘 */
    const drawMist = (t: number, scroll: number) => {
      if (!mctx) return;
      const mw = w();
      const mh = h();
      const myShift = -scroll * mh * .42;
      mctx.clearRect(0, 0, mw, mh);
      for (let i = 0; i < 3; i++) {
        const mx = mw * (.2 + i * .32) + Math.sin(t * (.10 + i * .035) + i) * mw * .12;
        const my = mh * (.66 + i * .075) + myShift;
        const rx = mw * (.34 + i * .05);
        const ry = mh * (.065 + i * .012);
        const g = mctx.createRadialGradient(mx, my, 0, mx, my, rx);
        const a = (.06 + bloom * .07) * (1 - i * .12);
        g.addColorStop(0, `rgba(255,250,240,${a.toFixed(3)})`);
        g.addColorStop(1, 'rgba(255,236,224,0)');
        mctx.fillStyle = g;
        mctx.save();
        mctx.translate(mx, my);
        mctx.scale(1, ry / rx);
        mctx.beginPath();
        mctx.arc(0, 0, rx, 0, 6.283);
        mctx.fill();
        mctx.restore();
      }
      if (warmAmt > .02) {
        const ca = warmAmt * (.90 + .10 * Math.sin(t * .55));
        mctx.save();
        mctx.filter = 'blur(22px)';
        const lg = mctx.createLinearGradient(mw * .78, -mh * .08, mw * .62, mh * .95);
        lg.addColorStop(0, `rgba(255,226,146,${(ca * .30).toFixed(3)})`);
        lg.addColorStop(.45, `rgba(255,216,150,${(ca * .16).toFixed(3)})`);
        lg.addColorStop(1, 'rgba(255,214,160,0)');
        mctx.fillStyle = lg;
        mctx.beginPath();
        mctx.moveTo(mw * .74, -mh * .10);
        mctx.lineTo(mw * .82, -mh * .10);
        mctx.lineTo(mw * .76, mh * .96);
        mctx.lineTo(mw * .54, mh * .96);
        mctx.closePath();
        mctx.fill();
        const lg2 = mctx.createLinearGradient(mw * .88, -mh * .08, mw * .80, mh * .78);
        lg2.addColorStop(0, `rgba(255,234,168,${(ca * .18).toFixed(3)})`);
        lg2.addColorStop(1, 'rgba(255,214,160,0)');
        mctx.fillStyle = lg2;
        mctx.beginPath();
        mctx.moveTo(mw * .86, -mh * .10);
        mctx.lineTo(mw * .90, -mh * .10);
        mctx.lineTo(mw * .86, mh * .80);
        mctx.lineTo(mw * .76, mh * .80);
        mctx.closePath();
        mctx.fill();
        mctx.filter = 'none';
        for (let d = 0; d < 18; d++) {
          const h1 = hash01(d * 17.3 + 5);
          const h2 = hash01(d * 31.7 + 9);
          const h3 = hash01(d * 53.1 + 2);
          const dy = (h2 + t * .012 * (.5 + h3)) % 1;
          const dx = .60 + dy * .20 + (h1 - .5) * .16 * (1 - dy * .3);
          const da = ca * (.10 + .24 * h3) * Math.sin(Math.PI * dy) * (.6 + .4 * Math.sin(t * 1.4 + d));
          mctx.fillStyle = `rgba(255,232,160,${da.toFixed(3)})`;
          mctx.beginPath();
          mctx.arc(mw * dx, mh * (1 - dy * .86), .6 + h1 * 1.2, 0, 6.283);
          mctx.fill();
        }
        mctx.restore();
      }
    };

    const drawStatic = () => {
      drawGlowsky(0, sp);
      drawMeadow(0, 0, sp);
      drawFlutter(0, 0, sp);
      drawMist(0, sp);
    };

    const loop = (t: number) => {
      if (reduced || document.hidden) { loopRafId = 0; return; }
      const dt = lastT ? Math.min((t - lastT) / 1000, .05) : .016;
      lastT = t;
      const ts = t / 1000;
      ptx += (ptrX - ptx) * Math.min(1, dt * 4);
      sp += (scrollP - sp) * Math.min(1, dt * 6);
      /* 连续柔和阵风：多频正弦叠加，平滑无跳变 */
      gust = Math.max(0, (.30 + .26 * Math.sin(ts * .62)
        + .16 * Math.sin(ts * .29 + 1.7)
        + .08 * Math.sin(ts * 1.13 + .6)) * (.35 + bloom));
      drawGlowsky(ts, sp);
      drawMeadow(ts, dt, sp);
      drawFlutter(ts, dt, sp);
      drawMist(ts, sp);
      loopRafId = window.requestAnimationFrame(loop);
    };

    const startLoop = () => {
      if (!reduced && !loopRafId) { lastT = 0; loopRafId = window.requestAnimationFrame(loop); }
    };

    const update = () => {
      const y = scroller ? scroller.scrollTop : window.scrollY;
      const vh = scroller ? scroller.clientHeight : window.innerHeight;
      const c = chapterFloat(sections, y, vh);
      lastKey = setSkyVars(root, c, SKY, HAZE_NEUTRAL, 0, lastKey, { bloom: true });
      const css = getComputedStyle(root);
      bloom = parseFloat(css.getPropertyValue('--lf-bloom')) || 0;
      warmAmt = parseFloat(css.getPropertyValue('--lf-warm')) || 0;
      const maxScroll = Math.max(1, (scroller ? scroller.scrollHeight : document.documentElement.scrollHeight) - vh);
      scrollP = clamp(y / maxScroll, 0, 1);
      if (reduced) { sp = scrollP; drawStatic(); }
      const active = clamp(Math.round(c), 0, Math.max(0, sections.length - 1));
      if (active !== lastActive) {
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
      ptrX = (e.clientX / w() - .5) * 2;
    };

    const rebuildAll = () => {
      if (!cloudPuffs.length) {
        [4101, 4207, 4313, 4429, 4547, 4663, 4789, 4903].forEach((seed) => cloudPuffs.push(buildCloudPuff(seed)));
      }
      sizeCanvas(glowskyRef.current);
      sizeCanvas(meadowRef.current);
      sizeCanvas(mistRef.current);
      sizeCanvas(flutterRef.current);
      buildClouds();
      buildMeadow();
      buildButterflies();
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
      clouds = [];
      hills = [];
      flowerLayers = [];
      foreBlooms = [];
      bokeh = [];
      grassBands = [];
      groundBlades = [];
      fallenPetals = [];
      groundBlooms = [];
      butterflies = [];
      clearStageVars(root);
    };
  }, []);

  return (
    <>
      <div className="bf-stage" ref={stageRef} aria-hidden="true">
        <div className="bf-sky" />
        <canvas className="bf-glowsky" ref={glowskyRef} />
        <canvas className="bf-meadow" ref={meadowRef} />
        <canvas className="bf-mist" ref={mistRef} />
        <div className="bf-grain" />
        <div className="bf-vignette" />
      </div>
      <canvas className="bf-flutter" ref={flutterRef} aria-hidden="true" />
    </>
  );
};

export default BloomStage;
