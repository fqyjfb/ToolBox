/**
 * 平滑滚动到指定 .lf-chapter 章节（0 为序章、1 为第一章）。
 * Web / 手机端的真实滚动容器是布局层 <main class="overflow-y-auto">，
 * 而非首页内部 position:relative 的 .lf-main，因此向上查找可滚动祖先并用视口差值定位。
 */
export function scrollToChapter(index: number): void {
  const target = document.querySelectorAll<HTMLElement>('.lf-chapter')[index];
  if (!target) return;

  let scroller: HTMLElement | null = null;
  for (let node = target.parentElement; node; node = node.parentElement) {
    const overflowY = getComputedStyle(node).overflowY;
    if ((overflowY === 'auto' || overflowY === 'scroll') && node.scrollHeight > node.clientHeight) {
      scroller = node;
      break;
    }
  }

  if (scroller) {
    const top = scroller.scrollTop + target.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    scroller.scrollTo({ top, behavior: 'smooth' });
  } else {
    target.scrollIntoView({ behavior: 'smooth' });
  }
}
