import React, { useEffect, useRef } from 'react';
import { clamp, smoothstep, mulberry32, chapterFloat, getChapterMetrics, getScroller, getSceneRoot, isCoarsePointer, setSkyVars, clearStageVars, type SkyStops, type HazeStops } from '../stageUtils';
import './SnowStage.css';

interface SnowStageProps {
  /** 仅当整数章节变化时回调，供雪花导航 aria-current 使用 */
  onActiveChapterChange?: (active: number) => void;
  /** 移动端/桌面背景层按档缩减松树生成数量，Web 端保持默认 1 */
  densityScale?: number;
}

interface PineLayerConfig {
  id: string;
  travel: number;
  zoom: number;
  seed: number;
  n: [number, number];
  h: [number, number];
  w: [number, number];
  fill: string;
  fill2: string;
  snow: string;
  snowOp: number;
  op: number;
  avoid: boolean;
  edges: boolean;
}

const LAYERS: PineLayerConfig[] = [
  { id: 'ls-pines-far', travel: 30, zoom: 0.04, seed: 11, n: [11, 14], h: [0.42, 0.62], w: [0.13, 0.19], fill: '#30557a', fill2: '#5680a6', snow: '#cfe4f7', snowOp: 0.46, op: 0.54, avoid: false, edges: false },
  { id: 'ls-pines-mid', travel: 70, zoom: 0.06, seed: 23, n: [8, 11], h: [0.50, 0.72], w: [0.14, 0.20], fill: '#173450', fill2: '#2a5276', snow: '#dfeeff', snowOp: 0.52, op: 0.90, avoid: false, edges: false },
  { id: 'ls-pines-near', travel: 120, zoom: 0.08, seed: 37, n: [5, 7], h: [0.56, 0.82], w: [0.14, 0.21], fill: '#0a1d33', fill2: '#14304c', snow: '#eaf4ff', snowOp: 0.56, op: 1, avoid: true, edges: false },
  { id: 'ls-pines-fore', travel: 190, zoom: 0.10, seed: 51, n: [2, 3], h: [0.62, 0.88], w: [0.15, 0.22], fill: '#030b18', fill2: '#08192c', snow: '#dcebfb', snowOp: 0.40, op: 0.96, avoid: false, edges: true },
];

/* 序章冬日薄暮 → 松林寒蓝 → 冰湖清蓝 → 极光雪原 → 炉火暖暮 */
const SKY: SkyStops = [
  [[14, 26, 52], [38, 64, 98], [96, 126, 158]],
  [[8, 22, 44], [24, 50, 80], [66, 102, 138]],
  [[10, 26, 54], [30, 68, 108], [84, 132, 172]],
  [[18, 16, 56], [46, 54, 112], [96, 128, 168]],
  [[20, 18, 40], [52, 44, 64], [112, 92, 82]],
];

const HAZE: HazeStops = [
  [206, 228, 248],
  [186, 218, 246],
  [196, 232, 252],
  [186, 226, 236],
  [242, 212, 176],
];

const ORBS_FAR = [
  { x: '8%', y: '18%', size: '8rem', core: 'rgba(190,230,255,.26)', edge: 'rgba(140,190,240,.08)', blur: '16px', dur: '22s', delay: '0s' },
  { x: '30%', y: '46%', size: '6rem', core: 'rgba(255,236,200,.22)', edge: 'rgba(230,190,140,.08)', blur: '14px', dur: '17s', delay: '-6s' },
  { x: '62%', y: '16%', size: '10rem', core: 'rgba(170,196,255,.20)', edge: 'rgba(120,150,230,.07)', blur: '18px', dur: '26s', delay: '-3s' },
  { x: '82%', y: '52%', size: '7rem', core: 'rgba(220,242,255,.22)', edge: 'rgba(160,210,250,.07)', blur: '15px', dur: '20s', delay: '-9s' },
  { x: '48%', y: '72%', size: '9rem', core: 'rgba(168,228,255,.18)', edge: 'rgba(120,190,240,.06)', blur: '18px', dur: '24s', delay: '-12s' },
];

const ORBS_MID = [
  { x: '18%', y: '62%', size: '13rem', core: 'rgba(255,224,170,.24)', edge: 'rgba(240,190,110,.08)', blur: '10px', dur: '19s', delay: '0s' },
  { x: '72%', y: '30%', size: '11rem', core: 'rgba(168,228,255,.22)', edge: 'rgba(110,190,240,.07)', blur: '12px', dur: '23s', delay: '-8s' },
  { x: '44%', y: '20%', size: '9rem', core: 'rgba(200,190,255,.18)', edge: 'rgba(150,130,240,.06)', blur: '12px', dur: '27s', delay: '-4s' },
  { x: '88%', y: '76%', size: '12rem', core: 'rgba(230,244,255,.18)', edge: 'rgba(180,210,250,.06)', blur: '14px', dur: '21s', delay: '-11s' },
];

/** 单株覆雪松树：实心塔形枝裙 + 上坡积雪（纯填充，无描边线条） */
function pineTree(x: number, base: number, h: number, w: number, rnd: () => number): { body: string; snow: string } {
  const f = (v: number) => v.toFixed(1);
  const trunkW = Math.max(3, w * 0.085);
  let body = `<path d="M${f(x - trunkW)} ${f(base)} L${f(x - trunkW * 0.7)} ${f(base - h * 0.5)} L${f(x + trunkW * 0.7)} ${f(base - h * 0.5)} L${f(x + trunkW)} ${f(base)} Z"/>`;
  let snow = '';
  const tiers = 7 + Math.floor(rnd() * 3);
  for (let t = 0; t < tiers; t++) {
    const tt = t / tiers;
    const ty = base - h * (0.08 + tt * 0.88);
    const tw = w * (1 - tt * 0.76) * (0.92 + rnd() * 0.16);
    const th = h * (0.18 - tt * 0.05) * (0.92 + rnd() * 0.16);
    const apex = ty - th;
    body += `<path d="M${f(x)} ${f(apex)} L${f(x + tw)} ${f(ty)} Q${f(x + tw * 0.5)} ${f(ty + th * 0.14)}, ${f(x)} ${f(ty + th * 0.05)} Q${f(x - tw * 0.5)} ${f(ty + th * 0.14)}, ${f(x - tw)} ${f(ty)} Z"/>`;
    const sc = 0.56;
    const sy = apex + th * sc;
    const sw = tw * sc;
    snow += `<path d="M${f(x)} ${f(apex)} L${f(x + sw)} ${f(sy)} Q${f(x)} ${f(sy - th * 0.09)}, ${f(x - sw)} ${f(sy)} Z"/>`;
  }
  return { body, snow };
}

