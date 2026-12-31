/* 自定义 Web 首页舞台共享工具：滚动管线、随机种子、画布与派生数值唯一实现，供八套场景主题共用 */

export type SkyStops = Array<[[number, number, number], [number, number, number], [number, number, number]]>;
export type SeaStops = SkyStops;
export type HazeStops = Array<[number, number, number]>;

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const smoothstep = (w: number) => w * w * (3 - 2 * w);

/** 带种子的伪随机：刷新后舞台形态稳定 */
export function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 触屏端判定：用于关闭指针跟随动画与压低画布分辨率，Web / 桌面细指针零影响 */
export const isCoarsePointer = (): boolean => window.matchMedia('(pointer: coarse)').matches;

/** 全屏画布统一缩放：按 dpr 上限设置像素尺寸并重置变换，返回复用的 2D 上下文 */
export function sizeCanvas(canvas: HTMLCanvasElement | null, dprCap = 2): CanvasRenderingContext2D | null {
  if (!canvas) return null;
  const w = window.innerWidth;
  const h = window.innerHeight;
  /* 触屏端画布按 1x 像素分配，避免 5–6 张全屏画布同时撑爆移动端 GPU 瓦片预算 */
  const effectiveCap = isCoarsePointer() ? Math.min(dprCap, 1) : dprCap;
  const dpr = Math.min(window.devicePixelRatio || 1, effectiveCap);
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  const ctx = canvas.getContext('2d');
  ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

/** 与 setSkyVars 写入精度完全一致的派生数值（供舞台 JS 直接计算，避免逐帧 getComputedStyle 回读） */
export const warmthAt = (c: number, skyLength: number) => parseFloat(clamp(c / (skyLength - 2 + 0.4), 0, 1).toFixed(3));
export const daylightAt = (c: number) => ({
  sunlit: parseFloat(clamp(1 - Math.abs(c - 2) / 2.2, 0.18, 1).toFixed(3)),
  gold: parseFloat((clamp((c - 2.1) / 1.5, 0, 1) * clamp((4.2 - c) / 1.2, 0, 1)).toFixed(3)),
  night: parseFloat(clamp((c - 3.1) / 0.9, 0, 1).toFixed(3)),
});
export const warpAt = (c: number) => parseFloat(clamp((c - 2.9) / 1.1, 0, 1).toFixed(3));
export const stormAt = (c: number) => parseFloat(clamp(c < 3 ? .18 + c * .275 : .99 - (c - 3) * .90, 0, 1).toFixed(3));
export const clearAt = (c: number) => parseFloat(clamp((c - 3) / 1, 0, 1).toFixed(3));
export const bloomAt = (c: number) => parseFloat(clamp(c < 2 ? .15 + c * .42 : (c < 3.2 ? 1 : 1 - (c - 3.2) * .58), 0, 1).toFixed(3));
export const warmAt = (c: number) => parseFloat(clamp((c - 3) / 1, 0, 1).toFixed(3));
export const rainAt = (c: number) => ({
  rain: parseFloat((c < 3.1 ? (1 - c * .08) : clamp(1 - (c - 3.1) * .48, .33, 1)).toFixed(3)),
  dusk: parseFloat(clamp((c - 3.0) / 1.0, 0, 1).toFixed(3)),
});

/** 实际滚动容器：WebLayout / MobileLayout 的 <main>；舞台挂在 .mobile-shell 下时回退查同容器内的 main */
export function getScroller(origin: Element | null): HTMLElement | null {
  return (origin?.closest('main') as HTMLElement | null)
    ?? (origin?.closest('.web-home, .mobile-shell')?.querySelector('main') as HTMLElement | null)
    ?? null;
}

/** 场景主题根容器：Web 首页 .web-home、桌面背景层与手机端 .mobile-shell 共用同一套 --lf-* 令牌 */
export function getSceneRoot(origin: Element | null): HTMLElement | null {
  return (origin?.closest('.mobile-scene-backdrop, .web-home, .mobile-shell, .desktop-scene-backdrop') as HTMLElement | null) ?? null;
}

/** 章节几何所在容器：手机端隔离宿主不含章节节点，章节位于 .mobile-shell 的 <main> 内 */
export function getChapterContainer(root: HTMLElement | null): HTMLElement | null {
  return root?.classList.contains('mobile-scene-backdrop')
    ? (root.closest('.mobile-shell') as HTMLElement | null)
    : root;
}

export interface ChapterMetrics {
  sections: HTMLElement[];
  tops: number[];
  heights: number[];
}

interface ChapterCache {
  metrics: ChapterMetrics;
  dirty: boolean;
  initialized: boolean;
  /** 几何失效回调：章节尺寸变化时除置脏外即时请求一次重算，供共享视差管线消除过期几何 */
  onInvalidate?: () => void;
  ro: ResizeObserver | null;
  mo: MutationObserver | null;
}

const chapterCaches = new WeakMap<HTMLElement, ChapterCache>();

const sameSections = (a: HTMLElement[], b: HTMLElement[]) => a.length === b.length && a.every((el, i) => el === b[i]);

/** 仅在章节节点列表变化时重建监听，避免 ResizeObserver 初次回调造成反复失效 */
function observeChapterCache(chapterRoot: HTMLElement, cache: ChapterCache): void {
  cache.ro?.disconnect();
  cache.mo?.disconnect();
  cache.ro = null;
  cache.mo = null;
  const scroller = getScroller(chapterRoot);
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => {
      cache.dirty = true;
      cache.onInvalidate?.();
    });
    if (scroller) ro.observe(scroller);
    cache.metrics.sections.forEach((s) => ro.observe(s));
    cache.ro = ro;
  }
  if (typeof MutationObserver !== 'undefined') {
    const mo = new MutationObserver((records) => {
      if (records.some((r) => r.type === 'childList')) cache.dirty = true;
    });
    mo.observe(chapterRoot, { childList: true, subtree: true });
    cache.mo = mo;
  }
}

