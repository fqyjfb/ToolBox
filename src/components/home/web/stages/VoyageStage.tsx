import React, { useEffect, useRef } from 'react';
import { clamp, mulberry32, chapterFloat, getChapterMetrics, getScroller, getSceneRoot, isCoarsePointer, setSkyVars, clearStageVars, sizeCanvas, warpAt, type SkyStops, type HazeStops } from '../stageUtils';
import './VoyageStage.css';

interface VoyageStageProps {
  /** 仅当整数章节变化时回调，供航点导航 aria-current 使用 */
  onActiveChapterChange?: (active: number) => void;
  /** 移动端/桌面背景层按档缩减粒子与画布密度，Web 端保持默认 1 */
  densityScale?: number;
}

type RGB = [number, number, number];
interface Star { x: number; y: number; z: number; tint: number; tw: number; ph: number; depthSpeed: number; }
interface Meteor { x: number; y: number; dx: number; dy: number; wait: number; fall: number; tail: number; age: number; life: number; }
interface Mote { x: number; y: number; r: number; vx: number; vy: number; ph: number; a: number; }
interface Wake { x: number; y: number; vx: number; vy: number; life: number; max: number; r: number; }

/* 序章近地夜空 → 轨道蓝 → 星云紫 → 巨行星 → 深空跃迁 */
const SKY: SkyStops = [
  [[7, 11, 22], [14, 24, 46], [28, 44, 78]],
  [[5, 13, 30], [12, 30, 62], [26, 60, 104]],
  [[14, 10, 34], [30, 22, 62], [58, 38, 92]],
  [[10, 13, 29], [22, 27, 54], [44, 50, 86]],
  [[4, 6, 16], [10, 15, 36], [24, 30, 66]],
];
const HAZE_NEUTRAL: HazeStops = [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
const STAR_PALETTE = ['248,251,255', '198,224,255', '255,226,182', '206,190,255'];

function hash01(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** 值噪声 + FBM：生成稳定的星云密度场 */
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

function mixRgb(a: RGB, b: RGB, t: number): RGB {
  return [Math.round(a[0] + (b[0] - a[0]) * t), Math.round(a[1] + (b[1] - a[1]) * t), Math.round(a[2] + (b[2] - a[2]) * t)];
}

function bell(c: number, center: number, width: number): number {
  const d = (c - center) / width;
  return Math.exp(-d * d * 2.2);
}

interface NebulaTextures { texA: HTMLCanvasElement; texB: HTMLCanvasElement; }
/** 模块级确定性贴图缓存：key 含尺寸/纵横比与 seed，跨尺寸复用避免重复 FBM 烘焙 */
const nebulaCache = new Map<string, NebulaTextures>();

function getNebulaTextures(tw: number, th: number): NebulaTextures {
  const key = `${tw}x${th}|3.7,11.3`;
  const cached = nebulaCache.get(key);
  if (cached) return cached;
  const texA = buildNebulaTex(3.7, [
    { x: .28, y: .34, rx: .42, ry: .36, w: 1.0, tint: .15 },
    { x: .72, y: .56, rx: .40, ry: .34, w: .85, tint: .85 },
  ], [[86, 142, 232], [166, 112, 238]], tw, th);
  const texB = buildNebulaTex(11.3, [
    { x: .56, y: .30, rx: .46, ry: .32, w: .9, tint: .9 },
    { x: .34, y: .68, rx: .38, ry: .30, w: .8, tint: .1 },
  ], [[72, 198, 214], [244, 176, 120]], tw, th);
  const built = { texA, texB };
  if (nebulaCache.size >= 6) {
    const oldest = nebulaCache.keys().next().value;
    if (oldest !== undefined) nebulaCache.delete(oldest);
  }
  nebulaCache.set(key, built);
  return built;
}

function spawnStar(rnd: () => number, z?: number): Star {
  return {
    x: (rnd() - .5) * 2.6,
    y: (rnd() - .5) * 2.6,
    z: z ?? (.06 + rnd() * .94),
    tint: rnd() < .68 ? 0 : rnd() < .55 ? 1 : rnd() < .6 ? 2 : 3,
    tw: 1.2 + rnd() * 3.2,
    ph: rnd() * 6.283,
    depthSpeed: .62 + rnd() * .76,
  };
}

interface NebulaCore { x: number; y: number; rx: number; ry: number; w: number; tint: number; }
function buildNebulaTex(seed: number, cores: NebulaCore[], palette: [RGB, RGB], w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const data = img.data;
  for (let y = 0; y < h; y++) {
    const ny = y / h;
    for (let x = 0; x < w; x++) {
      const nx = x / w;
      const n = fbm(nx * 3.2 + seed, ny * 3.2 + seed * .7, 4);
      const n2 = fbm(nx * 6.4 - seed * .4, ny * 6.4 + seed, 3);
      let dens = 0;
      let mix = 0;
      for (let i = 0; i < cores.length; i++) {
        const C = cores[i];
        const dx = (nx - C.x) / C.rx;
        const dy = (ny - C.y) / C.ry;
        const gauss = Math.exp(-(dx * dx + dy * dy) * 2.2);
        dens += gauss * C.w;
        mix += gauss * C.w * C.tint;
      }
      const a = clamp((dens * (.42 + n * 1.15) - .18) * (.65 + n2 * .6), 0, 1);
      const tnorm = dens > .001 ? clamp(mix / dens, 0, 1) : 0;
      const col = mixRgb(palette[0], palette[1], tnorm);
      const idx = (y * w + x) * 4;
      data[idx] = col[0];
      data[idx + 1] = col[1];
      data[idx + 2] = col[2];
      data[idx + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

const VoyageStage: React.FC<VoyageStageProps> = ({ onActiveChapterChange, densityScale = 1 }) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const callbackRef = useRef(onActiveChapterChange);
  callbackRef.current = onActiveChapterChange;

  const nebulaRef = useRef<HTMLCanvasElement>(null);
  const starfieldRef = useRef<HTMLCanvasElement>(null);
  const worldsRef = useRef<HTMLCanvasElement>(null);
  const meteorsRef = useRef<HTMLCanvasElement>(null);
  const motesRef = useRef<HTMLCanvasElement>(null);
  const shipRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const stage = stageRef.current;
    const root = getSceneRoot(stage);
    if (!stage || !root) return;

    const lowDensity = densityScale < 1;
    const dprCap = lowDensity ? 1.5 : 2;
    const wakeLimit = lowDensity ? 18 : 36;
    const meteorLimit = lowDensity ? 2 : 3;
    const warpStarStep = lowDensity ? 2 : 1;
    const texW = lowDensity ? 220 : 300;

    const reducedMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reduced = reducedMQ.matches;
    let disposed = false;
    let resizeTimer = 0;
    let loopRafId = 0;
    let scrollRafId = 0;
    let bakeId = 0;
    let bakeMode: 'raf' | 'idle' | 'timer' | '' = '';
    let ticking = false;
    let lastT = 0;
    let lastKey = '';
    let lastActive = -1;
    let lastShipC = NaN;
    let curC = 0;
    let warp = 0;
    let ptrX = 0;
    let ptrY = 0;
    let ptx = 0;
    let pty = 0;
    let W = 0;
    let H = 0;
    let nebulaCtx: CanvasRenderingContext2D | null = null;
    let starfieldCtx: CanvasRenderingContext2D | null = null;
    let worldsCtx: CanvasRenderingContext2D | null = null;
    let meteorsCtx: CanvasRenderingContext2D | null = null;
    let motesCtx: CanvasRenderingContext2D | null = null;
    let shipW = 90;
    let shipVisible = false;
    let texA: HTMLCanvasElement | null = null;
    let texB: HTMLCanvasElement | null = null;
    let stars: Star[] = [];
    let meteors: Meteor[] = [];
    let nextMeteor = 1;
    let motes: Mote[] = [];
    let moteSeeds: Array<{ nx: number; ny: number; r: number; vx: number; vy: number; ph: number; a: number }> | null = null;
    let motesKey = '';
    let wake: Wake[] = [];

    const scroller = getScroller(stage);
    const scrollTop = () => (scroller ? scroller.scrollTop : window.scrollY);
    const viewHeight = () => (scroller ? scroller.clientHeight : window.innerHeight);

    /* 镜像 VoyageStage.css:38 的 clamp(4.5rem,8vw,7.5rem)，根字号基准 16px；仅在 resize/可见性变化时读取布局 */
    const refreshShipMetrics = () => {
      const ship = shipRef.current;
      shipVisible = ship !== null && ship.offsetParent !== null;
      shipW = clamp(window.innerWidth * .08, 4.5 * 16, 7.5 * 16);
    };

    const cancelBake = () => {
      if (!bakeId) return;
      if (bakeMode === 'raf') window.cancelAnimationFrame(bakeId);
      else if (bakeMode === 'idle') window.cancelIdleCallback?.(bakeId);
      else window.clearTimeout(bakeId);
      bakeId = 0;
      bakeMode = '';
    };

    const bakeTextures = (tw: number, th: number) => {
      const built = getNebulaTextures(tw, th);
      texA = built.texA;
      texB = built.texB;
      if (reduced) drawStatic();
    };

    const scheduleBake = (tw: number, th: number) => {
      cancelBake();
      const key = `${tw}x${th}|3.7,11.3`;
      const cached = nebulaCache.get(key);
      if (cached) {
        texA = cached.texA;
        texB = cached.texB;
        return;
      }
      texA = null;
      texB = null;
      const run = () => {
        bakeId = 0;
        bakeMode = '';
        if (disposed) return;
        bakeTextures(tw, th);
      };
      if (typeof window.requestIdleCallback === 'function') {
        bakeMode = 'idle';
        bakeId = window.requestIdleCallback(run, { timeout: 300 });
      } else {
        /* Safari 无 rIC：延后 1 帧再 setTimeout，避免首屏阻塞 */
        bakeMode = 'raf';
        bakeId = window.requestAnimationFrame(() => {
          bakeId = 0;
          if (disposed) return;
          bakeMode = 'timer';
          bakeId = window.setTimeout(run, 1);
        });
      }
    };

    const sizeAll = () => {
      W = window.innerWidth;
      H = window.innerHeight;
      nebulaCtx = sizeCanvas(nebulaRef.current, dprCap);
      starfieldCtx = sizeCanvas(starfieldRef.current, dprCap);
      worldsCtx = sizeCanvas(worldsRef.current, dprCap);
      meteorsCtx = sizeCanvas(meteorsRef.current, dprCap);
      motesCtx = sizeCanvas(motesRef.current, dprCap);
      refreshShipMetrics();
      const th = Math.max(140, Math.round(texW * H / W));
      scheduleBake(texW, th);
      const starN = W < 700 ? (lowDensity ? 130 : 260) : (lowDensity ? 240 : 480);
      const moteN = W < 700 ? (lowDensity ? 13 : 26) : (lowDensity ? 23 : 46);
      /* 固定种子星点只与数量有关，resize 时保留现有运动状态不重生成 */
      if (stars.length !== starN) {
        const srnd = mulberry32(2029);
        stars = [];
        for (let i = 0; i < starN; i++) stars.push(spawnStar(srnd));
      }
      meteors = [];
      nextMeteor = 1;
      /* 固定种子微尘基值只生成一次，resize 仅按新视口缩放坐标 */
      if (!moteSeeds || moteSeeds.length !== moteN) {
        const mrnd = mulberry32(881);
        moteSeeds = [];
        for (let i = 0; i < moteN; i++) {
          moteSeeds.push({
            nx: mrnd(), ny: mrnd(), r: .6 + mrnd() * 1.6,
            vx: (mrnd() - .5) * 6, vy: -2 - mrnd() * 5, ph: mrnd() * 6.283, a: .10 + mrnd() * .24,
          });
        }
      }
      const mKey = `${moteN}|${W}|${H}`;
      if (motesKey !== mKey) {
        motesKey = mKey;
        motes = moteSeeds.map((s) => ({
          x: s.nx * W, y: s.ny * H, r: s.r, vx: s.vx, vy: s.vy, ph: s.ph, a: s.a,
        }));
      }
      wake = [];
    };

    const drawNebula = (t: number, w: number, h: number) => {
      const ctx = nebulaCtx;
      if (!ctx || !texA || !texB) return;
      ctx.clearRect(0, 0, w, h);
      const fade = .68 + .32 * Math.sin(clamp(curC / 4, 0, 1) * Math.PI);
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = fade * (.72 + .18 * clamp((curC - 1) / 1.5, 0, 1));
      ctx.drawImage(texA, w * (-.08 + Math.sin(t * .055) * .045), h * (-.06 + Math.cos(t * .043) * .04), w * 1.18, h * 1.18);
      ctx.globalAlpha = fade * (.46 + .26 * clamp((curC - 1) / 1.5, 0, 1));
      ctx.drawImage(texB, w * (-.10 + Math.cos(t * .038) * .05), h * (-.08 + Math.sin(t * .05) * .045), w * 1.20, h * 1.20);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    };

    const drawStarfield = (t: number, dt: number, w: number, h: number) => {
      const ctx = starfieldCtx;
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      ptx += (ptrX - ptx) * Math.min(1, dt * 4);
      pty += (ptrY - pty) * Math.min(1, dt * 4);
      const cx = w * .5 - ptx * w * .028;
      const cy = h * .5 - pty * h * .028;
      const focal = Math.min(w, h) * .82;
      const speedK = reduced ? 0 : (.055 + warp * .36) * dt;
      if (warp > .02) {
        const coreR = Math.min(w, h) * (.10 + warp * .16);
        const cg = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR);
        cg.addColorStop(0, `rgba(226,240,255,${(.30 * warp).toFixed(3)})`);
        cg.addColorStop(.28, `rgba(138,196,255,${(.16 * warp).toFixed(3)})`);
        cg.addColorStop(.68, `rgba(126,140,240,${(.055 * warp).toFixed(3)})`);
        cg.addColorStop(1, 'rgba(90,110,220,0)');
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.arc(cx, cy, coreR, 0, 6.283);
        ctx.fill();
        for (let ri = 0; ri < 3; ri++) {
          const rp = (t * .22 + ri / 3) % 1;
          const rr = coreR * (.35 + rp * 2.4);
          ctx.strokeStyle = `rgba(170,210,255,${(warp * (1 - rp) * rp * .16).toFixed(3)})`;
          ctx.lineWidth = 1 + (1 - rp) * 2.5;
          ctx.beginPath();
          ctx.ellipse(cx, cy, rr, rr * .72, 0, 0, 6.283);
          ctx.stroke();
        }
      }
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        if (!reduced) {
          s.z -= speedK * s.depthSpeed * (.45 + s.z);
          s.x += Math.sin(t * .08 + s.ph) * .00035;
          s.y += Math.cos(t * .07 + s.ph) * .00035;
        }
        if (s.z < .04 || Math.abs(s.x / s.z) > 3.4 || Math.abs(s.y / s.z) > 3.4) {
          const rnd = mulberry32(1000 + i * 31 + Math.floor(t * 13) * 7);
          stars[i] = spawnStar(rnd, .96 + rnd() * .04);
          continue;
        }
        const inv = 1 / s.z;
        const sx = cx + s.x * inv * focal;
        const sy = cy + s.y * inv * focal;
        const rad = clamp((1.06 - s.z) * 1.9 + .35, .35, 2.7);
        const tw = .62 + .38 * Math.sin(t * s.tw + s.ph);
        const alpha = clamp((1.04 - s.z) * .92 + .08, 0, 1) * tw;
        const col = STAR_PALETTE[s.tint];
        const trail = warp * clamp(1 - s.z, 0, 1);
        if (trail > .03 && !reduced && i % warpStarStep === 0) {
          const pz = Math.min(1, s.z + warp * (.07 + .11 * (1 - s.z)) * s.depthSpeed + speedK * s.depthSpeed);
          const px = cx + s.x / pz * focal;
          const py = cy + s.y / pz * focal;
          const lg = ctx.createLinearGradient(px, py, sx, sy);
          lg.addColorStop(0, `rgba(${col},0)`);
          lg.addColorStop(.55, `rgba(${col},${(alpha * .28).toFixed(3)})`);
          lg.addColorStop(1, `rgba(${col},${(alpha * .88).toFixed(3)})`);
          ctx.strokeStyle = lg;
          ctx.lineWidth = rad * (1 + warp * .9);
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(sx, sy);
          ctx.stroke();
          if (rad > 1.25 && trail > .18) {
            const lg2 = ctx.createLinearGradient(px, py, sx, sy);
            lg2.addColorStop(0, 'rgba(255,252,244,0)');
            lg2.addColorStop(1, `rgba(255,252,244,${(alpha * .62).toFixed(3)})`);
            ctx.strokeStyle = lg2;
            ctx.lineWidth = Math.max(.6, rad * .32);
            ctx.beginPath();
            ctx.moveTo(px, py);
            ctx.lineTo(sx, sy);
            ctx.stroke();
          }
        }
        ctx.fillStyle = `rgba(${col},${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, rad, 0, 6.283);
        ctx.fill();
        if (rad > 1.9 && alpha > .55 && i % warpStarStep === 0) {
          const fl = rad * 3.2;
          const fg = ctx.createLinearGradient(sx - fl, sy, sx + fl, sy);
          fg.addColorStop(0, `rgba(${col},0)`);
          fg.addColorStop(.5, `rgba(${col},${(alpha * .42).toFixed(3)})`);
          fg.addColorStop(1, `rgba(${col},0)`);
          ctx.fillStyle = fg;
          ctx.fillRect(sx - fl, sy - .45, fl * 2, .9);
        }
      }
    };

    const drawEarth = (ctx: CanvasRenderingContext2D, t: number, w: number, h: number) => {
      const a = clamp(.62 + curC * .38, 0, 1) * clamp(1 - (curC - 1) / .85, 0, 1);
      if (a < .02) return;
      const R = Math.min(w, h) * 1.08;
      const cx = w * .5;
      const cy = h + R * .82 + (1 - clamp(curC, 0, 1)) * h * .06;
      const top = cy - R;
      ctx.save();
      const halo = ctx.createRadialGradient(cx, cy, R * .92, cx, cy, R * 1.12);
      halo.addColorStop(0, `rgba(120,196,255,${(.52 * a).toFixed(3)})`);
      halo.addColorStop(.45, `rgba(86,158,236,${(.20 * a).toFixed(3)})`);
      halo.addColorStop(1, 'rgba(60,120,200,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.12, 0, 6.283);
      ctx.fill();
      const body = ctx.createRadialGradient(cx - R * .22, cy - R * .78, R * .06, cx, cy, R);
      body.addColorStop(0, `rgba(96,172,228,${(.9 * a).toFixed(3)})`);
      body.addColorStop(.42, `rgba(38,104,168,${(.85 * a).toFixed(3)})`);
      body.addColorStop(1, `rgba(8,26,56,${(.88 * a).toFixed(3)})`);
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, 6.283);
      ctx.fill();
      ctx.strokeStyle = `rgba(168,224,255,${(.62 * a).toFixed(3)})`;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(cx, cy, R - 1, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();
      const dawn = clamp(1 - curC, 0, 1) * a;
      if (dawn > .02) {
        const dx = cx - R * .55;
        const dy = cy - Math.sqrt(Math.max(0, R * R - (dx - cx) * (dx - cx)));
        const dg = ctx.createRadialGradient(dx, dy, 0, dx, dy, R * .42);
        dg.addColorStop(0, `rgba(255,214,158,${(.38 * dawn * (.8 + .2 * Math.sin(t * .4))).toFixed(3)})`);
        dg.addColorStop(.5, `rgba(255,192,140,${(.12 * dawn).toFixed(3)})`);
        dg.addColorStop(1, 'rgba(255,186,130,0)');
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.fillStyle = dg;
        ctx.beginPath();
        ctx.arc(dx, dy, R * .42, 0, 6.283);
        ctx.fill();
        ctx.restore();
      }
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, 6.283);
      ctx.clip();
      for (let i = 0; i < 4; i++) {
        const ox = (i - 1.5) * R * .42 + Math.sin(t * .035 + i * 1.9) * R * .03;
        const yy = top + 16 + (i % 2) * 24 + Math.cos(t * .05 + i) * 3;
        const gw = R * (.28 + hash01(i * 7) * .16);
        const cg = ctx.createRadialGradient(cx + ox, yy, 0, cx + ox, yy, gw * .5);
        cg.addColorStop(0, `rgba(224,240,255,${(.15 * a).toFixed(3)})`);
        cg.addColorStop(1, 'rgba(224,240,255,0)');
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.ellipse(cx + ox, yy, gw * .5, 8 + i * 1.5, 0, 0, 6.283);
        ctx.fill();
      }
      ctx.restore();
      ctx.restore();
    };

    const drawRingedPlanet = (ctx: CanvasRenderingContext2D, t: number, w: number, h: number) => {
      const a = bell(curC, 3.0, .76);
      if (a < .02) return;
      const R = Math.min(w, h) * (.19 + .03 * clamp((curC - 2.2) / 1.2, 0, 1));
      const cx = w * .74 - (curC - 3) * w * .05;
      const cy = h * .46 + (curC - 3) * h * .03;
      const rx = R * 2.15;
      const ry = R * .56;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-.30);
      ctx.strokeStyle = `rgba(232,214,186,${(.30 * a).toFixed(3)})`;
      ctx.lineWidth = R * .30;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, Math.PI, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = `rgba(255,232,196,${(.46 * a).toFixed(3)})`;
      ctx.lineWidth = R * .07;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx * .86, ry * .86, 0, Math.PI, Math.PI * 2);
      ctx.stroke();
      const body = ctx.createRadialGradient(-R * .34, -R * .32, R * .08, 0, 0, R);
      body.addColorStop(0, `rgba(246,218,176,${(.96 * a).toFixed(3)})`);
      body.addColorStop(.5, `rgba(196,150,112,${(.92 * a).toFixed(3)})`);
      body.addColorStop(1, `rgba(44,34,44,${(.94 * a).toFixed(3)})`);
      ctx.fillStyle = body;
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, 6.283);
      ctx.fill();
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, R, 0, 6.283);
      ctx.clip();
      for (let b = -3; b <= 3; b++) {
        const by = b * R * .24;
        ctx.strokeStyle = `rgba(255,234,204,${((.06 + (b % 2 === 0 ? .05 : 0)) * a).toFixed(3)})`;
        ctx.lineWidth = R * (.06 + hash01(b + 9) * .05);
        ctx.beginPath();
        ctx.moveTo(-R, by);
        ctx.quadraticCurveTo(0, by + Math.sin(t * .12 + b) * 2, R, by);
        ctx.stroke();
      }
      ctx.restore();
      ctx.strokeStyle = `rgba(255,226,188,${(.34 * a).toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, R - .8, Math.PI * .7, Math.PI * 1.55);
      ctx.stroke();
      ctx.strokeStyle = `rgba(240,222,196,${(.52 * a).toFixed(3)})`;
      ctx.lineWidth = R * .30;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI);
      ctx.stroke();
      ctx.strokeStyle = `rgba(255,238,208,${(.72 * a).toFixed(3)})`;
      ctx.lineWidth = R * .07;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx * .86, ry * .86, 0, 0, Math.PI);
      ctx.stroke();
      ctx.strokeStyle = `rgba(120,96,84,${(.42 * a).toFixed(3)})`;
      ctx.lineWidth = R * .025;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx * .96, ry * .96, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      const ma = bell(curC, 3.05, .9) * .8;
      if (ma > .02) {
        const mx = cx + R * (1.95 + Math.cos(t * .14) * .25);
        const my = cy - R * (.72 + Math.sin(t * .14) * .18);
        const mr = R * .085;
        const mg = ctx.createRadialGradient(mx - mr * .3, my - mr * .3, 0, mx, my, mr);
        mg.addColorStop(0, `rgba(236,242,250,${ma.toFixed(3)})`);
        mg.addColorStop(1, `rgba(96,116,148,${(ma * .8).toFixed(3)})`);
        ctx.fillStyle = mg;
        ctx.beginPath();
        ctx.arc(mx, my, mr, 0, 6.283);
        ctx.fill();
      }
    };

    const drawWorlds = (t: number, w: number, h: number) => {
      const ctx = worldsCtx;
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      drawEarth(ctx, t, w, h);
      drawRingedPlanet(ctx, t, w, h);
    };

    const spawnMeteor = (w: number, h: number): Meteor => {
      const long = Math.random() < .40;
      const fromLeft = Math.random() < .5;
      return {
        x: w * (fromLeft ? (.05 + Math.random() * .45) : (.50 + Math.random() * .45)),
        y: h * (.06 + Math.random() * .40),
        dx: (fromLeft ? 1 : -1) * (.45 + Math.random() * .5),
        dy: .35 + Math.random() * .45,
        wait: 1.4 + Math.random() * 1.4,
        fall: long ? (2.2 + Math.random() * 1.2) : (1.0 + Math.random() * .8),
        tail: long ? (130 + Math.random() * 90) : (55 + Math.random() * 55),
        age: 0,
        life: 0,
      };
    };

    const drawMeteors = (dt: number, w: number, h: number) => {
      const ctx = meteorsCtx;
      if (!ctx || reduced) return;
      ctx.clearRect(0, 0, w, h);
      nextMeteor -= dt;
      if (nextMeteor <= 0 && meteors.length < meteorLimit) {
        meteors.push(spawnMeteor(w, h));
        nextMeteor = 2.4 + Math.random() * 3.6;
      }
      for (let i = meteors.length - 1; i >= 0; i--) {
        const M = meteors[i];
        M.age += dt;
        if (M.age < M.wait) {
          const a = clamp(M.age / M.wait, 0, 1);
          ctx.fillStyle = `rgba(255,248,232,${(a * a * .95).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(M.x, M.y, .7 + a * 1.1, 0, 6.283);
          ctx.fill();
          const hg = ctx.createRadialGradient(M.x, M.y, 0, M.x, M.y, 6 + a * 5);
          hg.addColorStop(0, `rgba(255,240,208,${(a * .45).toFixed(3)})`);
          hg.addColorStop(1, 'rgba(255,240,208,0)');
          ctx.fillStyle = hg;
          ctx.beginPath();
          ctx.arc(M.x, M.y, 6 + a * 5, 0, 6.283);
          ctx.fill();
        } else {
          M.life += dt;
          const p = M.life / M.fall;
          if (p >= 1) { meteors.splice(i, 1); continue; }
          const dist = p * (M.fall * 260);
          const hx = M.x + M.dx * dist;
          const hy = M.y + M.dy * dist;
          const norm = Math.sqrt(M.dx * M.dx + M.dy * M.dy);
          const ux = M.dx / norm;
          const uy = M.dy / norm;
          const fade = clamp((1 - p) / .35, 0, 1) * clamp(p / .08, 0, 1);
          const tl = M.tail * (.55 + .45 * Math.sin(Math.PI * p));
          const tx = hx - ux * tl;
          const ty = hy - uy * tl;
          const g = ctx.createLinearGradient(tx, ty, hx, hy);
          g.addColorStop(0, 'rgba(255,236,196,0)');
          g.addColorStop(.72, `rgba(255,238,204,${(fade * .38).toFixed(3)})`);
          g.addColorStop(1, `rgba(255,252,240,${(fade * .95).toFixed(3)})`);
          ctx.strokeStyle = g;
          ctx.lineWidth = 1.4;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.lineTo(hx, hy);
          ctx.stroke();
          ctx.fillStyle = `rgba(255,252,240,${fade.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(hx, hy, 1.3, 0, 6.283);
          ctx.fill();
        }
      }
    };

    const drawMotes = (t: number, dt: number, w: number, h: number) => {
      const ctx = motesCtx;
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      for (let i = 0; i < motes.length; i++) {
        const m = motes[i];
        if (!reduced) {
          m.x += (m.vx - ptx * 4 + m.vx * warp * 2) * dt;
          m.y += m.vy * dt * (1 + warp * 1.5);
          if (m.y < -6) { m.y = h + 6; m.x = Math.random() * w; }
          if (m.x < -6) m.x = w + 6;
          if (m.x > w + 6) m.x = -6;
        }
        const a = m.a * (.6 + .4 * Math.sin(t * 1.3 + m.ph));
        ctx.fillStyle = `rgba(220,238,255,${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r, 0, 6.283);
        ctx.fill();
      }
      if (!reduced && shipVisible) {
        const p = clamp(curC / 4, 0, 1);
        const tx = -27 + p * 35;
        const ty = 26 - p * 34;
        const sc = 1 - p * .44;
        const rot = (-8 + p * 5) * Math.PI / 180;
        const ex = w * (.5 + tx / 100) + Math.cos(rot) * (-shipW * .37 * sc);
        const ey = h * (.5 + ty / 100) + Math.sin(rot) * (-shipW * .37 * sc);
        if (wake.length < wakeLimit) {
          const j = Math.random() * .5 - .25;
          wake.push({
            x: ex + Math.sin(j) * 2,
            y: ey + Math.cos(j) * 2,
            vx: -Math.cos(rot) * (24 + warp * 140) * sc + j * 10,
            vy: -Math.sin(rot) * (24 + warp * 140) * sc + j * 8,
            life: 0,
            max: .55 + Math.random() * .45 + warp * .25,
            r: (.5 + Math.random() * 1.1) * sc,
          });
        }
        for (let k = wake.length - 1; k >= 0; k--) {
          const wp = wake[k];
          wp.life += dt;
          if (wp.life >= wp.max) { wake.splice(k, 1); continue; }
          wp.x += wp.vx * dt;
          wp.y += wp.vy * dt;
          const f = 1 - wp.life / wp.max;
          const tint = warp > .45 ? '150,210,255' : '255,214,158';
          ctx.fillStyle = `rgba(${tint},${(f * f * (.42 + warp * .35)).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(wp.x, wp.y, wp.r * (.6 + f * .8), 0, 6.283);
          ctx.fill();
        }
      }
    };

    const updateShip = (c: number) => {
      if (Math.abs(c - lastShipC) <= 1e-4) return;
      lastShipC = c;
      const ship = shipRef.current;
      if (!ship) return;
      const p = clamp(c / 4, 0, 1);
      if (reduced) {
        ship.style.transform = 'translate3d(-50%,-50%,0)';
        ship.style.opacity = '.9';
        return;
      }
      const tx = -27 + p * 35;
      const ty = 26 - p * 34;
      const sc = 1 - p * .44;
      const rot = -8 + p * 5;
      ship.style.transform = `translate3d(calc(-50% + ${tx.toFixed(2)}vw),calc(-50% + ${ty.toFixed(2)}vh),0) rotate(${rot.toFixed(2)}deg) scale(${sc.toFixed(3)})`;
      ship.style.opacity = (.92 - p * .48).toFixed(3);
    };

    const drawStatic = () => {
      drawNebula(0, W, H);
      drawStarfield(0, 0, W, H);
      drawWorlds(0, W, H);
      drawMeteors(0, W, H);
      drawMotes(0, 0, W, H);
    };

    const loop = (t: number) => {
      if (reduced || document.hidden) { loopRafId = 0; return; }
      const dt = lastT ? Math.min((t - lastT) / 1000, .05) : .016;
      lastT = t;
      const ts = t / 1000;
      drawNebula(ts, W, H);
      drawStarfield(ts, dt, W, H);
      drawWorlds(ts, W, H);
      drawMeteors(dt, W, H);
      drawMotes(ts, dt, W, H);
      loopRafId = window.requestAnimationFrame(loop);
    };

    const startLoop = () => {
      if (!reduced && !loopRafId) { lastT = 0; loopRafId = window.requestAnimationFrame(loop); }
    };

    const update = () => {
      /* 集中读：章节几何来自 getChapterMetrics 缓存 tops/heights */
      const metrics = getChapterMetrics(root);
      const y = scrollTop();
      const vh = viewHeight();
      const c = chapterFloat(metrics, y, vh);
      curC = c;
      warp = warpAt(c);
      /* 集中写：保留 setSkyVars 对 --lf-warp 的写入，JS 侧按同精度派生避免 getComputedStyle 回读 */
      lastKey = setSkyVars(root, c, SKY, HAZE_NEUTRAL, 0, lastKey, { warp: true });
      updateShip(c);
      const active = clamp(Math.round(c), 0, Math.max(0, metrics.sections.length - 1));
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
      if (isCoarsePointer()) return;
      ptrX = (e.clientX / window.innerWidth - .5) * 2;
      ptrY = (e.clientY / window.innerHeight - .5) * 2;
    };

    const rebuildAll = () => {
      sizeAll();
      update();
      if (reduced) drawStatic();
    };

    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(rebuildAll, 150);
    };

    const onMotionChange = (e: MediaQueryListEvent) => {
      reduced = e.matches;
      lastShipC = NaN;
      if (reduced) {
        if (loopRafId) { window.cancelAnimationFrame(loopRafId); loopRafId = 0; }
        if (scrollRafId) { window.cancelAnimationFrame(scrollRafId); scrollRafId = 0; }
        update();
        drawStatic();
      } else {
        update();
        startLoop();
      }
    };

    const onVisibility = () => {
      if (!document.hidden) {
        refreshShipMetrics();
        startLoop();
      }
    };

    rebuildAll();
    startLoop();

    (scroller ?? window).addEventListener('scroll', request, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibility);
    reducedMQ.addEventListener?.('change', onMotionChange);

    return () => {
      disposed = true;
      cancelBake();
      window.clearTimeout(resizeTimer);
      if (loopRafId) window.cancelAnimationFrame(loopRafId);
      if (scrollRafId) window.cancelAnimationFrame(scrollRafId);
      (scroller ?? window).removeEventListener('scroll', request);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
      reducedMQ.removeEventListener?.('change', onMotionChange);
      texA = null;
      texB = null;
      stars = [];
      meteors = [];
      motes = [];
      moteSeeds = null;
      wake = [];
      nebulaCtx = null;
      starfieldCtx = null;
      worldsCtx = null;
      meteorsCtx = null;
      motesCtx = null;
      stage.querySelectorAll('canvas').forEach((cv) => { cv.width = 0; cv.height = 0; });
      clearStageVars(root);
    };
  }, [densityScale]);

  return (
    <div className="vy-stage" ref={stageRef} aria-hidden="true">
      <div className="vy-sky" />
      <canvas className="vy-nebula" ref={nebulaRef} />
      <canvas className="vy-starfield" ref={starfieldRef} />
      <canvas className="vy-worlds" ref={worldsRef} />
      <canvas className="vy-meteors" ref={meteorsRef} />
      <canvas className="vy-motes" ref={motesRef} />

      {/* 星舰：细长机身 + 两侧太阳翼 + 引擎尾焰 */}
      <div className="vy-ship" ref={shipRef}>
        <svg viewBox="0 0 160 80" fill="none">
          <defs>
            <linearGradient id="vy-hull" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#eef6ff" /><stop offset="1" stopColor="#7d9bc4" />
            </linearGradient>
            <linearGradient id="vy-wing" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#4a7fd4" /><stop offset="1" stopColor="#1e3a70" />
            </linearGradient>
            <radialGradient id="vy-flame" cx="0" cy="0.5" r="1">
              <stop offset="0" stopColor="#fff4d6" /><stop offset=".4" stopColor="#ffc178" /><stop offset="1" stopColor="#ff9a5a" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="vy-wake" x1="1" y1="0.5" x2="0" y2="0.5">
              <stop offset="0" stopColor="#bfe2ff" stopOpacity=".55" /><stop offset=".45" stopColor="#7ab8ff" stopOpacity=".22" /><stop offset="1" stopColor="#5b8fe0" stopOpacity="0" />
            </linearGradient>
          </defs>
          <ellipse className="vy-ship__wake" cx="-6" cy="40" rx="46" ry="2.4" fill="url(#vy-wake)" opacity=".28" />
          <ellipse className="vy-ship__flame" cx="26" cy="40" rx="26" ry="6" fill="url(#vy-flame)" opacity=".85" />
          <path d="M18 40 L38 33 L120 34 L146 40 L120 46 L38 47 Z" fill="url(#vy-hull)" />
          <path d="M62 34 L78 12 L96 12 L104 34 Z" fill="url(#vy-wing)" opacity=".9" />
          <path d="M62 46 L78 68 L96 68 L104 46 Z" fill="url(#vy-wing)" opacity=".9" />
          <path d="M92 34 L112 22 L118 22 L114 34 Z" fill="#3b6ab8" opacity=".8" />
          <path d="M92 46 L112 58 L118 58 L114 46 Z" fill="#3b6ab8" opacity=".8" />
          <path d="M122 36 L142 40 L122 44 Z" fill="#dbeaff" opacity=".95" />
          <circle cx="118" cy="40" r="2.2" fill="#8fd8ff" />
        </svg>
      </div>

      <div className="vy-grain" />
      <div className="vy-vignette" />
    </div>
  );
};

export default VoyageStage;
