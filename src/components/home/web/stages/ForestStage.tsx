import React, { useEffect, useRef } from 'react';
import { clamp, mulberry32, chapterFloat, getChapterMetrics, getScroller, getSceneRoot, isCoarsePointer, setSkyVars, clearStageVars, type SkyStops, type HazeStops } from '../stageUtils';

interface ForestStageProps {
  /** 仅当整数章节变化时回调，供萤火灯 aria-current 使用 */
  onActiveChapterChange?: (active: number) => void;
  /** 移动端下调草叶图元密度，Web 端保持默认 1 */
  densityScale?: number;
}

interface TrunkLayerConfig {
  id: string;
  travel: number;
  zoom: number;
  seed: number;
  n: [number, number];
  w: [number, number];
  fill: string;
  fill2: string;
  op: number;
  branch: number;
  leaf: number;
  rim: number;
  twig: number;
  avoid: boolean;
  edges: boolean;
  canopy: number;
  len: [number, number];
}

const LAYERS: TrunkLayerConfig[] = [
  { id: 'lf-trunks-far', travel: 30, zoom: 0.04, seed: 11, n: [8, 11], w: [12, 26], fill: '#285a70', fill2: '#478a90', op: 0.44, branch: 0.6, leaf: 0, rim: 0.07, twig: 0, avoid: false, edges: false, canopy: 0, len: [1.6, 3.0] },
  { id: 'lf-trunks-mid', travel: 70, zoom: 0.06, seed: 23, n: [5, 7], w: [30, 56], fill: '#123a3f', fill2: '#1d5a58', op: 0.9, branch: 0.9, leaf: 0.9, rim: 0.13, twig: 0.12, avoid: false, edges: false, canopy: 0.6, len: [1.0, 1.9] },
  { id: 'lf-trunks-near', travel: 120, zoom: 0.08, seed: 37, n: [3, 4], w: [60, 100], fill: '#081d20', fill2: '#10302f', op: 1, branch: 0.6, leaf: 0.7, rim: 0.2, twig: 0.18, avoid: true, edges: false, canopy: 0.35, len: [0.6, 1.1] },
  { id: 'lf-trunks-fore', travel: 190, zoom: 0.1, seed: 51, n: [2, 2], w: [110, 170], fill: '#02090c', fill2: '#061416', op: 0.96, branch: 0.3, leaf: 0.4, rim: 0.07, twig: 0, avoid: true, edges: true, canopy: 0, len: [0.4, 0.8] },
];

/* 序章紫蓝薄暮 → 深林冷雾 → 琥珀暖光 → 湖蓝倒影 → 星夜紫辉 */
const SKY: SkyStops = [
  [[11, 22, 44], [24, 62, 74], [54, 112, 92]],
  [[6, 20, 34], [13, 52, 60], [36, 94, 80]],
  [[14, 20, 34], [42, 52, 42], [96, 86, 48]],
  [[6, 16, 44], [18, 54, 88], [56, 108, 128]],
  [[16, 10, 48], [44, 27, 96], [96, 58, 138]],
];

/* 雾色随章节走：青绿薄暮 → 冷蓝林雾 → 琥珀暖雾 → 湖蓝水雾 → 紫辉星雾 */
const HAZE: HazeStops = [
  [188, 236, 222],
  [172, 220, 228],
  [240, 214, 168],
  [176, 226, 244],
  [206, 186, 242],
];

const ORBS_FAR = [
  { x: '8%', y: '18%', size: '8rem', core: 'rgba(150,255,214,.28)', edge: 'rgba(120,220,200,.08)', blur: '16px', dur: '22s', delay: '0s' },
  { x: '30%', y: '46%', size: '6rem', core: 'rgba(180,220,255,.24)', edge: 'rgba(130,180,230,.08)', blur: '14px', dur: '17s', delay: '-6s' },
  { x: '62%', y: '16%', size: '10rem', core: 'rgba(190,170,255,.20)', edge: 'rgba(140,120,220,.07)', blur: '18px', dur: '26s', delay: '-3s' },
  { x: '82%', y: '52%', size: '7rem', core: 'rgba(255,226,170,.22)', edge: 'rgba(230,190,120,.07)', blur: '15px', dur: '20s', delay: '-9s' },
  { x: '48%', y: '72%', size: '9rem', core: 'rgba(140,240,220,.18)', edge: 'rgba(100,200,190,.06)', blur: '18px', dur: '24s', delay: '-12s' },
];

const ORBS_MID = [
  { x: '18%', y: '62%', size: '13rem', core: 'rgba(255,224,160,.26)', edge: 'rgba(240,190,110,.08)', blur: '10px', dur: '19s', delay: '0s' },
  { x: '72%', y: '30%', size: '11rem', core: 'rgba(160,240,210,.22)', edge: 'rgba(110,210,180,.07)', blur: '12px', dur: '23s', delay: '-8s' },
  { x: '44%', y: '20%', size: '9rem', core: 'rgba(200,180,255,.18)', edge: 'rgba(150,120,240,.06)', blur: '12px', dur: '27s', delay: '-4s' },
  { x: '88%', y: '76%', size: '12rem', core: 'rgba(255,232,180,.18)', edge: 'rgba(230,190,120,.06)', blur: '14px', dur: '21s', delay: '-11s' },
];