function buildLayer(L: PineLayerConfig, densityScale: number): void {
  const svg = document.getElementById(L.id)?.querySelector('svg');
  if (!svg) return;
  const W = window.innerWidth;
  const vh = window.innerHeight;
  const H = Math.round(vh * (1 + L.travel / 100) + 200);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.style.height = `${H}px`;
  svg.setAttribute('preserveAspectRatio', 'xMinYMin slice');

  const rnd = mulberry32(L.seed + Math.round(W / 40));
  let n = L.n[0] + Math.round(rnd() * (L.n[1] - L.n[0]));
  if (W < 700) n = Math.max(2, Math.round(n * 0.7));
  if (L.id === 'ls-pines-fore' && W < 700) n = 1;
  /* 按档缩减松树数量：保持随机种子与层分布，星点 boxShadow 数量不变 */
  if (densityScale < 1) n = Math.max(1, Math.round(n * clamp(densityScale, 0.4, 1)));

  const base = H + 120;
  let body = '';
  let snow = '';
  for (let i = 0; i < n; i++) {
    let x = ((i + 0.5) + (rnd() - 0.5) * 0.7) / n * W;
    if (L.edges) {
      x = i % 2 === 0 ? W * (0.02 + rnd() * 0.06) : W * (0.92 + rnd() * 0.06);
    } else if (L.avoid) {
      const a = 0.34 * W;
      const b = 0.66 * W;
      if (x > a && x < b) x = (x - a) / (b - a) < 0.5 ? a - rnd() * 0.05 * W : b + rnd() * 0.05 * W;
    }
    const h = H * (L.h[0] + rnd() * (L.h[1] - L.h[0]));
    const w = h * (L.w[0] + rnd() * (L.w[1] - L.w[0]));
    const tree = pineTree(x, base, h, w, rnd);
    body += tree.body;
    snow += tree.snow;
  }

  svg.innerHTML =
    `<defs><linearGradient id="grad-${L.id}" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="${L.fill}"/><stop offset="1" stop-color="${L.fill2}"/>` +
    `</linearGradient></defs>` +
    `<g fill="url(#grad-${L.id})" opacity="${L.op}">${body}</g>` +
    `<g fill="${L.snow}" opacity="${L.snowOp}">${snow}</g>`;
}

function buildStars(stage: HTMLElement): void {
  const rnd = mulberry32(7);
  const W = window.innerWidth;
  const H = window.innerHeight;
  stage.querySelectorAll<HTMLElement>('.ls-stars i').forEach((el) => {
    const shadows: string[] = [];
    for (let i = 0; i < 42; i++) {
      const s = (rnd() * 1.1 + 0.2).toFixed(1);
      const a = (0.18 + rnd() * 0.7).toFixed(2);
      const tint = rnd() < 0.24 ? '255,244,220' : rnd() < 0.4 ? '205,232,255' : '255,255,255';
      shadows.push(`${(rnd() * W).toFixed(0)}px ${(rnd() * H * 0.8).toFixed(0)}px 0 ${s}px rgba(${tint},${a})`);
    }
    el.style.boxShadow = shadows.join(',');
    el.style.width = '1px';
    el.style.height = '1px';
  });
}

/* 独立木屋两侧的覆雪松林：复用 pineTree 生成纯面状枝裙与上坡积雪 */
const CABIN_PINES = (() => {
  const rnd = mulberry32(83);
  const specs = [
    { x: 92, base: 548, h: 252, w: 88 },
    { x: 214, base: 560, h: 326, w: 114 },
    { x: 338, base: 552, h: 206, w: 76 },
    { x: 1262, base: 552, h: 212, w: 78 },
    { x: 1386, base: 560, h: 332, w: 116 },
    { x: 1508, base: 548, h: 248, w: 88 },
  ];
  return specs.map((s) => ({ ...s, ...pineTree(s.x, s.base, s.h, s.w, rnd) }));
})();

/* 终章外围雪景由底部上升的视差系数：远山升起慢、前景积雪快且随滚动继续错位 */
const CABIN_SCENE_RISE: Record<string, { rise: number; drift: number; zoom: number }> = {
  ridge: { rise: 32, drift: -1.8, zoom: 0.02 },
  trees: { rise: 44, drift: -0.8, zoom: 0.03 },
  ground: { rise: 56, drift: 1.2, zoom: 0.04 },
  fore: { rise: 70, drift: 2.8, zoom: 0.06 },
};

