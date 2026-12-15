/**
 * 全局按钮按压反馈：
 * 按下时缩到 96%，松手后用弹簧曲线回弹（先略超过 100%，再回到 100%）。
 * 只动画独立的 scale 属性，既不改写组件的 transform，也不覆盖其 transition，
 * 因此不会影响已有的 hover 位移、拖拽位移或颜色过渡。
 */

const PRESSABLE_SELECTOR = 'button, [role="button"]';
const SKIPPED_SELECTOR = ':disabled, [aria-disabled="true"], [data-no-press]';

const PRESS_SCALE = 0.96;
const RELEASE_PEAK_SCALE = 1.02;
const PRESS_DURATION = 90;
const RELEASE_DURATION = 360;
const RELEASE_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

let pressedElement: HTMLElement | null = null;
let pressAnimation: Animation | null = null;

const prefersReducedMotion = (): boolean =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const resolvePressable = (target: EventTarget | null): HTMLElement | null => {
  if (!(target instanceof Element)) return null;
  const element = target.closest<HTMLElement>(PRESSABLE_SELECTOR);
  if (!element || element.matches(SKIPPED_SELECTOR)) return null;
  return element;
};

const handlePointerDown = (event: PointerEvent): void => {
  if (event.button !== 0 || prefersReducedMotion()) return;
  const element = resolvePressable(event.target);
  if (!element) return;

  pressAnimation?.cancel();
  pressedElement = element;
  pressAnimation = element.animate(
    [{ scale: '1' }, { scale: `${PRESS_SCALE}` }],
    { duration: PRESS_DURATION, easing: 'ease-out', fill: 'forwards' }
  );
};

const handlePointerUp = (): void => {
  const element = pressedElement;
  if (!element) return;

  pressedElement = null;
  pressAnimation?.cancel();
  pressAnimation = null;

  const release = element.animate(
    [
      { scale: `${PRESS_SCALE}` },
      { scale: `${RELEASE_PEAK_SCALE}`, offset: 0.55 },
      { scale: '1' },
    ],
    { duration: RELEASE_DURATION, easing: RELEASE_EASING }
  );
  // 动画结束后交还样式控制权，避免 forwards 状态长期压住组件自身的 scale
  release.onfinish = () => release.cancel();
};

export const installPressFeedback = (): void => {
  if (typeof window === 'undefined') return;
  document.addEventListener('pointerdown', handlePointerDown, true);
  window.addEventListener('pointerup', handlePointerUp, true);
  window.addEventListener('pointercancel', handlePointerUp, true);
  window.addEventListener('blur', handlePointerUp);
};