function buildLayer(L: TrunkLayerConfig): void {
  const svg = document.getElementById(L.id)?.querySelector('svg');
  if (!svg) return;
  const W = window.innerWidth;
  const vh = window.innerHeight;
  const H = Math.round(vh * (1 + L.travel / 100) + 200);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.style.height = `${H}px`;
  svg.setAttribute('preserveAspectRatio', 'xMinYMin slice');

  const rnd = mulberry32(L.seed + Math.round(W / 40));
  const k = clamp(W / 1440, 0.55, 1.15);
  let n = L.n[0] + Math.round(rnd() * (L.n[1] - L.n[0]));
  if (W < 700) n = Math.max(2, Math.round(n * 0.7));
  if (L.id === 'lf-trunks-fore' && W < 700) n = 1;

  const top = -120;
  const bot = H + 120;
  let body = '';
  let rim = '';
  let twig = '';

  for (let i = 0; i < n; i++) {
    let x = ((i + 0.5) + (rnd() - 0.5) * 0.7) / n * W;
    if (L.edges) {
      /* 前景树干只压在画面两侧，作为取景框，不遮挡正文 */
      x = i % 2 === 0 ? W * (0.01 + rnd() * 0.05) : W * (0.94 + rnd() * 0.05);
    } else if (L.avoid) {
      const a = 0.34 * W;
      const b = 0.66 * W;
      if (x > a && x < b) x = (x - a) / (b - a) < 0.5 ? a - rnd() * 0.05 * W : b + rnd() * 0.05 * W;
    }
    const w = (L.w[0] + rnd() * (L.w[1] - L.w[0])) * k;
    const wt = w * (0.74 + rnd() * 0.2);
    const lean = (rnd() - 0.5) * w * 0.9;
    const cx = x + lean;
    const b1 = x - wt / 2 + (rnd() - 0.5) * w * 0.3;
    const b2 = x + wt / 2 + (rnd() - 0.5) * w * 0.3;

    body += `<path d="M${cx - wt / 2} ${top} C ${x - wt / 2} ${H * 0.3}, ${b1} ${H * 0.7}, ${x - w / 2} ${bot} L ${x + w / 2} ${bot} C ${b2} ${H * 0.7}, ${x + wt / 2} ${H * 0.3}, ${cx + wt / 2} ${top} Z"/>`;

    if (L.rim) {
      rim += `<path d="M${cx - wt / 2 + 2} ${top} C ${x - wt / 2 + 2} ${H * 0.3}, ${b1 + 2} ${H * 0.7}, ${x - w / 2 + 2} ${bot}"/>`;
    }

    const branches = Math.round(L.branch * (2 + rnd() * 3));
    for (let j = 0; j < branches; j++) {
      const by = rnd() * H;
      const dir = L.edges ? (x < W / 2 ? 1 : -1) : rnd() < 0.5 ? -1 : 1;
      const len = w * (L.len[0] + rnd() * (L.len[1] - L.len[0]));
      const th = Math.max(3, w * 0.13);
      const ex = x + dir * len;
      const ey = by - len * (0.22 + rnd() * 0.36);
      const mx = x + dir * len * 0.5;
      const my = by - len * 0.06;
      body += `<path d="M${x} ${by - th} Q ${mx} ${my - th * 0.6} ${ex} ${ey} Q ${mx} ${my + th * 0.5} ${x} ${by + th} Z"/>`;
      if (L.leaf && rnd() < L.leaf) {
        const leaves = 4 + Math.round(rnd() * 3);
        for (let m = 0; m < leaves; m++) {
          const rx = len * (0.16 + rnd() * 0.16);
          body += `<ellipse cx="${ex + (rnd() - 0.5) * len * 0.9}" cy="${ey + (rnd() - 0.5) * len * 0.7}" rx="${rx}" ry="${rx * (0.5 + rnd() * 0.25)}"/>`;
        }
      }
      /* 次级细枝：沿主枝再分出纤细的线，让树干不再是平板剪影 */
      if (L.twig) {
        const tn = 1 + Math.round(rnd() * 2);
        for (let q = 0; q < tn; q++) {
          const sx = x + dir * len * (0.32 + rnd() * 0.4);
          const sy = by - len * (0.07 + rnd() * 0.12);
          const tl = len * (0.22 + rnd() * 0.3);
          const tdx = dir * tl;
          const tdy = -tl * (0.4 + rnd() * 0.5);
          twig += `<path d="M${sx.toFixed(1)} ${sy.toFixed(1)} Q ${(sx + tdx * 0.5).toFixed(1)} ${(sy + tdy * 0.12).toFixed(1)} ${(sx + tdx).toFixed(1)} ${(sy + tdy).toFixed(1)}"/>`;
        }
      }
    }
  }

  if (L.canopy > 0) {
    const canopy = Math.round((W / 70) * L.canopy);
    for (let c = 0; c < canopy; c++) {
      const crx = (34 + rnd() * 62) * k;
      body += `<ellipse cx="${rnd() * W}" cy="${rnd() * 110 - 50}" rx="${crx}" ry="${crx * (0.5 + rnd() * 0.28)}"/>`;
    }
  }

  svg.innerHTML =
    `<defs><linearGradient id="grad-${L.id}" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="${L.fill}"/><stop offset="1" stop-color="${L.fill2}"/>` +
    `</linearGradient></defs>` +
    `<g fill="url(#grad-${L.id})" opacity="${L.op}">${body}</g>` +
    (twig ? `<g fill="none" stroke="rgb(190,255,220)" stroke-opacity="${L.twig}" stroke-width="1" stroke-linecap="round">${twig}</g>` : '') +
    (rim ? `<g fill="none" stroke="rgb(190,255,220)" stroke-opacity="${L.rim}" stroke-width="2" stroke-linecap="round">${rim}</g>` : '');
}

function buildStars(stage: HTMLElement): void {
  const rnd = mulberry32(7);
  const W = window.innerWidth;
  const H = window.innerHeight;
  const groups = stage.querySelectorAll<HTMLElement>('.lf-stars i');
  groups.forEach((el) => {
    const shadows: string[] = [];
    for (let i = 0; i < 42; i++) {
      const s = (rnd() * 1.1 + 0.2).toFixed(1);
      const a = (0.18 + rnd() * 0.7).toFixed(2);
      const tint = rnd() < 0.24 ? '255,240,205' : rnd() < 0.4 ? '205,230,255' : '255,255,255';
      shadows.push(`${(rnd() * W).toFixed(0)}px ${(rnd() * H * 0.8).toFixed(0)}px 0 ${s}px rgba(${tint},${a})`);
    }
    el.style.boxShadow = shadows.join(',');
    el.style.width = '1px';
    el.style.height = '1px';
  });
}

