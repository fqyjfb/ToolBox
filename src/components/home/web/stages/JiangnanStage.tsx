import React, { useEffect, useRef } from 'react';
import { getScroller } from '../stageUtils';
import { createJiangnanStage } from './jiangnanEngine';
import './JiangnanStage.css';

interface JiangnanStageProps {
  /** 仅当整数章节变化时回调，供章节导航 aria-current 使用 */
  onActiveChapterChange?: (active: number) => void;
}

/** 江南烟雨舞台：远山黛影 → 白墙黛瓦拱桥 → 枕水涟漪 → 垂柳荷风 → 烟雨薄雾 → 飞燕 */
const JiangnanStage: React.FC<JiangnanStageProps> = ({ onActiveChapterChange }) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const callbackRef = useRef(onActiveChapterChange);
  callbackRef.current = onActiveChapterChange;

  useEffect(() => {
    const root = stageRef.current?.closest('.web-home') as HTMLElement | null;
    if (!root) return;
    const scroller = getScroller(stageRef.current);
    const cleanup = createJiangnanStage({
      root,
      scroller,
      onActiveChapterChange: (active) => callbackRef.current?.(active),
    });
    return cleanup;
  }, []);

  return (
    <>
      <div className="jn-stage" ref={stageRef} aria-hidden="true">
        <div className="jn-sky" />
        <canvas className="jn-far" />
        <canvas className="jn-town" />
        <canvas className="jn-water" />
        <canvas className="jn-flora" />
        <canvas className="jn-mist" />
        <div className="jn-grain" />
        <div className="jn-vignette" />
      </div>
      <canvas className="jn-birds" aria-hidden="true" />
    </>
  );
};

export default JiangnanStage;
