/* 自定义 Web 首页舞台共享工具：滚动管线与随机种子唯一实现，供萤森 / 雪镜 / 晨曦 / 听海 / 遨游 / 风暴 / 繁花 / 江南舞台共用 */

export type SkyStops = Array<[[number, number, number], [number, number, number], [number, number, number]]>;
export type SeaStops = SkyStops;
export type HazeStops = Array<[number, number, number]>;

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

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

/** 实际滚动容器：WebLayout / MobileLayout 的 <main>；舞台挂在 .mobile-shell 下时回退查同容器内的 main */
export function getScroller(origin: Element | null): HTMLElement | null {
  return (origin?.closest('main') as HTMLElement | null)
    ?? (origin?.closest('.web-home, .mobile-shell')?.querySelector('main') as HTMLElement | null)
    ?? null;
}

/** 场景主题根容器：Web 首页 .web-home 与手机端 .mobile-shell 共用同一套 --lf-* 令牌 */
export function getSceneRoot(origin: Element | null): HTMLElement | null {
  return (origin?.closest('.web-home, .mobile-shell') as HTMLElement | null) ?? null;
}

/** 章节节点：手机端首页为懒加载，舞台挂载时章节可能尚未渲染，故按帧实时查询 */
export function getChapters(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>('.lf-chapter'));
}

/** 连续章节浮点进度，与两主题参考页同一公式 */
export function chapterFloat(sections: HTMLElement[], top: number, viewHeight: number): number {
  const mid = top + viewHeight / 2;
  for (let i = 0; i < sections.length; i++) {
    const s = sections[i];
    const t = s.offsetTop;
    const h = s.offsetHeight;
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
  const warmth = options.warmth ? clamp(c / (sky.length - 2 + 0.4), 0, 1) : null;
  const sunlit = options.daylight ? clamp(1 - Math.abs(c - 2) / 2.2, 0.18, 1) : null;
  const gold = options.daylight ? clamp((c - 2.1) / 1.5, 0, 1) * clamp((4.2 - c) / 1.2, 0, 1) : null;
  const night = options.daylight ? clamp((c - 3.1) / 0.9, 0, 1) : null;
  const warp = options.warp ? clamp((c - 2.9) / 1.1, 0, 1) : null;
  const stormStrength = options.storm ? clamp(c < 3 ? .18 + c * .275 : .99 - (c - 3) * .90, 0, 1) : null;
  const clear = options.storm ? clamp((c - 3) / 1, 0, 1) : null;
  const bloomDensity = options.bloom ? clamp(c < 2 ? .15 + c * .42 : (c < 3.2 ? 1 : 1 - (c - 3.2) * .58), 0, 1) : null;
  const warm = options.bloom ? clamp((c - 3) / 1, 0, 1) : null;
  const key = out.join('|') + '|' + hz.join(',') + '|' + stars.toFixed(3)
    + (warmth === null ? '' : '|' + warmth.toFixed(3))
    + (sea.length ? '|' + sea.join('|') : '')
    + (night === null ? '' : '|' + sunlit!.toFixed(3) + gold!.toFixed(3) + night.toFixed(3))
    + (warp === null ? '' : '|' + warp.toFixed(3))
    + (stormStrength === null ? '' : '|' + stormStrength.toFixed(3) + clear!.toFixed(3))
    + (bloomDensity === null ? '' : '|' + bloomDensity.toFixed(3) + warm!.toFixed(3));
  if (key === lastKey) return lastKey;
  root.style.setProperty('--lf-sky-1', out[0]);
  root.style.setProperty('--lf-sky-2', out[1]);
  root.style.setProperty('--lf-sky-3', out[2]);
  root.style.setProperty('--lf-haze', hz.join(','));
  root.style.setProperty('--lf-stars', stars.toFixed(3));
  if (warmth !== null) root.style.setProperty('--lf-warmth', warmth.toFixed(3));
  if (sea.length) sea.forEach((value, index) => root.style.setProperty(`--lf-sea-${index + 1}`, value));
  if (sunlit !== null) {
    root.style.setProperty('--lf-sunlit', sunlit.toFixed(3));
    root.style.setProperty('--lf-gold', gold!.toFixed(3));
    root.style.setProperty('--lf-night', night!.toFixed(3));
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
  return key;
}

/** 舞台卸载时清除写入根元素的内联变量，避免切主题后残留覆盖 CSS 令牌 */
export function clearStageVars(root: HTMLElement): void {
  [
    '--lf-sky-1', '--lf-sky-2', '--lf-sky-3', '--lf-haze', '--lf-stars', '--lf-warmth',
    '--lf-sea-1', '--lf-sea-2', '--lf-sea-3', '--lf-sunlit', '--lf-gold', '--lf-night', '--lf-warp',
    '--lf-storm', '--lf-clear', '--lf-flash', '--lf-bloom', '--lf-warm', '--lf-rain', '--lf-dusk',
    '--lf-moon-x', '--lf-moon-y', '--lf-chapter-float',
  ].forEach((name) => root.style.removeProperty(name));
}