/* 序章草丛：五类差异化草叶形态 + 双色渐变 + 三层纵深 + 三簇错相风摆，刷新后形态稳定 */
function buildGrass(stage: HTMLElement, densityScale = 1): void {
  const gw = Math.round(window.innerWidth * 1.04);
  const gh = Math.round(window.innerHeight * 0.26);
  const defs = [
    { sel: '.lf-grass__layer--far', seed: 101, gap: 22, h: [0.22, 0.62], w: [2.4, 5.4], lean: 0.30, root: '#1a4741', tip: '#4c8b7c', tip2: '#67a995' },
    { sel: '.lf-grass__layer--mid', seed: 202, gap: 27, h: [0.32, 0.88], w: [4, 9], lean: 0.38, root: '#0c2c28', tip: '#2c6b5e', tip2: '#448871' },
    { sel: '.lf-grass__layer--near', seed: 303, gap: 38, h: [0.44, 1.12], w: [6, 15], lean: 0.46, root: '#041411', tip: '#123c33', tip2: '#1f5947' },
  ];
  const k = clamp(window.innerWidth / 1440, 0.7, 1.15);
  const f = (v: number) => v.toFixed(1);

  defs.forEach((d, li) => {
    const svg = stage.querySelector<SVGSVGElement>(d.sel);
    if (!svg) return;
    const rnd = mulberry32(d.seed + Math.round(gw / 40));
    const density = densityScale < 1 ? densityScale : 1;
    const n = Math.max(10, Math.round((gw / (d.gap * k)) * density));
    const clumps = ['', '', ''];
    const base = gh + 8;

    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) + (rnd() - 0.5) * 0.9) / n * gw;
      const h = gh * (d.h[0] + rnd() * (d.h[1] - d.h[0]));
      const w = (d.w[0] + rnd() * (d.w[1] - d.w[0])) * k;
      const dir = rnd() < 0.5 ? -1 : 1;
      const bend = dir * h * d.lean * (0.22 + rnd() * 1.15);
      const tipx = x + bend;
      const tipy = base - h;
      const type = Math.floor(rnd() * 5);
      let p = '';

      if (type === 0) {
        /* 细针草：修长尖窄、单弧微弯 */
        p = `<path d="M${f(x - w / 2)} ${base} Q${f(x - w * 0.35 + bend * 0.3)} ${f(base - h * 0.55)} ${f(tipx)} ${f(tipy)} Q${f(x + w * 0.35 + bend * 0.3)} ${f(base - h * 0.55)} ${f(x + w / 2)} ${base} Z"/>`;
      } else if (type === 1) {
        /* 宽弧叶：中下部鼓起、单侧明显弧度、叶尖斜收 */
        const bulge = w * (1.35 + rnd() * 0.55);
        const mx = x + bend * 0.28;
        const my = base - h * 0.52;
        p = `<path d="M${f(x - w / 2)} ${base} C${f(x - w / 2 - bulge * 0.35)} ${f(base - h * 0.3)}, ${f(mx - bulge)} ${f(my)}, ${f(tipx)} ${f(tipy)} C${f(mx + bulge * 0.2)} ${f(my + h * 0.12)}, ${f(x + w / 2 + bulge * 0.18)} ${f(base - h * 0.22)}, ${f(x + w / 2)} ${base} Z"/>`;
      } else if (type === 2) {
        /* 弯垂叶：S 形叶身，叶尖下垂 */
        const s1x = x + bend * 0.16;
        const s1y = base - h * 0.48;
        const s2x = x + bend * 0.82;
        const s2y = base - h * 0.96;
        const dropx = tipx + dir * h * 0.09;
        const dropy = tipy + h * 0.13;
        p = `<path d="M${f(x - w / 2)} ${base} C${f(x - w / 2 + bend * 0.1)} ${f(base - h * 0.28)}, ${f(s1x - w * 0.3)} ${f(s1y)}, ${f(s2x - w * 0.16)} ${f(s2y)} Q${f(dropx - w * 0.12)} ${f(dropy - h * 0.05)} ${f(dropx)} ${f(dropy)} Q${f(s2x + w * 0.12)} ${f(s2y + h * 0.06)}, ${f(s1x + w * 0.42)} ${f(s1y + h * 0.1)} C${f(x + w / 2 + bend * 0.18)} ${f(base - h * 0.28)}, ${f(x + w / 2)} ${f(base - h * 0.1)}, ${f(x + w / 2)} ${base} Z"/>`;
      } else if (type === 3) {
        /* 分叉草丛：一株分出 2~3 片方向各异的小叶 */
        const branches = 2 + Math.floor(rnd() * 2);
        for (let b = 0; b < branches; b++) {
          const ba = (b - (branches - 1) / 2) * (0.55 + rnd() * 0.35) + (rnd() - 0.5) * 0.25;
          const bh = h * (0.5 + rnd() * 0.45);
          const bx = x + ba * bh * 0.72;
          const by = base - bh;
          const bw = w * (0.6 + rnd() * 0.35);
          p += `<path d="M${f(x - bw / 2)} ${base} Q${f(x + ba * bh * 0.24 - bw * 0.32)} ${f(base - bh * 0.56)} ${f(bx)} ${f(by)} Q${f(x + ba * bh * 0.24 + bw * 0.32)} ${f(base - bh * 0.56)} ${f(x + bw / 2)} ${base} Z"/>`;
        }
      } else {
        /* 带穗草：细茎 + 顶端纺锤形穗，穗沿茎末段切线方向生长并包裹茎顶 */
        const sw = Math.max(1.2, w * 0.26);
        const stx = x + bend * 0.58;
        const sty = base - h * 0.78;
        const earW = Math.max(2, w * 0.34);
        const earH = h * 0.22;
        const ang = Math.atan2(bend * 0.38, h * 0.36) * 180 / Math.PI;
        const ar = ang * Math.PI / 180;
        const earX = stx + Math.sin(ar) * earH * 0.62;
        const earY = sty - Math.cos(ar) * earH * 0.62;
        p = `<path d="M${f(x - sw / 2)} ${base} Q${f(x + bend * 0.2 - sw * 0.3)} ${f(base - h * 0.42)} ${f(stx)} ${f(sty)} L${f(stx + sw * 0.55)} ${f(sty)} Q${f(x + bend * 0.2 + sw * 0.5)} ${f(base - h * 0.42)} ${f(x + sw / 2)} ${base} Z"/>`;
        p += `<ellipse cx="${f(earX)}" cy="${f(earY)}" rx="${f(earW)}" ry="${f(earH)}" transform="rotate(${f(ang)} ${f(earX)} ${f(earY)})"/>`;
      }

      const bright = rnd() < 0.32;
      if (bright) p = p.replace(/<path /g, '<path fill="url(#lf-gr-' + li + 'b)" ').replace(/<ellipse /g, '<ellipse fill="url(#lf-gr-' + li + 'b)" ');
      clumps[(i + li) % 3] += p;
    }

    svg.setAttribute('viewBox', `0 0 ${gw} ${gh}`);
    svg.setAttribute('preserveAspectRatio', 'xMidYMax slice');
    svg.innerHTML =
      `<defs>` +
      `<linearGradient id="lf-gr-${li}" x1="0" y1="1" x2="0" y2="0">` +
      `<stop offset="0" stop-color="${d.root}"/><stop offset="1" stop-color="${d.tip}"/>` +
      `</linearGradient>` +
      `<linearGradient id="lf-gr-${li}b" x1="0" y1="1" x2="0" y2="0">` +
      `<stop offset="0" stop-color="${d.root}"/><stop offset="1" stop-color="${d.tip2}"/>` +
      `</linearGradient></defs>` +
      `<g fill="url(#lf-gr-${li})">` +
      clumps.map((c) => `<g class="lf-grass__clump">${c}</g>`).join('') +
      `</g>`;
  });
}

