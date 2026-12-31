import React, { useEffect, useRef } from 'react';
import {
  clamp, smoothstep, mulberry32, chapterFloat, getChapterMetrics, getScroller, getSceneRoot, isCoarsePointer,
  setSkyVars, clearStageVars, sizeCanvas,
  type SkyStops, type SeaStops, type HazeStops,
} from '../stageUtils';
import './SeawatchStage.css';

interface SeawatchStageProps {
  /** 仅当整数章节变化时回调，供潮汐导航 aria-current 使用 */
  onActiveChapterChange?: (active: number) => void;
  /** 手机端下调画布与粒子密度以减轻渲染负担，Web 端保持默认 1 */
  densityScale?: number;
}

interface WaveLayer { amp: number; wl: number; sp: number; col: number; foam: number; y: number; }
interface Boat { x: number; yPct: number; s: number; vx: number; phase: number; sail: boolean; }
interface Gull {
  startX: number; startY: number; endX: number; endY: number; s0: number;
  alpha0: number; dur: number; prog: number; flapHz: number; phase: number;
  glidePeriod: number; glideDuty: number; bank: number;
  curS: number; curAlpha: number; angle: number; x: number; y: number;
}
interface Mote { x: number; y: number; r: number; vy: number; ph: number; a: number; }
interface Ripple { x: number; y: number; life: number; dur: number; strength: number; }
type RGB = [number, number, number];
interface Env { cols: RGB[]; sunlit: number; gold: number; night: number; ampScale: number; }
interface FoamSeeds {
  fx: Float64Array;
  h0: Float64Array;
  g0: Float64Array;
  g1: Float64Array;
  g2: Float64Array;
}
interface SurfSeeds {
  b1: Float64Array; b2: Float64Array; b3: Float64Array;
  c1: Float64Array; c2: Float64Array;
  d1: Float64Array; d2: Float64Array; d3: Float64Array;
  s1: Float64Array; s2: Float64Array; s3: Float64Array;
  w1: Float64Array; w2: Float64Array; w3: Float64Array; w4: Float64Array;
}
interface GlitterSeed { v: number; off: number; speed: number; phase: number; }
interface ShimmerSeed { xN: number; y: number; speed: number; phase: number; rx: number; }

/* 序章破晓薄雾 → 潮起晴光 → 逐浪正午 → 落日熔金 → 渔火夜海 */
const SKY: SkyStops = [
  [[26, 42, 60], [64, 90, 108], [148, 166, 168]],
  [[38, 72, 104], [96, 148, 178], [186, 206, 206]],
  [[48, 104, 148], [122, 182, 208], [214, 232, 228]],
  [[86, 70, 96], [206, 126, 104], [250, 196, 132]],
  [[12, 22, 42], [26, 46, 74], [58, 78, 104]],
];
const SEA: SeaStops = [
  [[52, 84, 102], [32, 64, 84], [16, 40, 58]],
  [[44, 104, 132], [28, 80, 108], [14, 52, 76]],
  [[40, 124, 156], [24, 96, 132], [12, 66, 98]],
  [[96, 100, 104], [64, 76, 86], [30, 48, 62]],
  [[26, 50, 72], [16, 36, 56], [8, 22, 38]],
];
const HAZE: HazeStops = [
  [188, 204, 208], [176, 214, 218], [204, 232, 232], [248, 196, 150], [132, 168, 190],
];

const ORBS = [
  { x: '16%', y: '62%', size: '9rem', core: 'rgba(190,232,232,.22)', edge: 'rgba(140,198,210,.07)', dur: '22s', delay: '0s', dx: '14px' },
  { x: '52%', y: '70%', size: '7rem', core: 'rgba(255,224,170,.20)', edge: 'rgba(244,186,140,.06)', dur: '17s', delay: '-6s', dx: '18px' },
  { x: '80%', y: '58%', size: '11rem', core: 'rgba(180,226,232,.20)', edge: 'rgba(130,190,206,.06)', dur: '26s', delay: '-3s', dx: '12px' },
];

const WAVES: WaveLayer[] = [
  { amp: 3.2, wl: 260, sp: .55, col: 0, foam: .10, y: .00 },
  { amp: 5.0, wl: 340, sp: .75, col: 0, foam: .16, y: .035 },
  { amp: 7.5, wl: 420, sp: 1.0, col: 1, foam: .26, y: .085 },
  { amp: 10.5, wl: 520, sp: 1.25, col: 1, foam: .38, y: .155 },
  { amp: 17.0, wl: 640, sp: 1.5, col: 2, foam: .52, y: .245 },
  { amp: 23.0, wl: 780, sp: 1.8, col: 2, foam: .68, y: .355 },
];

const LAYERS = [
  { key: 'isle-far', travel: 6, zoom: .01 },
  { key: 'isle-mid', travel: 10, zoom: .02 },
  { key: 'reef-mid', travel: 18, zoom: .03 },
  { key: 'reef-fore', travel: 28, zoom: .04 },
];
/** 灯塔所在的 isle-mid 视差档位 */
const LAMP_LAYER = LAYERS[1];

const REEF_SURF = [
  { x: .157, y: .85, w: .17 },
  { x: .802, y: .85, w: .19 },
  { x: .483, y: .84, w: .12 },
];

const HORIZON = .54;
const VIEW_W = 1440;
const VIEW_H = 900;
const LAMP_VB_X = 1200;
const LAMP_VB_Y = VIEW_H * HORIZON - 89;
const MAX_GRAINS = 6;

/** 预生成三位小数透明度字符串查表，消除每帧 toFixed(3) 分配 */
const ALPHA3 = Array.from({ length: 1001 }, (_, i) => (i / 1000).toFixed(3));
const aIdx = (a: number) => clamp(Math.round(a * 1000), 0, 1000);
const alpha3 = (a: number) => ALPHA3[aIdx(a)];
const rgbaTable = (prefix: string): string[] => ALPHA3.map((s) => `${prefix}${s})`);
const RGBA_FOAM_COOL = rgbaTable('rgba(224,244,246,');
const RGBA_FOAM_WARM = rgbaTable('rgba(255,226,186,');
const RGBA_FOAM_GRAIN = rgbaTable('rgba(244,253,253,');
const RGBA_GLITTER_COOL = rgbaTable('rgba(255,238,198,');
const RGBA_GLITTER_WARM = rgbaTable('rgba(255,200,132,');
const RGBA_SHIMMER = rgbaTable('rgba(220,244,244,');
const RGBA_SWASH = rgbaTable('rgba(214,244,246,');
const RGBA_BUBBLE_0 = rgbaTable('rgba(248,254,254,');
const RGBA_BUBBLE_55 = rgbaTable('rgba(232,249,249,');
const RGBA_CREST = rgbaTable('rgba(252,255,255,');
const RGBA_DROPLET = rgbaTable('rgba(246,254,254,');
const RGBA_WET_LINE = rgbaTable('rgba(226,246,246,');
const RGBA_WET_DOT = rgbaTable('rgba(236,250,250,');

/** 位置稳定的确定性哈希：泡沫颗粒随波峰移动但形态不随帧闪烁 */
function hash01(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

function ridgePath(W: number, H: number, base: number, amp: number, seed: number, steps: number): string {
  const rnd = mulberry32(seed);
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const h = (Math.sin(u * 7.3 + seed) * .5 + Math.sin(u * 15.1 + seed * 2) * .26 + (rnd() - .5) * .35) * amp;
    pts.push([u * W, base - Math.max(0, h)]);
  }
  let d = `M0 ${H} L0 ${pts[0][1].toFixed(1)}`;
  for (let k = 1; k < pts.length; k++) d += ` L${pts[k][0].toFixed(1)} ${pts[k][1].toFixed(1)}`;
  return `${d} L${W} ${H} Z`;
}

