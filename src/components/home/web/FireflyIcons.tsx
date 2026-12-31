import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import fireflyIconUrl from '../../../assets/firefly/firefly-icon.svg';
import butterflyIconSvg from '../../../assets/bloom/butterfly-icon.svg?raw';
import { clamp, mulberry32, getSceneRoot, getScroller } from './stageUtils';
import './FireflyIcons.css';

type TickFn = (dt: number, t: number) => void;

/* 全站唯一连续 rAF：群飞与标题萤火虫共享同一时钟 */
const tickers = new Set<TickFn>();
let rafId = 0;
let lastTime = 0;
let lastRender = 0;
let pendingDt = 0;
let elapsed = 0;

/* 粗指针（移动端）按 30fps 节流渲染帧；dt 与 elapsed 持续累加，时间积分不变；带触摸屏的桌面端仍为 60fps */
const frameInterval = typeof window !== 'undefined'
  && typeof window.matchMedia === 'function'
  && window.matchMedia('(pointer: coarse)').matches
  ? 1000 / 30
  : 0;

function frame(now: number) {
  const dt = lastTime ? clamp((now - lastTime) / 1000, 0, 0.05) : 0;
  lastTime = now;
  elapsed += dt;
  pendingDt += dt;
  if (!frameInterval || !lastRender || now - lastRender >= frameInterval - 1) {
    lastRender = now;
    const step = pendingDt;
    pendingDt = 0;
    tickers.forEach((fn) => fn(step, elapsed));
  }
  rafId = tickers.size ? window.requestAnimationFrame(frame) : 0;
}

function syncTicker() {
  const shouldRun = tickers.size > 0 && !document.hidden && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (shouldRun && !rafId) {
    lastTime = 0;
    lastRender = 0;
    pendingDt = 0;
    rafId = window.requestAnimationFrame(frame);
  } else if (!shouldRun && rafId) {
    cancelAnimationFrame(rafId);
    rafId = 0;
    lastTime = 0;
    lastRender = 0;
    pendingDt = 0;
  }
}

function registerTicker(fn: TickFn): () => void {
  tickers.add(fn);
  syncTicker();
  return () => {
    tickers.delete(fn);
    syncTicker();
  };
}

type Depth = 'far' | 'mid' | 'near';

interface SwarmFly {
  el: HTMLImageElement;
  homeX: number;
  homeY: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  speed: number;
  nextTurn: number;
  size: number;
  baseOpacity: number;
  parallax: number;
  tau: number;
  phase: number;
  f1: number;
  f2: number;
  f3: number;
  rot: number;
  rotTarget: number;
  rotNext: number;
  scale: number;
}

interface SwarmGroup {
  index: number;
  el: HTMLDivElement;
  flies: SwarmFly[];
}

const DEPTH_CONFIG: Record<Depth, { count: number; size: [number, number]; opacity: [number, number]; speed: number; parallax: number; tau: number }> = {
  far: { count: 8, size: [22, 30], opacity: [0.40, 0.62], speed: 0.45, parallax: 0.04, tau: 0.42 },
  mid: { count: 8, size: [36, 52], opacity: [0.72, 0.95], speed: 0.85, parallax: 0.10, tau: 0.32 },
  near: { count: 3, size: [60, 84], opacity: [0.80, 1.00], speed: 1.25, parallax: 0.18, tau: 0.26 },
};

function createSwarmGroups(
  layerRefs: React.MutableRefObject<Record<Depth, HTMLDivElement | null>>,
  densityScale = 1,
): SwarmGroup[] {
  const groups: SwarmGroup[] = [];
  const depths: Depth[] = ['far', 'mid', 'near'];
  const rnd = mulberry32(20261228);
  const W = window.innerWidth;
  const H = window.innerHeight;
  const placedByChapter: Array<Array<{ x: number; y: number; size: number }>> = Array.from({ length: 5 }, () => []);

  for (let ch = 0; ch < 5; ch++) {
    for (const depth of depths) {
      const container = layerRefs.current[depth];
      if (!container) continue;
      const cfg = DEPTH_CONFIG[depth];
      const groupEl = document.createElement('div');
      groupEl.className = `lf-ff-group lf-ff-group--${ch}`;
      groupEl.dataset.ch = String(ch);
      if (ch === 3) groupEl.classList.add('lf-ff-tint--lake');
      if (ch === 4) groupEl.classList.add('lf-ff-tint--star');

      const flies: SwarmFly[] = [];
      const count = Math.max(1, Math.round(cfg.count * densityScale));
      for (let i = 0; i < count; i++) {
        const size = cfg.size[0] + rnd() * (cfg.size[1] - cfg.size[0]);
        const placed = placedByChapter[ch];
        /* 拒绝采样：整屏分散落位；若采样失败取间距最大的候选，避免堆叠 */
        let homeX = 0.5;
        let homeY = 0.5;
        let bestX = 0.5;
        let bestY = 0.5;
        let bestClearance = -Infinity;
        for (let attempt = 0; attempt < 96; attempt++) {
          const cx = depth === 'near'
            ? (rnd() < 0.5 ? 0.02 + rnd() * 0.08 : 0.90 + rnd() * 0.08)
            : 0.04 + rnd() * 0.92;
          const cy = 0.08 + rnd() * 0.84;
          const px = cx * W;
          const py = cy * H;
          const clearance = placed.reduce(
            (min, p) => Math.min(min, Math.hypot(px - p.x, py - p.y) - ((size + p.size) * 0.75 + 36)),
            Infinity,
          );
          homeX = cx;
          homeY = cy;
          if (clearance > bestClearance) {
            bestClearance = clearance;
            bestX = cx;
            bestY = cy;
          }
          if (clearance >= 0) break;
        }
        if (bestClearance < 0) {
          homeX = bestX;
          homeY = bestY;
        }
        placed.push({ x: homeX * W, y: homeY * H, size });

        const img = document.createElement('img');
        img.src = fireflyIconUrl;
        img.alt = '';
        img.setAttribute('aria-hidden', 'true');
        img.className = `lf-ff-item lf-ff-item--${depth}${depth === 'far' && rnd() < 0.2 ? ' lf-ff-item--bokeh' : ''}`;
        /* SVG viewBox 为 64×64：固定基准尺寸，由 scale = size / 64 得到真实渲染尺寸 */
        img.width = 64;
        img.height = 64;
        groupEl.appendChild(img);

        const baseOpacity = cfg.opacity[0] + rnd() * (cfg.opacity[1] - cfg.opacity[0]);
        img.style.opacity = baseOpacity.toFixed(2);
        flies.push({
          el: img,
          homeX,
          homeY,
          x: homeX * W,
          y: homeY * H,
          vx: 0,
          vy: 0,
          angle: rnd() * 6.283,
          speed: (10 + rnd() * 16) * cfg.speed,
          nextTurn: rnd() * 4,
          size,
          baseOpacity,
          parallax: cfg.parallax,
          tau: cfg.tau,
          phase: rnd() * 6.283,
          f1: 0.35 + rnd() * 0.30,
          f2: 0.71 + rnd() * 0.37,
          f3: 0.19 + rnd() * 0.18,
          rot: rnd() * 360,
          rotTarget: rnd() * 360,
          rotNext: 1 + rnd() * 3,
          scale: size / 64,
        });
      }
      container.appendChild(groupEl);
      groups.push({ index: ch, el: groupEl, flies });
    }
  }
  return groups;
}

