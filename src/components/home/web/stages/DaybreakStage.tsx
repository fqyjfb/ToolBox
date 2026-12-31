import React, { useEffect, useRef } from 'react';
import { clamp, smoothstep, mulberry32, chapterFloat, getChapterMetrics, getScroller, getSceneRoot, isCoarsePointer, setSkyVars, clearStageVars, warmthAt, type SkyStops, type HazeStops } from '../stageUtils';
import './DaybreakStage.css';

interface DaybreakStageProps {
  /** 仅当整数章节变化时回调，供章节导航 aria-current 使用 */
  onActiveChapterChange?: (active: number) => void;
  /** 移动端降档系数（<1 时缩减 canvas 粒子数与 DPR 上限） */
  densityScale?: number;
}

interface RidgeConfig {
  id: string;
  travel: number;
  zoom: number;
  seed: number;
  base: number;
  amp: [number, number, number];
  freq: [number, number, number];
  fill: string;
  fill2: string;
  lit: string;
  op: number;
  rim: number;
}

/* 四层山脊：固定种子，滚动视差与日出暖度点亮受光面（与 doc/资料/晨曦/index.html 一致） */
const RIDGES: RidgeConfig[] = [
  { id: 'ld-ridge-far', travel: 26, zoom: .03, seed: 11, base: .58, amp: [.10, .055, .028], freq: [1.4, 3.1, 5.7], fill: '#4a3f5e', fill2: '#2b2640', lit: '#f4b98c', op: .62, rim: .30 },
  { id: 'ld-ridge-mid', travel: 62, zoom: .05, seed: 29, base: .68, amp: [.12, .06, .032], freq: [1.1, 2.6, 4.9], fill: '#332a42', fill2: '#1d1a2e', lit: '#ffca94', op: .88, rim: .46 },
  { id: 'ld-ridge-near', travel: 112, zoom: .07, seed: 47, base: .78, amp: [.11, .065, .03], freq: [1.6, 3.4, 6.2], fill: '#221b2c', fill2: '#131020', lit: '#ffd6a0', op: 1, rim: .60 },
  { id: 'ld-ridge-fore', travel: 176, zoom: .10, seed: 71, base: .90, amp: [.09, .05, .025], freq: [1.2, 2.4, 4.6], fill: '#100c18', fill2: '#080610', lit: '#ffe0b0', op: 1, rim: .38 },
];

/* 序章夜色将尽 → 破晓朝霞 → 拨云见光 → 云海生金 → 日出群山 */
const SKY: SkyStops = [
  [[12, 16, 38], [34, 36, 68], [96, 70, 82]],
  [[22, 24, 52], [62, 52, 88], [156, 104, 108]],
  [[44, 42, 80], [110, 84, 118], [214, 148, 124]],
  [[64, 66, 110], [156, 118, 132], [246, 182, 124]],
  [[78, 120, 170], [176, 182, 196], [255, 216, 158]],
];

const HAZE: HazeStops = [
  [196, 186, 216],
  [214, 178, 194],
  [240, 198, 172],
  [252, 214, 162],
  [255, 234, 196],
];

const ORBS = [
  { x: '12%', y: '22%', size: '9rem', core: 'rgba(255,226,174,.26)', edge: 'rgba(244,168,120,.08)', blur: '16px', dur: '22s', delay: '0s' },
  { x: '44%', y: '60%', size: '7rem', core: 'rgba(255,240,204,.24)', edge: 'rgba(244,186,140,.08)', blur: '14px', dur: '17s', delay: '-6s' },
  { x: '78%', y: '30%', size: '11rem', core: 'rgba(255,214,158,.28)', edge: 'rgba(240,150,110,.08)', blur: '18px', dur: '26s', delay: '-3s' },
  { x: '60%', y: '76%', size: '8rem', core: 'rgba(244,178,168,.20)', edge: 'rgba(210,140,150,.06)', blur: '16px', dur: '20s', delay: '-9s' },
  { x: '30%', y: '42%', size: '10rem', core: 'rgba(255,232,190,.22)', edge: 'rgba(240,180,130,.06)', blur: '18px', dur: '24s', delay: '-12s' },
];

const SCENE_DURATIONS = ['40s', '34s', '38s', '44s', '50s'];

/* 云团与阵风运行时状态 */
interface Puff {
  x: number;
  y: number;
  size: number;
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
  life: number;
  lifeRate: number;
  baseAlpha: number;
  sprite: number;
  ph: number;
}
interface FrontPuff {
  x: number;
  y: number;
  size: number;
  vx: number;
  rot: number;
  vrot: number;
  baseAlpha: number;
  sprite: number;
  ph: number;
}
interface Gust {
  x: number;
  y: number;
  r: number;
  spent: number;
  dur: number;
  strength: number;
}
interface Meteor {
  ox: number;
  oy: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  tail: number;
  wait: number;
  fallDur: number;
  life: number;
  twk: number;
  tint: string;
}
interface Bird {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  s0: number;
  alpha0: number;
  dur: number;
  prog: number;
  flapHz: number;
  phase: number;
  glidePeriod: number;
  glideDuty: number;
  driftAmp: number;
  driftFreq: number;
  bank: number;
  curS: number;
  curAlpha: number;
  angle: number;
  x: number;
  y: number;
}
interface Mote {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  ph: number;
  sp: number;
}
interface PuffSprites {
  cool: HTMLCanvasElement;
  warm: HTMLCanvasElement;
  shade: HTMLCanvasElement;
}