/* 桌面端背景层无 Web 章节节点：雪境 / 晨曦 / 听海固定呈现终章氛围，Web / 手机端不受影响 */
const DESKTOP_FINAL_CHAPTER_THEMES = new Set(['snowmirror', 'daybreak', 'seawatch']);
/* 手机端 4 套滚动变色主题同样采用固定终章天幕，避免逐帧全屏渐变重绘引发部分内核合成层闪烁 */
const MOBILE_FIXED_SKY_THEMES = new Set(['lumina', 'snowmirror', 'daybreak', 'seawatch']);
const mobileFixedSkyThemes = new WeakMap<HTMLElement, string>();

/** 缓存章节节点与几何：RO 监听章节/滚动容器尺寸变化，MO 兜底手机端懒加载与资讯展开 */
export function getChapterMetrics(root: HTMLElement): ChapterMetrics {
  if (root.classList.contains('desktop-scene-backdrop')
    && DESKTOP_FINAL_CHAPTER_THEMES.has(document.documentElement.getAttribute('data-scene-theme') ?? '')) {
    /* 与五段 SKY 终章下标 4 对齐：chapterFloat 在此几何下恒返回 4 */
    const h = window.innerHeight;
    return {
      sections: [root, root, root, root, root],
      tops: [0, 0, 0, 0, 0],
      heights: [0, 0, 0, 0, h],
    };
  }
  let cache = chapterCaches.get(root);
  if (!cache) {
    cache = {
      metrics: { sections: [], tops: [], heights: [] },
      dirty: true,
      initialized: false,
      ro: null,
      mo: null,
    };
    chapterCaches.set(root, cache);
  }
  if (cache.dirty) {
    const chapterRoot = getChapterContainer(root) ?? root;
    const sections = Array.from(chapterRoot.querySelectorAll<HTMLElement>('.lf-chapter'));
    if (!cache.initialized || !sameSections(cache.metrics.sections, sections)) {
      cache.metrics = {
        sections,
        tops: sections.map((s) => s.offsetTop),
        heights: sections.map((s) => s.offsetHeight),
      };
      observeChapterCache(chapterRoot, cache);
      cache.initialized = true;
    } else {
      cache.metrics.tops = sections.map((s) => s.offsetTop);
      cache.metrics.heights = sections.map((s) => s.offsetHeight);
    }
    cache.dirty = false;
  }
  return cache.metrics;
}

