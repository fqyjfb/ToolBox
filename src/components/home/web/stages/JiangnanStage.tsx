import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { getScroller, getSceneRoot } from '../stageUtils';
import './JiangnanStage.css';

interface JiangnanStageProps {
  /** 仅当整数章节变化时回调，供章节导航 aria-current 使用 */
  onActiveChapterChange?: (active: number) => void;
  /** 手机端下调画布分辨率与元素密度，桌面端保持默认 1 */
  densityScale?: number;
  /** 桌面端背景层模式：飞燕画布挂到 body 顶层以停留在首页卡片 / 搜索框上，Web / 手机端不传 */
  ambient?: boolean;
  /** 手机端隔离宿主：仅手机端传 true，用于隐藏江南人物等移动端不呈现的叙事元素 */
  mobile?: boolean;
}

/** 江南烟雨舞台：远山黛影 → 白墙黛瓦拱桥 → 枕水涟漪 → 垂柳荷风 → 烟雨薄雾 → 飞燕 */
const JiangnanStage: React.FC<JiangnanStageProps> = ({ onActiveChapterChange, densityScale = 1, ambient = false, mobile = false }) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const callbackRef = useRef(onActiveChapterChange);
  callbackRef.current = onActiveChapterChange;

  useEffect(() => {
    const root = getSceneRoot(stageRef.current);
    if (!root) return;
    const scroller = getScroller(stageRef.current);
    /* 静态天幕由 .jn-sky（sceneThemes.css 初值）先行呈现，引擎按需异步加载 */
    let disposed = false;
    let dispose: (() => void) | undefined;
    void import('./jiangnanEngine').then(({ createJiangnanStage }) => {
      if (disposed) return;
      dispose = createJiangnanStage({
        root,
        scroller,
        densityScale,
        ambient,
        mobile,
        onActiveChapterChange: (active) => callbackRef.current?.(active),
      });
    });
    return () => {
      disposed = true;
      dispose?.();
    };
  }, [densityScale, ambient, mobile]);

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
      {ambient
        ? createPortal(<canvas className="jn-birds jn-birds--desktop" aria-hidden="true" />, document.body)
        : <canvas className="jn-birds" aria-hidden="true" />}
    </>
  );
};

export default JiangnanStage;
