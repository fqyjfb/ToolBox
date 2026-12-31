import { useEffect } from 'react';

/**
 * 雪境序章及各章文字的字形级积雪与除雪（主标题 / 副标题 / 导语）。
 * 顶边检测与积雪轮廓算法改编自 nnikolajev/snow-letters（MIT），
 * 并补充雪镜容器的 hoverDig 拨散、clickShake 震落与缓慢复积；
 * 积雪深度按字号亚线性自适应，只在除雪后的恢复期驱动 rAF，空闲时零帧开销。
 */

const CANVAS_CLASS = 'lf-snow-letters-canvas';
const SELECTOR = [
  '.lf-hero__title',
  '.lf-hero__latin',
  '.lf-hero__tagline',
  '.lf-chapter h2',
  '.lf-chapter .lf-lead',
].join(', ');
/* 桌面端首页：仅时间文字用字形级积雪；卡片 / 搜索框积雪由 SnowfallController 的 snow.min.js 承载 */
const DESKTOP_GLYPH_SELECTOR = '.home-clock__time, .home-clock__meta';
const DIG_RADIUS = 18;
const SHAKE_FACTOR = 0.56;
const DIG_COOLDOWN = 0.8;
const REGROW_SPEED = 1.1;

interface GlyphChar {
  ch: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Segment {
  start: number;
  end: number;
  overlap: number;
}

interface SnowField {
  host: HTMLElement;
  canvas: HTMLCanvasElement;
  scale: number;
  step: number;
  thickness: number;
  tops: Float32Array;
  target: Float32Array;
  depth: Float32Array;
  cooldown: Float32Array;
  segments: Segment[];
  dirty: boolean;
}

interface SnowHeroLettersProps {
  /** 与 SceneStage 一致：移动端降低离屏采样分辨率 */
  densityScale?: number;
  /** 桌面端首页模式：仅作用于首页时间文字 */
  desktop?: boolean;
}

function readFont(cs: CSSStyleDeclaration): string {
  return `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
}

/** 字号越大占比越低，避免大标题出现厚重雪块；小字号保留足够可见度 */
function adaptiveThickness(fontSize: number): number {
  return Math.max(1.8, Math.min(fontSize * 0.192, 2.04 * (fontSize / 16) ** 0.68));
}

/** 逐字定位以兼容多行折行与任意 letter-spacing，返回每列字形顶边（CSS px，NaN 为空白列） */
function measureTopEdge(
  chars: GlyphChar[],
  font: string,
  originX: number,
  originY: number,
  width: number,
  height: number,
  pad: number,
  ascent: number,
  scale: number,
): Float32Array | null {
  const off = document.createElement('canvas');
  off.width = Math.ceil(width * scale);
  off.height = Math.ceil(height * scale);
  const ctx = off.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.scale(scale, scale);
  ctx.font = font;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#000';
  for (const c of chars) {
    ctx.fillText(c.ch, c.left - originX + pad, c.top - originY + pad + ascent);
  }
  const { data } = ctx.getImageData(0, 0, off.width, off.height);
  const tops = new Float32Array(off.width);
  tops.fill(NaN);
  for (let x = 0; x < off.width; x++) {
    for (let y = 0; y < off.height; y++) {
      if (data[(y * off.width + x) * 4 + 3] > 110) {
        tops[x] = y / scale;
        break;
      }
    }
  }
  return tops;
}

/** 由逐字位置构建该元素的字形积雪层 */
function buildSnowField(
  host: HTMLElement,
  canvas: HTMLCanvasElement,
  chars: GlyphChar[],
  cs: CSSStyleDeclaration,
  bounds: { minX: number; minY: number; maxX: number; maxY: number },
  hostRect: DOMRect,
  densityScale: number,
): SnowField | null {
  const fontSize = parseFloat(cs.fontSize);
  const thickness = adaptiveThickness(fontSize);
  if (!fontSize || !thickness) return null;
  const font = readFont(cs);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.font = font;
  const ascent = Math.max(
    ctx.measureText('汉').fontBoundingBoxAscent || 0,
    ctx.measureText('A').fontBoundingBoxAscent || 0,
  ) || fontSize * 0.88;

  const pad = Math.ceil(Math.max(thickness * 1.5, fontSize * 0.3));
  const originX = bounds.minX;
  const originY = bounds.minY;
  const width = Math.ceil(bounds.maxX - originX) + pad * 2;
  const height = Math.ceil(bounds.maxY - originY) + pad * 2;
  const scale = Math.min(window.devicePixelRatio || 1, densityScale < 1 ? 1.25 : 2);
  const tops = measureTopEdge(chars, font, originX, originY, width, height, pad, ascent, scale);
  if (!tops) return null;

  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  canvas.style.left = `${originX - hostRect.left - pad}px`;
  canvas.style.top = `${originY - hostRect.top - pad}px`;

  const n = tops.length;
  const step = 1 / scale;
  const target = new Float32Array(n);
  const slopeSpan = Math.max(2, Math.round(scale * 2));
  for (let i = 0; i < n; i++) {
    const top = tops[i];
    if (Number.isNaN(top)) continue;
    const left = tops[Math.max(0, i - slopeSpan)];
    const right = tops[Math.min(n - 1, i + slopeSpan)];
    const slope = Number.isNaN(left) || Number.isNaN(right) ? 3 : Math.abs(right - left) / (2 * slopeSpan * step);
    const flatness = 1 / (1 + slope * slope * 1.5);
    const lump = 0.85 + 0.15 * Math.sin(i * step * 0.9) * Math.sin(i * step * 0.37);
    target[i] = thickness * (0.12 + 0.88 * flatness) * lump;
  }

  const maxDrop = Math.max(2, Math.min(thickness * 0.45, fontSize * 0.1));
  const radius = Math.max(1, Math.round(scale * 1.5));
  const segments: Segment[] = [];
  let i = 0;
  while (i < n) {
    if (Number.isNaN(tops[i])) {
      i++;
      continue;
    }
    const start = i++;
    let highest = tops[start];
    let lowest = highest;
    while (i < n && Math.abs(tops[i] - tops[i - 1]) <= maxDrop) {
      highest = Math.min(highest, tops[i]);
      lowest = Math.max(lowest, tops[i]);
      i++;
    }
    const end = i - 1;
    const columns = i - start;
    const ledgeWidth = columns * step;
    const depthLimit = (ledgeWidth * ledgeWidth) / (fontSize * 0.18);
    const narrow = depthLimit < thickness;
    if (ledgeWidth < 2 || (narrow && lowest - highest > ledgeWidth)) continue;

    const overlap = Math.min(thickness * 0.35, ledgeWidth * 0.18);
    for (let j = start; j <= end; j++) {
      const centerWeight = narrow ? Math.sin((Math.PI * (j - start + 0.5)) / columns) : 1;
      target[j] = Math.min(target[j], depthLimit) * centerWeight;
    }
    for (let j = start; j <= end; j++) {
      let sum = 0;
      let count = 0;
      for (let k = Math.max(start, j - radius); k <= Math.min(end, j + radius); k++) {
        if (Math.abs(tops[k] - tops[j]) > maxDrop) continue;
        sum += tops[k] - target[k];
        count++;
      }
      const surface = Math.min(tops[j], Math.max(tops[j] - depthLimit, sum / count));
      target[j] = Math.max(0, tops[j] - surface);
    }
    segments.push({ start, end, overlap });
  }

  return {
    host,
    canvas,
    scale,
    step,
    thickness,
    tops,
    target,
    depth: new Float32Array(target),
    cooldown: new Float32Array(n),
    segments,
    dirty: false,
  };
}

function drawField(field: SnowField): void {
  const { canvas, scale, step, tops, depth, segments, thickness } = field;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, canvas.width / scale, canvas.height / scale);
  if (!segments.length) return;
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = 'rgba(40, 70, 120, 0.45)';
  ctx.shadowBlur = Math.min(1.5, thickness * 0.35);
  ctx.shadowOffsetY = Math.min(0.5, thickness * 0.15);

  const radius = Math.max(1, Math.round(scale * 1.5));
  for (const seg of segments) {
    let hasSnow = false;
    for (let j = seg.start; j <= seg.end; j++) {
      if (depth[j] > 0.25) {
        hasSnow = true;
        break;
      }
    }
    if (!hasSnow) continue;
    ctx.beginPath();
    ctx.moveTo(seg.start * step, tops[seg.start] + Math.min(seg.overlap, depth[seg.start] * 0.5) * 0.3);
    for (let j = seg.start; j <= seg.end; j++) {
      let sum = 0;
      let count = 0;
      for (let k = Math.max(seg.start, j - radius); k <= Math.min(seg.end, j + radius); k++) {
        sum += depth[k];
        count++;
      }
      ctx.lineTo(j * step, tops[j] - sum / count);
    }
    ctx.lineTo(seg.end * step, tops[seg.end] + Math.min(seg.overlap, depth[seg.end] * 0.5) * 0.3);
    for (let j = seg.end; j >= seg.start; j--) {
      ctx.lineTo(j * step, tops[j] + Math.min(seg.overlap, depth[j] * 0.5));
    }
    ctx.closePath();
    ctx.fill();
  }
}

/** 悬停拨散：仅影响笔划顶缘附近的雪层 */
function digField(field: SnowField, x: number, y: number, strength: number): void {
  const { tops, depth, cooldown, step } = field;
  let changed = false;
  const radius = DIG_RADIUS;
  const from = Math.max(0, Math.floor((x - radius) / step));
  const to = Math.min(depth.length - 1, Math.ceil((x + radius) / step));
  for (let j = from; j <= to; j++) {
    const d = depth[j];
    if (d < 0.3 || Number.isNaN(tops[j])) continue;
    const surface = tops[j] - d;
    if (y < surface - radius * 0.6 || y > surface + radius * 0.5) continue;
    const cx = (j + 0.5) * step;
    const weight = 1 - Math.abs(cx - x) / (radius + 1);
    if (weight <= 0) continue;
    depth[j] = Math.max(0, d - Math.min(d, (0.6 + d * 0.25) * weight * strength));
    cooldown[j] = DIG_COOLDOWN;
    changed = true;
  }
  if (changed) field.dirty = true;
}

/** 点击震落：按雪镜 _shakePile 的团簇比例削减积雪 */
function shakeField(field: SnowField, x: number): void {
  const { depth, cooldown, step } = field;
  const n = depth.length;
  const clusters = Math.max(1, Math.min(6, Math.round(n / 28)));
  const spread = Math.max(3, Math.round(n / (clusters * 4)));
  for (let c = 0; c < clusters; c++) {
    const center = clusters === 1
      ? Math.round(x / step)
      : Math.max(0, Math.min(n - 1, Math.round(x / step + (Math.random() - 0.5) * n * 0.6)));
    for (let j = Math.max(0, center - spread); j <= Math.min(n - 1, center + spread); j++) {
      if (depth[j] < 0.3) continue;
      depth[j] *= 1 - SHAKE_FACTOR;
      cooldown[j] = DIG_COOLDOWN;
      field.dirty = true;
    }
  }
}

/** 雪镜序章与各章文字积雪：仅在雪镜主题挂载，卸载时完整移除 canvas、监听与 rAF */
const SnowHeroLetters: React.FC<SnowHeroLettersProps> = ({ densityScale = 1, desktop = false }) => {
  useEffect(() => {
    const reducedMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
    let disposed = false;
    let raf = 0;
    let lastTs = 0;
    let measureTimer = 0;
    let resizeObs: ResizeObserver | null = null;
    let visibilityObserver: IntersectionObserver | null = null;
    const visibleHosts = new Set<HTMLElement>();
    const fields = new Map<HTMLElement, SnowField>();
    const listeners = new Map<HTMLElement, () => void>();

    const wake = () => {
      if (!raf && !disposed) raf = requestAnimationFrame(frame);
    };

    const frame = (ts: number) => {
      raf = 0;
      if (disposed || !visibleHosts.size || reducedMQ.matches) {
        lastTs = 0;
        return;
      }
      const dt = lastTs ? Math.min(0.05, (ts - lastTs) / 1000) : 1 / 60;
      lastTs = ts;
      let active = false;
      for (const field of fields.values()) {
        if (!visibleHosts.has(field.host)) continue;
        const { depth, target, cooldown } = field;
        let dirty = false;
        for (let j = 0; j < depth.length; j++) {
          if (cooldown[j] > 0) {
            cooldown[j] = Math.max(0, cooldown[j] - dt);
            if (depth[j] < target[j] - 0.25) active = true;
            continue;
          }
          const gap = target[j] - depth[j];
          if (gap > 0.25) {
            depth[j] += gap * Math.min(1, dt * REGROW_SPEED);
            active = true;
            dirty = true;
          }
        }
        if (dirty || field.dirty) {
          drawField(field);
          field.dirty = false;
        }
      }
      if (active) raf = requestAnimationFrame(frame);
      else lastTs = 0;
    };

    /** 集中读字形位置后再集中写 canvas，避免多元素逐项读写触发同步布局 */
    const measureAll = () => {
      measureTimer = 0;
      if (disposed || reducedMQ.matches) return;
      const jobs: {
        host: HTMLElement;
        field: SnowField;
        chars: GlyphChar[];
        cs: CSSStyleDeclaration;
        bounds: { minX: number; minY: number; maxX: number; maxY: number };
        hostRect: DOMRect;
      }[] = [];
      const range = document.createRange();
      for (const [host, field] of fields) {
        const textNode = Array.from(host.childNodes).find(
          (node): node is Text => node.nodeType === Node.TEXT_NODE && Boolean(node.textContent?.trim()),
        );
        if (!textNode?.textContent) continue;
        const chars: GlyphChar[] = [];
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (let i = 0; i < textNode.data.length; i++) {
          const ch = textNode.data[i];
          if (!/\S/.test(ch)) continue;
          range.setStart(textNode, i);
          range.setEnd(textNode, i + 1);
          const rect = range.getBoundingClientRect();
          if (!rect.width || !rect.height) continue;
          chars.push({ ch, left: rect.left, top: rect.top, width: rect.width, height: rect.height });
          minX = Math.min(minX, rect.left);
          minY = Math.min(minY, rect.top);
          maxX = Math.max(maxX, rect.right);
          maxY = Math.max(maxY, rect.bottom);
        }
        if (chars.length) {
          jobs.push({
            host,
            field,
            chars,
            cs: getComputedStyle(host),
            bounds: { minX, minY, maxX, maxY },
            hostRect: host.getBoundingClientRect(),
          });
        }
      }
      for (const job of jobs) {
        const next = buildSnowField(
          job.host,
          job.field.canvas,
          job.chars,
          job.cs,
          job.bounds,
          job.hostRect,
          densityScale,
        );
        if (next) {
          fields.set(job.host, next);
          drawField(next);
        }
      }
    };

    const scheduleMeasure = () => {
      if (disposed || measureTimer) return;
      measureTimer = window.setTimeout(measureAll, 120);
    };

    const localPoint = (field: SnowField, clientX: number, clientY: number): [number, number] | null => {
      const rect = field.canvas.getBoundingClientRect();
      return [clientX - rect.left, clientY - rect.top];
    };

    const bind = (host: HTMLElement) => {
      const onPointerMove = (e: PointerEvent) => {
        const field = fields.get(host);
        if (!field || reducedMQ.matches) return;
        const strength = e.buttons > 0 ? 1 : e.pointerType === 'mouse' ? 0.4 : 0;
        if (!strength) return;
        const point = localPoint(field, e.clientX, e.clientY);
        if (!point) return;
        digField(field, point[0], point[1], strength);
        wake();
      };
      const onPointerDown = (e: PointerEvent) => {
        const field = fields.get(host);
        if (!field || reducedMQ.matches) return;
        const point = localPoint(field, e.clientX, e.clientY);
        if (!point) return;
        digField(field, point[0], point[1], 1);
        wake();
      };
      const onClick = (e: MouseEvent) => {
        const field = fields.get(host);
        if (!field || reducedMQ.matches) return;
        const point = localPoint(field, e.clientX, e.clientY);
        if (!point) return;
        shakeField(field, point[0]);
        wake();
      };
      host.addEventListener('pointermove', onPointerMove, { passive: true });
      host.addEventListener('pointerdown', onPointerDown, { passive: true });
      host.addEventListener('click', onClick);
      /* 入场动画会改变缩放与字距，动画结束后按最终字形重测 */
      host.addEventListener('animationend', scheduleMeasure);
      listeners.set(host, () => {
        host.removeEventListener('pointermove', onPointerMove);
        host.removeEventListener('pointerdown', onPointerDown);
        host.removeEventListener('click', onClick);
        host.removeEventListener('animationend', scheduleMeasure);
      });
    };

    const stop = () => {
      if (measureTimer) {
        window.clearTimeout(measureTimer);
        measureTimer = 0;
      }
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
      lastTs = 0;
      window.removeEventListener('resize', scheduleMeasure);
      document.fonts?.removeEventListener('loadingdone', scheduleMeasure);
      resizeObs?.disconnect();
      resizeObs = null;
      visibilityObserver?.disconnect();
      visibilityObserver = null;
      visibleHosts.clear();
      for (const remove of listeners.values()) remove();
      listeners.clear();
      for (const field of fields.values()) {
        field.canvas.remove();
        field.host.removeAttribute('data-snow-letters');
      }
      fields.clear();
    };

    const start = () => {
      stop();
      if (disposed || reducedMQ.matches) return;
      const glyphSelector = desktop ? DESKTOP_GLYPH_SELECTOR : SELECTOR;
      const hosts = Array.from(document.querySelectorAll<HTMLElement>(glyphSelector));
      if (!hosts.length) return;
      for (const host of hosts) {
        const canvas = document.createElement('canvas');
        canvas.className = CANVAS_CLASS;
        canvas.setAttribute('aria-hidden', 'true');
        host.setAttribute('data-snow-letters', '');
        host.appendChild(canvas);
        fields.set(host, {
          host,
          canvas,
          scale: 1,
          step: 1,
          thickness: 1,
          tops: new Float32Array(0),
          target: new Float32Array(0),
          depth: new Float32Array(0),
          cooldown: new Float32Array(0),
          segments: [],
          dirty: false,
        });
        bind(host);
      }
      if (typeof ResizeObserver !== 'undefined') {
        resizeObs = new ResizeObserver(scheduleMeasure);
        for (const host of hosts) resizeObs.observe(host);
      }
      for (const host of hosts) visibleHosts.add(host);
      if (typeof IntersectionObserver !== 'undefined') {
        visibilityObserver = new IntersectionObserver((entries) => {
          for (const entry of entries) {
            const host = entry.target as HTMLElement;
            if (entry.isIntersecting) visibleHosts.add(host);
            else visibleHosts.delete(host);
          }
          if (visibleHosts.size) wake();
        }, { rootMargin: '80px 0px' });
        for (const host of hosts) visibilityObserver.observe(host);
      }
      window.addEventListener('resize', scheduleMeasure);
      document.fonts?.addEventListener('loadingdone', scheduleMeasure);
      void document.fonts?.ready.then(scheduleMeasure);
      measureAll();
    };

    start();
    reducedMQ.addEventListener?.('change', start);

    return () => {
      disposed = true;
      reducedMQ.removeEventListener?.('change', start);
      window.removeEventListener('resize', scheduleMeasure);
      document.fonts?.removeEventListener('loadingdone', scheduleMeasure);
      stop();
    };
  }, [densityScale, desktop]);

  return null;
};

export default SnowHeroLetters;