/** 注册几何失效回调：传 null 注销。须在 getChapterMetrics 至少调用一次（缓存已建）之后使用 */
export function setChapterMetricsListener(root: HTMLElement, listener: (() => void) | null): void {
  const cache = chapterCaches.get(root);
  if (cache) cache.onInvalidate = listener ?? undefined;
}

/** 章节节点：保持旧调用签名，内部复用缓存 */
export function getChapters(root: HTMLElement): HTMLElement[] {
  return getChapterMetrics(root).sections;
}

/* ── 章节文字滚动视差共享管线：八套场景主题共用同一实现，随 SceneStage 挂载，不随主题切换重建 ── */

export interface TextParallaxCache {
  par: Map<HTMLElement, string>;
  rev: Map<HTMLElement, string>;
}

export function createTextParallaxCache(): TextParallaxCache {
  return { par: new Map(), rev: new Map() };
}

/** 单帧更新：几何全部取自 getChapterMetrics 缓存，值未变化不写，与萤森原实现公式一致 */
export function updateTextParallax(metrics: ChapterMetrics, y: number, vh: number, cache: TextParallaxCache): void {
  const { sections, tops, heights } = metrics;
  for (let i = 0; i < sections.length; i++) {
    const sec = sections[i];
    const rel = clamp((y + vh / 2 - (tops[i] + heights[i] / 2)) / vh, -1, 1);
    const par = `${(rel * 30).toFixed(1)}px`;
    const parRev = `${(-rel * 22).toFixed(1)}px`;
    if (cache.par.get(sec) !== par) {
      cache.par.set(sec, par);
      sec.style.setProperty('--lf-par', par);
    }
    if (cache.rev.get(sec) !== parRev) {
      cache.rev.set(sec, parRev);
      sec.style.setProperty('--lf-par-rev', parRev);
    }
  }
}

/** 卸载 / reduced-motion 时清理各章节上的内联视差变量与缓存，保证切走主题后无残留偏移 */
export function clearTextParallax(root: HTMLElement, cache: TextParallaxCache): void {
  const chapterRoot = getChapterContainer(root) ?? root;
  chapterRoot.querySelectorAll<HTMLElement>('.lf-chapter').forEach((sec) => {
    sec.style.removeProperty('--lf-par');
    sec.style.removeProperty('--lf-par-rev');
  });
  cache.par.clear();
  cache.rev.clear();
}

/** 连续章节浮点进度，与两主题参考页同一公式；接受缓存几何以避免逐帧布局读 */
export function chapterFloat(input: HTMLElement[] | ChapterMetrics, top: number, viewHeight: number): number {
  const sections = Array.isArray(input) ? input : input.sections;
  const tops = Array.isArray(input) ? null : input.tops;
  const heights = Array.isArray(input) ? null : input.heights;
  const mid = top + viewHeight / 2;
  for (let i = 0; i < sections.length; i++) {
    const t = tops ? tops[i] : sections[i].offsetTop;
    const h = heights ? heights[i] : sections[i].offsetHeight;
    if (mid < t + h) return clamp(i + (mid - t) / h - 0.5, 0, sections.length - 1);
  }
  return Math.max(0, sections.length - 1);
}

const mix = (a: number, b: number, t: number) => Math.round(a + (b - a) * t);

export interface SkyVarOptions {
  /** 星点密度随章节变化：rise 从基准增至 1；fade 随日出从基准渐隐至 0 */
  starsMode?: 'rise' | 'fade';
  /** 是否写入 --lf-warmth（0 冷夜 → 1 日出，驱动晨曦受光面与光束强度） */
  warmth?: boolean;
  /** 听海：海面三色随章节插值写入 --lf-sea-1/2/3 */
  sea?: SeaStops;
  /** 听海：写入 --lf-sunlit / --lf-gold / --lf-night（日照 / 暮色 / 夜色） */
  daylight?: boolean;
  /** 遨游：写入 --lf-warp（终章星场跃迁强度） */
  warp?: boolean;
  /** 风暴：写入 --lf-storm（风暴强度）与 --lf-clear（终章雨霁） */
  storm?: boolean;
  /** 繁花：写入 --lf-bloom（花海繁盛度）与 --lf-warm（终章薄金暖阳） */
  bloom?: boolean;
  /** 江南：写入 --lf-rain / --lf-dusk（雨量与暮色） */
  rain?: boolean;
}