const SnowStage: React.FC<SnowStageProps> = ({ onActiveChapterChange, densityScale = 1 }) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const callbackRef = useRef(onActiveChapterChange);
  callbackRef.current = onActiveChapterChange;

  useEffect(() => {
    const stage = stageRef.current;
    const root = getSceneRoot(stage);
    if (!stage || !root) return;

    const reducedMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reduced = reducedMQ.matches;
    let resizeTimer = 0;
    let rafId = 0;
    let initRafId = 0;
    let ticking = false;
    let lastSky = '';
    let lastActive = -1;

    const scroller = getScroller(stage);
    const layerEls = LAYERS.map((L) => ({ el: document.getElementById(L.id), L }));
    /* data-ch 与视差配置一次性解析为数值缓存，消除每帧 DOM 属性读取 */
    const props = Array.from(stage.querySelectorAll<HTMLElement>('.ls-prop')).map((el) => ({ el, ch: Number(el.getAttribute('data-ch')) }));
    const cabin = stage.querySelector<HTMLElement>('.ls-prop--cabin');
    const cabinScene = stage.querySelector<HTMLElement>('.ls-cabin-scene');
    const cabinLayers = Array.from(stage.querySelectorAll<HTMLElement>('.ls-cabin-scene .ls-cabin-layer')).map((el) => ({
      el,
      cfg: CABIN_SCENE_RISE[el.dataset.par ?? ''] ?? null,
    }));
    const scenes = Array.from(stage.querySelectorAll<HTMLElement>('.ls-scene')).map((el) => ({
      el,
      ch: Number(el.getAttribute('data-ch')),
      visible: false,
    }));
    const snowground = stage.querySelector<HTMLElement>('.ls-snowground');

    const scrollTop = () => (scroller ? scroller.scrollTop : window.scrollY);
    const viewHeight = () => (scroller ? scroller.clientHeight : window.innerHeight);
    const scrollTotal = () => (scroller ? scroller.scrollHeight : document.documentElement.scrollHeight);

    const update = () => {
      /* 集中读：章节几何来自 getChapterMetrics 缓存 tops/heights，无逐帧 offsetTop/offsetHeight */
      const metrics = getChapterMetrics(root);
      const y = scrollTop();
      const vh = viewHeight();
      const p = clamp(y / Math.max(1, scrollTotal() - vh), 0, 1);
      const c = chapterFloat(metrics, y, vh);
      const active = clamp(Math.round(c), 0, Math.max(0, metrics.sections.length - 1));

      /* 集中计算：先得出全部写入值，避免样式写入与布局读取交错 */
      const propValues = props.map((item) => {
        /* 木屋贯穿全程：由序章右侧远处渐进放大移至终章底部居中 */
        if (item.el === cabin) return null;
        const d = c - item.ch;
        const w = clamp(1 - Math.abs(d) / 0.75, 0, 1);
        return {
          opacity: smoothstep(w).toFixed(3),
          transform: reduced ? null : `translate3d(0,${(d * 16).toFixed(2)}vh,0) scale(${(1 + d * 0.05).toFixed(4)})`,
        };
      });

      let cabinOpacity = '';
      let cabinTransform: string | null = null;
      if (cabin) {
        if (reduced) {
          const cw = clamp(1 - Math.abs(c - 4) / 0.75, 0, 1);
          cabinOpacity = smoothstep(cw).toFixed(3);
        } else {
          /* 仅独立木屋应用：贯穿序章右上方远处 → 终章底部居中的渐进放大 */
          const t = clamp(c / 4, 0, 1);
          const ap = smoothstep(t);
          const sc = 0.085 + 0.915 * ap;
          const tx = 27 * (1 - ap);
          const ty = -16 * (1 - ap);
          cabinOpacity = (0.45 + 0.55 * Math.pow(ap, 0.7)).toFixed(3);
          cabinTransform = `translate3d(${tx.toFixed(2)}vw,${ty.toFixed(2)}vh,0) scale(${sc.toFixed(4)})`;
        }
      }

      let cabinSceneOpacity = '';
      const cabinLayerTransforms: string[] = [];
      if (cabinScene) {
        /* 外围雪景独立：终章屏由底部分层升起，并随滚动继续产生视差 */
        const enter = clamp((c - 3.0) / 0.9, 0, 1);
        const rise = smoothstep(enter);
        cabinSceneOpacity = rise.toFixed(3);
        if (!reduced) {
          const finaleScroll = clamp((p - 0.72) / 0.28, 0, 1);
          cabinLayers.forEach((layer) => {
            if (!layer.cfg) return;
            const dy = (1 - rise) * layer.cfg.rise + finaleScroll * layer.cfg.drift;
            const sc = 1 + rise * layer.cfg.zoom + finaleScroll * layer.cfg.zoom * 0.5;
            cabinLayerTransforms.push(`translate3d(0,${dy.toFixed(2)}vh,0) scale(${sc.toFixed(4)})`);
          });
        }
      }

      const sceneValues = scenes.map((item) => {
        const sd = c - item.ch;
        const sw = clamp(1 - Math.abs(sd) / 0.85, 0, 1);
        return { opacity: smoothstep(sw).toFixed(3), visible: sw > 0.002 };
      });

      /* 集中写：全部样式更新在此完成，之后不再读取布局 */
      if (!reduced) {
        for (let i = 0; i < layerEls.length; i++) {
          const o = layerEls[i];
          if (!o.el) continue;
          const L = o.L;
          o.el.style.transform = `translate3d(0,${(-p * L.travel).toFixed(2)}vh,0) scale(${(1 + p * L.zoom).toFixed(4)})`;
        }
        if (snowground) snowground.style.transform = `translate3d(0,${(-p * 18).toFixed(2)}vh,0)`;
        /* --lf-moon-* 仅 Web 导航月亮按钮使用，触屏端跳过逐帧宿主写入 */
        if (!isCoarsePointer()) {
          root.style.setProperty('--lf-moon-x', `${(-p * 2.5).toFixed(2)}vw`);
          root.style.setProperty('--lf-moon-y', `${(-p * 3).toFixed(2)}vh`);
        }
      }

      lastSky = setSkyVars(root, c, SKY, HAZE, 0.42, lastSky);

      for (let j = 0; j < props.length; j++) {
        const val = propValues[j];
        if (!val) continue;
        const item = props[j];
        item.el.style.opacity = val.opacity;
        if (val.transform !== null) item.el.style.transform = val.transform;
      }

      if (cabin) {
        cabin.style.opacity = cabinOpacity;
        if (cabinTransform !== null) cabin.style.transform = cabinTransform;
      }

      if (cabinScene) {
        cabinScene.style.opacity = cabinSceneOpacity;
        if (reduced) {
          cabinLayers.forEach((layer) => { layer.el.style.transform = ''; });
        } else {
          let k = 0;
          cabinLayers.forEach((layer) => {
            if (!layer.cfg) return;
            layer.el.style.transform = cabinLayerTransforms[k++];
          });
        }
      }

      for (let s = 0; s < scenes.length; s++) {
        const item = scenes[s];
        const val = sceneValues[s];
        /* 仅淡入淡出可见时按需提升合成层，避免常驻 will-change 与边界闪断 */
        if (val.visible !== item.visible) {
          item.visible = val.visible;
          item.el.classList.toggle('is-visible', val.visible);
        }
        item.el.style.opacity = val.opacity;
      }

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
      LAYERS.forEach((L) => buildLayer(L, densityScale));
      buildStars(stage);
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
        if (snowground) snowground.style.transform = '';
        root.style.setProperty('--lf-moon-x', '0px');
        root.style.setProperty('--lf-moon-y', '0px');
        update();
      } else {
        update();
      }
    };

    /* 首帧立即完成章节与天幕初始化（纯 CSS 天幕先出），松树/星点重建延后 1 帧 */
    update();
    initRafId = window.requestAnimationFrame(() => {
      initRafId = 0;
      rebuildAll();
    });

    (scroller ?? window).addEventListener('scroll', request, { passive: true });
    window.addEventListener('resize', onResize);
    reducedMQ.addEventListener?.('change', onMotionChange);

    return () => {
      window.clearTimeout(resizeTimer);
      if (rafId) window.cancelAnimationFrame(rafId);
      if (initRafId) window.cancelAnimationFrame(initRafId);
      (scroller ?? window).removeEventListener('scroll', request);
      window.removeEventListener('resize', onResize);
      reducedMQ.removeEventListener?.('change', onMotionChange);
      clearStageVars(root);
    };
  }, [densityScale]);

  const orbStyle = (orb: typeof ORBS_FAR[number]) => ({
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
    <div className="ls-stage" ref={stageRef} aria-hidden="true">
      <div className="ls-sky" />
      <div className="ls-aurora" />
      <div className="ls-stars"><i /><i /><i /></div>
      <div className="ls-moon-glow" />
      <div className="ls-rays" />
      <div className="ls-fogband ls-fogband--1" />

      <div className="ls-layer" id="ls-pines-far"><svg /></div>

      <div className="ls-orbs ls-orbs--far">
        {ORBS_FAR.map((orb, i) => <i key={i} className="ls-orb" style={orbStyle(orb)} />)}
      </div>

      <div className="ls-haze ls-haze--1" />
      <div className="ls-fogband ls-fogband--2" />
      <div className="ls-mist ls-mist--1" />

      <div className="ls-layer" id="ls-pines-mid"><svg /></div>

      <div className="ls-orbs ls-orbs--mid">
        {ORBS_MID.map((orb, i) => <i key={i} className="ls-orb" style={orbStyle(orb)} />)}
      </div>

      <div className="ls-haze ls-haze--2" />

      <div className="ls-layer" id="ls-pines-near"><svg /></div>
      <div className="ls-fogband ls-fogband--3" />
      <div className="ls-groundglow" />

      {/* 三层积雪坡：始终铺在道具之下 */}
      <div className="ls-snowground">
        <svg viewBox="0 0 1440 320" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
          <defs>
            <linearGradient id="ls-sg1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#b8d6f2" stopOpacity=".45" /><stop offset="1" stopColor="#6c94bf" stopOpacity=".20" /></linearGradient>
            <linearGradient id="ls-sg2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#d7e9fb" stopOpacity=".72" /><stop offset="1" stopColor="#8cb2d6" stopOpacity=".34" /></linearGradient>
            <linearGradient id="ls-sg3" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#eef7ff" stopOpacity=".92" /><stop offset="1" stopColor="#a9c9e8" stopOpacity=".56" /></linearGradient>
          </defs>
          <path d="M0 320 V190 C180 150 320 176 500 158 C700 138 860 172 1040 152 C1210 132 1330 158 1440 146 V320 Z" fill="url(#ls-sg1)" />
          <path d="M0 320 V226 C210 194 380 218 580 202 C800 184 980 214 1180 196 C1300 186 1380 202 1440 194 V320 Z" fill="url(#ls-sg2)" />
          <path d="M0 320 V264 C220 244 420 262 640 250 C880 236 1080 258 1260 244 C1350 238 1400 246 1440 242 V320 Z" fill="url(#ls-sg3)" />
        </svg>
      </div>

      {/* 章节道具：松林雪径的暖灯 */}
      <div className="ls-prop ls-prop--lantern" data-ch="1">
        <svg viewBox="0 0 380 320" fill="none">
          <defs>
            <radialGradient id="ls-g-lantern" cx="50%" cy="50%" r="50%">
              <stop offset="0" stopColor="#fff0d4" stopOpacity=".85" />
              <stop offset=".45" stopColor="#ffd08a" stopOpacity=".34" />
              <stop offset="1" stopColor="#ffd08a" stopOpacity="0" />
            </radialGradient>
          </defs>
          <ellipse cx="236" cy="176" rx="118" ry="118" fill="url(#ls-g-lantern)" />
          <path d="M96 296 V220 H106 V296 Z" fill="#0d2138" />
          <path d="M100 152 C128 186 148 214 160 234 Q136 242 118 232 Q100 244 82 232 Q64 242 40 234 C52 214 72 186 100 152 Z" fill="#122b47" />
          <path d="M100 152 C128 186 148 214 160 234 Q134 226 114 196 Q100 178 100 170 Q100 178 86 196 Q66 226 40 234 C52 214 72 186 100 152 Z" fill="#dceeff" opacity=".72" />
          <path d="M100 108 C124 140 140 166 150 186 Q128 194 114 184 Q100 196 86 184 Q72 194 50 186 C60 166 76 140 100 108 Z" fill="#122b47" />
          <path d="M100 108 C124 140 140 166 150 186 Q126 178 110 148 Q100 130 100 124 Q100 130 90 148 Q74 178 50 186 C60 166 76 140 100 108 Z" fill="#e6f3ff" opacity=".78" />
          <path d="M100 72 C118 100 130 122 138 140 Q118 148 108 138 Q100 148 92 138 Q82 148 62 140 C70 122 82 100 100 72 Z" fill="#122b47" />
          <path d="M100 72 C118 100 130 122 138 140 Q116 132 104 108 Q100 96 100 90 Q100 96 96 108 Q84 132 62 140 C70 122 82 100 100 72 Z" fill="#eef7ff" opacity=".82" />
          <path d="M236 276 V172 C236 152 246 140 262 140 H268" stroke="#0b1b30" strokeWidth="5" strokeLinecap="round" />
          <path d="M262 136 H276" stroke="#0b1b30" strokeWidth="3" strokeLinecap="round" />
          <path d="M264 140 V152" stroke="#0b1b30" strokeWidth="2" />
          <path d="M252 152 H276 L272 158 H256 Z" fill="#0b1b30" />
          <path d="M256 158 H272 L278 200 H250 Z" fill="#ffd08a" opacity=".92" />
          <path d="M250 200 H278" stroke="#0b1b30" strokeWidth="4" strokeLinecap="round" />
          <ellipse cx="264" cy="178" rx="9" ry="15" fill="#fff7e6" opacity=".92" />
          <path d="M252 152 C258 146 270 146 276 152" fill="#eaf5ff" />
          <path d="M0 320 V300 C60 288 130 296 190 288 C250 280 320 294 380 284 V320 Z" fill="#cfe5fa" opacity=".62" />
          <path d="M168 320 C184 298 224 290 268 296 C296 300 320 308 340 320 Z" fill="#eaf5ff" opacity=".5" />
        </svg>
      </div>

      <div className="ls-mist ls-mist--2" />

      {/* 章节道具：冰湖之镜 */}
      <div className="ls-prop ls-prop--lake" data-ch="2">
        <div className="ls-lake__ice" />
        <svg className="ls-lake__reflection" viewBox="0 0 1440 340" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
          <defs>
            <linearGradient id="ls-lkSky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#6ea6d0" stopOpacity=".42" />
              <stop offset="1" stopColor="#0c223a" stopOpacity=".18" />
            </linearGradient>
            <radialGradient id="ls-lkMoon">
              <stop offset="0" stopColor="#f2f8ff" stopOpacity=".72" />
              <stop offset=".45" stopColor="#c8e4f8" stopOpacity=".30" />
              <stop offset="1" stopColor="#b8dcf6" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="ls-lkFade" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#000" />
              <stop offset=".14" stopColor="#e8e8e8" />
              <stop offset=".6" stopColor="#9a9a9a" />
              <stop offset="1" stopColor="#3a3a3a" />
            </linearGradient>
            <mask id="ls-lkMask"><rect width="1440" height="340" fill="url(#ls-lkFade)" /></mask>
            <filter id="ls-lkRipple" x="-8%" y="-8%" width="116%" height="116%">
              <feTurbulence type="fractalNoise" baseFrequency="0.006 0.042" numOctaves="2" seed="17" result="n" />
              <feDisplacementMap in="SourceGraphic" in2="n" scale="12" xChannelSelector="R" yChannelSelector="G" result="d" />
              <feGaussianBlur in="d" stdDeviation="4 1.4" />
            </filter>
          </defs>
          <g mask="url(#ls-lkMask)">
            <g filter="url(#ls-lkRipple)">
              <rect width="1440" height="340" fill="url(#ls-lkSky)" />
              <g fill="#0a1c30">
                <path d="M70 0h96l14 340H56z" opacity=".30" />
                <path d="M248 0h58l8 340h-70z" opacity=".20" />
                <path d="M376 0h112l20 340H360z" opacity=".34" />
                <path d="M584 0h50l6 340h-60z" opacity=".18" />
                <path d="M968 0h56l8 340h-68z" opacity=".19" />
                <path d="M1078 0h120l22 340h-146z" opacity=".32" />
                <path d="M1312 0h88l14 340h-106z" opacity=".28" />
              </g>
              <ellipse cx="720" cy="66" rx="82" ry="54" fill="url(#ls-lkMoon)" />
              <ellipse cx="720" cy="152" rx="112" ry="96" fill="url(#ls-lkMoon)" />
              <ellipse cx="720" cy="256" rx="152" ry="118" fill="url(#ls-lkMoon)" />
              <g fill="#fff0d4" opacity=".24">
                <circle cx="512" cy="118" r="2" /><circle cx="948" cy="176" r="1.8" />
                <circle cx="404" cy="232" r="1.6" /><circle cx="1088" cy="96" r="1.8" />
              </g>
            </g>
          </g>
        </svg>
        <div className="ls-lake__moon" />
      </div>

      {/* 章节道具：极光雪原的远山与雪脊 */}
      <div className="ls-prop ls-prop--ridge" data-ch="3">
        <svg viewBox="0 0 1440 420" preserveAspectRatio="xMidYMax slice" fill="none" aria-hidden="true">
          <defs>
            <linearGradient id="ls-rg1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#3d608d" /><stop offset="1" stopColor="#162b48" /></linearGradient>
            <linearGradient id="ls-rg2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#6b92be" /><stop offset="1" stopColor="#1d3858" /></linearGradient>
            <linearGradient id="ls-rg3" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#d9ecfe" /><stop offset="1" stopColor="#8cb4dc" stopOpacity=".35" /></linearGradient>
          </defs>
          <path d="M0 420 V262 L130 186 L248 244 L408 128 L568 246 L720 152 L878 236 L1048 118 L1222 232 L1340 180 L1440 236 V420 Z" fill="url(#ls-rg1)" />
          <path d="M408 128 L462 168 L432 162 L408 182 L382 160 L354 170 Z M720 152 L768 190 L740 182 L720 200 L692 180 L668 192 Z M1048 118 L1104 162 L1072 154 L1048 176 L1018 152 L990 164 Z" fill="url(#ls-rg3)" opacity=".75" />
          <path d="M0 420 V320 C180 288 340 314 520 296 C720 276 900 308 1100 288 C1250 274 1360 294 1440 284 V420 Z" fill="url(#ls-rg2)" />
          <path d="M0 420 V356 C220 336 420 352 640 340 C860 328 1060 348 1260 336 C1350 330 1400 338 1440 334 V420 Z" fill="#cfe6fc" opacity=".48" />
        </svg>
      </div>

      {/* 终章外围雪景：与独立木屋分离，由底部上升并带滚动视差 */}
      <div className="ls-cabin-scene" aria-hidden="true">
        <div className="ls-cabin-layer ls-cabin-layer--ridge" data-par="ridge">
          <svg viewBox="0 0 1600 620" preserveAspectRatio="xMidYMax slice" fill="none">
            <defs>
              <linearGradient id="ls-cbRidge1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#5d83ad" /><stop offset="1" stopColor="#1b3555" /></linearGradient>
              <linearGradient id="ls-cbRidge2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#3b6089" /><stop offset="1" stopColor="#102742" /></linearGradient>
              <linearGradient id="ls-cbRidgeSnow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#dcecff" /><stop offset="1" stopColor="#8fb4d8" stopOpacity=".25" /></linearGradient>
              <radialGradient id="ls-cbHaze"><stop offset="0" stopColor="#cfe6ff" stopOpacity=".26" /><stop offset="1" stopColor="#cfe6ff" stopOpacity="0" /></radialGradient>
            </defs>
            <ellipse cx="800" cy="310" rx="620" ry="240" fill="url(#ls-cbHaze)" />
            <path d="M0 620 V332 L112 260 L214 302 L362 196 L502 306 L648 224 L800 292 L982 184 L1140 296 L1300 214 L1442 286 L1600 238 V620 Z" fill="url(#ls-cbRidge1)" opacity=".68" />
            <path d="M362 196 L416 232 L386 226 L362 246 L336 224 L306 232 Z M982 184 L1038 224 L1006 216 L982 238 L952 214 L924 222 Z M1300 214 L1348 246 L1322 240 L1300 258 L1274 238 L1252 244 Z" fill="url(#ls-cbRidgeSnow)" opacity=".68" />
            <path d="M0 620 V386 C140 358 260 378 400 348 C560 314 702 362 860 338 C1020 314 1180 358 1340 332 C1460 314 1540 332 1600 324 V620 Z" fill="url(#ls-cbRidge2)" opacity=".86" />
            <path d="M0 386 C140 358 260 378 400 348 C560 314 702 362 860 338 C1020 314 1180 358 1340 332 C1460 314 1540 332 1600 324 V340 C1540 348 1460 330 1340 348 C1180 374 1020 330 860 354 C702 378 560 330 400 364 C260 394 140 374 0 402 Z" fill="url(#ls-cbRidgeSnow)" opacity=".32" />
          </svg>
        </div>

        <div className="ls-cabin-layer ls-cabin-layer--trees" data-par="trees">
          <svg viewBox="0 0 1600 620" preserveAspectRatio="xMidYMax slice" fill="none">
            <defs>
              <linearGradient id="ls-cbPine" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1c3c5c" /><stop offset="1" stopColor="#07182c" /></linearGradient>
            </defs>
            <g fill="url(#ls-cbPine)" opacity=".92">
              {CABIN_PINES.map((p, i) => <path key={i} d={p.body} />)}
            </g>
            <g fill="#e6f2ff" opacity=".66">
              {CABIN_PINES.map((p, i) => <path key={i} d={p.snow} />)}
            </g>
          </svg>
        </div>

        <div className="ls-cabin-layer ls-cabin-layer--ground" data-par="ground">
          <svg viewBox="0 0 1600 620" preserveAspectRatio="xMidYMax slice" fill="none">
            <defs>
              <linearGradient id="ls-cbG1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#c3ddf6" /><stop offset="1" stopColor="#7398c0" /></linearGradient>
              <linearGradient id="ls-cbG2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#e6f3ff" /><stop offset="1" stopColor="#9fc2e2" /></linearGradient>
            </defs>
            <path d="M0 620 V486 C200 456 380 482 560 468 C740 452 900 480 1080 464 C1280 446 1460 476 1600 456 V620 Z" fill="url(#ls-cbG1)" opacity=".82" />
            <path d="M0 486 C200 456 380 482 560 468 C740 452 900 480 1080 464 C1280 446 1460 476 1600 456 V472 C1460 492 1280 462 1080 480 C900 496 740 468 560 484 C380 498 200 472 0 502 Z" fill="#7fa6cc" opacity=".22" />
            <path d="M0 620 V522 C220 494 420 518 640 504 C860 490 1060 518 1280 500 C1440 488 1520 506 1600 498 V620 Z" fill="url(#ls-cbG2)" />
            <g fill="#3c5876" opacity=".8">
              <path d="M392 526 V486 H400 V526 Z M442 522 V482 H450 V522 Z M492 520 V480 H500 V520 Z M542 518 V478 H550 V518 Z M392 496 H550 V502 H392 Z M392 512 H550 V518 H392 Z" />
              <path d="M1050 518 V478 H1058 V518 Z M1100 520 V480 H1108 V520 Z M1150 522 V482 H1158 V522 Z M1200 526 V486 H1208 V526 Z M1050 488 H1208 V494 H1050 Z M1050 504 H1208 V510 H1050 Z" />
            </g>
            <g fill="#eef7ff" opacity=".85">
              <path d="M388 486 H554 C544 480 528 480 518 484 H424 C414 480 398 480 388 486 Z M1046 478 H1212 C1202 472 1186 472 1176 476 H1082 C1072 472 1056 472 1046 478 Z" />
            </g>
            <g fill="#ffffff" opacity=".65">
              <circle cx="312" cy="528" r="1.8" /><circle cx="468" cy="548" r="1.4" /><circle cx="688" cy="534" r="1.7" />
              <circle cx="928" cy="542" r="1.5" /><circle cx="1142" cy="530" r="1.9" /><circle cx="1368" cy="520" r="1.5" />
            </g>
          </svg>
        </div>

        <div className="ls-cabin-layer ls-cabin-layer--fore" data-par="fore">
          <svg viewBox="0 0 1600 620" preserveAspectRatio="xMidYMax slice" fill="none">
            <defs>
              <linearGradient id="ls-cbFore" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f2f9ff" /><stop offset="1" stopColor="#a8c8e6" /></linearGradient>
            </defs>
            <path d="M0 620 V568 C180 540 360 568 560 554 C760 540 940 572 1140 552 C1340 532 1480 558 1600 544 V620 Z" fill="url(#ls-cbFore)" opacity=".92" />
            <path d="M0 568 C180 540 360 568 560 554 C760 540 940 572 1140 552 C1340 532 1480 558 1600 544 V554 C1480 568 1340 542 1140 562 C940 582 760 550 560 564 C360 578 180 550 0 578 Z" fill="#ffffff" opacity=".46" />
            <path d="M0 620 V598 C220 580 440 604 660 590 C880 576 1100 602 1320 588 C1460 580 1540 592 1600 586 V620 Z" fill="#d8eafb" opacity=".55" />
            <g fill="#92b7da" opacity=".36">
              <ellipse cx="260" cy="586" rx="74" ry="8" /><ellipse cx="720" cy="598" rx="96" ry="9" /><ellipse cx="1260" cy="582" rx="82" ry="8" />
            </g>
            <g fill="#ffffff" opacity=".7">
              <circle cx="180" cy="562" r="1.6" /><circle cx="480" cy="574" r="1.3" /><circle cx="860" cy="566" r="1.8" />
              <circle cx="1200" cy="558" r="1.4" /><circle cx="1460" cy="552" r="1.6" />
            </g>
          </svg>
        </div>
      </div>

      {/* 章节道具：独立的终章炉火木屋，贯穿序章右上方远处 → 终章底部居中渐进放大 */}
      <div className="ls-prop ls-prop--cabin" data-ch="4">
        <div className="ls-cabin__glow" />
        <div className="ls-cabin__smoke" />
        <svg viewBox="0 0 1600 620" preserveAspectRatio="xMidYMax slice" fill="none">
          <defs>
            <linearGradient id="ls-cbWall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#4a332d" /><stop offset="1" stopColor="#2a1c1b" /></linearGradient>
            <linearGradient id="ls-cbGable" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#3a2726" /><stop offset="1" stopColor="#241817" /></linearGradient>
            <linearGradient id="ls-cbRoof" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f4faff" /><stop offset=".62" stopColor="#d6e9fb" /><stop offset="1" stopColor="#a9cbe8" /></linearGradient>
            <radialGradient id="ls-cbWin" cx="50%" cy="45%" r="62%"><stop offset="0" stopColor="#fff8e4" /><stop offset=".52" stopColor="#ffd28c" /><stop offset="1" stopColor="#e69c4e" /></radialGradient>
            <linearGradient id="ls-cbStone" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#4c6480" /><stop offset="1" stopColor="#233a54" /></linearGradient>
            <radialGradient id="ls-cbSpill" cx="50%" cy="50%" r="50%"><stop offset="0" stopColor="#ffd08a" stopOpacity=".45" /><stop offset=".55" stopColor="#ffb96e" stopOpacity=".14" /><stop offset="1" stopColor="#ffb96e" stopOpacity="0" /></radialGradient>
          </defs>
          <ellipse cx="800" cy="516" rx="246" ry="38" fill="url(#ls-cbSpill)" />
          <path d="M772 620 C782 574 792 538 796 502 H824 C828 538 840 574 854 620 Z" fill="url(#ls-cbSpill)" opacity=".55" />
          <path d="M622 486 H978 V512 H622 Z" fill="url(#ls-cbStone)" />
          <path d="M632 326 H968 V488 H632 Z" fill="url(#ls-cbWall)" />
          <path d="M648 326 L800 212 L952 326 Z" fill="url(#ls-cbGable)" />
          <g fill="#1a1212" opacity=".22">
            <path d="M656 326 H662 V488 H656 Z M700 326 H705 V488 H700 Z M744 326 H749 V488 H744 Z M788 326 H793 V488 H788 Z M832 326 H837 V488 H832 Z M876 326 H881 V488 H876 Z M920 326 H925 V488 H920 Z" />
          </g>
          <path d="M632 326 H968 V340 H632 Z" fill="#120c0d" opacity=".42" />
          <path d="M884 222 H924 V302 H884 Z" fill="#4d3b3a" />
          <path d="M884 244 H924 V249 H884 Z M884 266 H924 V271 H884 Z" fill="#2d2222" opacity=".55" />
          <path d="M878 220 C888 212 918 212 930 220 C924 226 884 226 878 220 Z" fill="url(#ls-cbRoof)" />
          <path d="M574 336 L800 186 L1026 336 C1014 348 998 346 986 336 C902 272 848 232 800 208 C752 232 698 272 614 336 C602 346 586 348 574 336 Z" fill="url(#ls-cbRoof)" />
          <path d="M596 332 C664 278 734 228 800 198 C866 228 936 278 1004 332 C998 340 988 340 980 334 C916 282 852 240 800 216 C748 240 684 282 620 334 C612 340 602 340 596 332 Z" fill="#ffffff" opacity=".38" />
          <g fill="#d5e9fb" opacity=".72">
            <path d="M610 340 L616 358 L622 340 Z M638 340 L643 354 L648 340 Z M668 340 L673 360 L678 340 Z M950 340 L955 356 L960 340 Z M978 340 L984 360 L990 340 Z M1002 340 L1008 354 L1014 340 Z" />
          </g>
          <circle cx="800" cy="282" r="20" fill="url(#ls-cbWin)" />
          <path d="M800 262 V302 M780 282 H820" stroke="#3a2626" strokeWidth="3" />
          <circle cx="800" cy="282" r="24" fill="none" stroke="#e8f3ff" strokeWidth="3" opacity=".55" />
          <path d="M662 444 V388 C662 368 678 356 698 356 H740 C760 356 776 368 776 388 V444 Z" fill="url(#ls-cbWin)" />
          <path d="M698 356 V444 M740 356 V444 M662 400 H776" stroke="#4b3230" strokeWidth="4" />
          <path d="M654 444 H784 V452 H654 Z" fill="#d8e9fb" />
          <path d="M654 444 C690 438 748 438 784 444" fill="#f3f9ff" />
          <path d="M822 370 L884 340 L946 370 Z" fill="#4a3230" />
          <path d="M816 370 L884 334 L952 370 C944 376 936 374 928 368 L884 346 L840 368 C832 374 824 376 816 370 Z" fill="url(#ls-cbRoof)" />
          <path d="M850 488 V402 C850 382 864 370 884 370 C904 370 918 382 918 402 V488 Z" fill="#251817" />
          <path d="M860 488 V404 C860 390 870 380 884 380 C898 380 908 390 908 404 V488 Z" fill="#3a2521" />
          <path d="M872 414 H896 V444 H872 Z" fill="url(#ls-cbWin)" opacity=".85" />
          <path d="M884 414 V444 M872 429 H896" stroke="#3a2521" strokeWidth="2" />
          <circle cx="900" cy="462" r="3" fill="#ffd08a" />
          <circle cx="830" cy="418" r="12" fill="url(#ls-cbSpill)" />
          <path d="M826 404 H834 L836 426 H824 Z" fill="#ffd28c" />
          <path d="M824 404 H836" stroke="#eaf4ff" strokeWidth="3" strokeLinecap="round" />
          <path d="M840 488 H928 V500 H840 Z" fill="#3b526c" />
          <path d="M836 488 H932 C926 494 842 494 836 488 Z" fill="#f0f8ff" />
          <g fill="#3b2825">
            <rect x="580" y="470" width="42" height="10" rx="4" />
            <rect x="584" y="482" width="38" height="10" rx="4" />
            <rect x="588" y="494" width="34" height="10" rx="4" />
          </g>
          <path d="M576 470 C594 464 610 464 624 470" stroke="#e8f4ff" strokeWidth="4" strokeLinecap="round" />
          <ellipse cx="800" cy="512" rx="152" ry="12" fill="#eef7ff" opacity=".72" />
        </svg>
      </div>

      {/* 章节氛围图案：五屏各一套，随章节权重淡入淡出 */}
      <div className="ls-scenes">
        <div className="ls-scene ls-scene--snowbank" data-ch="0">
          <div className="ls-snowfar">
            <svg viewBox="0 0 1440 480" preserveAspectRatio="xMidYMax slice" fill="none">
              <defs>
                <linearGradient id="ls-sf1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#4a6d96" stopOpacity=".40" /><stop offset="1" stopColor="#1c3858" stopOpacity=".10" /></linearGradient>
                <linearGradient id="ls-sf2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#7fa6cc" stopOpacity=".48" /><stop offset="1" stopColor="#2d4e72" stopOpacity=".16" /></linearGradient>
                <linearGradient id="ls-sf3" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#c6e0f6" stopOpacity=".60" /><stop offset="1" stopColor="#6e96be" stopOpacity=".24" /></linearGradient>
                <linearGradient id="ls-sfSnow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#eaf5ff" stopOpacity=".78" /><stop offset="1" stopColor="#a8c9e8" stopOpacity=".30" /></linearGradient>
                <radialGradient id="ls-sfGlow"><stop offset="0" stopColor="#dceeff" stopOpacity=".22" /><stop offset="1" stopColor="#b8dcf6" stopOpacity="0" /></radialGradient>
              </defs>
              <ellipse cx="720" cy="230" rx="620" ry="150" fill="url(#ls-sfGlow)" />
              <path d="M0 480 V256 C120 224 200 190 300 206 C420 224 500 150 620 172 C740 194 820 138 960 164 C1080 186 1180 148 1300 176 C1360 190 1408 204 1440 198 V480 Z" fill="url(#ls-sf1)" />
              <path d="M300 206 C340 200 372 206 404 214 C360 210 328 214 300 220 Z M620 172 C664 168 700 178 732 188 C684 182 650 186 620 194 Z M960 164 C1004 162 1044 174 1078 184 C1030 178 992 182 960 190 Z" fill="url(#ls-sfSnow)" opacity=".55" />
              <path d="M0 480 V316 C160 286 280 304 440 286 C620 266 760 300 920 282 C1080 264 1240 292 1440 270 V480 Z" fill="url(#ls-sf2)" />
              <g fill="#2a4a6c" opacity=".55">
                <path d="M92 316 L108 268 L124 316 Z" /><path d="M154 312 L168 272 L182 312 Z" />
                <path d="M318 300 L336 244 L354 300 Z" /><path d="M372 304 L386 262 L400 304 Z" />
                <path d="M1020 286 L1038 234 L1056 286 Z" /><path d="M1084 290 L1098 250 L1112 290 Z" />
                <path d="M1268 288 L1286 236 L1304 288 Z" /><path d="M1322 294 L1336 254 L1350 294 Z" />
              </g>
              <g fill="url(#ls-sfSnow)" opacity=".65">
                <path d="M108 268 L116 286 L108 283 L100 286 Z" /><path d="M168 272 L175 288 L168 285 L161 288 Z" />
                <path d="M336 244 L346 266 L336 262 L326 266 Z" /><path d="M386 262 L393 278 L386 275 L379 278 Z" />
                <path d="M1038 234 L1048 258 L1038 254 L1028 258 Z" /><path d="M1098 250 L1105 266 L1098 263 L1091 266 Z" />
                <path d="M1286 236 L1296 260 L1286 256 L1276 260 Z" /><path d="M1336 254 L1343 270 L1336 267 L1329 270 Z" />
              </g>
              <path d="M0 480 V366 C200 340 380 362 600 348 C840 332 1060 360 1280 344 C1360 338 1404 346 1440 340 V480 Z" fill="url(#ls-sf3)" />
            </svg>
          </div>
          <div className="ls-snowveil ls-snowveil--1" />
          <div className="ls-snowveil ls-snowveil--2" />
          <div className="ls-snow-sheen" />
          <div className="ls-snowbank">
            <svg viewBox="0 0 1440 260" preserveAspectRatio="xMidYMax slice" fill="none">
              <defs>
                <linearGradient id="ls-sb1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#cfe6fa" stopOpacity=".62" /><stop offset="1" stopColor="#7ea6ce" stopOpacity=".22" /></linearGradient>
                <linearGradient id="ls-sb2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#eef7ff" stopOpacity=".88" /><stop offset="1" stopColor="#a9cae8" stopOpacity=".48" /></linearGradient>
                <linearGradient id="ls-sbShade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#8fb4d8" stopOpacity=".24" /><stop offset="1" stopColor="#8fb4d8" stopOpacity="0" /></linearGradient>
              </defs>
              <path d="M0 260 V158 C200 118 360 148 560 130 C780 110 980 146 1180 124 C1300 112 1380 132 1440 120 V260 Z" fill="url(#ls-sb1)" />
              <path d="M0 260 V172 C200 134 360 162 560 144 C780 124 980 158 1180 138 C1300 126 1380 144 1440 132 V176 C1360 156 1280 152 1180 160 C980 180 780 150 560 168 C360 186 200 162 0 198 Z" fill="url(#ls-sbShade)" />
              <path d="M0 260 V198 C220 172 420 196 640 182 C860 168 1080 194 1280 178 C1360 172 1400 180 1440 176 V260 Z" fill="url(#ls-sb2)" />
              <g className="ls-snowbank__spark" fill="#ffffff">
                <circle cx="220" cy="188" r="2" /><circle cx="486" cy="210" r="1.6" />
                <circle cx="760" cy="192" r="2.2" /><circle cx="1024" cy="206" r="1.5" />
                <circle cx="1280" cy="184" r="1.9" />
              </g>
              <g className="ls-snowbank__spark ls-snowbank__spark--2" fill="#ffffff" opacity=".7">
                <circle cx="120" cy="214" r="1.3" /><circle cx="352" cy="226" r="1.8" />
                <circle cx="612" cy="216" r="1.2" /><circle cx="880" cy="224" r="1.7" />
                <circle cx="1148" cy="212" r="1.4" /><circle cx="1368" cy="220" r="1.6" />
              </g>
              <g className="ls-snowbank__spark ls-snowbank__spark--3" fill="#dff1ff" opacity=".7">
                <circle cx="290" cy="200" r="1.1" /><circle cx="560" cy="232" r="1.5" />
                <circle cx="940" cy="200" r="1.2" /><circle cx="1210" cy="230" r="1.4" />
              </g>
            </svg>
          </div>
        </div>

        <div className="ls-scene" data-ch="1" style={{ ['--sc-dur' as string]: '34s' } as React.CSSProperties}>
          <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" fill="none">
            <ellipse cx="720" cy="780" rx="240" ry="120" fill="rgba(168,228,255,.12)" style={{ filter: 'blur(24px)' }} />
            <g fill="rgba(255,240,212,.36)">
              <circle cx="676" cy="856" r="2.4" /><circle cx="770" cy="838" r="1.8" />
              <circle cx="668" cy="762" r="2" /><circle cx="782" cy="746" r="1.6" />
              <circle cx="690" cy="676" r="1.8" /><circle cx="762" cy="662" r="1.4" />
              <circle cx="704" cy="596" r="1.5" /><circle cx="744" cy="580" r="1.2" />
            </g>
            <g fill="rgba(214,238,255,.28)">
              <circle cx="720" cy="806" r="1.6" /><circle cx="716" cy="712" r="1.4" />
              <circle cx="722" cy="630" r="1.2" /><circle cx="720" cy="536" r="1" />
              <circle cx="240" cy="520" r="1.4" /><circle cx="1200" cy="480" r="1.6" />
            </g>
          </svg>
        </div>

        <div className="ls-scene ls-scene--ice" data-ch="2">
          <div className="ls-ice-glow ls-ice-glow--1" />
          <div className="ls-ice-glow ls-ice-glow--2" />
          <div className="ls-ice-glow ls-ice-glow--3" />
          <div className="ls-ice-fog ls-ice-fog--1" />
          <div className="ls-ice-fog ls-ice-fog--2" />
        </div>

        <div className="ls-scene ls-scene--curtain" data-ch="3">
          <div className="ls-curtain ls-curtain--1" />
          <div className="ls-curtain ls-curtain--2" />
        </div>

        <div className="ls-scene" data-ch="4" style={{ ['--sc-dur' as string]: '50s' } as React.CSSProperties}>
          <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" fill="none">
            <ellipse cx="720" cy="720" rx="420" ry="220" fill="rgba(255,208,138,.10)" style={{ filter: 'blur(34px)' }} />
            <g fill="rgba(255,240,212,.28)">
              <circle cx="240" cy="200" r="1.7" /><circle cx="360" cy="148" r="2.2" />
              <circle cx="468" cy="214" r="1.5" /><circle cx="590" cy="160" r="2" />
              <circle cx="706" cy="236" r="1.6" /><circle cx="980" cy="190" r="1.5" />
              <circle cx="1090" cy="140" r="2.1" /><circle cx="1204" cy="206" r="1.6" />
              <circle cx="1320" cy="156" r="1.8" />
            </g>
            <g fill="rgba(238,246,255,.20)">
              <circle cx="160" cy="420" r="1.2" /><circle cx="1280" cy="470" r="1.4" />
              <circle cx="420" cy="520" r="1.1" /><circle cx="1020" cy="560" r="1.3" />
              <circle cx="860" cy="100" r="1.2" /><circle cx="620" cy="80" r="1" />
            </g>
          </svg>
        </div>
      </div>

      <div className="ls-layer" id="ls-pines-fore"><svg /></div>
      <div className="ls-grain" />
      <div className="ls-vignette" />
    </div>
  );
};

export default SnowStage;
