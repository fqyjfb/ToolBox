import React, { useEffect, useRef } from 'react';
import { getScroller, getSceneRoot } from '../stageUtils';
import './BloomStage.css';

interface BloomStageProps {
  /** 仅当整数章节变化时回调，供章节导航 aria-current 使用 */
  onActiveChapterChange?: (active: number) => void;
  /** 移动端降密度：缩放生成数量与 DPR 上限，桌面默认 1 保持零变化 */
  densityScale?: number;
}

/** 繁花舞台：日光云霞 → 远山与多层摇曳花田 → 蝶影置顶层 → 花雾与终章薄金暖阳 */
const BloomStage: React.FC<BloomStageProps> = ({ onActiveChapterChange, densityScale = 1 }) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const callbackRef = useRef(onActiveChapterChange);
  callbackRef.current = onActiveChapterChange;

  useEffect(() => {
    const root = getSceneRoot(stageRef.current);
    if (!root) return;
    const scroller = getScroller(stageRef.current);
    /* 静态天幕由 .bf-sky 先行呈现，花海引擎按需异步加载 */
    let disposed = false;
    let dispose: (() => void) | undefined;
    void import('./bloomEngine').then(({ createBloomStage }) => {
      if (disposed) return;
      dispose = createBloomStage({
        root,
        scroller,
        densityScale,
        onActiveChapterChange: (active) => callbackRef.current?.(active),
      });
    });
    return () => {
      disposed = true;
      dispose?.();
    };
  }, [densityScale]);

  return (
    <>
      <div className="bf-stage" ref={stageRef} aria-hidden="true">
        <div className="bf-sky" />
        <canvas className="bf-meadow" />
        <div className="bf-grain" />
        <div className="bf-vignette" />
      </div>
      <canvas className="bf-flutter" aria-hidden="true" />
    </>
  );
};

export default BloomStage;