function waveAt(x: number, t: number, layer: WaveLayer, ampScale: number): number {
  const k = 6.283 / layer.wl;
  const ph = x * k - t * layer.sp + layer.col * 1.7;
  const a = layer.amp * ampScale;
  const drift = Math.sin(t * .34 + layer.col * 1.9) * .65;
  return Math.sin(ph) * a
    + Math.sin(ph * 2 - t * .26 + drift) * a * .26
    + Math.sin(ph * 3.3 - t * layer.sp * .65 + layer.col * 2.3) * a * .10
    + Math.sin(ph * 6.7 + t * .95 + layer.col * 4.1) * a * .035;
}

function sunState(ap: number, w: number, h: number) {
  const yPct = 14 + 34 * Math.pow(Math.abs(ap - .5) * 2, 1.4) + 16 * ap;
  const xPct = 38 + 24 * ap;
  return { x: w * xPct / 100, y: h * yPct / 100, yPct, xPct, visible: clamp((.98 - ap) / .28, 0, 1) };
}

function initGull(g: Gull, rnd: () => number, w: number, h: number, initial: boolean): void {
  g.startX = w * (.02 + rnd() * .45);
  g.startY = h * (HORIZON - .04 + rnd() * .22);
  g.endX = w * (.62 + rnd() * .42);
  g.endY = h * (.08 + rnd() * .34);
  g.s0 = 11 + rnd() * 10;
  g.alpha0 = .40 + rnd() * .30;
  g.dur = 6 + rnd() * 7;
  g.prog = initial ? rnd() : 0;
  g.flapHz = 1.9 + rnd() * 1.1;
  g.phase = rnd() * 6.283;
  g.glidePeriod = 5 + rnd() * 5;
  g.glideDuty = .44 + rnd() * .16;
  g.bank = (rnd() - .5) * .18;
  g.curS = g.s0;
  g.curAlpha = 0;
  g.angle = -.35;
}

function placeGull(g: Gull): void {
  const p = g.prog;
  const e = 1 - Math.pow(1 - p, 1.35);
  g.x = g.startX + (g.endX - g.startX) * e;
  g.y = g.startY + (g.endY - g.startY) * e + Math.sin(e * 3.14) * 12;
  g.curS = g.s0 * Math.pow(1 - p, 1.25);
  g.curAlpha = g.alpha0 * clamp(p / .08, 0, 1) * clamp((1 - p) / .36, 0, 1);
  const dir = Math.atan2(g.endY - g.startY, g.endX - g.startX);
  const steep = clamp(-dir / (Math.PI / 2), 0, 1);
  g.angle = .10 + steep * .16;
}