/** 按章节插值写入天幕 / 雾色 / 星点密度；返回本帧色彩指纹以避免重复写样式 */
export function setSkyVars(
  root: HTMLElement,
  c: number,
  sky: SkyStops,
  haze: HazeStops,
  starBase: number,
  lastKey: string,
  options: SkyVarOptions = {},
): string {
  /* 手机端固定终章天幕：每套主题只写一次，滚动时不再逐帧重绘全屏天幕 / 雾色渐变 */
  if (root.classList.contains('mobile-scene-backdrop')) {
    const theme = root.dataset.sceneTheme ?? '';
    if (MOBILE_FIXED_SKY_THEMES.has(theme)) {
      if (mobileFixedSkyThemes.get(root) === theme && lastKey !== '') return lastKey;
      c = sky.length - 2;
      mobileFixedSkyThemes.set(root, theme);
    }
  }
  const i = Math.min(Math.floor(c), sky.length - 2);
  const t = clamp(c - i, 0, 1);
  const out: string[] = [];
  for (let k = 0; k < 3; k++) {
    out.push(`rgb(${mix(sky[i][k][0], sky[i + 1][k][0], t)},${mix(sky[i][k][1], sky[i + 1][k][1], t)},${mix(sky[i][k][2], sky[i + 1][k][2], t)})`);
  }
  const sea: string[] = [];
  if (options.sea) {
    for (let k = 0; k < 3; k++) {
      const s: number[] = [];
      for (let j = 0; j < 3; j++) s.push(mix(options.sea[i][k][j], options.sea[i + 1][k][j], t));
      sea.push(`rgb(${s.join(',')})`);
    }
  }
  const hz: number[] = [];
  for (let h = 0; h < 3; h++) hz.push(mix(haze[i][h], haze[i + 1][h], t));
  const stars = options.starsMode === 'fade'
    ? starBase * (1 - clamp(c / (sky.length - 2), 0, 1))
    : starBase + (1 - starBase) * c / (sky.length - 1);
  const warmth = options.warmth ? warmthAt(c, sky.length) : null;
  const day = options.daylight ? daylightAt(c) : null;
  const warp = options.warp ? warpAt(c) : null;
  const stormStrength = options.storm ? stormAt(c) : null;
  const clear = options.storm ? clearAt(c) : null;
  const bloomDensity = options.bloom ? bloomAt(c) : null;
  const warm = options.bloom ? warmAt(c) : null;
  const rainState = options.rain ? rainAt(c) : null;
  const starsStr = stars.toFixed(3);
  const key = out.join('|') + '|' + hz.join(',') + '|' + starsStr
    + (warmth === null ? '' : '|' + warmth.toFixed(3))
    + (sea.length ? '|' + sea.join('|') : '')
    + (day === null ? '' : '|' + day.sunlit.toFixed(3) + day.gold.toFixed(3) + day.night.toFixed(3))
    + (warp === null ? '' : '|' + warp.toFixed(3))
    + (stormStrength === null ? '' : '|' + stormStrength.toFixed(3) + clear!.toFixed(3))
    + (bloomDensity === null ? '' : '|' + bloomDensity.toFixed(3) + warm!.toFixed(3))
    + (rainState === null ? '' : '|' + rainState.rain.toFixed(3) + rainState.dusk.toFixed(3));
  if (key === lastKey) return lastKey;
  root.style.setProperty('--lf-sky-1', out[0]);
  root.style.setProperty('--lf-sky-2', out[1]);
  root.style.setProperty('--lf-sky-3', out[2]);
  /* 三通道独立数值：避免部分浏览器对 rgba(var(逗号三元组), α) 逐帧替换的解析异常 */
  root.style.setProperty('--lf-haze-r', String(hz[0]));
  root.style.setProperty('--lf-haze-g', String(hz[1]));
  root.style.setProperty('--lf-haze-b', String(hz[2]));
  root.style.setProperty('--lf-stars', starsStr);
  if (warmth !== null) root.style.setProperty('--lf-warmth', warmth.toFixed(3));
  if (sea.length) sea.forEach((value, index) => root.style.setProperty(`--lf-sea-${index + 1}`, value));
  if (day !== null) {
    root.style.setProperty('--lf-sunlit', day.sunlit.toFixed(3));
    root.style.setProperty('--lf-gold', day.gold.toFixed(3));
    root.style.setProperty('--lf-night', day.night.toFixed(3));
  }
  if (warp !== null) root.style.setProperty('--lf-warp', warp.toFixed(3));
  if (stormStrength !== null) {
    root.style.setProperty('--lf-storm', stormStrength.toFixed(3));
    root.style.setProperty('--lf-clear', clear!.toFixed(3));
  }
  if (bloomDensity !== null) {
    root.style.setProperty('--lf-bloom', bloomDensity.toFixed(3));
    root.style.setProperty('--lf-warm', warm!.toFixed(3));
  }
  if (rainState !== null) {
    root.style.setProperty('--lf-rain', rainState.rain.toFixed(3));
    root.style.setProperty('--lf-dusk', rainState.dusk.toFixed(3));
  }
  return key;
}