/** 每屏萤火虫图标群飞：远 / 中 / 近三档景深 + 五章权重 */
export const FireflySwarmLayer: React.FC<{ densityScale?: number }> = ({ densityScale = 1 }) => {
  const farRef = useRef<HTMLDivElement>(null);
  const midRef = useRef<HTMLDivElement>(null);
  const nearRef = useRef<HTMLDivElement>(null);
  const densityRef = useRef(densityScale);
  densityRef.current = densityScale;

  useEffect(() => {
    const refs: React.MutableRefObject<Record<Depth, HTMLDivElement | null>> = {
      current: { far: farRef.current, mid: midRef.current, near: nearRef.current },
    };
    if (!refs.current.far || !refs.current.mid || !refs.current.near) return;

    const groups = createSwarmGroups(refs, densityRef.current);
    const rnd = mulberry32(13579);
    const root = getSceneRoot(farRef.current);
    /* 舞台把 --lf-chapter-float 写在隔离宿主上，内容子树需读同一个宿主 */
    const chapterVarHost = root?.querySelector<HTMLElement>('.mobile-scene-backdrop') ?? root;
    const scroller = getScroller(root);
    const groupActive = new Array<boolean>(groups.length);
    const activeFlies: SwarmFly[] = new Array(groups.reduce((sum, g) => sum + g.flies.length, 0));
    let activeCount = 0;

    let W = window.innerWidth;
    let H = window.innerHeight;
    let maxScroll = 1;
    const measure = () => {
      W = window.innerWidth;
      H = window.innerHeight;
      maxScroll = Math.max(1, (scroller ? scroller.scrollHeight : document.documentElement.scrollHeight) - (scroller ? scroller.clientHeight : window.innerHeight));
    };
    measure();
    let scrollTop = scroller ? scroller.scrollTop : window.scrollY;

    const onScroll = () => {
      scrollTop = scroller ? scroller.scrollTop : window.scrollY;
      measure();
    };
    (scroller ?? window).addEventListener('scroll', onScroll, { passive: true });

    const layout = () => {
      measure();
      for (const group of groups) {
        for (const f of group.flies) {
          f.x = f.homeX * W;
          f.y = f.homeY * H;
          f.vx = 0;
          f.vy = 0;
        }
      }
    };

    const render = (dt: number, t: number) => {
      const c = Number(chapterVarHost?.style.getPropertyValue('--lf-chapter-float'));
      const chapter = Number.isFinite(c) ? c : 0;
      const scrollFactor = clamp(scrollTop / maxScroll, 0, 1);

      /* 收集全部同屏活跃图标（含章节过渡时的相邻章），统一防重叠 */
      activeCount = 0;
      for (let gi = 0; gi < groups.length; gi++) {
        const group = groups[gi];
        const w = clamp(1 - Math.abs(chapter - group.index) / 0.75, 0, 1);
        const e = w * w * (3 - 2 * w);
        const active = w > 0;
        groupActive[gi] = active;
        group.el.style.opacity = e.toFixed(3);
        group.el.style.visibility = active ? 'visible' : 'hidden';
        group.el.classList.toggle('is-active', active);
        if (active) {
          for (let i = 0; i < group.flies.length; i++) {
            activeFlies[activeCount++] = group.flies[i];
          }
        }
      }

      const parY = scrollFactor * 400;
      for (let gi = 0; gi < groups.length; gi++) {
        if (!groupActive[gi]) continue;
        for (const f of groups[gi].flies) {
          /* 随机航向 + 定时转向 + 平滑噪声，轨迹与角度均不固定 */
          if (t > f.nextTurn) {
            f.angle = rnd() * 6.283;
            f.nextTurn = t + 2 + rnd() * 3;
          }
          const ang = f.angle + Math.sin(t * f.f1 + f.phase) * 0.55 + Math.cos(t * f.f3 + f.phase * 1.4) * 0.35;
          const spd = f.speed * (0.65 + 0.35 * Math.sin(t * f.f2 + f.phase));
          const n1 = Math.sin(t * f.f1 + f.phase) * Math.cos(t * f.f2 + f.phase * 0.7);
          const n2 = Math.sin(t * f.f3 + f.phase * 1.3) * Math.cos(t * (f.f1 + f.f3) + f.phase * 0.4);
          const springX = (f.homeX * W - f.x) * 0.32;
          const springY = (f.homeY * H - f.y) * 0.32;

          /* 同屏柔和斥力 + 近距离硬约束，避免图标相互重叠；平方距离初筛，命中后按原 dist 计算推力 */
          let sepX = 0;
          let sepY = 0;
          for (let k = 0; k < activeCount; k++) {
            const o = activeFlies[k];
            if (o === f) continue;
            const dx = f.x - o.x;
            const dy = f.y - o.y;
            const minD = (f.size + o.size) * 0.75 + 28;
            if (dx * dx + dy * dy < minD * minD) {
              const dist = Math.hypot(dx, dy);
              const ux = dist > 0.01 ? dx / dist : Math.cos(f.phase);
              const uy = dist > 0.01 ? dy / dist : Math.sin(f.phase);
              const push = ((minD - dist) / minD) * 150 + Math.max(0, minD * 0.7 - dist) * 1.8;
              sepX += ux * push;
              sepY += uy * push;
            }
          }

          const desiredVx = Math.cos(ang) * spd + n1 * 9 + n2 * 4 + springX + sepX;
          const desiredVy = Math.sin(ang) * spd + n2 * 9 - n1 * 4 + springY + sepY;
          const alpha = 1 - Math.exp(-dt / f.tau);
          f.vx += (desiredVx - f.vx) * alpha;
          f.vy += (desiredVy - f.vy) * alpha;
          f.x += f.vx * dt;
          f.y += f.vy * dt;

          const bank = clamp(f.vx * 0.08, -18, 18);
          if (t > f.rotNext) {
            f.rotTarget = f.rot + (rnd() - 0.5) * 150;
            f.rotNext = t + 1.8 + rnd() * 2.6;
          }
          f.rot += (f.rotTarget - f.rot) * (1 - Math.exp(-dt / 0.75));
          const py = f.y - parY * f.parallax;
          f.el.style.transform = `translate3d(${(f.x - 32).toFixed(2)}px, ${(py - 32).toFixed(2)}px, 0) rotate(${(f.rot + bank).toFixed(2)}deg) scale(${f.scale.toFixed(3)})`;
        }
      }
    };

    const renderStatic = () => {
      measure();
      for (const group of groups) {
        const active = group.index === 0;
        group.el.style.opacity = active ? '1' : '0';
        group.el.style.visibility = active ? 'visible' : 'hidden';
        group.el.classList.toggle('is-active', active);
        if (!active) continue;
        for (const f of group.flies) {
          f.x = f.homeX * W;
          f.y = f.homeY * H;
          f.el.style.transform = `translate3d(${(f.x - 32).toFixed(2)}px, ${(f.y - 32).toFixed(2)}px, 0) rotate(${f.rot.toFixed(2)}deg) scale(${f.scale.toFixed(3)})`;
        }
      }
    };

    let resizeTimer = 0;
    const onResize = () => {
      measure();
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        layout();
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) renderStatic();
      }, 220);
    };
    const onMotion = () => {
      layout();
      renderStatic();
      syncTicker();
    };
    const onVisibility = () => syncTicker();

    window.addEventListener('resize', onResize);
    window.addEventListener('visibilitychange', onVisibility);
    window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', onMotion);

    /* 首帧即落位，避免 rAF 启动前所有图标堆叠在左上角 */
    renderStatic();
    const unregister = registerTicker(render);

    return () => {
      unregister();
      window.clearTimeout(resizeTimer);
      (scroller ?? window).removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('visibilitychange', onVisibility);
      window.matchMedia('(prefers-reduced-motion: reduce)').removeEventListener?.('change', onMotion);
      groups.forEach((g) => g.el.remove());
    };
  }, []);

  return (
    <>
      <div className="lf-ff-layer lf-ff-layer--far" ref={farRef} aria-hidden="true" />
      <div className="lf-ff-layer lf-ff-layer--mid" ref={midRef} aria-hidden="true" />
      <div className="lf-ff-layer lf-ff-layer--near" ref={nearRef} aria-hidden="true" />
    </>
  );
};