const ForestStage: React.FC<ForestStageProps> = ({ onActiveChapterChange, densityScale = 1 }) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const callbackRef = useRef(onActiveChapterChange);
  callbackRef.current = onActiveChapterChange;
  const densityRef = useRef(densityScale);
  densityRef.current = densityScale;

  useEffect(() => {
    const stage = stageRef.current;
    const root = getSceneRoot(stage);
    if (!stage || !root) return;

    const reducedMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reduced = reducedMQ.matches;
    let resizeTimer = 0;
    let ticking = false;
    let rafId = 0;
    let lastSky = '';
    let lastChapterFloat = '';
    let lastActive = -1;
    const parCache = new WeakMap<HTMLElement, { par: string; parRev: string }>();

    const scroller = getScroller(stage);
    const layerEls = LAYERS.map((L) => ({ el: document.getElementById(L.id), L }));
    const props = Array.from(stage.querySelectorAll<HTMLElement>('.lf-prop')).map((el) => ({
      el,
      ch: Number(el.getAttribute('data-ch')),
    }));
    const scenes = Array.from(stage.querySelectorAll<HTMLElement>('.lf-scene')).map((el) => ({
      el,
      ch: Number(el.getAttribute('data-ch')),
    }));

    const scrollTop = () => (scroller ? scroller.scrollTop : window.scrollY);
    const viewHeight = () => (scroller ? scroller.clientHeight : window.innerHeight);
    const scrollTotal = () => (scroller ? scroller.scrollHeight : document.documentElement.scrollHeight);

    const update = () => {
      /* 集中读：章节几何取自缓存，滚动尺寸与连续章节先算完，之后再写样式 */
      const metrics = getChapterMetrics(root);
      const sections = metrics.sections;
      const y = scrollTop();
      const vh = viewHeight();
      const max = Math.max(1, scrollTotal() - vh);
      const p = clamp(y / max, 0, 1);
      const c = chapterFloat(metrics, y, vh);
      const cf = c.toFixed(4);

      /* 集中写 */
      if (!reduced) {
        for (let i = 0; i < layerEls.length; i++) {
          if (!layerEls[i].el) continue;
          const L = layerEls[i].L;
          layerEls[i].el!.style.transform = `translate3d(0,${(-p * L.travel).toFixed(2)}vh,0) scale(${(1 + p * L.zoom).toFixed(4)})`;
        }
        /* --lf-moon-* 仅 Web 导航月亮按钮使用，触屏端跳过逐帧宿主写入 */
        if (!isCoarsePointer()) {
          root.style.setProperty('--lf-moon-x', `${(-p * 2.5).toFixed(2)}vw`);
          root.style.setProperty('--lf-moon-y', `${(-p * 3).toFixed(2)}vh`);
        }
      }

      lastSky = setSkyVars(root, c, SKY, HAZE, 0.35, lastSky);
      if (cf !== lastChapterFloat) {
        lastChapterFloat = cf;
        root.style.setProperty('--lf-chapter-float', cf);
      }

      if (!reduced) {
        /* 章节内文字的滚动视差：随章节穿过视口中心产生反向位移 */
        for (let i = 0; i < sections.length; i++) {
          const sec = sections[i];
          const rel = clamp((y + vh / 2 - (metrics.tops[i] + metrics.heights[i] / 2)) / vh, -1, 1);
          const par = `${(rel * 30).toFixed(1)}px`;
          const parRev = `${(-rel * 22).toFixed(1)}px`;
          let cached = parCache.get(sec);
          if (!cached) {
            cached = { par: '', parRev: '' };
            parCache.set(sec, cached);
          }
          if (par !== cached.par) {
            cached.par = par;
            sec.style.setProperty('--lf-par', par);
          }
          if (parRev !== cached.parRev) {
            cached.parRev = parRev;
            sec.style.setProperty('--lf-par-rev', parRev);
          }
        }
      }

      for (let j = 0; j < props.length; j++) {
        const prop = props[j].el;
        const d = c - props[j].ch;
        const w = clamp(1 - Math.abs(d) / 0.75, 0, 1);
        const e = w * w * (3 - 2 * w);
        prop.style.opacity = e.toFixed(3);
        if (!reduced) {
          prop.style.transform = `translate3d(0,${(d * 16).toFixed(2)}vh,0) scale(${(1 + d * 0.05).toFixed(4)})`;
        }
      }

      /* 章节氛围图案：复用道具的缓动权重曲线，只淡入淡出、不参与景深位移 */
      for (let s = 0; s < scenes.length; s++) {
        const sc = scenes[s].el;
        const sd = c - scenes[s].ch;
        const sw = clamp(1 - Math.abs(sd) / 0.85, 0, 1);
        sc.style.opacity = (sw * sw * (3 - 2 * sw)).toFixed(3);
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
      rafId = window.requestAnimationFrame(() => {
        ticking = false;
        rafId = 0;
        update();
      });
    };

    const rebuildAll = () => {
      LAYERS.forEach(buildLayer);
      buildStars(stage);
      buildGrass(stage, densityRef.current);
      update();
    };

    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(rebuildAll, 220);
    };

    const onMotionChange = (e: MediaQueryListEvent) => {
      reduced = e.matches;
      if (reduced) {
        layerEls.forEach((o) => { if (o.el) o.el.style.transform = ''; });
        props.forEach((p) => { p.el.style.transform = ''; });
        getChapterMetrics(root).sections.forEach((s) => {
          s.style.removeProperty('--lf-par');
          s.style.removeProperty('--lf-par-rev');
          parCache.delete(s);
        });
        root.style.setProperty('--lf-moon-x', '0px');
        root.style.setProperty('--lf-moon-y', '0px');
        root.style.setProperty('--lf-chapter-float', '0');
        lastChapterFloat = '0';
        update();
      } else {
        update();
      }
    };

    rebuildAll();

    (scroller ?? window).addEventListener('scroll', request, { passive: true });
    window.addEventListener('resize', onResize);
    reducedMQ.addEventListener?.('change', onMotionChange);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(resizeTimer);
      (scroller ?? window).removeEventListener('scroll', request);
      window.removeEventListener('resize', onResize);
      reducedMQ.removeEventListener?.('change', onMotionChange);
      clearStageVars(root);
    };
  }, []);

  return (
    <div className="lf-stage" ref={stageRef} aria-hidden="true">
      <div className="lf-sky" />
      <div className="lf-aurora" />
      <div className="lf-stars"><i /><i /><i /></div>
      <div className="lf-moon-glow" />
      <div className="lf-rays" />
      <div className="lf-fogband lf-fogband--1" />

      <div className="lf-layer" id="lf-trunks-far"><svg /></div>

      <div className="lf-orbs lf-orbs--far">
        {ORBS_FAR.map((orb, i) => (
          <i key={i} className="lf-orb" style={{
            ['--orb-x' as string]: orb.x,
            ['--orb-y' as string]: orb.y,
            ['--orb-size' as string]: orb.size,
            ['--orb-core' as string]: orb.core,
            ['--orb-edge' as string]: orb.edge,
            ['--orb-blur' as string]: orb.blur,
            ['--orb-dur' as string]: orb.dur,
            ['--orb-delay' as string]: orb.delay,
          }} />
        ))}
      </div>

      <div className="lf-haze lf-haze--1" />
      <div className="lf-fogband lf-fogband--2" />
      <div className="lf-mist lf-mist--1" />

      <div className="lf-layer" id="lf-trunks-mid"><svg /></div>

      <div className="lf-orbs lf-orbs--mid">
        {ORBS_MID.map((orb, i) => (
          <i key={i} className="lf-orb" style={{
            ['--orb-x' as string]: orb.x,
            ['--orb-y' as string]: orb.y,
            ['--orb-size' as string]: orb.size,
            ['--orb-core' as string]: orb.core,
            ['--orb-edge' as string]: orb.edge,
            ['--orb-blur' as string]: orb.blur,
            ['--orb-dur' as string]: orb.dur,
            ['--orb-delay' as string]: orb.delay,
          }} />
        ))}
      </div>

      {/* 章节道具：古树之心 */}
      <div className="lf-prop lf-prop--tree" data-ch="2">
        <svg viewBox="0 0 600 640" fill="none">
          <defs>
            <radialGradient id="lf-g-heart" cx="50%" cy="50%" r="50%">
              <stop offset="0" stopColor="#ffe9b0" stopOpacity=".9" />
              <stop offset=".45" stopColor="#f6d27a" stopOpacity=".35" />
              <stop offset="1" stopColor="#f6d27a" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx="300" cy="300" r="210" fill="url(#lf-g-heart)" />
          <path d="M250 640 C258 500 236 420 262 300 C280 220 300 160 296 60 L340 60 C336 170 352 230 368 310 C392 430 366 520 380 640 Z" fill="#0b2420" />
          <path d="M262 300 C200 250 150 240 96 250 M368 310 C430 260 480 250 530 262 M280 200 C240 150 200 130 150 128 M340 190 C380 140 420 120 470 118" stroke="#0b2420" strokeWidth="22" strokeLinecap="round" />
          <path d="M250 640 C210 600 170 590 120 600 M380 640 C420 600 460 592 510 604" stroke="#0b2420" strokeWidth="26" strokeLinecap="round" />
          <circle cx="300" cy="330" r="64" fill="none" stroke="#f6d27a" strokeOpacity=".75" strokeWidth="2" />
          <circle cx="300" cy="330" r="92" fill="none" stroke="#7ff0c4" strokeOpacity=".35" strokeWidth="1.5" strokeDasharray="3 9" />
          <path d="M300 292 L300 368 M276 318 L324 342 M324 318 L276 342" stroke="#ffe9b0" strokeWidth="3" strokeLinecap="round" />
          <g fill="#0b2420">
            <ellipse cx="110" cy="240" rx="120" ry="62" /><ellipse cx="520" cy="252" rx="120" ry="60" />
            <ellipse cx="160" cy="120" rx="130" ry="66" /><ellipse cx="460" cy="112" rx="130" ry="64" />
            <ellipse cx="300" cy="40" rx="190" ry="70" />
          </g>
        </svg>
      </div>

      <div className="lf-haze lf-haze--2" />

      <div className="lf-layer" id="lf-trunks-near"><svg /></div>
      <div className="lf-fogband lf-fogband--3" />
      <div className="lf-groundglow" />

      {/* 章节道具：发光菌群 */}
      <div className="lf-prop lf-prop--mushrooms" data-ch="1">
        <svg viewBox="0 0 380 300" fill="none">
          <defs>
            <radialGradient id="lf-g-shroom" cx="50%" cy="40%" r="60%">
              <stop offset="0" stopColor="#fff3cf" /><stop offset=".5" stopColor="#f6d27a" stopOpacity=".8" />
              <stop offset="1" stopColor="#f6d27a" stopOpacity="0" />
            </radialGradient>
          </defs>
          <ellipse cx="190" cy="250" rx="180" ry="40" fill="url(#lf-g-shroom)" opacity=".5" />
          <g stroke="#0d2a26" strokeWidth="10" strokeLinecap="round">
            <path d="M70 270 C72 230 66 200 74 170" /><path d="M190 270 C188 220 196 180 186 130" />
            <path d="M300 270 C304 236 298 214 306 190" />
          </g>
          <g>
            <path d="M22 176 C30 130 118 130 126 176 C100 186 48 186 22 176 Z" fill="#f6d27a" />
            <path d="M110 138 C124 78 256 78 270 138 C228 152 152 152 110 138 Z" fill="#ffe9b0" />
            <path d="M258 196 C266 160 346 160 354 196 C330 206 282 206 258 196 Z" fill="#7ff0c4" />
          </g>
          <g fill="#0d2a26" opacity=".45">
            <circle cx="150" cy="112" r="7" /><circle cx="196" cy="100" r="9" /><circle cx="232" cy="120" r="6" />
            <circle cx="58" cy="160" r="5" /><circle cx="92" cy="158" r="4" /><circle cx="300" cy="184" r="5" />
          </g>
        </svg>
      </div>

      <div className="lf-mist lf-mist--2" />

      {/* 章节道具：迷雾湖畔（水面倒影 + 水波扰动，无描边横线） */}
      <div className="lf-prop lf-prop--lake" data-ch="3">
        <div className="lf-lake__water" />
        <svg className="lf-lake__reflection" viewBox="0 0 1440 340" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
          <defs>
            <linearGradient id="lf-lkSky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#3a7d95" stopOpacity=".42" />
              <stop offset="1" stopColor="#071a28" stopOpacity=".18" />
            </linearGradient>
            <radialGradient id="lf-lkMoon">
              <stop offset="0" stopColor="#fff1c6" stopOpacity=".72" />
              <stop offset=".45" stopColor="#cfeef0" stopOpacity=".30" />
              <stop offset="1" stopColor="#bfe8ea" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="lf-lkFade" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#000" />
              <stop offset=".14" stopColor="#e8e8e8" />
              <stop offset=".6" stopColor="#9a9a9a" />
              <stop offset="1" stopColor="#3a3a3a" />
            </linearGradient>
            <mask id="lf-lkMask"><rect width="1440" height="340" fill="url(#lf-lkFade)" /></mask>
            <filter id="lf-lkRipple" x="-8%" y="-8%" width="116%" height="116%">
              <feTurbulence type="fractalNoise" baseFrequency="0.006 0.042" numOctaves="2" seed="11" result="n" />
              <feDisplacementMap in="SourceGraphic" in2="n" scale="13" xChannelSelector="R" yChannelSelector="G" result="d" />
              <feGaussianBlur in="d" stdDeviation="4 1.4" />
            </filter>
          </defs>
          <g mask="url(#lf-lkMask)">
            <g filter="url(#lf-lkRipple)">
              <rect width="1440" height="340" fill="url(#lf-lkSky)" />
              <g fill="#041219">
                <path d="M70 0h96l14 340H56z" opacity=".34" />
                <path d="M248 0h58l8 340h-70z" opacity=".22" />
                <path d="M376 0h112l20 340H360z" opacity=".38" />
                <path d="M584 0h50l6 340h-60z" opacity=".20" />
                <path d="M968 0h56l8 340h-68z" opacity=".21" />
                <path d="M1078 0h120l22 340h-146z" opacity=".36" />
                <path d="M1312 0h88l14 340h-106z" opacity=".32" />
              </g>
              <ellipse cx="720" cy="66" rx="82" ry="54" fill="url(#lf-lkMoon)" />
              <ellipse cx="720" cy="152" rx="112" ry="96" fill="url(#lf-lkMoon)" />
              <ellipse cx="720" cy="256" rx="152" ry="118" fill="url(#lf-lkMoon)" />
              <g fill="#ffe9b0" opacity=".28">
                <circle cx="512" cy="118" r="2" /><circle cx="948" cy="176" r="1.8" />
                <circle cx="404" cy="232" r="1.6" /><circle cx="1088" cy="96" r="1.8" />
              </g>
            </g>
          </g>
        </svg>
        <div className="lf-lake__moon" />
      </div>

      {/* 章节道具：星辉圣坛 */}
      <div className="lf-prop lf-prop--altar" data-ch="4">
        <div className="lf-altar__stars" />
        <div className="lf-altar__beam" />
        <svg viewBox="0 0 1200 340" fill="none">
          <defs>
            <g id="lf-altar-brazier">
              <circle cx="430" cy="208" r="28" fill="#f6d27a" opacity=".16" style={{ filter: 'blur(10px)' }} />
              <path d="M408 242 H452 L446 226 H414 Z" fill="#1c2756" stroke="#f6d27a" strokeOpacity=".4" strokeWidth="1.5" />
              <path d="M414 226 H446" stroke="#ffe9b0" strokeOpacity=".5" strokeWidth="2" />
              <path d="M430 222 C420 210 436 202 430 188 C444 198 448 212 436 222 Z" fill="#f6d27a" />
              <path d="M430 218 C426 210 434 206 430 199 C438 205 439 212 433 218 Z" fill="#fff3cf" />
            </g>
          </defs>
          <path d="M0 340 V300 C150 278 280 290 420 280 C560 270 660 284 800 274 C940 264 1070 282 1200 270 V340 Z" fill="#070b1e" />
          <path d="M0 340 V314 C200 296 360 306 540 298 C720 290 940 304 1200 288 V340 Z" fill="#0a1028" />
          <ellipse cx="600" cy="310" rx="470" ry="42" stroke="#f6d27a" strokeOpacity=".2" strokeWidth="1.5" />
          <ellipse cx="600" cy="310" rx="360" ry="30" stroke="#7ff0c4" strokeOpacity=".2" strokeWidth="1.2" strokeDasharray="5 14" />
          <ellipse cx="600" cy="310" rx="250" ry="20" stroke="#f6d27a" strokeOpacity=".14" />
          <ellipse cx="600" cy="244" rx="230" ry="30" fill="#f6d27a" opacity=".07" style={{ filter: 'blur(12px)' }} />
          <g fill="#0c1230" stroke="#f6d27a" strokeOpacity=".35" strokeWidth="1.5" strokeLinejoin="round">
            <path d="M88 300 L84 238 L104 218 L124 238 L120 300 Z" />
            <path d="M224 296 L220 212 L242 190 L264 212 L260 296 Z" />
            <path d="M382 292 L378 180 L400 158 L422 180 L418 292 Z" />
            <path d="M782 292 L778 180 L800 158 L822 180 L818 292 Z" />
            <path d="M940 296 L936 212 L958 190 L980 212 L976 296 Z" />
            <path d="M1076 300 L1072 238 L1092 218 L1112 238 L1108 300 Z" />
          </g>
          <g stroke="#ffe9b0" strokeOpacity=".4" strokeWidth="2" strokeLinecap="round">
            <path d="M104 252 v14 M97 259 h14" />
            <path d="M242 228 v16 M234 236 h16" />
            <path d="M400 198 v18 M391 207 h18" />
            <path d="M800 198 v18 M791 207 h18" />
            <path d="M958 228 v16 M950 236 h16" />
            <path d="M1092 252 v14 M1085 259 h14" />
          </g>
          <path d="M170 320 H1030 L996 292 H204 Z" fill="#0b1030" />
          <path d="M250 292 H950 L920 266 H280 Z" fill="#111a3d" />
          <path d="M330 266 H870 L846 242 H354 Z" fill="#172252" />
          <g stroke="#f6d27a" strokeOpacity=".28" strokeWidth="2">
            <path d="M170 320 H1030" /><path d="M250 292 H950" /><path d="M330 266 H870" />
          </g>
          <g stroke="#7ff0c4" strokeOpacity=".18" strokeWidth="2">
            <path d="M300 306 v12 M420 306 v12 M600 306 v12 M780 306 v12 M900 306 v12" />
            <path d="M380 279 v11 M500 279 v11 M700 279 v11 M820 279 v11" />
          </g>
          <path d="M516 242 H684 L668 206 H532 Z" fill="#1c2756" stroke="#f6d27a" strokeOpacity=".45" strokeWidth="1.5" />
          <path d="M540 206 H660 L648 192 H552 Z" fill="#25337a" />
          <ellipse cx="600" cy="192" rx="56" ry="11" fill="#080e28" stroke="#f6d27a" strokeOpacity=".55" strokeWidth="1.5" />
          <ellipse cx="600" cy="192" rx="32" ry="6" stroke="#7ff0c4" strokeOpacity=".5" />
          <circle cx="600" cy="150" r="70" fill="#f6d27a" opacity=".12" style={{ filter: 'blur(16px)' }} />
          <path d="M600 104 L624 150 L600 190 L576 150 Z" fill="#ffe9b0" />
          <path d="M600 104 L600 190 L576 150 Z" fill="#f6d27a" opacity=".6" />
          <path d="M600 104 L624 150 L600 190 Z" fill="#fff8e2" opacity=".45" />
          <circle cx="600" cy="150" r="5" fill="#fffdf2" />
          <use href="#lf-altar-brazier" />
          <use href="#lf-altar-brazier" transform="translate(1200,0) scale(-1,1)" />
          <g fill="#ffe9b0" opacity=".75">
            <circle cx="300" cy="180" r="2" /><circle cx="900" cy="168" r="1.6" />
            <circle cx="500" cy="120" r="1.4" /><circle cx="720" cy="106" r="1.8" />
            <circle cx="160" cy="200" r="1.4" /><circle cx="1040" cy="190" r="1.6" />
          </g>
        </svg>
      </div>

      {/* 章节氛围图案：五屏各一套，随章节权重淡入淡出 */}
      <div className="lf-scenes">
        <div className="lf-scene lf-scene--grass" data-ch="0">
          <div className="lf-grass">
            <svg className="lf-grass__layer lf-grass__layer--far" style={{ '--sw': '6.8s' } as React.CSSProperties} />
            <svg className="lf-grass__layer lf-grass__layer--mid" style={{ '--sw': '5.2s' } as React.CSSProperties} />
            <svg className="lf-grass__layer lf-grass__layer--near" style={{ '--sw': '4.3s' } as React.CSSProperties} />
          </div>
        </div>

        <div className="lf-scene" data-ch="1" style={{ '--sc-dur': '34s' } as React.CSSProperties}>
          <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" fill="none">
            <g stroke="rgba(127,240,196,.16)" strokeWidth="1.2" strokeDasharray="3 12">
              <path d="M-60 900 C300 800 560 660 690 470" />
              <path d="M1500 900 C1140 800 880 660 750 470" />
            </g>
            <path d="M700 900 C706 760 714 620 720 470" stroke="rgba(246,210,122,.18)" strokeWidth="1.4" strokeDasharray="2 14" />
            <g fill="rgba(255,233,176,.34)">
              <circle cx="676" cy="856" r="2.4" /><circle cx="770" cy="838" r="1.8" />
              <circle cx="668" cy="762" r="2" /><circle cx="782" cy="746" r="1.6" />
              <circle cx="690" cy="676" r="1.8" /><circle cx="762" cy="662" r="1.4" />
              <circle cx="704" cy="596" r="1.5" /><circle cx="744" cy="580" r="1.2" />
            </g>
            <g fill="rgba(127,240,196,.28)">
              <circle cx="720" cy="806" r="1.6" /><circle cx="716" cy="712" r="1.4" />
              <circle cx="722" cy="630" r="1.2" /><circle cx="720" cy="536" r="1" />
            </g>
            <g stroke="rgba(127,240,196,.13)" strokeWidth="1" strokeLinecap="round">
              <path d="M120 900 C150 780 210 690 300 630" />
              <path d="M160 820 l-46 -22 M186 776 l-48 -28 M216 730 l-48 -32 M250 686 l-46 -34" />
              <path d="M1320 900 C1290 780 1230 690 1140 630" />
              <path d="M1280 820 l46 -22 M1254 776 l48 -28 M1224 730 l48 -32 M1190 686 l46 -34" />
            </g>
          </svg>
        </div>

        <div className="lf-scene" data-ch="2" style={{ '--sc-dur': '46s' } as React.CSSProperties}>
          <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" fill="none">
            <g stroke="rgba(246,210,122,.15)" fill="none">
              <ellipse cx="1080" cy="410" rx="96" ry="118" strokeWidth="1.4" />
              <ellipse cx="1080" cy="410" rx="168" ry="202" strokeWidth="1.2" strokeDasharray="3 10" />
              <ellipse cx="1080" cy="410" rx="248" ry="292" strokeWidth="1.1" />
              <ellipse cx="1080" cy="410" rx="336" ry="390" strokeWidth="1" strokeDasharray="2 14" />
              <ellipse cx="1080" cy="410" rx="430" ry="496" strokeWidth=".9" strokeOpacity=".6" />
            </g>
            <g stroke="rgba(127,240,196,.10)" fill="none">
              <ellipse cx="1080" cy="410" rx="132" ry="160" />
              <ellipse cx="1080" cy="410" rx="292" ry="340" />
              <ellipse cx="1080" cy="410" rx="384" ry="442" />
            </g>
            <g stroke="rgba(246,210,122,.09)" strokeWidth="1" strokeLinecap="round">
              <path d="M1080 500 C1020 640 900 740 760 900" />
              <path d="M1080 500 C1080 660 1060 780 1040 900" />
              <path d="M1080 500 C1160 650 1280 760 1420 860" />
              <path d="M1080 500 C980 620 820 690 640 760" />
              <path d="M1080 500 C1200 610 1360 670 1500 720" />
            </g>
            <g fill="rgba(255,233,176,.26)">
              <circle cx="860" cy="240" r="1.6" /><circle cx="1280" cy="300" r="1.4" />
              <circle cx="960" cy="620" r="1.3" /><circle cx="1240" cy="660" r="1.6" />
              <circle cx="740" cy="420" r="1.2" /><circle cx="1380" cy="480" r="1.2" />
              <circle cx="1080" cy="150" r="1.4" />
            </g>
          </svg>
        </div>

        <div className="lf-scene lf-scene--lake" data-ch="3">
          <div className="lf-lake-glow lf-lake-glow--1" />
          <div className="lf-lake-glow lf-lake-glow--2" />
          <div className="lf-lake-glow lf-lake-glow--3" />
          <div className="lf-lake-fog lf-lake-fog--1" />
          <div className="lf-lake-fog lf-lake-fog--2" />
        </div>

        <div className="lf-scene" data-ch="4" style={{ '--sc-dur': '50s' } as React.CSSProperties}>
          <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" fill="none">
            <g stroke="rgba(190,170,255,.14)" fill="none" strokeDasharray="2 12">
              <path d="M-100 760 C240 300 1180 300 1540 760" />
              <path d="M-100 880 C260 400 1140 400 1540 880" />
              <path d="M60 620 C340 260 1080 260 1380 620" />
            </g>
            <g stroke="rgba(255,233,176,.16)" strokeWidth="1" fill="none">
              <path d="M240 200 L360 148 L468 214 L590 160 L706 236" />
              <path d="M980 190 L1090 140 L1204 206 L1320 156" />
            </g>
            <g fill="rgba(255,243,207,.30)">
              <circle cx="240" cy="200" r="1.7" /><circle cx="360" cy="148" r="2.2" />
              <circle cx="468" cy="214" r="1.5" /><circle cx="590" cy="160" r="2" />
              <circle cx="706" cy="236" r="1.6" /><circle cx="980" cy="190" r="1.5" />
              <circle cx="1090" cy="140" r="2.1" /><circle cx="1204" cy="206" r="1.6" />
              <circle cx="1320" cy="156" r="1.8" />
            </g>
            <g stroke="rgba(255,233,176,.07)" strokeWidth="1">
              <path d="M720 330 L200 20 M720 330 L560 -40 M720 330 L880 -40 M720 330 L1240 20" />
              <path d="M720 330 L-40 420 M720 330 L1480 420 M720 330 L60 760 M720 330 L1380 760" />
            </g>
            <g fill="rgba(234,244,236,.20)">
              <circle cx="160" cy="420" r="1.2" /><circle cx="1280" cy="470" r="1.4" />
              <circle cx="420" cy="520" r="1.1" /><circle cx="1020" cy="560" r="1.3" />
              <circle cx="860" cy="100" r="1.2" /><circle cx="620" cy="80" r="1" />
            </g>
          </svg>
        </div>
      </div>

      <div className="lf-layer" id="lf-trunks-fore"><svg /></div>
      <div className="lf-grain" />
      <div className="lf-vignette" />
    </div>
  );
};

export default ForestStage;