/** 风暴同款鼠标跟随：平滑视差位移写入舞台根元素，桌面 / Web / 手机端共用同一实现 */
export function attachPointerParallax(stage: HTMLElement | null): () => void {
  if (!stage || isCoarsePointer()) return () => {};
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let tx = 0;
  let ty = 0;
  let x = 0;
  let y = 0;
  let raf = 0;
  let last = 0;
  const frame = (now: number) => {
    const dt = last ? Math.min((now - last) / 1000, .05) : .016;
    last = now;
    const k = Math.min(1, dt * 4);
    x += (tx - x) * k;
    y += (ty - y) * k;
    stage.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(1.05)`;
    if (Math.abs(tx - x) > .1 || Math.abs(ty - y) > .1) {
      raf = window.requestAnimationFrame(frame);
    } else {
      raf = 0;
      last = 0;
    }
  };
  const start = () => {
    if (!raf && !reduced.matches && !document.hidden) raf = window.requestAnimationFrame(frame);
  };
  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    tx = -((e.clientX / window.innerWidth - .5) * 2) * window.innerWidth * .018;
    ty = -((e.clientY / window.innerHeight - .5) * 2) * window.innerHeight * .012;
    start();
  };
  const onLeave = () => { tx = 0; ty = 0; start(); };
  const onMotion = () => {
    if (reduced.matches) {
      if (raf) { window.cancelAnimationFrame(raf); raf = 0; }
      stage.style.transform = '';
      x = y = tx = ty = 0;
    }
  };
  const onVisibility = () => { if (!document.hidden) start(); };
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  document.addEventListener('pointerleave', onLeave);
  window.addEventListener('blur', onLeave);
  document.addEventListener('visibilitychange', onVisibility);
  reduced.addEventListener?.('change', onMotion);
  return () => {
    if (raf) window.cancelAnimationFrame(raf);
    stage.style.transform = '';
    window.removeEventListener('pointermove', onPointerMove);
    document.removeEventListener('pointerleave', onLeave);
    window.removeEventListener('blur', onLeave);
    document.removeEventListener('visibilitychange', onVisibility);
    reduced.removeEventListener?.('change', onMotion);
  };
}

/** 舞台卸载时清除写入根元素的内联变量，避免切主题后残留覆盖 CSS 令牌 */
export function clearStageVars(root: HTMLElement): void {
  [
    '--lf-sky-1', '--lf-sky-2', '--lf-sky-3', '--lf-haze-r', '--lf-haze-g', '--lf-haze-b', '--lf-stars', '--lf-warmth',
    '--lf-sea-1', '--lf-sea-2', '--lf-sea-3', '--lf-sunlit', '--lf-gold', '--lf-night', '--lf-warp',
    '--lf-storm', '--lf-clear', '--lf-flash', '--lf-bloom', '--lf-warm', '--lf-rain', '--lf-dusk',
    '--lf-moon-x', '--lf-moon-y', '--lf-chapter-float',
  ].forEach((name) => root.style.removeProperty(name));
}