/* ── 独立设计的萤火虫图标加载动画（Web 首页启动 / 资讯加载） ── */
export const FireflyLoader: React.FC<{ size?: 'sm' | 'lg'; label?: string }> = ({ size = 'sm', label = '萤火引路，加载中…' }) => (
  <div className={`lf-ff-loader lf-ff-loader--${size}`} role="status" aria-label={label}>
    <div className="lf-ff-loader__stage" aria-hidden="true">
      <span className="lf-ff-loader__glow" />
      <img className="lf-ff-loader__fly" src={fireflyIconUrl} alt="" style={{ '--lf-ff-load-size': '34px', '--lf-ff-load-delay': '0s' } as React.CSSProperties} />
      <img className="lf-ff-loader__fly" src={fireflyIconUrl} alt="" style={{ '--lf-ff-load-size': '26px', '--lf-ff-load-delay': '-.95s' } as React.CSSProperties} />
      <img className="lf-ff-loader__fly" src={fireflyIconUrl} alt="" style={{ '--lf-ff-load-size': '20px', '--lf-ff-load-delay': '-1.9s' } as React.CSSProperties} />
    </div>
    {size === 'lg' && <span className="lf-ff-loader__text">{label}</span>}
  </div>
);

/* ── 首屏标题独立交互精灵：萤森萤火虫 / 繁花蝴蝶共用同一套停栖与惊飞状态机 ── */

type HeroCreatureVariant = 'firefly' | 'butterfly';

/* 蝶翼六套配色，与 BloomStage 的 BFLY_COLS 同色系；由单份 SVG 模板生成，避免重复资源 */
const BUTTERFLY_DEFAULT_COLORS = [
  '#FFB7D5', '#FF92B8', '#D9488A', '#E2C6F7', '#BE98F0', '#FFD8E8', '#C93D78', '#A95EB0',
];
const BUTTERFLY_PALETTES: string[][] = [
  BUTTERFLY_DEFAULT_COLORS,
  ['#FFF0B3', '#FFCE68', '#E89640', '#FFD8A8', '#F2A775', '#FFE9B0', '#D48336', '#C48352'],
  ['#E6D2FF', '#BE98F0', '#8C63CF', '#C6D8FF', '#9FB8F2', '#E4D8FF', '#8C63CF', '#7C8FD4'],
  ['#FFD2C2', '#FF8274', '#E04F57', '#FFC4D6', '#F090B4', '#FFDDD4', '#D94F57', '#C96D94'],
  ['#FFF8D6', '#FFE894', '#F0C563', '#FFF0D8', '#F4D3A8', '#FFF4D0', '#D4AB52', '#C9A478'],
  ['#D6ECFF', '#96C8FA', '#5F9FE2', '#E0D4FF', '#B6A6EE', '#DCEEFF', '#6198D6', '#9B8AD6'],
];