const SeawatchStage: React.FC<SeawatchStageProps> = ({ onActiveChapterChange, densityScale = 1 }) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const callbackRef = useRef(onActiveChapterChange);
  callbackRef.current = onActiveChapterChange;

  const sunRef = useRef<HTMLDivElement>(null);
  const isleFarRef = useRef<SVGSVGElement>(null);
  const isleMidRef = useRef<SVGSVGElement>(null);
  const reefMidRef = useRef<SVGSVGElement>(null);
  const reefForeRef = useRef<SVGSVGElement>(null);
  const seaRef = useRef<HTMLCanvasElement>(null);
  const boatsRef = useRef<HTMLCanvasElement>(null);
  const surfRef = useRef<HTMLCanvasElement>(null);
  const birdsRef = useRef<HTMLCanvasElement>(null);
  const beaconCanvasRef = useRef<HTMLCanvasElement>(null);
  const motesRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const stage = stageRef.current;
    const root = getSceneRoot(stage);
    if (!stage || !root) return;

    const density = densityScale < 1 ? Math.max(.25, densityScale) : 1;
    const scaleN = (n: number) => Math.max(1, Math.round(n * density));
    const css = getComputedStyle(root);
    const readEnv = (): Env => {
      const rgb = (name: string): RGB => {
        const m = css.getPropertyValue(name).match(/\d+/g);
        return m ? [+m[0], +m[1], +m[2]] : [40, 70, 90];
      };
      const num = (name: string) => parseFloat(css.getPropertyValue(name)) || 0;
      const sunlit = num('--lf-sunlit');
      const gold = num('--lf-gold');
      return {
        cols: [rgb('--lf-sea-1'), rgb('--lf-sea-2'), rgb('--lf-sea-3')],
        sunlit, gold, night: num('--lf-night'),
        ampScale: .78 + sunlit * .35 + gold * .12,
      };
    };

    const reducedMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reduced = reducedMQ.matches;
    let disposed = false;
    let resizeTimer = 0;
    let initRafId = 0;
    let loopRafId = 0;
    let scrollRafId = 0;
    let ticking = false;
    let lastT = 0;
    let lastKey = '';
    let lastActive = -1;
    let curAp = 0;
    let curNight = 0;
    let env: Env | null = null;
    let ripples: Ripple[] = [];
    let lastRip = 0;
    let boats: Boat[] = [];
    let flock: Gull[] = [];
    let motes: Mote[] = [];
    const beaconPos = { x: 0, y: 0 };

    let w = window.innerWidth;
    let h = window.innerHeight;
    let dprCap = density < 1 ? 1.5 : 2;
    let curStep = Math.max(density < 1 ? 8 : 6, Math.round(w / 180 / density));
    let stepCount = 0;
    let glitterRows = density < 1 ? scaleN(100) : 100;
    let wxStep = density < 1 ? 7 / density : 7;
    let ctxSea: CanvasRenderingContext2D | null = null;
    let ctxBoats: CanvasRenderingContext2D | null = null;
    let ctxSurf: CanvasRenderingContext2D | null = null;
    let ctxBirds: CanvasRenderingContext2D | null = null;
    let ctxBeacon: CanvasRenderingContext2D | null = null;
    let ctxMotes: CanvasRenderingContext2D | null = null;

    let stepWave = new Float32Array(0);
    let stepY = new Float32Array(0);
    let foamSeeds: (FoamSeeds | null)[] = [];
    let surfSeeds: SurfSeeds[] = [];
    let glitterSeeds: GlitterSeed[] = [];
    let shimmerSeeds: ShimmerSeed[] = [];

    const scroller = getScroller(stage);
    const layerEls = LAYERS.map((L) => ({ el: stage.querySelector<HTMLElement>(`#sw-${L.key}`), L }));
    const scenes = Array.from(stage.querySelectorAll<HTMLElement>('.sw-scene'));
    const sceneCh = scenes.map((sc) => Number(sc.getAttribute('data-ch')));
    const sceneOpacity = scenes.map(() => '');
    let lamp: SVGCircleElement | null = null;
    const scrollTop = () => (scroller ? scroller.scrollTop : window.scrollY);
    const viewHeight = () => (scroller ? scroller.clientHeight : h);
    const scrollTotal = () => (scroller ? scroller.scrollHeight : document.documentElement.scrollHeight);

    /* 程序化岛屿 / 礁石 SVG：固定种子，面状渐变无硬边线条 */
    const buildIsles = () => {
      const W = VIEW_W;
      const H = VIEW_H;
      const hy = H * HORIZON;
      if (isleFarRef.current) {
        isleFarRef.current.innerHTML =
          '<defs><linearGradient id="sw-ifar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#597685"/><stop offset="1" stop-color="#3a5464"/></linearGradient></defs>' +
          `<path d="${ridgePath(W, H, hy + 6, 46, 31, 26)}" fill="url(#sw-ifar)" opacity=".44"/>` +
          `<path d="${ridgePath(W, H, hy + 10, 26, 77, 22)}" fill="#4b6675" opacity=".30"/>`;
      }
      if (isleMidRef.current) {
        isleMidRef.current.innerHTML =
          '<defs><linearGradient id="sw-imid" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#334d5c"/><stop offset="1" stop-color="#1b3240"/></linearGradient></defs>' +
          `<path d="${ridgePath(W, H, hy + 14, 34, 113, 20)}" fill="url(#sw-imid)" opacity=".72"/>` +
          `<path d="M1141 ${hy + 12} L1167 ${hy - 28} L1225 ${hy - 22} L1263 ${hy + 14} Z" fill="#223b49"/>` +
          '<g>' +
          `<path d="M1187 ${hy - 26} L1194 ${hy - 76} L1206 ${hy - 76} L1213 ${hy - 26} Z" fill="#d8e4e4"/>` +
          `<rect x="1192" y="${hy - 86}" width="16" height="10" fill="#b7cccc"/>` +
          `<rect x="1194" y="${hy - 93}" width="12" height="8" fill="#2d4654"/>` +
          `<circle id="sw-beaconLamp" cx="${LAMP_VB_X}" cy="${LAMP_VB_Y}" r="3.2" fill="#ffe1a8" opacity=".45"/>` +
          '</g>';
        lamp = isleMidRef.current.querySelector<SVGCircleElement>('#sw-beaconLamp');
      }
      if (reefMidRef.current) {
        reefMidRef.current.innerHTML =
          '<defs>' +
          '<linearGradient id="sw-rmid" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#344c5a"/><stop offset="1" stop-color="#112431"/></linearGradient>' +
          '<linearGradient id="sw-rmidLit" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ffd8a0" stop-opacity="0"/><stop offset="1" stop-color="#ffd8a0" stop-opacity=".14"/></linearGradient>' +
          '</defs>' +
          `<path d="M96 ${H * .84} L128 ${H * .77} L152 ${H * .74} L176 ${H * .70} L196 ${H * .71} L218 ${H * .66} L236 ${H * .675} L258 ${H * .72} L286 ${H * .73} L316 ${H * .78} L356 ${H * .84} Z" fill="url(#sw-rmid)"/>` +
          `<path d="M218 ${H * .66} L236 ${H * .675} L258 ${H * .72} L286 ${H * .73} L316 ${H * .78} L356 ${H * .84} L236 ${H * .84} Z" fill="url(#sw-rmidLit)"/>` +
          `<path d="M1000 ${H * .86} L1042 ${H * .76} L1076 ${H * .72} L1104 ${H * .68} L1128 ${H * .62} L1150 ${H * .645} L1182 ${H * .66} L1216 ${H * .71} L1256 ${H * .74} L1310 ${H * .86} Z" fill="url(#sw-rmid)"/>` +
          `<path d="M1128 ${H * .62} L1150 ${H * .645} L1182 ${H * .66} L1216 ${H * .71} L1256 ${H * .74} L1310 ${H * .86} L1170 ${H * .86} Z" fill="url(#sw-rmidLit)"/>` +
          `<path d="M610 ${H * .85} L636 ${H * .79} L664 ${H * .77} L690 ${H * .745} L712 ${H * .76} L742 ${H * .79} L780 ${H * .85} Z" fill="url(#sw-rmid)" opacity=".92"/>`;
      }
      if (reefForeRef.current) {
        reefForeRef.current.innerHTML =
          '<defs><linearGradient id="sw-rfore" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1d303d"/><stop offset="1" stop-color="#07131d"/></linearGradient></defs>' +
          `<path d="M0 ${H * .78} L46 ${H * .75} L88 ${H * .77} L124 ${H * .72} L162 ${H * .76} L198 ${H * .80} L236 ${H * .86} L282 ${H * .93} L318 ${H} L0 ${H} Z" fill="url(#sw-rfore)"/>` +
          `<path d="M1124 ${H} L1166 ${H * .90} L1210 ${H * .84} L1248 ${H * .82} L1288 ${H * .76} L1332 ${H * .78} L1376 ${H * .72} L1412 ${H * .74} L1440 ${H * .77} L1440 ${H} Z" fill="url(#sw-rfore)"/>`;
      }
    };

    /* 晨星：单元素多重 box-shadow，零额外节点 */
    const buildStars = () => {
      const rnd = mulberry32(7);
      stage.querySelectorAll<HTMLElement>('.sw-stars i').forEach((el) => {
        const shadows: string[] = [];
        for (let i = 0; i < 44; i++) {
          const s = (rnd() * 1.1 + .2).toFixed(1);
          const a = (.18 + rnd() * .7).toFixed(2);
          const tint = rnd() < .28 ? '255,232,196' : rnd() < .42 ? '224,214,246' : '255,255,255';
          shadows.push(`${(rnd() * w).toFixed(0)}px ${(rnd() * h * HORIZON).toFixed(0)}px 0 ${s}px rgba(${tint},${a})`);
        }
        el.style.boxShadow = shadows.join(',');
      });
    };

    /* 预生成静态泡沫 / 礁浪 / 波光种子与采样点，逐帧仅用缓存值 */
    const buildSeeds = () => {
      curStep = Math.max(density < 1 ? 8 : 6, Math.round(w / 180 / density));
      stepCount = Math.floor((w + curStep) / curStep) + 1;
      if (stepWave.length < stepCount) {
        stepWave = new Float32Array(stepCount);
        stepY = new Float32Array(stepCount);
      }
      const fstep = Math.max(5, curStep * .78);
      let fCount = 0;
      for (let x = 0; x <= w + fstep; x += fstep) fCount++;
      foamSeeds = [];
      for (let li = 0; li < WAVES.length; li++) {
        if (li === 0) { foamSeeds.push(null); continue; }
        const fx = new Float64Array(fCount);
        const h0 = new Float64Array(fCount);
        const g0 = new Float64Array(fCount * MAX_GRAINS);
        const g1 = new Float64Array(fCount * MAX_GRAINS);
        const g2 = new Float64Array(fCount * MAX_GRAINS);
        let x = 0;
        for (let fidx = 0; fidx < fCount; fidx++, x += fstep) {
          fx[fidx] = x;
          const seed0 = 1300 + li * 997 + fidx * 13.3;
          h0[fidx] = hash01(seed0);
          const base = fidx * MAX_GRAINS;
          for (let gr = 0; gr < MAX_GRAINS; gr++) {
            g0[base + gr] = hash01(seed0 + gr * 7.7 + 1);
            g1[base + gr] = hash01(seed0 + gr * 11.3 + 3);
            g2[base + gr] = hash01(seed0 + gr * 17.1 + 5);
          }
        }
        foamSeeds.push({ fx, h0, g0, g1, g2 });
      }

      const bN = scaleN(30);
      const cN = scaleN(11);
      const dN = scaleN(72);
      const sN = scaleN(24);
      const wN = scaleN(14);
      surfSeeds = REEF_SURF.map((_, i) => {
        const seed = 700 + i * 137;
        const b1 = new Float64Array(bN), b2 = new Float64Array(bN), b3 = new Float64Array(bN);
        for (let b = 0; b < bN; b++) {
          b1[b] = hash01(seed + b * 7.13);
          b2[b] = hash01(seed + b * 13.7 + 3);
          b3[b] = hash01(seed + b * 23.1 + 9);
        }
        const c1 = new Float64Array(cN), c2 = new Float64Array(cN);
        for (let c = 0; c < cN; c++) {
          c1[c] = hash01(seed + 1200 + c * 6.3);
          c2[c] = hash01(seed + 1200 + c * 12.9 + 4);
        }
        const d1 = new Float64Array(dN), d2 = new Float64Array(dN), d3 = new Float64Array(dN);
        for (let d = 0; d < dN; d++) {
          d1[d] = hash01(seed + 300 + d * 5.7);
          d2[d] = hash01(seed + 300 + d * 11.3 + 1);
          d3[d] = hash01(seed + 300 + d * 17.9 + 5);
        }
        const s1 = new Float64Array(sN), s2 = new Float64Array(sN), s3 = new Float64Array(sN);
        for (let k = 0; k < sN; k++) {
          s1[k] = hash01(seed + 600 + k * 3.9);
          s2[k] = hash01(seed + 600 + k * 8.3 + 2);
          s3[k] = hash01(seed + 600 + k * 14.7 + 7);
        }
        const w1 = new Float64Array(wN), w2 = new Float64Array(wN);
        const w3 = new Float64Array(wN), w4 = new Float64Array(wN);
        for (let p = 0; p < wN; p++) {
          w1[p] = hash01(seed + 900 + p * 6.1);
          w2[p] = hash01(seed + 900 + p * 9.7);
          w3[p] = hash01(seed + p);
          w4[p] = hash01(seed + p * 3);
        }
        return { b1, b2, b3, c1, c2, d1, d2, d3, s1, s2, s3, w1, w2, w3, w4 };
      });

      glitterRows = density < 1 ? scaleN(100) : 100;
      wxStep = density < 1 ? 7 / density : 7;
      const grnd = mulberry32(901);
      glitterSeeds = [];
      for (let g = 0; g < scaleN(90); g++) {
        const v = grnd();
        const off = (grnd() - .5) * 2;
        const speed = 2.2 + grnd() * 3;
        glitterSeeds.push({ v, off, speed, phase: g * 1.7 });
      }
      const qrnd = mulberry32(443);
      shimmerSeeds = [];
      for (let q = 0; q < scaleN(46); q++) {
        const xN = qrnd();
        const y = Math.pow(qrnd(), 1.3);
        const speed = 1.6 + qrnd() * 2;
        const phase = q * 2.1;
        const rx = 1 + qrnd() * 2.5;
        shimmerSeeds.push({ xN, y, speed, phase, rx });
      }
    };

    const sizeAll = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      dprCap = density < 1 ? 1.5 : 2;
      ctxSea = sizeCanvas(seaRef.current, dprCap);
      ctxBoats = sizeCanvas(boatsRef.current, dprCap);
      ctxSurf = sizeCanvas(surfRef.current, dprCap);
      ctxBirds = sizeCanvas(birdsRef.current, dprCap);
      ctxBeacon = sizeCanvas(beaconCanvasRef.current, dprCap);
      ctxMotes = sizeCanvas(motesRef.current, dprCap);
      buildSeeds();

      const rnd = mulberry32(627);
      boats = [];
      const boatN = scaleN(w < 700 ? 3 : 5);
      for (let i = 0; i < boatN; i++) {
        const depth = .25 + rnd() * .75;
        boats.push({
          x: w * (.12 + rnd() * .76),
          yPct: HORIZON + .03 + depth * .26,
          s: 8 + depth * 16,
          vx: (i % 2 ? -1 : 1) * (5 + rnd() * 9),
          phase: rnd() * 6.283,
          sail: rnd() < .65,
        });
      }
      const grnd = mulberry32(319);
      flock = [];
      const gullN = scaleN(w < 700 ? 5 : 8);
      for (let i = 0; i < gullN; i++) {
        const g = {} as Gull;
        initGull(g, grnd, w, h, true);
        flock.push(g);
      }
      const mrnd = mulberry32(205);
      motes = [];
      const moteN = scaleN(w < 700 ? 22 : 40);
      for (let i = 0; i < moteN; i++) {
        motes.push({ x: mrnd() * w, y: mrnd() * h, r: .7 + mrnd() * 1.6, vy: 4 + mrnd() * 10, ph: mrnd() * 6.283, a: .15 + mrnd() * .35 });
      }
    };

    const rippleAt = (x: number, y: number) => {
      let acc = 0;
      for (let i = 0; i < ripples.length; i++) {
        const R = ripples[i];
        const p = R.life / R.dur;
        const rad = 12 + p * 150;
        const d = Math.abs(x - R.x) + Math.abs(y - R.y) * .3;
        if (d < rad) acc += Math.sin((d - rad * .5) * .12) * (1 - p) * 3.2 * R.strength * Math.exp(-Math.pow((d - rad * .6) / (rad * .35), 2));
      }
      return acc;
    };

    const drawSea = (env: Env, t: number, dt: number) => {
      const ctx = ctxSea;
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      for (let r = ripples.length - 1; r >= 0; r--) {
        ripples[r].life += dt;
        if (ripples[r].life > ripples[r].dur) ripples.splice(r, 1);
      }
      const { cols, sunlit, gold, night, ampScale } = env;
      const skyC = cols[0];
      const upper = ctx.createLinearGradient(0, h * HORIZON - 8, 0, h * HORIZON + h * .12);
      upper.addColorStop(0, `rgba(${skyC.join(',')},0)`);
      upper.addColorStop(1, `rgba(${skyC.join(',')},.5)`);
      ctx.fillStyle = upper;
      ctx.fillRect(0, h * HORIZON - 8, w, h * .12);

      const step = curStep;
      const hiTable = gold > .45 ? RGBA_FOAM_WARM : RGBA_FOAM_COOL;
      for (let li = 0; li < WAVES.length; li++) {
        const L = WAVES[li];
        const baseY = h * (HORIZON + L.y);
        const c = cols[L.col];
        const grad = ctx.createLinearGradient(0, baseY, 0, h);
        grad.addColorStop(0, `rgb(${c.join(',')})`);
        grad.addColorStop(1, `rgb(${cols[2].join(',')})`);
        const denom = L.amp * ampScale + .01;
        /* 每层一次遍历：同一 x 的 waveAt 只算一次，填充路径与泡沫带复用 */
        for (let i = 0; i < stepCount; i++) {
          const x = i * step;
          const wave = waveAt(x, t, L, ampScale);
          stepWave[i] = wave;
          stepY[i] = baseY + wave + rippleAt(x, baseY);
        }
        ctx.beginPath();
        ctx.moveTo(0, h);
        for (let i = 0; i < stepCount; i++) ctx.lineTo(i * step, stepY[i]);
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();

        const foamA = L.foam * (.55 + sunlit * .4 + gold * .2) * (1 - night * .45);
        if (foamA > .03) {
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          const bands = [
            { lw: 4 + li * 2.4, threshold: .08, alpha: foamA * .14 },
            { lw: .7 + li * .12, threshold: .34, alpha: foamA * .28 },
          ];
          for (const band of bands) {
            ctx.lineWidth = band.lw;
            ctx.strokeStyle = hiTable[aIdx(band.alpha)];
            ctx.beginPath();
            let drawing = false;
            for (let i = 0; i < stepCount; i++) {
              const crest = -stepWave[i] / denom;
              if (crest > band.threshold) {
                const x = i * step;
                if (!drawing) { ctx.moveTo(x, stepY[i]); drawing = true; } else ctx.lineTo(x, stepY[i]);
              } else drawing = false;
            }
            ctx.stroke();
          }
        }
        const fs = foamSeeds[li];
        if (li >= 1 && foamA > .05 && fs) {
          const fCount = fs.fx.length;
          for (let fidx = 0; fidx < fCount; fidx++) {
            const fx = fs.fx[fidx];
            const wave = waveAt(fx, t, L, ampScale);
            const slope = (waveAt(fx + step, t, L, ampScale) - waveAt(fx - step, t, L, ampScale)) / (2 * step);
            const crest = -wave / denom;
            const foam = clamp((crest * .95 - Math.abs(slope) * 1.05 + fs.h0[fidx] * .52 - .34) * foamA * 2.45, 0, 1);
            if (foam < .08) continue;
            const fy = baseY + wave + rippleAt(fx, baseY);
            const grains = 1 + Math.floor(foam * (2.2 + li * .55));
            const base = fidx * MAX_GRAINS;
            for (let gr = 0; gr < grains; gr++) {
              const g0 = fs.g0[base + gr];
              const g1 = fs.g1[base + gr];
              const g2 = fs.g2[base + gr];
              const ox = (g0 - .5) * (3 + foam * (9 + li * 1.4));
              const oy = (g1 - .5) * (1 + foam * 2.6) - foam * .7;
              const rad = .45 + g2 * (.65 + foam * 1.15 + li * .1);
              ctx.fillStyle = RGBA_FOAM_GRAIN[aIdx(clamp(foam * 1.15, 0, 1) * foamA * (.32 + g0 * .55))];
              ctx.beginPath();
              ctx.ellipse(fx + ox, fy + oy, rad * (1 + g1 * 1.5), rad * (.5 + g2 * .4), 0, 0, 6.283);
              ctx.fill();
            }
          }
        }
      }

      const sunInfo = sunState(curAp, w, h);
      const glitter = sunInfo.visible * (1 - night * .75);
      if (glitter > .02) {
        const sx = sunInfo.x;
        const glitterTable = gold > .45 ? RGBA_GLITTER_WARM : RGBA_GLITTER_COOL;
        const tint = gold > .45 ? '255,200,132' : '255,238,198';
        const bandTop = h * HORIZON;
        const bandH = h - bandTop;
        const rows = glitterRows;
        const rowH = bandH / rows + 1;
        for (let br = 0; br < rows; br++) {
          const v = br / rows;
          const by = bandTop + v * bandH;
          const halfW = w * (.028 + v * .13);
          const ba = glitter * .30 * Math.pow(1 - v, 1.35) * (.78 + .22 * Math.sin(t * 2.3 + br * .55));
          const hg = ctx.createLinearGradient(sx - halfW, 0, sx + halfW, 0);
          hg.addColorStop(0, `rgba(${tint},0)`);
          hg.addColorStop(.5, glitterTable[aIdx(ba)]);
          hg.addColorStop(1, `rgba(${tint},0)`);
          ctx.fillStyle = hg;
          ctx.fillRect(sx - halfW, by, halfW * 2, rowH);
        }
        for (let g = 0; g < glitterSeeds.length; g++) {
          const s = glitterSeeds[g];
          const gy = h * HORIZON + Math.pow(s.v, 1.5) * h * .44;
          const spread = w * (.03 + s.v * .12);
          const gx = sx + s.off * spread;
          const tw = .5 + .5 * Math.sin(t * s.speed + s.phase);
          const gw = (2 + s.v * 12) * (.6 + tw * .6);
          const gh = .7 + s.v * 1.1;
          ctx.fillStyle = glitterTable[aIdx(glitter * tw * (.18 + .35 * (1 - s.v)))];
          ctx.beginPath();
          ctx.ellipse(gx, gy + waveAt(gx, t, WAVES[3], ampScale) * .25, gw / 2, gh / 2, 0, 0, 6.283);
          ctx.fill();
        }
      }

      if (sunlit > .2) {
        for (let q = 0; q < shimmerSeeds.length; q++) {
          const s = shimmerSeeds[q];
          const qx = s.xN * w;
          const qy = h * HORIZON + s.y * h * .44;
          const qt = .5 + .5 * Math.sin(t * s.speed + s.phase);
          ctx.fillStyle = RGBA_SHIMMER[aIdx(sunlit * qt * .16)];
          ctx.beginPath();
          ctx.ellipse(qx, qy + waveAt(qx, t, WAVES[4], ampScale) * .2, s.rx, .42, 0, 0, 6.283);
          ctx.fill();
        }
      }
    };

    const drawBoats = (env: Env, t: number, dt: number) => {
      const ctx = ctxBoats;
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      const { night, gold, ampScale } = env;
      for (let i = 0; i < boats.length; i++) {
        const B = boats[i];
        if (!reduced) {
          B.x += B.vx * dt;
          if (B.vx > 0 && B.x > w + 60) B.x = -60;
          if (B.vx < 0 && B.x < -60) B.x = w + 60;
        }
        const by = h * B.yPct;
        const layer = WAVES[clamp(Math.floor((B.yPct - HORIZON) / .09), 0, WAVES.length - 1)];
        const wy = waveAt(B.x, t, layer, ampScale);
        const slope = (waveAt(B.x + 8, t, layer, ampScale) - waveAt(B.x - 8, t, layer, ampScale)) / 16;
        const s = B.s;
        ctx.save();
        ctx.translate(B.x, by + wy);
        ctx.rotate(slope * .55 + Math.sin(t * 1.3 + B.phase) * .03);
        const dark = `rgba(20,34,46,${alpha3(.62 + .28 * (1 - night * .3))})`;
        ctx.fillStyle = dark;
        ctx.beginPath();
        ctx.moveTo(-s, -s * .08);
        ctx.quadraticCurveTo(-s * .6, s * .30, s * .55, s * .30);
        ctx.quadraticCurveTo(s * .95, s * .26, s * 1.05, -s * .10);
        ctx.quadraticCurveTo(s * .2, -s * .04, -s, -s * .08);
        ctx.closePath();
        ctx.fill();
        ctx.fillRect(-s * .18, -s * .44, s * .42, s * .38);
        ctx.strokeStyle = dark;
        ctx.lineWidth = Math.max(1, s * .06);
        ctx.beginPath();
        if (B.sail) {
          ctx.moveTo(s * .18, -s * .06);
          ctx.lineTo(s * .18, -s * 1.25);
          ctx.stroke();
          ctx.fillStyle = `rgba(232,240,238,${alpha3(.52 + gold * .22 - night * .28)})`;
          ctx.beginPath();
          ctx.moveTo(s * .18, -s * 1.2);
          ctx.quadraticCurveTo(s * .75, -s * .62, s * .62, -s * .16);
          ctx.lineTo(s * .18, -s * .16);
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.moveTo(-s * .1, -s * .44);
          ctx.lineTo(-s * .1, -s * 1.05);
          ctx.stroke();
        }
        const lampA = clamp(night * 1.1 + gold * .35, 0, 1);
        if (lampA > .04) {
          const lx = -s * .55;
          const ly = -s * .16;
          const lg = ctx.createRadialGradient(lx, ly, 0, lx, ly, s * 1.5);
          lg.addColorStop(0, `rgba(255,226,158,${alpha3(lampA * .9)})`);
          lg.addColorStop(.35, `rgba(255,196,120,${alpha3(lampA * .32)})`);
          lg.addColorStop(1, 'rgba(255,196,120,0)');
          ctx.fillStyle = lg;
          ctx.beginPath();
          ctx.arc(lx, ly, s * 1.5, 0, 6.283);
          ctx.fill();
        }
        ctx.strokeStyle = `rgba(210,236,238,${alpha3(.16 + night * .08)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(-s * .9, s * .36);
        ctx.lineTo(s * .6, s * .36);
        ctx.stroke();
        ctx.restore();
      }
    };

    const drawSurf = (env: Env, t: number) => {
      const ctx = ctxSurf;
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      const foamBase = .56 + env.sunlit * .28;
      for (let i = 0; i < REEF_SURF.length; i++) {
        const R = REEF_SURF[i];
        const S = surfSeeds[i];
        if (!S) continue;
        const cx = w * R.x;
        const cy = h * R.y;
        const rw = w * R.w;
        const cyc = ((t * .34 + i * .37) % 1 + 1) % 1;
        const surge = Math.sin(Math.PI * cyc);
        const a = foamBase * Math.pow(surge, .6);
        if (a < .02) continue;
        ctx.save();
        ctx.translate(cx, cy + 14 - surge * 24);

        const swash = clamp((cyc - .04) / .26, 0, 1) * clamp((.74 - cyc) / .26, 0, 1);
        if (swash > .02) {
          ctx.save();
          ctx.scale(1, .13);
          const wg = ctx.createRadialGradient(0, 34, 0, 0, 34, rw * .92);
          wg.addColorStop(0, RGBA_SWASH[aIdx(a * swash * .20)]);
          wg.addColorStop(1, 'rgba(214,244,246,0)');
          ctx.fillStyle = wg;
          ctx.beginPath();
          ctx.arc(0, 34, rw * .92, 0, 6.283);
          ctx.fill();
          ctx.restore();
        }

        for (let b = 0; b < S.b1.length; b++) {
          const h1 = S.b1[b];
          const h2 = S.b2[b];
          const h3 = S.b3[b];
          const u = (h1 - .5) * 2;
          const bx = u * rw * .62 + (h2 - .5) * rw * .07;
          const byy = (h3 - .5) * 11 + Math.cos(u * 2.1) * 4 + Math.sin(bx / rw * 4.5 + t * 1.3) * 2 - 2;
          const rx = rw * (.05 + h2 * .095) * (.8 + surge * .3);
          const ry = (5 + h3 * 9) * (.55 + surge * .6);
          const ba2 = a * (.26 + h1 * .34) * (1 - Math.abs(u) * .34);
          ctx.save();
          ctx.translate(bx, byy);
          ctx.scale(1, ry / rx);
          const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
          g.addColorStop(0, RGBA_BUBBLE_0[aIdx(ba2)]);
          g.addColorStop(.55, RGBA_BUBBLE_55[aIdx(ba2 * .55)]);
          g.addColorStop(1, 'rgba(220,244,246,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(0, 0, rx, 0, 6.283);
          ctx.fill();
          ctx.restore();
        }

        const crestA = clamp((surge - .35) / .65, 0, 1) * a;
        if (crestA > .02) {
          for (let c2 = 0; c2 < S.c1.length; c2++) {
            const ch1 = S.c1[c2];
            const ch2 = S.c2[c2];
            const cu = (c2 / 10 - .5) * 2;
            const cx2 = cu * rw * .54 + (ch1 - .5) * rw * .05;
            const cy2 = -5 - Math.cos(cu * 2.2) * 5 + (ch2 - .5) * 4 + Math.sin(cx2 / rw * 4.5 + t * 1.3) * 2;
            const crx = rw * (.045 + ch2 * .045);
            const cry = 2.5 + ch1 * 3.5;
            ctx.save();
            ctx.translate(cx2, cy2);
            ctx.scale(1, cry / crx);
            const cg = ctx.createRadialGradient(0, 0, 0, 0, 0, crx);
            cg.addColorStop(0, RGBA_CREST[aIdx(crestA * (.38 + ch1 * .34))]);
            cg.addColorStop(1, 'rgba(232,249,249,0)');
            ctx.fillStyle = cg;
            ctx.beginPath();
            ctx.arc(0, 0, crx, 0, 6.283);
            ctx.fill();
            ctx.restore();
          }
        }

        for (let d = 0; d < S.d1.length; d++) {
          const e1 = S.d1[d];
          const e2 = S.d2[d];
          const e3 = S.d3[d];
          const dx = (e1 - .5) * rw * 1.32;
          const edge = (e2 < .5 ? -1 : 1) * (2 + Math.abs(dx) / rw * 9);
          const dy = edge + (e3 - .5) * 10 + Math.sin(dx / rw * 4.5 + t * 1.3) * 2;
          const da = a * (.16 + e2 * .42) * (1 - Math.abs(dx) / (rw * .78));
          if (da <= .01) continue;
          ctx.fillStyle = RGBA_DROPLET[aIdx(da)];
          ctx.beginPath();
          ctx.ellipse(dx, dy, .45 + e3 * 1.7, .4 + e1 * .9, 0, 0, 6.283);
          ctx.fill();
        }

        const splash = clamp((surge - .48) / .52, 0, 1);
        if (splash > .02) {
          for (let k = 0; k < S.s1.length; k++) {
            const s1 = S.s1[k];
            const s2 = S.s2[k];
            const s3 = S.s3[k];
            const sx = (s1 - .5) * rw * 1.02;
            const v0 = 22 + s2 * 46;
            const age = Math.max(0, cyc - .34 - s3 * .20);
            if (age <= 0) continue;
            const sy = -(v0 * age - 125 * age * age) * splash;
            if (sy > 2) continue;
            const rad = .5 + s2 * 1.3;
            const sa = splash * (.22 + s3 * .5) * clamp(1 - age * 2.3, 0, 1);
            ctx.fillStyle = RGBA_DROPLET[aIdx(sa)];
            ctx.beginPath();
            ctx.ellipse(sx, sy, rad, rad * (1 + age * 2.2), 0, 0, 6.283);
            ctx.fill();
          }
        }
        ctx.restore();

        const wet = clamp((cyc - .45) / .25, 0, 1) * clamp((1 - cyc) / .45, 0, 1);
        if (wet > .02) {
          ctx.save();
          ctx.translate(cx, cy - 3);
          ctx.strokeStyle = RGBA_WET_LINE[aIdx(a * wet * .45)];
          ctx.lineWidth = 1.1;
          ctx.beginPath();
          let first = true;
          for (let wx = -rw * .58; wx <= rw * .58; wx += wxStep) {
            const wy = Math.sin(wx / rw * 5 + i * 2) * 3.5 + Math.sin(wx * .07 + t * .8) * 1.2;
            if (first) { ctx.moveTo(wx, wy); first = false; } else ctx.lineTo(wx, wy);
          }
          ctx.stroke();
          for (let wp = 0; wp < S.w1.length; wp++) {
            const px = (S.w1[wp] - .5) * rw * 1.1;
            const py = Math.sin(px / rw * 5 + i * 2) * 3.5 + (S.w2[wp] - .5) * 5;
            ctx.fillStyle = RGBA_WET_DOT[aIdx(a * wet * .35 * S.w3[wp])];
            ctx.beginPath();
            ctx.arc(px, py, .5 + S.w4[wp] * .8, 0, 6.283);
            ctx.fill();
          }
          ctx.restore();
        }
      }
    };

    const drawGull = (ctx: CanvasRenderingContext2D, g: Gull, t: number) => {
      if (g.curAlpha < .004 || g.curS < .8) return;
      const cyc = ((t / g.glidePeriod + g.phase / 6.283) % 1 + 1) % 1;
      const env = cyc < g.glideDuty ? Math.sin(Math.PI * cyc / g.glideDuty) : 0;
      const ph = t * g.flapHz * 6.283 + g.phase;
      const flap = Math.sin(ph) * env + .16 * (1 - env);
      const s = g.curS;
      const tipY = -s * .42 - flap * s * .46;
      const elbowY = -s * .06 - flap * s * .16;
      ctx.save();
      ctx.translate(g.x, g.y - flap * s * .12);
      ctx.rotate(g.angle + g.bank + flap * .07);
      ctx.fillStyle = `rgba(38,52,62,${alpha3(g.curAlpha)})`;
      ctx.beginPath();
      ctx.moveTo(-s, tipY);
      ctx.quadraticCurveTo(-s * .48, elbowY - s * .18, -s * .10, -s * .02);
      ctx.quadraticCurveTo(0, -s * .17, s * .10, -s * .02);
      ctx.quadraticCurveTo(s * .48, elbowY - s * .18, s, tipY + s * .05);
      ctx.quadraticCurveTo(s * .46, elbowY + s * .14, s * .15, s * .13);
      ctx.lineTo(s * .09, s * .28);
      ctx.lineTo(0, s * .20);
      ctx.lineTo(-s * .09, s * .28);
      ctx.quadraticCurveTo(-s * .15, s * .13, -s * .46, elbowY + s * .14);
      ctx.quadraticCurveTo(-s * .62, elbowY + s * .04, -s, tipY);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    const drawGulls = (t: number, dt: number) => {
      const ctx = ctxBirds;
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      const ts = t / 1000;
      if (reduced) {
        for (let k = 0; k < flock.length; k++) { placeGull(flock[k]); drawGull(ctx, flock[k], 0); }
        return;
      }
      for (let i = 0; i < flock.length; i++) {
        const g = flock[i];
        g.prog += dt / g.dur;
        if (g.prog >= 1) initGull(g, Math.random, w, h, false);
        placeGull(g);
        drawGull(ctx, g, ts);
      }
    };

    const drawMotes = (env: Env, t: number, dt: number) => {
      const ctx = ctxMotes;
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      for (let i = 0; i < motes.length; i++) {
        const m = motes[i];
        if (!reduced) {
          m.y -= m.vy * dt;
          m.x += Math.sin(t * .6 + m.ph) * 5 * dt;
          if (m.y < -10) { m.y = h + 10; m.x = Math.random() * w; }
        }
        const tw = .5 + .5 * Math.sin(t * 2 + m.ph);
        ctx.fillStyle = `rgba(235,248,246,${alpha3(m.a * tw * (.45 + env.sunlit * .55 + env.night * .3))})`;
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r, 0, 6.283);
        ctx.fill();
      }
    };

    /* 由 SVG viewBox (1200, hy-89)、xMidYMid slice 与 isle-mid 视差 transform 解析灯塔锚点，无滚动帧 rect 读取 */
    const positionBeacon = (p: number) => {
      const vbScale = Math.max(w / VIEW_W, h / VIEW_H);
      const lx = (w - VIEW_W * vbScale) / 2 + LAMP_VB_X * vbScale;
      const ly = (h - VIEW_H * vbScale) / 2 + LAMP_VB_Y * vbScale;
      const s = 1 + p * LAMP_LAYER.zoom;
      const ty = -p * LAMP_LAYER.travel * h / 100;
      beaconPos.x = w / 2 + (lx - w / 2) * s;
      beaconPos.y = h * .6 + (ly - h * .6) * s + ty;
    };

    const drawBeacon = (ts: number) => {
      const ctx = ctxBeacon;
      if (!ctx || !lamp || reduced || w <= 760) return;
      ctx.clearRect(0, 0, w, h);
      if (curNight < .02 || !beaconPos.x) return;
      const lx = beaconPos.x;
      const ly = beaconPos.y;
      const horizon = h * HORIZON;
      const seaH = h - horizon;
      const vx = w * .5;
      const phi = ts * .62;
      const s = Math.sin(phi);
      const c = Math.cos(phi);
      const near = (1 + c) / 2;
      const hx = lx + s * w * (.30 + .32 * near) + (vx - lx) * (1 - near) * .62;
      const hy = horizon + (.10 + .34 * near) * seaH;
      const dx = hx - lx;
      const dy = hy - ly;
      const len = Math.sqrt(dx * dx + dy * dy) || 1;
      const ux = dx / len;
      const uy = dy / len;
      const px = -uy;
      const py = ux;
      const w0 = 3.2;
      const spread = 15 + len * .095;

      const cone = (scale: number, a0: number, a1: number, a2: number) => {
        const w1 = spread * scale;
        const g = ctx.createLinearGradient(lx, ly, hx, hy);
        g.addColorStop(0, `rgba(255,246,214,${a0})`);
        g.addColorStop(.3, `rgba(255,226,168,${a1})`);
        g.addColorStop(1, `rgba(255,204,138,${a2})`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(lx + px * w0, ly + py * w0);
        ctx.lineTo(hx + px * w1, hy + py * w1);
        ctx.lineTo(hx - px * w1, hy - py * w1);
        ctx.lineTo(lx - px * w0, ly - py * w0);
        ctx.closePath();
        ctx.fill();
      };

      ctx.save();
      ctx.filter = 'blur(7px)';
      cone(1.75, .05, .040, 0);
      cone(1.12, .18, .105, .012);
      ctx.restore();
      ctx.save();
      ctx.filter = 'blur(2.5px)';
      cone(.58, .30, .14, .015);
      ctx.restore();

      const spotW = 80 + 132 * near;
      const spotH = 10 + 20 * near;
      ctx.save();
      ctx.translate(hx, hy);
      ctx.scale(1, spotH / spotW);
      const rg = ctx.createRadialGradient(0, 0, 0, 0, 0, spotW);
      rg.addColorStop(0, `rgba(255,242,206,${alpha3(.30 + .16 * near)})`);
      rg.addColorStop(.42, `rgba(255,214,150,${alpha3(.12 + .08 * near)})`);
      rg.addColorStop(1, 'rgba(255,200,130,0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(0, 0, spotW, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      for (let k = -2; k <= 2; k++) {
        const oy = k * spotH * .34 + Math.sin(ts * 2.6 + k * 1.9) * 1.4;
        const half = spotW * (.60 - Math.abs(k) * .12);
        const sg = ctx.createLinearGradient(hx - half, 0, hx + half, 0);
        sg.addColorStop(0, 'rgba(255,226,168,0)');
        sg.addColorStop(.5, `rgba(255,244,214,${alpha3((.20 + .12 * near) * (1 - Math.abs(k) * .16))})`);
        sg.addColorStop(1, 'rgba(255,226,168,0)');
        ctx.fillStyle = sg;
        ctx.fillRect(hx - half, hy + oy, half * 2, 1.3);
      }
      const core = 20 + 8 * near;
      const cg = ctx.createRadialGradient(lx, ly, 0, lx, ly, core);
      cg.addColorStop(0, 'rgba(255,252,238,.95)');
      cg.addColorStop(.22, 'rgba(255,230,176,.58)');
      cg.addColorStop(1, 'rgba(255,206,140,0)');
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(lx, ly, core, 0, Math.PI * 2);
      ctx.fill();
      const flare = 15 + 9 * near;
      const fg = ctx.createLinearGradient(lx - flare, ly, lx + flare, ly);
      fg.addColorStop(0, 'rgba(255,236,196,0)');
      fg.addColorStop(.5, 'rgba(255,248,224,.60)');
      fg.addColorStop(1, 'rgba(255,236,196,0)');
      ctx.fillStyle = fg;
      ctx.fillRect(lx - flare, ly - .7, flare * 2, 1.4);
    };

    const drawFrame = (tSec: number, dt: number) => {
      if (!env) return;
      drawSea(env, tSec, dt);
      drawBoats(env, tSec, dt);
      drawSurf(env, tSec);
      drawGulls(tSec * 1000, dt);
      drawMotes(env, tSec, dt);
      drawBeacon(tSec);
    };

    const loop = (t: number) => {
      if (reduced || document.hidden) { loopRafId = 0; return; }
      const dt = lastT ? Math.min((t - lastT) / 1000, .05) : .016;
      lastT = t;
      drawFrame(t / 1000, dt);
      loopRafId = window.requestAnimationFrame(loop);
    };

    const startLoop = () => {
      if (!reduced && !loopRafId) { lastT = 0; loopRafId = window.requestAnimationFrame(loop); }
    };

    const update = (forceEnv = false) => {
      const metrics = getChapterMetrics(root);
      const sections = metrics.sections;
      const y = scrollTop();
      const vh = viewHeight();
      const max = Math.max(1, scrollTotal() - vh);
      const p = clamp(y / max, 0, 1);
      const c = chapterFloat(metrics, y, vh);
      const cp = clamp(c / 4, 0, 1);
      curAp = smoothstep(cp);
      const nextKey = setSkyVars(root, c, SKY, HAZE, 0, lastKey, { sea: SEA, daylight: true });
      const keyChanged = nextKey !== lastKey;
      lastKey = nextKey;
      if (forceEnv || keyChanged || !env) env = readEnv();
      curNight = env.night;
      lamp?.setAttribute('opacity', (0.45 + curNight * .55).toFixed(2));

      if (!reduced) {
        for (let i = 0; i < layerEls.length; i++) {
          const o = layerEls[i];
          if (!o.el) continue;
          o.el.style.transform = `translate3d(0,${(-p * o.L.travel).toFixed(2)}vh,0) scale(${(1 + p * o.L.zoom).toFixed(4)})`;
        }
        const S = sunState(curAp, w, h);
        if (sunRef.current) {
          sunRef.current.style.left = `${S.xPct.toFixed(2)}%`;
          sunRef.current.style.top = `${S.yPct.toFixed(2)}%`;
          sunRef.current.style.opacity = (S.visible * (.58 + .42 * Math.pow(1 - curNight, .6))).toFixed(3);
        }
      }
      positionBeacon(reduced ? 0 : p);
      for (let s = 0; s < scenes.length; s++) {
        const sc = scenes[s];
        const sd = c - sceneCh[s];
        const sw = clamp(1 - Math.abs(sd) / .85, 0, 1);
        const op = alpha3(smoothstep(sw));
        if (sceneOpacity[s] !== op) { sceneOpacity[s] = op; sc.style.opacity = op; }
        const active = sw > .002;
        if (sc.classList.contains('sw-scene--active') !== active) sc.classList.toggle('sw-scene--active', active);
      }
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

    const addRipple = (x: number, y: number, strength: number) => {
      if (y < h * HORIZON || ripples.length > 12) return;
      const now = performance.now();
      if (now - lastRip < 70) return;
      lastRip = now;
      ripples.push({ x, y, life: 0, dur: .9 + Math.random() * .5, strength });
    };

    const onPointerMove = (e: PointerEvent) => { if (!reduced && !isCoarsePointer()) addRipple(e.clientX, e.clientY, .6); };
    const onPointerDown = (e: PointerEvent) => { if (!reduced) addRipple(e.clientX, e.clientY, 1.5); };

    const rebuildAll = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      buildStars();
      sizeAll();
      update();
      if (reduced) drawFrame(0, 0);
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
        layerEls.forEach((o) => { if (o.el) o.el.style.transform = ''; });
        update(true);
        drawFrame(0, 0);
      } else {
        update(true);
        startLoop();
      }
    };

    const onVisibility = () => { if (!document.hidden) startLoop(); };

    /* 首帧静态天幕先出，isles / 星幕 / 画布 / 主循环延后 1 帧 */
    update();
    const deferredInit = () => {
      initRafId = 0;
      if (disposed) return;
      buildIsles();
      rebuildAll();
      if (!env) env = readEnv();
      startLoop();
    };
    initRafId = window.requestAnimationFrame(deferredInit);

    (scroller ?? window).addEventListener('scroll', request, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibility);
    reducedMQ.addEventListener?.('change', onMotionChange);

    return () => {
      disposed = true;
      window.clearTimeout(resizeTimer);
      if (initRafId) window.cancelAnimationFrame(initRafId);
      if (loopRafId) window.cancelAnimationFrame(loopRafId);
      if (scrollRafId) window.cancelAnimationFrame(scrollRafId);
      (scroller ?? window).removeEventListener('scroll', request);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
      reducedMQ.removeEventListener?.('change', onMotionChange);
      ripples = [];
      ctxSea = ctxBoats = ctxSurf = ctxBirds = ctxBeacon = ctxMotes = null;
      stage.querySelectorAll('canvas').forEach((cv) => { cv.width = 0; cv.height = 0; });
      clearStageVars(root);
    };
  }, [densityScale]);

  const orbStyle = (orb: typeof ORBS[number]) => ({
    ['--orb-x' as string]: orb.x,
    ['--orb-y' as string]: orb.y,
    ['--orb-size' as string]: orb.size,
    ['--orb-core' as string]: orb.core,
    ['--orb-edge' as string]: orb.edge,
    ['--orb-dur' as string]: orb.dur,
    ['--orb-delay' as string]: orb.delay,
    ['--orb-dx' as string]: orb.dx,
  } as React.CSSProperties);

  return (
    <div className="sw-stage" ref={stageRef} aria-hidden="true">
      <div className="sw-sky" />
      <div className="sw-stars"><i /><i /><i /></div>

      {/* 贯穿全程的太阳：自海面升起 → 过中天 → 落回海面 */}
      <div className="sw-sun-wrap" ref={sunRef}>
        <div className="sw-sun-rays" />
        <div className="sw-sun-halo" />
        <div className="sw-sun-disc" />
      </div>
      <div className="sw-god-rays" />

      <div className="sw-layer" id="sw-isle-far"><svg ref={isleFarRef} viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" fill="none" /></div>
      <div className="sw-haze" />
      <div className="sw-fogband sw-fogband--1" />
      <div className="sw-fogband sw-fogband--2" />

      <div className="sw-layer" id="sw-isle-mid"><svg ref={isleMidRef} viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" fill="none" /></div>

      <canvas className="sw-sea" ref={seaRef} />
      <div className="sw-orbs">
        {ORBS.map((orb, i) => <i key={i} className="sw-orb" style={orbStyle(orb)} />)}
      </div>

      <canvas className="sw-boats" ref={boatsRef} />
      <div className="sw-layer" id="sw-reef-mid"><svg ref={reefMidRef} viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" fill="none" /></div>
      <canvas className="sw-surf" ref={surfRef} />
      <div className="sw-layer" id="sw-reef-fore"><svg ref={reefForeRef} viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" fill="none" /></div>
      <canvas className="sw-birds" ref={birdsRef} />

      <div className="sw-beacon"><canvas className="sw-beacon__canvas" ref={beaconCanvasRef} /></div>

      <div className="sw-scenes">
        <div className="sw-scene" data-ch="0" style={{ ['--sc-dur' as string]: '40s' } as React.CSSProperties}>
          <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" fill="none">
            <ellipse cx="634" cy="430" rx="380" ry="150" fill="rgba(255,216,170,.10)" style={{ filter: 'blur(34px)' }} />
          </svg>
        </div>
        <div className="sw-scene" data-ch="1" style={{ ['--sc-dur' as string]: '34s' } as React.CSSProperties}>
          <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" fill="none">
            <ellipse cx="720" cy="520" rx="480" ry="120" fill="rgba(160,220,224,.12)" style={{ filter: 'blur(30px)' }} />
          </svg>
        </div>
        <div className="sw-scene" data-ch="2" style={{ ['--sc-dur' as string]: '38s' } as React.CSSProperties}>
          <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" fill="none">
            <ellipse cx="634" cy="360" rx="340" ry="220" fill="rgba(255,240,200,.16)" style={{ filter: 'blur(36px)' }} />
          </svg>
        </div>
        <div className="sw-scene" data-ch="3" style={{ ['--sc-dur' as string]: '44s' } as React.CSSProperties}>
          <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" fill="none">
            <ellipse cx="760" cy="470" rx="520" ry="180" fill="rgba(255,186,118,.16)" style={{ filter: 'blur(34px)' }} />
          </svg>
        </div>
        <div className="sw-scene" data-ch="4" style={{ ['--sc-dur' as string]: '50s' } as React.CSSProperties}>
          <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" fill="none">
            <ellipse cx="1000" cy="440" rx="260" ry="130" fill="rgba(255,214,150,.10)" style={{ filter: 'blur(30px)' }} />
            <g fill="rgba(245,252,250,.36)">
              <circle cx="220" cy="160" r="1.7" /><circle cx="360" cy="120" r="1.4" />
              <circle cx="540" cy="188" r="1.6" /><circle cx="1180" cy="140" r="1.7" />
              <circle cx="1300" cy="200" r="1.5" />
            </g>
          </svg>
        </div>
      </div>

      <canvas className="sw-motes" ref={motesRef} />
      <div className="sw-grain" />
      <div className="sw-vignette" />
    </div>
  );
};

export default SeawatchStage;