/* 值噪声 + 4 octave FBM：仅烘焙云贴时计算一次，运行时零开销 */
function hash2(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}
function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return (a + (b - a) * ux) * (1 - uy) + (c + (d - c) * ux) * uy;
}
function fbm(x: number, y: number, seed: number): number {
  let v = 0;
  let amp = .5;
  let f = 1;
  for (let o = 0; o < 4; o++) {
    v += valueNoise(x * f + seed * 1.7, y * f + seed * 2.3) * amp;
    f *= 2;
    amp *= .5;
  }
  return v;
}
function bakePuffSprite(seed: number, tint: [number, number, number]): HTMLCanvasElement {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  const img = ctx.createImageData(S, S);
  const d = img.data;
  for (let py = 0; py < S; py++) {
    for (let px = 0; px < S; px++) {
      const u = (px / S - .5) * 2;
      const v = (py / S - .5) * 2;
      const r = Math.sqrt(u * u + v * v);
      const n = fbm(u * 2.3 + 3, v * 2.3 + 3, seed) * .7 + fbm(u * 5.1 + 8, v * 5.1 + 8, seed + 7) * .3;
      const warped = r + (n - .45) * .58;
      let density = Math.pow(Math.max(0, 1 - Math.max(0, warped)), 1.35);
      density *= .55 + n * .7;
      const i = (py * S + px) * 4;
      d[i] = tint[0];
      d[i + 1] = tint[1];
      d[i + 2] = tint[2];
      d[i + 3] = Math.min(255, density * 255 * 1.05) | 0;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/* 模块级缓存：当前章节浮点进度供画布直接派生暖度，避免每帧 getComputedStyle 回读；零阵风力复用 */
let curC = 0;
const ZERO_GUST = { x: 0, y: 0, thin: 0 };

/* 30 张 FBM 云贴图模块级缓存：key 含视口宽度档位/种子/色调，跨 StrictMode 双挂载与切主题复用 */
const PUFF_TINTS: Array<[number, number, number]> = [
  [196, 192, 218],
  [255, 253, 249],
  [150, 146, 176],
];
const puffSpriteCache = new Map<string, HTMLCanvasElement>();
const puffSpriteSets = new Map<string, PuffSprites[]>();
const puffTier = (w: number) => (w < 700 ? 'sm' : 'lg');
function getPuffSpriteSets(tier: string): PuffSprites[] {
  const cached = puffSpriteSets.get(tier);
  if (cached) return cached;
  const list: PuffSprites[] = [];
  for (let i = 0; i < 10; i++) {
    const seed = i * 3 + 1;
    const get = (tint: [number, number, number]) => {
      const key = `${tier}|128|${seed}|${tint.join(',')}`;
      let c = puffSpriteCache.get(key);
      if (!c) {
        c = bakePuffSprite(seed, tint);
        puffSpriteCache.set(key, c);
      }
      return c;
    };
    list.push({ cool: get(PUFF_TINTS[0]), warm: get(PUFF_TINTS[1]), shade: get(PUFF_TINTS[2]) });
  }
  puffSpriteSets.set(tier, list);
  return list;
}

function ridgePath(W: number, H: number, L: RidgeConfig, rnd: () => number): string {
  const ph = L.seed * 1.37 + rnd() * .6;
  const steps = 56;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const x = W * u;
    const y = H * L.base
      - Math.sin(u * Math.PI * L.freq[0] + ph) * H * L.amp[0]
      - Math.sin(u * Math.PI * L.freq[1] + ph * 1.7) * H * L.amp[1]
      - Math.sin(u * Math.PI * L.freq[2] + ph * .6) * H * L.amp[2];
    pts.push([x, y]);
  }
  let d = `M0 ${H.toFixed(0)} L${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let k = 1; k < pts.length; k++) d += ` L${pts[k][0].toFixed(1)} ${pts[k][1].toFixed(1)}`;
  return `${d} L${W.toFixed(0)} ${H.toFixed(0)} Z`;
}

function buildRidge(L: RidgeConfig): void {
  const svg = document.getElementById(L.id)?.querySelector('svg');
  if (!svg) return;
  const W = window.innerWidth;
  const H = Math.round(window.innerHeight * (1 + L.travel / 100) + 200);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.style.height = `${H}px`;
  svg.setAttribute('preserveAspectRatio', 'xMidYMin slice');
  const rnd = mulberry32(L.seed + Math.round(W / 40));
  const d = ridgePath(W, H, L, rnd);
  const gid = `ld-rg-${L.id}`;
  const cid = `ld-clip-${L.id}`;
  const lid = `ld-lit-${L.id}`;
  svg.innerHTML =
    `<defs>` +
      `<linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">` +
        `<stop offset="0" stop-color="${L.fill}"/><stop offset="1" stop-color="${L.fill2}"/>` +
      `</linearGradient>` +
      `<linearGradient id="${lid}" x1="0" y1="0" x2="1" y2="0">` +
        `<stop offset="0" stop-color="${L.lit}" stop-opacity="0"/>` +
        `<stop offset=".5" stop-color="${L.lit}" stop-opacity=".22"/>` +
        `<stop offset="1" stop-color="#ffe4b4" stop-opacity=".55"/>` +
      `</linearGradient>` +
      `<clipPath id="${cid}"><path d="${d}"/></clipPath>` +
    `</defs>` +
    `<path d="${d}" fill="url(#${gid})" opacity="${L.op}"/>` +
    `<g clip-path="url(#${cid})"><rect width="${W}" height="${H}" fill="url(#${lid})" opacity="${L.rim}"/></g>`;
}

function buildStars(stage: HTMLElement): void {
  const rnd = mulberry32(7);
  const W = window.innerWidth;
  const H = window.innerHeight;
  stage.querySelectorAll<HTMLElement>('.ld-stars i').forEach((el) => {
    const shadows: string[] = [];
    for (let i = 0; i < 44; i++) {
      const s = (rnd() * 1.1 + .2).toFixed(1);
      const a = (.18 + rnd() * .7).toFixed(2);
      const tint = rnd() < .28 ? '255,232,196' : rnd() < .42 ? '224,214,246' : '255,255,255';
      shadows.push(`${(rnd() * W).toFixed(0)}px ${(rnd() * H * .72).toFixed(0)}px 0 ${s}px rgba(${tint},${a})`);
    }
    el.style.boxShadow = shadows.join(',');
    el.style.width = el.style.height = '1px';
  });
}

const DaybreakStage: React.FC<DaybreakStageProps> = ({ onActiveChapterChange, densityScale = 1 }) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const callbackRef = useRef(onActiveChapterChange);
  callbackRef.current = onActiveChapterChange;

  useEffect(() => {
    const stage = stageRef.current;
    const root = getSceneRoot(stage);
    if (!stage || !root) return;

    const reducedMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reduced = reducedMQ.matches;
    const scroller = getScroller(stage);
    const heroInner = root.querySelector<HTMLElement>('.lf-hero__inner');
    const layerEls = RIDGES.map((L) => ({ el: document.getElementById(L.id), L }));
    const scenes = Array.from(stage.querySelectorAll<HTMLElement>('.ld-scene')).map((el) => ({
      el,
      ch: Number(el.getAttribute('data-ch')),
      active: false,
    }));
    const sunWrap = stage.querySelector<HTMLElement>('.ld-sun-wrap');
    const birdsEl = stage.querySelector<HTMLElement>('.ld-birds');
    const summitEl = stage.querySelector<HTMLElement>('.ld-summit');

    const cfCanvas = stage.querySelector<HTMLCanvasElement>('.ld-cloudfield');
    const hfCanvas = root.querySelector<HTMLCanvasElement>('.ld-hero-fog');
    const mtCanvas = stage.querySelector<HTMLCanvasElement>('.ld-meteors');
    const bdCanvas = stage.querySelector<HTMLCanvasElement>('.ld-birds');
    const moteCanvas = stage.querySelector<HTMLCanvasElement>('.ld-motes');
    const cfCtx = cfCanvas?.getContext('2d');
    const hfCtx = hfCanvas?.getContext('2d');
    const mtCtx = mtCanvas?.getContext('2d');
    const bdCtx = bdCanvas?.getContext('2d');
    const moteCtx = moteCanvas?.getContext('2d');
    if (!cfCanvas || !hfCanvas || !mtCanvas || !bdCanvas || !moteCanvas ||
        !cfCtx || !hfCtx || !mtCtx || !bdCtx || !moteCtx) return;

    const particleScale = densityScale < 1 ? clamp(densityScale, .35, 1) : 1;
    const dprCap = densityScale < 1 ? 1.5 : 2;
    const maxMeteors = densityScale < 1 ? 2 : 3;
    let cfW = 0, cfH = 0, cfDpr = 1;
    let mtW = 0, mtH = 0, mtDpr = 1;
    let bdW = 0, bdH = 0, bdDpr = 1;
    let mw = 0, mh = 0, mdpr = 1;
    let puffs: Puff[] = [];
    let frontPuffs: FrontPuff[] = [];
    let gusts: Gust[] = [];
    let sprites: PuffSprites[] = [];
    let meteors: Meteor[] = [];
    let mtNext = 0;
    let mtDirty = false;
    let meteorRnd = mulberry32(733);
    let flock: Bird[] = [];
    let birdRnd = mulberry32(419);
    let motes: Mote[] = [];
    let curAp = 0;
    let lastSky = '';
    let lastActive = -1;
    let lastHfOpacity = '';
    let rafId = 0;
    let deferredId = 0;
    let loopId = 0;
    let ticking = false;
    let lastT = 0;
    let resizeTimer = 0;
    let disposed = false;

    const scrollTop = () => (scroller ? scroller.scrollTop : window.scrollY);
    const viewHeight = () => (scroller ? scroller.clientHeight : window.innerHeight);
    const scrollTotal = () => (scroller ? scroller.scrollHeight : document.documentElement.scrollHeight);

    const initSprites = () => {
      sprites = getPuffSpriteSets(puffTier(window.innerWidth));
    };

    const spawnPuff = (pre: boolean): Puff => {
      const rnd = mulberry32((puffs.length + 1) * 977 + Math.round(curC * 13));
      const size = cfH * (.34 + rnd() * .46);
      const progress = pre ? Math.pow(rnd(), 1.55) : 0;
      return {
        x: rnd() * (cfW + size) - size * .5,
        y: cfH * (1 - progress) + size * .35,
        size,
        vx: (rnd() - .5) * 11,
        vy: -(7 + rnd() * 16),
        rot: rnd() * 6.283,
        vrot: (rnd() - .5) * .05,
        life: pre ? rnd() * .82 : 0,
        lifeRate: .045 + rnd() * .045,
        baseAlpha: .30 + rnd() * .26,
        sprite: Math.floor(rnd() * 10),
        ph: rnd() * 6.283,
      };
    };

    const sizeCloudfield = () => {
      cfW = window.innerWidth;
      cfH = window.innerHeight;
      cfDpr = Math.min(window.devicePixelRatio || 1, 1.5);
      cfCanvas.width = cfW * cfDpr;
      cfCanvas.height = cfH * cfDpr;
      cfCtx.setTransform(cfDpr, 0, 0, cfDpr, 0, 0);
      /* 前景云雾同样铺满视口，避免按 heroInner 矩形裁剪出现硬边 */
      hfCanvas.width = Math.max(1, Math.round(cfW)) * cfDpr;
      hfCanvas.height = Math.max(1, Math.round(cfH)) * cfDpr;
      hfCanvas.style.width = `${cfW}px`;
      hfCanvas.style.height = `${cfH}px`;
      hfCtx.setTransform(cfDpr, 0, 0, cfDpr, 0, 0);
      initSprites();
      const n = Math.max(1, Math.round((cfW < 700 ? 54 : 118) * particleScale));
      puffs = [];
      for (let i = 0; i < n; i++) puffs.push(spawnPuff(true));
      frontPuffs = [];
      const fn = Math.max(1, Math.round((cfW < 700 ? 5 : 9) * particleScale));
      const hr = heroInner?.getBoundingClientRect();
      const bandTop = hr ? hr.top + hr.height * .14 : cfH * .22;
      const bandH = hr ? hr.height * .48 : cfH * .40;
      for (let j = 0; j < fn; j++) {
        const rnd = mulberry32(1400 + j * 137);
        const size = cfH * (.30 + rnd() * .28);
        frontPuffs.push({
          x: rnd() * (cfW + size) - size * .5,
          y: bandTop + rnd() * bandH,
          size,
          vx: 10 + rnd() * 14,
          rot: rnd() * 6.283,
          vrot: (rnd() - .5) * .03,
          baseAlpha: .26 + rnd() * .18,
          sprite: Math.floor(rnd() * 10),
          ph: rnd() * 6.283,
        });
      }
      gusts = [];
      lastHfOpacity = '';
    };

    const addDissolve = (x: number, y: number, r: number, strength: number) => {
      if (reduced) return;
      gusts.push({ x, y, r, spent: 0, dur: 1.25, strength });
      if (gusts.length > 4) gusts.shift();
    };

    const gustForce = (x: number, y: number) => {
      if (!gusts.length) return ZERO_GUST;
      let gx = 0, gy = 0, thin = 0;
      for (const G of gusts) {
        const prog = clamp(G.spent / G.dur, 0, 1);
        const env = Math.sin(Math.PI * prog);
        const R = G.r * (.35 + prog * 1.35);
        const dx = x - G.x;
        const dy = y - G.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const tt = dist / R;
        if (tt < 1) {
          const softCore = Math.exp(-tt * tt * 2.2) * (1 - tt * .35);
          const waveFront = Math.exp(-Math.pow((tt - .72) / .32, 2));
          const response = env * (softCore * .55 + waveFront * .45) * G.strength;
          const nx = dx / (dist || 1);
          const ny = dy / (dist || 1);
          gx += (nx * .55 - ny * .22) * response * 130;
          gy += (ny * .48 + nx * .22 - .06) * response * 130;
          thin += response * .55;
        }
      }
      return { x: gx, y: gy, thin };
    };

    const paintPuff = (ctx: CanvasRenderingContext2D, P: Puff | FrontPuff, a: number, wm: number, s: number) => {
      const sp = sprites[P.sprite];
      if (!sp) return;
      ctx.save();
      ctx.translate(P.x, P.y);
      ctx.rotate(P.rot);
      if (wm > .04) {
        ctx.globalAlpha = a * wm * .55;
        ctx.drawImage(sp.shade, -s * .5, -s * .42, s, s);
      }
      ctx.globalAlpha = a * (1 - wm);
      ctx.drawImage(sp.cool, -s * .5, -s * .5, s, s);
      ctx.globalAlpha = a * wm;
      ctx.drawImage(sp.warm, -s * .5, -s * .54, s, s);
      ctx.restore();
    };

    const drawCloudfield = (t: number, dt: number, ap: number) => {
      if (!cfW) return;
      cfCtx.clearRect(0, 0, cfW, cfH);
      const wm = warmthAt(curC, SKY.length);
      const density = 1 - ap * .22;
      cfCtx.globalCompositeOperation = 'source-over';
      for (let i = 0; i < puffs.length; i++) {
        const P = puffs[i];
        if (!reduced) {
          P.life += P.lifeRate * dt;
          if (P.life >= 1) { puffs[i] = spawnPuff(false); continue; }
          P.x += (P.vx + Math.sin(t * .00025 + P.ph) * 7) * dt;
          P.y += P.vy * dt;
          P.rot += P.vrot * dt;
        }
        const F = gustForce(P.x, P.y);
        if (!reduced) { P.x += F.x * dt; P.y += F.y * dt; }
        const lifeAlpha = Math.sin(Math.PI * P.life);
        const heightDensity = clamp(1 - (P.y / cfH) * .32, .45, 1);
        const a = P.baseAlpha * lifeAlpha * heightDensity * density * (1 - clamp(F.thin, 0, .92));
        if (a <= .004) continue;
        paintPuff(cfCtx, P, a, wm, P.size * (1 + F.thin * .10));
      }
      cfCtx.globalAlpha = 1;

      /* 前景云雾：只聚焦序章，飘过「晨曦」文字形成遮挡层次，可被拨散 */
      const foreFocus = clamp(1 - curC / 1.05, 0, 1);
      const foreVisible = foreFocus > .002;
      const foreStr = foreVisible ? foreFocus.toFixed(3) : '0';
      if (foreStr !== lastHfOpacity) {
        hfCanvas.style.opacity = foreStr;
        lastHfOpacity = foreStr;
      }
      if (foreVisible) {
        hfCtx.clearRect(0, 0, cfW, cfH);
        for (const Q of frontPuffs) {
          if (!reduced) {
            Q.x += Q.vx * dt;
            Q.rot += Q.vrot * dt;
            if (Q.x - Q.size > cfW + 120) Q.x = -Q.size - 120;
          }
          const QF = gustForce(Q.x, Q.y);
          if (!reduced) Q.x += QF.x * dt;
          const qa = Q.baseAlpha * foreFocus * (1 - clamp(QF.thin, 0, .94));
          if (qa <= .004) continue;
          paintPuff(hfCtx, Q, qa, wm, Q.size * (1 + QF.thin * .08));
        }
        hfCtx.globalAlpha = 1;
      }
      for (let g = gusts.length - 1; g >= 0; g--) {
        gusts[g].spent += dt;
        if (gusts[g].spent >= gusts[g].dur) gusts.splice(g, 1);
      }
    };

    /* 序章流星：先凝星渐亮蓄势，再拖尾坠落 */
    const sizeMeteors = () => {
      mtW = window.innerWidth;
      mtH = window.innerHeight;
      mtDpr = Math.min(window.devicePixelRatio || 1, dprCap);
      mtCanvas.width = mtW * mtDpr;
      mtCanvas.height = mtH * mtDpr;
      mtCtx.setTransform(mtDpr, 0, 0, mtDpr, 0, 0);
      meteors = [];
      meteorRnd = mulberry32(733);
      mtNext = .35 + Math.random() * .6;
      mtDirty = false;
    };
    const spawnMeteor = () => {
      const r = meteorRnd;
      const long = r() < .4;
      const x = mtW * (long ? .55 + r() * .43 : .34 + r() * .62);
      const y = mtH * (long ? .01 + r() * .15 : .02 + r() * .28);
      const speed = long ? 150 + r() * 80 : 120 + r() * 100;
      const ang = Math.PI - (.32 + r() * .36);
      meteors.push({
        ox: x, oy: y, x, y,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed,
        r: .9 + r() * 1.1,
        tail: long ? 95 + r() * 75 : 42 + r() * 58,
        wait: 1.6 + r() * 1.4,
        fallDur: long ? 2.4 + r() * 1.2 : 1.0 + r() * .7,
        life: 0,
        twk: r() * 6.283,
        tint: r() < .35 ? '255,236,208' : '255,250,240',
      });
    };
    const drawMeteors = (dt: number) => {
      if (!mtW || reduced || curC > 1.1) {
        if (mtDirty) { mtCtx.clearRect(0, 0, mtW, mtH); mtDirty = false; }
        return;
      }
      mtDirty = true;
      mtCtx.clearRect(0, 0, mtW, mtH);
      mtNext -= dt;
      if (mtNext <= 0 && meteors.length < maxMeteors) {
        spawnMeteor();
        mtNext = .55 + Math.random() * 1.9;
      }
      for (let i = meteors.length - 1; i >= 0; i--) {
        const M = meteors[i];
        M.life += dt;
        const len = Math.hypot(M.vx, M.vy) || 1;
        const ux = M.vx / len;
        const uy = M.vy / len;
        if (M.life < M.wait) {
          const p = M.life / M.wait;
          const tw = .88 + .12 * Math.sin(M.life * 14 + M.twk);
          const sa = (.18 + .82 * Math.pow(p, 1.3)) * tw;
          const gr = M.r * (2 + p * 3.5);
          const glow = mtCtx.createRadialGradient(M.ox, M.oy, 0, M.ox, M.oy, gr);
          glow.addColorStop(0, `rgba(${M.tint},${(sa * .75).toFixed(3)})`);
          glow.addColorStop(1, `rgba(${M.tint},0)`);
          mtCtx.fillStyle = glow;
          mtCtx.beginPath();
          mtCtx.arc(M.ox, M.oy, gr, 0, 6.283);
          mtCtx.fill();
          mtCtx.fillStyle = `rgba(${M.tint},${sa.toFixed(3)})`;
          mtCtx.beginPath();
          mtCtx.arc(M.ox, M.oy, M.r * (.7 + p * .4), 0, 6.283);
          mtCtx.fill();
          continue;
        }
        const ft = M.life - M.wait;
        if (ft >= M.fallDur) { meteors.splice(i, 1); continue; }
        M.x += M.vx * dt;
        M.y += M.vy * dt;
        const fp = ft / M.fallDur;
        const a = Math.sin(Math.PI * Math.min(.12 + fp * .95, 1));
        const tailNow = M.tail * Math.min(1, ft / .35);
        const tx = M.x - ux * tailNow;
        const ty = M.y - uy * tailNow;
        const grad = mtCtx.createLinearGradient(M.x, M.y, tx, ty);
        grad.addColorStop(0, `rgba(${M.tint},${(a * .95).toFixed(3)})`);
        grad.addColorStop(.25, `rgba(${M.tint},${(a * .42).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${M.tint},0)`);
        mtCtx.strokeStyle = grad;
        mtCtx.lineWidth = M.r * 1.3;
        mtCtx.lineCap = 'round';
        mtCtx.beginPath();
        mtCtx.moveTo(M.x, M.y);
        mtCtx.lineTo(tx, ty);
        mtCtx.stroke();
        const hg = mtCtx.createRadialGradient(M.x, M.y, 0, M.x, M.y, M.r * 4.5);
        hg.addColorStop(0, `rgba(${M.tint},${(a * .85).toFixed(3)})`);
        hg.addColorStop(1, `rgba(${M.tint},0)`);
        mtCtx.fillStyle = hg;
        mtCtx.beginPath();
        mtCtx.arc(M.x, M.y, M.r * 4.5, 0, 6.283);
        mtCtx.fill();
      }
    };

    /* 飞鸟：自左下山峦起飞，朝右上飞远，拍翅与滑翔交替 */
    const initBird = (b: Bird, rnd: () => number, initial: boolean) => {
      b.startX = bdW * (.02 + rnd() * .40);
      b.startY = bdH * (.56 + rnd() * .38);
      b.endX = bdW * (.58 + rnd() * .46);
      b.endY = bdH * (.06 + rnd() * .36);
      b.s0 = 15 + rnd() * 11;
      b.alpha0 = .42 + rnd() * .32;
      b.dur = 13 + rnd() * 12;                  /* 单次飞远时长 13~25s，飞行更舒缓 */
      b.prog = initial ? rnd() : 0;
      b.flapHz = 2.0 + rnd() * 1.2;
      b.phase = rnd() * 6.283;
      b.glidePeriod = 5.5 + rnd() * 5;
      b.glideDuty = .42 + rnd() * .16;
      b.driftAmp = 2 + rnd() * 5;
      b.driftFreq = .35 + rnd() * .35;
      b.bank = (rnd() - .5) * .08;
      b.curS = b.s0;
      b.curAlpha = 0;
      b.angle = -Math.PI / 2;
      b.x = b.startX;
      b.y = b.startY;
    };
    const sizeBirds = () => {
      bdW = window.innerWidth;
      bdH = window.innerHeight;
      bdDpr = Math.min(window.devicePixelRatio || 1, dprCap);
      bdCanvas.width = bdW * bdDpr;
      bdCanvas.height = bdH * bdDpr;
      bdCtx.setTransform(bdDpr, 0, 0, bdDpr, 0, 0);
      birdRnd = mulberry32(419);
      const rnd = birdRnd;
      const n = Math.max(1, Math.round((bdW < 700 ? 6 : 10) * particleScale));
      flock = [];
      for (let i = 0; i < n; i++) {
        const b = {} as Bird;
        initBird(b, rnd, true);
        flock.push(b);
      }
    };
    const placeBird = (b: Bird) => {
      const e = 1 - Math.pow(1 - b.prog, 1.35);
      b.x = b.startX + (b.endX - b.startX) * e;
      b.y = b.startY + (b.endY - b.startY) * e;
      b.curS = b.s0 * Math.pow(1 - b.prog, 1.25);
      b.curAlpha = b.alpha0 * clamp(b.prog / .08, 0, 1) * clamp((1 - b.prog) / .36, 0, 1);
      b.angle = Math.atan2(b.endY - b.startY, b.endX - b.startX) + Math.PI / 2;
    };
    const drawBird = (b: Bird, t: number) => {
      if (b.curAlpha < .004 || b.curS < .8) return;
      const cyc = ((t / b.glidePeriod + b.phase / 6.283) % 1 + 1) % 1;
      const env = cyc < b.glideDuty ? Math.sin(Math.PI * cyc / b.glideDuty) : 0;
      const ph = t * b.flapHz * 6.283 + b.phase;
      const flap = Math.sin(ph) * env + .16 * (1 - env);
      const s = b.curS;
      const bob = -flap * s * .12;
      const drift = Math.sin(t * b.driftFreq + b.phase) * b.driftAmp * (s / b.s0);
      const tipY = -s * .42 - flap * s * .46;
      const elbowY = -s * .06 - flap * s * .16;
      bdCtx.save();
      bdCtx.translate(b.x, b.y + drift + bob);
      /* 收敛飞行方向的倾角，保持展翅剪影接近水平，避免大幅侧倾 */
      bdCtx.rotate(b.angle * .35 + b.bank + flap * .04);
      bdCtx.fillStyle = `rgba(52,38,50,${b.curAlpha.toFixed(3)})`;
      bdCtx.beginPath();
      bdCtx.moveTo(-s, tipY);
      bdCtx.quadraticCurveTo(-s * .48, elbowY - s * .18, -s * .10, -s * .02);
      bdCtx.quadraticCurveTo(0, -s * .17, s * .10, -s * .02);
      bdCtx.quadraticCurveTo(s * .48, elbowY - s * .18, s, tipY + s * .05);
      bdCtx.quadraticCurveTo(s * .46, elbowY + s * .14, s * .15, s * .13);
      bdCtx.lineTo(s * .09, s * .28);
      bdCtx.lineTo(0, s * .20);
      bdCtx.lineTo(-s * .09, s * .28);
      bdCtx.quadraticCurveTo(-s * .15, s * .13, -s * .46, elbowY + s * .14);
      bdCtx.quadraticCurveTo(-s * .62, elbowY + s * .04, -s, tipY);
      bdCtx.closePath();
      bdCtx.fill();
      bdCtx.restore();
    };
    const drawBirds = (t: number, dt: number) => {
      if (!bdW || (birdsEl && parseFloat(birdsEl.style.opacity) === 0)) return;
      bdCtx.clearRect(0, 0, bdW, bdH);
      const ts = t / 1000;
      if (reduced) {
        for (const b of flock) { placeBird(b); drawBird(b, 0); }
        return;
      }
      for (const b of flock) {
        b.prog += dt / b.dur;
        if (b.prog >= 1) initBird(b, birdRnd, false);
        placeBird(b);
        drawBird(b, ts);
      }
    };

    /* 光尘 Canvas：金色微光粒子缓慢上升，随日出增强 */
    const sizeMotes = () => {
      mw = window.innerWidth;
      mh = window.innerHeight;
      mdpr = Math.min(window.devicePixelRatio || 1, dprCap);
      moteCanvas.width = mw * mdpr;
      moteCanvas.height = mh * mdpr;
      moteCtx.setTransform(mdpr, 0, 0, mdpr, 0, 0);
      const rnd = mulberry32(307);
      const n = Math.max(1, Math.round((mw < 700 ? 34 : 68) * particleScale));
      motes = [];
      for (let i = 0; i < n; i++) {
        motes.push({
          x: rnd() * mw,
          y: rnd() * mh,
          r: .7 + rnd() * 1.8,
          vy: -(4 + rnd() * 12),
          vx: (rnd() - .5) * 8,
          ph: rnd() * 6.283,
          sp: .6 + rnd() * 1.2,
        });
      }
    };
    const drawMotes = (t: number, dt: number) => {
      if (!mw) return;
      moteCtx.clearRect(0, 0, mw, mh);
      const alpha = .18 + .62 * warmthAt(curC, SKY.length);
      for (const m of motes) {
        if (!reduced) {
          m.y += m.vy * dt;
          m.x += (m.vx + Math.sin(t * .0005 * m.sp + m.ph) * 6) * dt;
          if (m.y < -8) { m.y = mh + 8; m.x = (m.x + mw * .37) % mw; }
          if (m.x < -8) m.x = mw + 8;
          else if (m.x > mw + 8) m.x = -8;
        }
        const tw = .45 + .55 * Math.abs(Math.sin(t * .0011 * m.sp + m.ph));
        moteCtx.beginPath();
        moteCtx.arc(m.x, m.y, m.r, 0, 6.283);
        moteCtx.fillStyle = `rgba(255,232,186,${(alpha * tw).toFixed(3)})`;
        moteCtx.fill();
      }
    };

    const update = () => {
      /* 集中读：章节几何来自缓存，滚动与视口尺寸一次读取 */
      const metrics = getChapterMetrics(root);
      const sections = metrics.sections;
      const y = scrollTop();
      const vh = viewHeight();
      const max = Math.max(1, scrollTotal() - vh);

      /* 计算 */
      const p = clamp(y / max, 0, 1);
      const c = chapterFloat(metrics, y, vh);
      const cp = clamp(c / 4, 0, 1);
      const ap = smoothstep(cp);
      curAp = ap;
      curC = c;

      const ridgeTransforms = !reduced
        ? layerEls.map(({ L }) => `translate3d(0,${(-p * L.travel).toFixed(2)}vh,0) scale(${(1 + p * L.zoom).toFixed(4)})`)
        : null;
      const sunTransform = reduced
        ? 'translate(-50%,-50%) translate3d(0,-14vh,0)'
        : `translate(-50%,-50%) translate3d(0,${(22 - 70 * ap).toFixed(2)}vh,0)`;
      const sunOpacity = reduced ? '1' : (.52 + .48 * Math.pow(ap, .6)).toFixed(3);
      const birdsOpacity = reduced ? '1' : clamp((c - 1.3) / 1.0, 0, 1).toFixed(3);

      /* 终章山巅岩景：仅在终章屏显现，随滚动自下而上视差升入 */
      const summitOpacity = smoothstep(clamp(1 - Math.abs(c - 4) / .7, 0, 1)).toFixed(3);
      let summitTransform = '';
      if (summitEl && !reduced && sections[4]) {
        const pp = clamp((y + vh - metrics.tops[4]) / (vh + metrics.heights[4]), 0, 1);
        summitTransform = `translate3d(0,${((1 - pp) * 12 - 1).toFixed(2)}vh,0) scale(${(.93 + .07 * pp).toFixed(4)})`;
      }
      const sceneStates = scenes.map(({ ch }) => {
        const sw = clamp(1 - Math.abs(c - ch) / .85, 0, 1);
        return { opacity: smoothstep(sw).toFixed(3), active: sw > .002 };
      });
      const active = clamp(Math.round(c), 0, Math.max(0, sections.length - 1));

      /* 集中写 */
      lastSky = setSkyVars(root, c, SKY, HAZE, .68, lastSky, { starsMode: 'fade', warmth: true });
      if (ridgeTransforms) {
        layerEls.forEach(({ el }, i) => { if (el) el.style.transform = ridgeTransforms[i]; });
      }
      if (sunWrap) {
        sunWrap.style.transform = sunTransform;
        sunWrap.style.opacity = sunOpacity;
      }
      if (birdsEl) birdsEl.style.opacity = birdsOpacity;
      if (summitEl) {
        summitEl.style.opacity = summitOpacity;
        if (summitTransform) summitEl.style.transform = summitTransform;
      }
      scenes.forEach((sc, i) => {
        const st = sceneStates[i];
        sc.el.style.opacity = st.opacity;
        if (st.active !== sc.active) {
          sc.active = st.active;
          sc.el.classList.toggle('is-active', st.active);
        }
      });
      if (active !== lastActive) {
        lastActive = active;
        callbackRef.current?.(active);
      }
    };

    const stopLoop = () => {
      if (loopId) window.cancelAnimationFrame(loopId);
      loopId = 0;
    };
    const minFrameGap = isCoarsePointer() ? 1000 / 30 : 0;
    const loop = (t: number) => {
      if (reduced || document.hidden) { loopId = 0; return; }
      if (minFrameGap && lastT && t - lastT < minFrameGap) {
        loopId = window.requestAnimationFrame(loop);
        return;
      }
      const dt = lastT ? Math.min((t - lastT) / 1000, .05) : .016;
      lastT = t;
      drawMotes(t, dt);
      drawCloudfield(t, dt, curAp);
      drawMeteors(dt);
      drawBirds(t, dt);
      loopId = window.requestAnimationFrame(loop);
    };
    const startLoop = () => {
      if (!reduced && !loopId) { lastT = 0; loopId = window.requestAnimationFrame(loop); }
    };

    const request = () => {
      if (ticking) return;
      ticking = true;
      rafId = window.requestAnimationFrame(() => {
        ticking = false;
        rafId = 0;
        update();
      });
    };

    const cancelDeferred = () => {
      if (deferredId) window.cancelAnimationFrame(deferredId);
      deferredId = 0;
    };
    const finishBuild = () => {
      sizeCloudfield();
      sizeMeteors();
      sizeBirds();
      sizeMotes();
      if (reduced) {
        drawMotes(0, 0);
        drawBirds(0, 0);
        drawCloudfield(0, 0, .45);
      }
    };
    const rebuildAll = () => {
      cancelDeferred();
      RIDGES.forEach(buildRidge);
      buildStars(stage);
      update(); /* 静态首帧：天幕、山脊与场景先出 */
      if (puffSpriteSets.has(puffTier(window.innerWidth))) {
        finishBuild(); /* 贴图已缓存，直接补齐粒子 */
      } else {
        deferredId = window.requestAnimationFrame(() => {
          deferredId = 0;
          if (disposed) return;
          finishBuild();
        });
      }
    };
    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(rebuildAll, 220);
    };
    const onMotionChange = (e: MediaQueryListEvent) => {
      reduced = e.matches;
      if (reduced) {
        stopLoop();
        layerEls.forEach((o) => { if (o.el) o.el.style.transform = ''; });
        if (summitEl) summitEl.style.transform = '';
        update();
        mtCtx.clearRect(0, 0, mtW, mtH);
        mtDirty = false;
        drawMotes(0, 0);
        drawBirds(0, 0);
        drawCloudfield(0, 0, .45);
      } else {
        startLoop();
      }
    };
    const onVisibility = () => {
      if (document.hidden) stopLoop();
      else startLoop();
    };
    let lastPX = -1e3;
    let lastPY = -1e3;
    const onPointerMove = (e: PointerEvent) => {
      if (reduced || isCoarsePointer() || curC > 1.2) return;
      const dx = e.clientX - lastPX;
      const dy = e.clientY - lastPY;
      if (dx * dx + dy * dy < 900) return;
      lastPX = e.clientX;
      lastPY = e.clientY;
      addDissolve(e.clientX, e.clientY, Math.min(cfW, cfH) * .16, .78);
    };
    const onPointerDown = (e: PointerEvent) => {
      if (reduced || curC > 1.2 || e.button !== 0) return;
      addDissolve(e.clientX, e.clientY, Math.min(cfW, cfH) * .24, 1.15);
    };

    rebuildAll();
    startLoop();
    (scroller ?? window).addEventListener('scroll', request, { passive: true });
    window.addEventListener('resize', onResize);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    reducedMQ.addEventListener?.('change', onMotionChange);

    return () => {
      disposed = true;
      window.clearTimeout(resizeTimer);
      cancelDeferred();
      if (rafId) window.cancelAnimationFrame(rafId);
      stopLoop();
      (scroller ?? window).removeEventListener('scroll', request);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('visibilitychange', onVisibility);
      reducedMQ.removeEventListener?.('change', onMotionChange);
      [cfCanvas, hfCanvas, mtCanvas, bdCanvas, moteCanvas].forEach((cv) => { cv.width = 0; cv.height = 0; });
      clearStageVars(root);
    };
  }, [densityScale]);

  const orbStyle = (orb: typeof ORBS[number]) => ({
    ['--orb-x' as string]: orb.x,
    ['--orb-y' as string]: orb.y,
    ['--orb-size' as string]: orb.size,
    ['--orb-core' as string]: orb.core,
    ['--orb-edge' as string]: orb.edge,
    ['--orb-blur' as string]: orb.blur,
    ['--orb-dur' as string]: orb.dur,
    ['--orb-delay' as string]: orb.delay,
  } as React.CSSProperties);

  return (
    <>
    <div className="ld-stage" ref={stageRef} aria-hidden="true">
      <div className="ld-sky" />
      <div className="ld-stars"><i /><i /><i /></div>
      <canvas className="ld-meteors" />

      {/* 贯穿全程的太阳：自山脊后升起，光晕与光芒随进度增强 */}
      <div className="ld-sun-wrap">
        <div className="ld-sun-rays" />
        <div className="ld-sun-halo" />
        <div className="ld-sun-disc" />
      </div>
      <div className="ld-god-rays" />

      <div className="ld-layer" id="ld-ridge-far"><svg /></div>

      <div className="ld-haze ld-haze--1" />
      <div className="ld-fogband ld-fogband--1" />
      <div className="ld-mist ld-mist--1" />

      <div className="ld-layer" id="ld-ridge-mid"><svg /></div>

      <div className="ld-haze ld-haze--2" />
      <div className="ld-fogband ld-fogband--2" />

      <div className="ld-layer" id="ld-ridge-near"><svg /></div>

      <div className="ld-orbs">
        {ORBS.map((orb, i) => <i key={i} className="ld-orb" style={orbStyle(orb)} />)}
      </div>

      {/* 实时体积云雾：逐帧流动翻涌，可局部拨散、随日出稀释 */}
      <canvas className="ld-cloudfield" />

      <div className="ld-fogband ld-fogband--3" />
      <div className="ld-mist ld-mist--2" />

      <div className="ld-layer" id="ld-ridge-fore"><svg /></div>

      <canvas className="ld-birds" />

      <div className="ld-scenes">
        <div className="ld-scene" data-ch="0" style={{ '--sc-dur': SCENE_DURATIONS[0] } as React.CSSProperties}>
          <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" fill="none">
            <ellipse cx="892" cy="560" rx="360" ry="180" fill="rgba(255,210,152,.10)" style={{ filter: 'blur(34px)' }} />
            <g fill="rgba(255,246,228,.34)">
              <circle cx="212" cy="150" r="1.8" /><circle cx="348" cy="96" r="1.4" />
              <circle cx="520" cy="188" r="1.6" /><circle cx="1080" cy="132" r="1.7" />
              <circle cx="1240" cy="204" r="1.5" /><circle cx="660" cy="112" r="1.3" />
            </g>
          </svg>
        </div>
        <div className="ld-scene" data-ch="1" style={{ '--sc-dur': SCENE_DURATIONS[1] } as React.CSSProperties}>
          <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" fill="none">
            <ellipse cx="560" cy="740" rx="420" ry="110" fill="rgba(214,196,226,.14)" style={{ filter: 'blur(30px)' }} />
            <ellipse cx="1000" cy="690" rx="320" ry="90" fill="rgba(244,186,166,.10)" style={{ filter: 'blur(28px)' }} />
          </svg>
        </div>
        <div className="ld-scene" data-ch="2" style={{ '--sc-dur': SCENE_DURATIONS[2] } as React.CSSProperties}>
          <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" fill="none">
            <ellipse cx="892" cy="480" rx="300" ry="220" fill="rgba(255,214,150,.18)" style={{ filter: 'blur(36px)' }} />
            <ellipse cx="892" cy="440" rx="140" ry="120" fill="rgba(255,242,206,.18)" style={{ filter: 'blur(24px)' }} />
          </svg>
        </div>
        <div className="ld-scene" data-ch="3" style={{ '--sc-dur': SCENE_DURATIONS[3] } as React.CSSProperties}>
          <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" fill="none">
            <ellipse cx="780" cy="700" rx="540" ry="180" fill="rgba(255,198,126,.16)" style={{ filter: 'blur(34px)' }} />
            <g fill="rgba(255,236,196,.30)">
              <circle cx="280" cy="420" r="1.7" /><circle cx="440" cy="360" r="1.4" />
              <circle cx="1020" cy="380" r="1.6" /><circle cx="1180" cy="440" r="1.5" />
            </g>
          </svg>
        </div>
        <div className="ld-scene" data-ch="4" style={{ '--sc-dur': SCENE_DURATIONS[4] } as React.CSSProperties}>
          <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" fill="none">
            <ellipse cx="892" cy="300" rx="460" ry="260" fill="rgba(255,220,156,.16)" style={{ filter: 'blur(40px)' }} />
            <g fill="rgba(255,242,214,.34)">
              <circle cx="220" cy="200" r="1.7" /><circle cx="360" cy="148" r="2.2" />
              <circle cx="540" cy="214" r="1.5" /><circle cx="1180" cy="190" r="1.6" />
              <circle cx="1300" cy="156" r="1.8" />
            </g>
          </svg>
        </div>
      </div>

      {/* 终章山巅岩景：仅在终章屏随滚动视差升入 */}
      <div className="ld-summit">
        <svg viewBox="0 0 1200 380" fill="none" preserveAspectRatio="xMidYMax slice">
          <defs>
            <linearGradient id="ld-smRock" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#2e2436" /><stop offset="1" stopColor="#0f0b19" /></linearGradient>
            <linearGradient id="ld-smRockFar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#3b2e47" /><stop offset="1" stopColor="#1a1428" /></linearGradient>
            <linearGradient id="ld-smLit" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#ffd898" stopOpacity="0" /><stop offset=".55" stopColor="#ffd898" stopOpacity=".16" /><stop offset="1" stopColor="#ffe6b8" stopOpacity=".58" /></linearGradient>
            <linearGradient id="ld-smPine" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#33293e" /><stop offset="1" stopColor="#191324" /></linearGradient>
            <radialGradient id="ld-smGlow" cx="50%" cy="50%" r="50%"><stop offset="0" stopColor="#ffd096" stopOpacity=".34" /><stop offset=".55" stopColor="#f49672" stopOpacity=".10" /><stop offset="1" stopColor="#f49672" stopOpacity="0" /></radialGradient>
            <filter id="ld-smBlur" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="14" /></filter>
          </defs>
          <ellipse cx="620" cy="238" rx="350" ry="130" fill="url(#ld-smGlow)" filter="url(#ld-smBlur)" />
          <path d="M0 380 V330 C160 316 300 326 460 316 C620 306 780 322 940 310 C1060 302 1130 312 1200 304 V380 Z" fill="#241a2b" opacity=".46" />
          <path d="M0 380 V344 C90 338 170 340 250 330 L340 306 L410 316 L480 334 C600 344 760 336 900 340 C1020 344 1120 334 1200 340 V380 Z" fill="url(#ld-smRockFar)" opacity=".82" />
          <path d="M0 380 V352 C120 344 220 348 320 340 L430 316 L520 276 L604 254 L690 274 L770 304 C890 316 1040 312 1200 326 V380 Z" fill="url(#ld-smRock)" />
          <path d="M430 316 L520 276 L604 254 L580 380 L320 380 L320 340 Z" fill="#0b0814" opacity=".34" />
          <path d="M604 254 L690 274 L770 304 C890 316 1040 312 1200 326 L1200 348 C1040 334 890 338 770 326 L690 296 L604 276 Z" fill="url(#ld-smLit)" opacity=".72" />
          <path d="M344 340 C348 304 356 278 370 258 C382 242 398 234 418 230" stroke="url(#ld-smPine)" strokeWidth="9" strokeLinecap="round" />
          <path d="M370 258 C356 250 340 248 324 250 M392 240 C404 228 420 222 438 222" stroke="url(#ld-smPine)" strokeWidth="5" strokeLinecap="round" />
          <g fill="url(#ld-smPine)">
            <ellipse cx="310" cy="248" rx="22" ry="8" /><ellipse cx="330" cy="244" rx="26" ry="9" /><ellipse cx="348" cy="248" rx="18" ry="7" />
            <ellipse cx="418" cy="220" rx="24" ry="8" /><ellipse cx="438" cy="216" rx="28" ry="9" /><ellipse cx="456" cy="221" rx="19" ry="7" />
            <ellipse cx="362" cy="228" rx="24" ry="9" /><ellipse cx="386" cy="222" rx="30" ry="10" /><ellipse cx="408" cy="228" rx="22" ry="8" />
          </g>
          <g fill="#ffd898" opacity=".22">
            <ellipse cx="440" cy="212" rx="24" ry="5" /><ellipse cx="388" cy="218" rx="26" ry="5" /><ellipse cx="332" cy="240" rx="20" ry="4" />
          </g>
          <ellipse cx="604" cy="258" rx="130" ry="16" fill="#ffc978" opacity=".16" filter="url(#ld-smBlur)" />
          <g fill="#fff0d0" opacity=".55">
            <circle cx="256" cy="150" r="1.5" /><circle cx="820" cy="132" r="1.4" />
            <circle cx="480" cy="110" r="1.2" /><circle cx="710" cy="96" r="1.6" />
            <circle cx="960" cy="164" r="1.3" />
          </g>
        </svg>
      </div>

      <canvas className="ld-motes" />
      <div className="ld-grain" />
      <div className="ld-vignette" />
    </div>
    {/* 序章前景云雾：独立于舞台层之上，飘过「晨曦」文字形成遮挡层次，指针可拨散 */}
    <canvas className="ld-hero-fog" aria-hidden="true" />
    </>
  );
};

export default DaybreakStage;