const BUTTERFLY_ICONS: string[] = BUTTERFLY_PALETTES.map((colors) => {
  const map = new Map(BUTTERFLY_DEFAULT_COLORS.map((from, idx) => [from, colors[idx]]));
  /* 单次替换避免某套配色的颜色命中其它默认色导致级联覆盖；
     移除 SVG 内部 4 组 CSS 动画，改由外层 transform 驱动振翅，避免每帧 SVG 重新栅格化 */
  const svg = butterflyIconSvg
    .replace(/#[0-9a-f]{6}/gi, (match) => map.get(match.toUpperCase()) ?? match)
    .replace(/<style>[\s\S]*?<\/style>/, '<style>svg{width:100%;height:100%}.bf-halo{opacity:.55}</style>');
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
});

const HERO_CREATURE_ASSETS: Record<HeroCreatureVariant, { icon: string | string[]; cls: string }> = {
  firefly: { icon: fireflyIconUrl, cls: 'lf-ff-item--firefly' },
  butterfly: { icon: BUTTERFLY_ICONS, cls: 'lf-ff-item--butterfly' },
};

interface TitleBox { x: number; y: number; w: number; h: number }
type HeroPhase = 'hidden' | 'wander' | 'hover' | 'landing' | 'landed' | 'takeoff';

interface HeroAnchor {
  x: number;
  y: number;
  el: HTMLElement | null;
  unit: HTMLElement | null;
  interactive: boolean;
}

interface HeroFly {
  el: HTMLImageElement;
  size: number;
  phase: number;
  tau: number;
  speedScale: number;
  wpX: number;
  wpY: number;
  wpAt: number;
  hoverUntil: number;
  wanderDone: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  opacity: number;
  scale: number;
  rot: number;
  rotTarget: number;
  rotNext: number;
  state: HeroPhase;
  stateStart: number;
  perchAnchor: HeroAnchor | null;
  prevAnchor: HeroAnchor | null;
  targetAnchor: HeroAnchor | null;
  settleUntil: number;
  restUntil: number;
  hoverX: number;
  hoverY: number;
  hoverDur: number;
  perchRot: number;
  from: { x: number; y: number; vx: number; vy: number };
  to: { x: number; y: number; vx: number; vy: number };
  blendDur: number;
}

/* 桌面端首页整页组件 UI：所有可见卡片、搜索组件、时间日期文字；视口坐标只取可见部分，绝不悬空 */
const DESKTOP_UI_SELECTORS = [
  '.home-clock__time',
  '.home-clock__meta',
  '.sticky input',
  '.sticky button',
  '.home-sortable',
  '.home-card',
  '.home-icon-card',
];
const DESKTOP_CARD_UNIT = '.home-sortable, .home-card, .home-icon-card';

function buildDesktopAnchors(): HeroAnchor[] {
  const anchors: HeroAnchor[] = [];
  const picked: Array<{ l: number; t: number; r: number; b: number; area: number }> = [];
  const arnd = mulberry32(92417);
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const seen = new Set<HTMLElement>();

  for (const selector of DESKTOP_UI_SELECTORS) {
    document.querySelectorAll<HTMLElement>(selector).forEach((el) => {
      if (seen.has(el) || el.closest('.lf-hero__ff')) return;
      const r = el.getBoundingClientRect();
      const l = Math.max(r.left, 10);
      const t = Math.max(r.top, 10);
      const right = Math.min(r.right, vw - 10);
      const bottom = Math.min(r.bottom, vh - 10);
      const w = right - l;
      const h = bottom - t;
      if (w < 18 || h < 10) return;
      const area = w * h;
      /* 卡片容器与内部卡片矩形重合时只保留一个，避免同一组件重复锚点 */
      if (picked.some((p) => {
        const ox = Math.max(0, Math.min(right, p.r) - Math.max(l, p.l));
        const oy = Math.max(0, Math.min(bottom, p.b) - Math.max(t, p.t));
        const inter = ox * oy;
        return inter > area * 0.6 && inter > p.area * 0.6;
      })) return;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') return;
      seen.add(el);
      picked.push({ l, t, r: right, b: bottom, area });
      const unit = el.closest<HTMLElement>(DESKTOP_CARD_UNIT) ?? el;
      /* 卡片沿顶沿停栖，搜索框 / 时间文字落在可见区域内部，始终贴合组件 UI */
      const x = l + w * (0.16 + arnd() * 0.68);
      const y = unit !== el ? t + Math.min(h * 0.14, 26) : t + h * (0.24 + arnd() * 0.52);
      anchors.push({ x, y, el, unit, interactive: true });
    });
  }
  return anchors;
}

/* Web / 手机端保持现有序章文字与控件的停栖锚点 */
function buildHeroAnchors(inner: HTMLElement, wr: DOMRect): HeroAnchor[] {
  const anchors: HeroAnchor[] = [];
  const local = (r: DOMRect, fx: number, fy: number) => ({
    x: clamp(r.left - wr.left + fx * r.width, 12, Math.max(12, wr.width - 12)),
    y: clamp(r.top - wr.top + fy * r.height, 12, Math.max(12, wr.height - 12)),
  });
  const textTargets: Array<[string, number]> = [
    ['.lf-eyebrow', 5],
    ['.lf-hero__title', 14],
    ['.lf-hero__latin', 7],
    ['.lf-hero__tagline', 8],
    ['.lf-scroll-hint', 3],
  ];
  const controlTargets = ['.lf-search-pill', '.lf-search-wrap', '.lf-search-btn', '.lf-actions .lf-btn'];
  const arnd = mulberry32(71331);
  for (const [selector, n] of textTargets) {
    inner.querySelectorAll<HTMLElement>(selector).forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) return;
      for (let i = 0; i < n; i++) {
        anchors.push({ ...local(r, 0.1 + arnd() * 0.8, 0.18 + arnd() * 0.64), el, unit: null, interactive: false });
      }
    });
  }
  for (const selector of controlTargets) {
    inner.querySelectorAll<HTMLElement>(selector).forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) return;
      /* 控件仅取边角位置，不遮挡输入内容或按钮中心 */
      for (const [fx, fy] of [[0.06, 0.14], [0.94, 0.86]] as Array<[number, number]>) {
        anchors.push({ ...local(r, fx, fy), el, unit: null, interactive: true });
      }
    });
  }
  return anchors;
}

/* 五次 Hermite 位置插值：起止点与起止速度连续（C¹） */
function hermite(from: HeroFly['from'], to: HeroFly['to'], dur: number, u: number, axis: 'x' | 'y') {
  const u2 = u * u;
  const u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;
  return h00 * from[axis] + h10 * dur * from[axis === 'x' ? 'vx' : 'vy']
    + h01 * to[axis] + h11 * dur * to[axis === 'x' ? 'vx' : 'vy'];
}

interface HeroTitleCreatureProps {
  variant?: HeroCreatureVariant;
  /** 桌面端首页模式：停栖在整页卡片 / 搜索框 / 时间文字上，指针邻近惊飞 */
  desktop?: boolean;
}

export const HeroTitleCreature: React.FC<HeroTitleCreatureProps> = ({ variant = 'firefly', desktop = false }) => {
  const overlayRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const overlay = overlayRef.current;
    const wrap = desktop ? null : overlay?.parentElement ?? null;
    const title = desktop ? null : wrap?.querySelector<HTMLElement>('.lf-hero__title');
    if (!overlay || (!desktop && (!wrap || !title))) return;

    const rnd = mulberry32(Date.now() & 0xffffffff);
    /* 每次进入首页随机 6–12 只，尺寸在 28–52px 间随机 */
    const count = 6 + Math.floor(Math.random() * 7);
    const sizes = Array.from({ length: count }, () => 28 + Math.floor(rnd() * 25));
    const asset = HERO_CREATURE_ASSETS[variant];
    const paletteOrder = Array.from({ length: Array.isArray(asset.icon) ? asset.icon.length : 1 }, (_, i) => i);
    for (let i = paletteOrder.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [paletteOrder[i], paletteOrder[j]] = [paletteOrder[j], paletteOrder[i]];
    }
    let box: TitleBox = { x: 0, y: 0, w: 0, h: 0 };
    const flies: HeroFly[] = sizes.map((size, i) => {
      const img = document.createElement('img');
      img.src = Array.isArray(asset.icon)
        ? asset.icon[paletteOrder[i % paletteOrder.length]]
        : asset.icon;
      img.alt = '';
      img.setAttribute('aria-hidden', 'true');
      img.className = `lf-ff-item lf-ff-item--hero ${asset.cls}`;
      img.width = 64;
      img.height = 64;
      overlay.appendChild(img);
      return {
        el: img,
        size,
        phase: rnd() * 6.283,
        tau: 0.38 + rnd() * 0.12,
        speedScale: 0.85 + rnd() * 0.3,
        wpX: 0,
        wpY: 0,
        wpAt: 0,
        hoverUntil: 0,
        wanderDone: 0,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        opacity: 0,
        scale: size / 64,
        rot: (rnd() - 0.5) * 70,
        rotTarget: (rnd() - 0.5) * 70,
        rotNext: 1 + rnd() * 2,
        state: 'hidden',
        stateStart: 0,
        perchAnchor: null,
        prevAnchor: null,
        targetAnchor: null,
        settleUntil: 0,
        restUntil: 0,
        hoverX: 0,
        hoverY: 0,
        hoverDur: 0,
        perchRot: (rnd() - 0.5) * 24,
        from: { x: 0, y: 0, vx: 0, vy: 0 },
        to: { x: 0, y: 0, vx: 0, vy: 0 },
        blendDur: 1,
      };
    });

    /* 桌面端停栖最小间距与组件独占：防扎堆且每个卡片 / 控件最多一只 */
    const MIN_PERCH_GAP = 110;
    let anchors: HeroAnchor[] = [];
    let anchorEls = new Set<HTMLElement>();
    let lastMeasure = 0;
    const measure = () => {
      if (desktop) {
        box = { x: 0, y: 0, w: window.innerWidth, h: window.innerHeight };
        anchors = buildDesktopAnchors();
        anchorEls = new Set(anchors.map((a) => a.el).filter((el): el is HTMLElement => !!el));
        /* 正在接近的栖点随滚动同步坐标；滚出视口则作废，避免落向空中 */
        flies.forEach((f) => {
          if (f.targetAnchor) {
            const next = anchors.find((a) => a.el === f.targetAnchor?.el) ?? null;
            if (next) {
              f.hoverX += next.x - f.targetAnchor.x;
              f.hoverY += next.y - f.targetAnchor.y;
            }
            f.targetAnchor = next;
          }
        });
      } else if (wrap) {
        const wr = wrap.getBoundingClientRect();
        box = { x: 0, y: 0, w: wr.width, h: wr.height };
        anchors = buildHeroAnchors(wrap, wr);
      }
      lastMeasure = elapsed;
    };

    /* 桌面端只从可见组件 UI 中选点并强制防扎堆，无空位则继续游走；
       Web / 手机端保持原有序章文字与控件锚点筛法 */
    const pickAnchor = (f: HeroFly): HeroAnchor | null => {
      /* 从选中锚点起即预留：包含正在接近（wander）的精灵，避免并发落向同一 / 邻近位置 */
      const occupied = flies.filter((o) => o !== f
        && (o.state === 'landed' || o.state === 'landing' || o.state === 'hover'
          || (o.state === 'wander' && o.targetAnchor))
        && (o.perchAnchor || o.targetAnchor))
        .map((o) => o.perchAnchor ?? o.targetAnchor!);
      let candidates: HeroAnchor[];
      if (desktop) {
        candidates = anchors.filter((a) => a.el !== f.prevAnchor?.el
          && !occupied.some((p) => p.el === a.el || p.unit === a.unit)
          && occupied.every((p) => Math.hypot(a.x - p.x, a.y - p.y) >= MIN_PERCH_GAP));
        if (!candidates.length) return null;
      } else {
        const free = anchors.filter((a) => a !== f.prevAnchor
          && !occupied.some((p) => p === a));
        const allExceptPrev = anchors.filter((a) => a !== f.prevAnchor);
        candidates = free.length ? free : (allExceptPrev.length ? allExceptPrev : anchors);
      }
      for (let i = candidates.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
      }
      if (!occupied.length) return candidates[0];
      const scored = candidates.map((a) => ({
        a,
        gap: occupied.reduce((m, p) => Math.min(m, Math.hypot(a.x - p.x, a.y - p.y)), Infinity),
      }));
      /* 仅保留间距靠前的 40% 再随机择一：既分散又不会总落同一处 */
      scored.sort((p, q) => q.gap - p.gap);
      const top = scored.slice(0, Math.max(1, Math.ceil(scored.length * 0.4)));
      return top[Math.floor(rnd() * top.length)].a;
    };

    /* 随机航点：自由游走无固定轨道 */
    const pickWaypoint = (f: HeroFly, t: number) => {
      f.wpX = box.x + box.w * (0.04 + rnd() * 0.92);
      f.wpY = box.y + box.h * (0.06 + rnd() * 0.88);
      f.wpAt = t + 1.0 + rnd() * 1.6;
      if (rnd() < 0.35) f.hoverUntil = t + 0.35 + rnd() * 0.55;
    };

    const beginBlend = (f: HeroFly, now: number, next: 'landing' | 'takeoff', target: HeroFly['to'], dur: number) => {
      f.from = { x: f.x, y: f.y, vx: f.vx, vy: f.vy };
      f.to = target;
      f.blendDur = dur;
      f.state = next;
      f.stateStart = now;
      if (next === 'takeoff') f.el.style.pointerEvents = '';
    };

    const startWander = (f: HeroFly, now: number, placeInitial = false, afterScare = false) => {
      if (placeInitial) {
        f.x = box.x + box.w * (0.1 + rnd() * 0.8);
        f.y = box.y + box.h * (0.1 + rnd() * 0.8);
        f.vx = 0;
        f.vy = 0;
      }
      f.state = 'wander';
      f.stateStart = now;
      /* 惊飞后自由盘旋更久，再自然减速落向随机新栖点，避免立刻折返 */
      f.wanderDone = now + (afterScare ? 6.5 + rnd() * 3.5 : 4.5 + rnd() * 2.5);
      f.hoverUntil = 0;
      f.targetAnchor = null;
      f.perchAnchor = null;
      pickWaypoint(f, now);
      f.el.classList.remove('is-landed');
      f.el.style.pointerEvents = '';
    };

    const takeoffList = (targets: HeroFly[], now: number) => {
      let order = 0;
      targets.forEach((f) => {
        if (f.state === 'hidden' || f.state === 'takeoff') return;
        const delay = order++ * (0.06 + rnd() * 0.06);
        const dur = 0.62 + rnd() * 0.36;
        const entry = {
          x: clamp(f.x + (rnd() - 0.5) * 180, box.x - box.w * 0.3, box.x + box.w * 1.3),
          y: clamp(f.y - 55 - rnd() * 80, box.y - box.h * 0.5, box.y + box.h * 0.6),
          vx: (rnd() - 0.5) * 65,
          vy: -30 - rnd() * 28,
        };
        f.prevAnchor = f.perchAnchor;
        f.perchAnchor = null;
        f.targetAnchor = null;
        beginBlend(f, now + delay, 'takeoff', entry, dur);
        f.el.classList.remove('is-landed');
      });
    };

    const triggerTakeoffAll = (now: number) => {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      takeoffList(flies, now);
    };

    /* 鼠标划过单只：仅该只与邻近最多 3 只起飞，其余保持停栖 */
    const triggerTakeoffNear = (primary: HeroFly, now: number) => {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const neighbours = flies
        .filter((f) => f !== primary && (f.state === 'landed' || f.state === 'landing' || f.state === 'hover')
          && (desktop || f.el.style.pointerEvents !== 'none'))
        .map((f) => ({ f, d: Math.hypot(f.x - primary.x, f.y - primary.y) }))
        .filter((item) => item.d < 240)
        .sort((a, b) => a.d - b.d)
        .slice(0, 3)
        .map((item) => item.f);
      takeoffList([primary, ...neighbours], now);
    };

    const onTitleClick = () => triggerTakeoffAll(elapsed);
    title?.addEventListener('click', onTitleClick);
    const flyHandlers = new Map<HTMLImageElement, () => void>();
    flies.forEach((f) => {
      const handler = () => {
        if (f.el.style.pointerEvents === 'none') return;
        triggerTakeoffNear(f, elapsed);
      };
      flyHandlers.set(f.el, handler);
      f.el.addEventListener('mouseenter', handler);
    });

    /* 桌面端停栖精灵不接收指针事件，用邻近检测触发惊飞；passive 监听不影响拖拽与点击 */
    const onDesktopPointerMove = (e: PointerEvent) => {
      const near = flies.find((f) => (f.state === 'landed' || f.state === 'landing' || f.state === 'hover')
        && Math.hypot(f.x - e.clientX, f.y - e.clientY) < 34);
      if (near) triggerTakeoffNear(near, elapsed);
    };
    if (desktop) window.addEventListener('pointermove', onDesktopPointerMove, { passive: true });

    /* 桌面端组件分布随滚动 / DOM 变化实时刷新：捕获阶段监听可覆盖 <main> 内部滚动 */
    let measureTimer = 0;
    const scheduleMeasure = () => {
      if (measureTimer) return;
      measureTimer = window.setTimeout(() => {
        measureTimer = 0;
        measure();
      }, 220);
    };
    if (desktop) {
      window.addEventListener('scroll', scheduleMeasure, { capture: true, passive: true });
    }
    const uiObserver = desktop ? new MutationObserver(scheduleMeasure) : null;
    uiObserver?.observe(document.body, { childList: true, subtree: true });

    const scroller = desktop ? null : getScroller(getSceneRoot(overlay));
    let heroAway = false;

    const tick = (dt: number, t: number) => {
      if (flies[0].state === 'hidden') return;

      /* 桌面端每 2s 兜底刷新一次组件锚点，覆盖布局位移与卡片增删 */
      if (desktop && t - lastMeasure > 2) {
        lastMeasure = t;
        measure();
      }
      if (!desktop) {
        /* 滚离首屏后再滚回：全部起飞，重新随机降落 */
        const scrollTop = scroller ? scroller.scrollTop : window.scrollY;
        if (scrollTop > window.innerHeight * 0.45) heroAway = true;
        else if (heroAway && scrollTop < window.innerHeight * 0.12) {
          heroAway = false;
          triggerTakeoffAll(t);
        }
        /* 滚离首屏且全部停栖时不再逐帧写入 transform；滚回时 triggerTakeoffAll 会重新激活 */
        if (heroAway && flies.every((f) => f.state === 'landed')) return;
      }

      for (const f of flies) {
        if (t < f.stateStart) continue;

        if (f.state === 'wander') {
          /* 落点前 2.2s 进入接近段：按距悬停点距离自适应减速，自然滑近后再转入悬停 */
          const approach = f.wanderDone - t < 2.2;
          if (approach && !f.targetAnchor) {
            f.targetAnchor = pickAnchor(f);
            if (f.targetAnchor) {
              f.hoverX = f.targetAnchor.x + (rnd() - 0.5) * 20;
              f.hoverY = f.targetAnchor.y - 26 - rnd() * 16;
            }
          }
          const approaching = approach && !!f.targetAnchor;
          if (approaching) {
            f.wpX = f.hoverX;
            f.wpY = f.hoverY;
            f.wpAt = t + 0.5;
            f.hoverUntil = 0;
          } else if (t >= f.wpAt || Math.hypot(f.wpX - f.x, f.wpY - f.y) < 16) {
            pickWaypoint(f, t);
          }
          const dx = f.wpX - f.x;
          const dy = f.wpY - f.y;
          const dist = Math.hypot(dx, dy) || 1;
          const hovering = !approaching && t < f.hoverUntil;
          /* 接近段速度正比于剩余距离：远处轻快、近处渐缓悬停，杜绝末段瞬移冲刺 */
          const speed = approaching
            ? clamp(dist * 1.35, 10, 62) * f.speedScale
            : (hovering
              ? f.speedScale * 5
              : f.speedScale * (18 + 26 * (0.5 + 0.5 * Math.sin(t * 0.85 + f.phase))));
          const jitter = approaching ? clamp(dist / 90, 0.1, 1) : 1;
          const noiseX = (Math.sin(t * 1.3 + f.phase) * 9 + Math.cos(t * 2.1 + f.phase * 1.7) * 4) * jitter;
          const noiseY = (Math.cos(t * 1.1 + f.phase * 1.3) * 9 + Math.sin(t * 1.9 + f.phase) * 4) * jitter;
          let sepX = 0;
          let sepY = 0;
          for (const o of flies) {
            if (o === f || (o.state !== 'wander' && o.state !== 'landed')) continue;
            const ox = f.x - o.x;
            const oy = f.y - o.y;
            const od = Math.hypot(ox, oy);
            const minD = (f.size + o.size) * 0.6 + 10;
            if (od < minD && od > 0.01) {
              const push = ((minD - od) / minD) * 65;
              sepX += (ox / od) * push;
              sepY += (oy / od) * push;
            }
          }
          const desiredVx = (dx / dist) * speed + noiseX + sepX * jitter;
          const desiredVy = (dy / dist) * speed + noiseY + sepY * jitter;
          const a = 1 - Math.exp(-dt / f.tau);
          f.vx += (desiredVx - f.vx) * a;
          f.vy += (desiredVy - f.vy) * a;
          f.x += f.vx * dt;
          f.y += f.vy * dt;
          f.opacity = Math.min(1, f.opacity + dt / 0.8);

          if (t >= f.wanderDone) {
            if (f.targetAnchor && dist <= 28) {
              /* 已自然滑至悬停点近旁：短弧线试探后轻柔落下 */
              f.from = { x: f.x, y: f.y, vx: f.vx * 0.35, vy: f.vy * 0.35 };
              f.to = { x: f.hoverX, y: f.hoverY, vx: 0, vy: 0 };
              f.blendDur = 0.85 + rnd() * 0.35;
              f.hoverDur = 0.65 + rnd() * 0.55;
              f.perchRot = (rnd() - 0.5) * 26;
              f.state = 'hover';
              f.stateStart = t;
            } else if (f.targetAnchor) {
              /* 距离仍远：继续平滑靠近，绝不硬切悬停造成高速冲刺 */
              f.wanderDone = t + 0.6 + rnd() * 0.4;
            } else {
              /* 当前无空闲 UI 栖点：继续游走，绝不落在空中 */
              f.wanderDone = t + 1.0 + rnd() * 1.2;
              pickWaypoint(f, t);
            }
          }
        } else if (f.state === 'hover') {
          if (!f.targetAnchor) { startWander(f, t, false, true); continue; }
          const px = f.x;
          const py = f.y;
          const u = clamp((t - f.stateStart) / f.blendDur, 0, 1);
          if (u < 1) {
            /* 趋近栖点上方：轻微横向盘旋与抬升弧线，端点 sway 收敛 */
            const sway = Math.sin(Math.PI * u);
            f.x = hermite(f.from, f.to, f.blendDur, u, 'x') + Math.sin(u * 6.283 + f.phase) * sway * 6;
            f.y = hermite(f.from, f.to, f.blendDur, u, 'y') - sway * 10;
          } else {
            /* 悬停试探：随振翅微微抬落、左右小幅漂移 */
            const ht = t - f.stateStart - f.blendDur;
            f.x = f.hoverX + Math.sin(ht * 2.4 + f.phase) * 5 + Math.sin(ht * 5.1 + f.phase) * 1.4;
            f.y = f.hoverY - Math.abs(Math.sin(ht * 6.2 + f.phase)) * 3.6 + Math.cos(ht * 1.9 + f.phase) * 1.8;
          }
          f.vx = dt > 0 ? (f.x - px) / dt : 0;
          f.vy = dt > 0 ? (f.y - py) / dt : 0;
          if (t - f.stateStart >= f.blendDur + f.hoverDur) {
            /* 悬停结束：以极小初速滑向落点，触地时速度归零 */
            f.from = { x: f.x, y: f.y, vx: f.vx * 0.25, vy: f.vy * 0.25 };
            f.to = { x: f.targetAnchor.x, y: f.targetAnchor.y, vx: 0, vy: 0 };
            f.blendDur = 1.05 + rnd() * 0.35;
            f.state = 'landing';
            f.stateStart = t;
          }
        } else if (f.state === 'landing' || f.state === 'takeoff') {
          const u = clamp((t - f.stateStart) / f.blendDur, 0, 1);
          f.x = hermite(f.from, f.to, f.blendDur, u, 'x');
          f.y = hermite(f.from, f.to, f.blendDur, u, 'y');
          const arc = Math.sin(Math.PI * u);
          if (f.state === 'landing') {
            /* 末段柔和收翅下沉：小幅摆动随 u→1 归零，精确贴合栖点 */
            f.x += Math.sin(u * Math.PI * 2 + f.phase) * arc * 3.5;
            f.y -= arc * 4;
          } else {
            f.y -= arc * 18;
          }
          if (u >= 1) {
            f.x = f.to.x;
            f.y = f.to.y;
            f.vx = f.to.vx;
            f.vy = f.to.vy;
            if (f.state === 'landing') {
              if (!f.targetAnchor) { startWander(f, t, false, true); continue; }
              f.state = 'landed';
              f.stateStart = t;
              f.prevAnchor = f.perchAnchor;
              f.perchAnchor = f.targetAnchor;
              f.targetAnchor = null;
              f.settleUntil = t + 0.9;
              /* 与停栖燕子一致：每次落定随机 6~18s 后自行起飞换点 */
              f.restUntil = t + 6 + rnd() * 12;
              f.el.classList.add('is-landed');
              f.el.style.pointerEvents = f.perchAnchor?.interactive ? 'none' : '';
            } else {
              startWander(f, t, false, true);
            }
          }
        } else if (f.state === 'landed') {
          /* 停栖时长到期或桌面端所栖组件滚出视口：自行起飞，盘旋后随机落到其他组件 UI */
          if (t >= f.restUntil || (desktop && f.perchAnchor?.el && !anchorEls.has(f.perchAnchor.el))) {
            takeoffList([f], t);
            continue;
          }
          /* 停栖：落定瞬间轻微回弹衰减，之后仅极低频呼吸微动，SVG 内部 2.8s 脉动继续 */
          const settle = clamp((f.settleUntil - t) / 0.9, 0, 1);
          f.x = f.to.x + Math.sin(t * 1.05 + f.phase) * 0.45
            + Math.sin((t - f.stateStart) * 10 + f.phase) * settle * 1.8;
          f.y = f.to.y + Math.cos(t * 1.25 + f.phase) * 0.55
            + Math.cos((t - f.stateStart) * 12 + f.phase) * settle * 1.4;
          f.vx = 0;
          f.vy = 0;
        }

        const bank = clamp(f.vx * 0.07, -16, 16);
        const settling = f.state === 'hover' || f.state === 'landing';
        if (settling) {
          /* 悬停与降落时收敛到自然停栖倾角，不再随机翻滚 */
          f.rotTarget = f.perchRot;
        } else if (f.state !== 'landed' && t > f.rotNext) {
          f.rotTarget = (rnd() - 0.5) * 100;
          f.rotNext = t + 1.5 + rnd() * 2.0;
        }
        if (f.state !== 'landed') {
          f.rot += (f.rotTarget - f.rot) * (1 - Math.exp(-dt / (settling ? 0.45 : 0.7)));
        }
        const wingBeat = settling ? 1 + Math.sin(t * 12 + f.phase) * 0.025 : 1;
        const scale = f.scale * wingBeat * (f.state === 'wander' ? 0.97 + 0.06 * Math.sin(t * 0.5 + f.phase) : 1);
        /* 蝶翼张合由合成层 scaleX 驱动，避免 SVG 内部动画反复栅格化 */
        const flutter = variant === 'butterfly'
          ? (f.state === 'landed'
            ? 0.95 + 0.03 * Math.sin(t * 2.4 + f.phase)
            : 0.78 + 0.22 * Math.abs(Math.sin(t * 7.2 + f.phase)))
          : 1;
        f.el.style.opacity = f.opacity.toFixed(3);
        f.el.style.transform = `translate3d(${(f.x - 32).toFixed(2)}px, ${(f.y - 32).toFixed(2)}px, 0) rotate(${(f.rot + bank).toFixed(2)}deg) scale(${(scale * flutter).toFixed(3)}, ${scale.toFixed(3)})`;
      }
    };

    const activate = () => {
      measure();
      const now = elapsed;
      flies.forEach((f, i) => {
        startWander(f, now + i * (0.06 + rnd() * 0.05), true);
        f.opacity = 0;
      });
    };

    let fallbackTimer = 0;
    const onAnimEnd = (e: AnimationEvent) => {
      if (e.animationName !== 'lf-focus-in') return;
      title?.removeEventListener('animationend', onAnimEnd);
      window.clearTimeout(fallbackTimer);
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) activate();
    };
    if (desktop) {
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) activate();
    } else {
      title!.addEventListener('animationend', onAnimEnd);
      fallbackTimer = window.setTimeout(() => {
        title!.removeEventListener('animationend', onAnimEnd);
        if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) activate();
      }, 2100);
    }

    const renderReduced = () => {
      measure();
      const picks = desktop
        ? anchors.filter((a, i) => i === 0 || Math.hypot(a.x - anchors[0].x, a.y - anchors[0].y) >= 120).slice(0, 2)
        : anchors.filter((a) => !a.interactive).slice(0, 2);
      flies.forEach((f, i) => {
        if (i >= picks.length) {
          f.el.style.display = 'none';
          return;
        }
        f.el.style.display = 'block';
        const p = picks[i];
        f.opacity = 1;
        f.state = 'landed';
        f.perchAnchor = p;
        f.el.classList.add('is-landed');
        f.el.style.pointerEvents = p.interactive ? 'none' : '';
        f.el.style.opacity = '1';
        f.el.style.transform = `translate3d(${(p.x - 32).toFixed(2)}px, ${(p.y - 32).toFixed(2)}px, 0) rotate(${f.rot.toFixed(2)}deg) scale(${f.scale.toFixed(3)})`;
      });
    };

    let resizeTimer = 0;
    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        measure();
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) renderReduced();
      }, 220);
    };
    const onMotion = () => {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        window.clearTimeout(fallbackTimer);
        title?.removeEventListener('animationend', onAnimEnd);
        flies.forEach((f) => { f.state = 'hidden'; f.el.classList.remove('is-landed'); });
        renderReduced();
      } else {
        flies.forEach((f) => {
          f.el.style.display = 'block';
          f.state = 'hidden';
          f.el.classList.remove('is-landed');
          f.el.style.pointerEvents = '';
        });
        activate();
      }
      syncTicker();
    };

    window.addEventListener('resize', onResize);
    window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', onMotion);

    const unregister = registerTicker(tick);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) renderReduced();

    return () => {
      unregister();
      window.clearTimeout(fallbackTimer);
      window.clearTimeout(resizeTimer);
      window.clearTimeout(measureTimer);
      uiObserver?.disconnect();
      title?.removeEventListener('animationend', onAnimEnd);
      title?.removeEventListener('click', onTitleClick);
      flyHandlers.forEach((handler, el) => el.removeEventListener('mouseenter', handler));
      if (desktop) {
        window.removeEventListener('pointermove', onDesktopPointerMove);
        window.removeEventListener('scroll', scheduleMeasure, { capture: true });
      }
      window.removeEventListener('resize', onResize);
      window.matchMedia('(prefers-reduced-motion: reduce)').removeEventListener?.('change', onMotion);
      flies.forEach((f) => f.el.remove());
    };
  }, [variant, desktop]);

  return desktop
    ? createPortal(<div className="lf-hero__ff lf-hero__ff--desktop" ref={overlayRef} aria-hidden="true" />, document.body)
    : <div className="lf-hero__ff" ref={overlayRef} aria-hidden="true" />;
};

export const HeroTitleFireflies: React.FC = () => <HeroTitleCreature variant="firefly" />;
export const HeroTitleButterflies: React.FC = () => <HeroTitleCreature variant="butterfly" />;
