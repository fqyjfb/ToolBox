import React, { useState } from 'react';
import SceneStage from '../web/SceneStage';
import type { WebHomeTheme } from '../web/webHomeTheme';
import './DesktopSceneBackdrop.css';

interface DesktopSceneBackdropProps {
  /** 当前桌面端场景主题，由 themeStore.sceneTheme 提供 */
  theme: WebHomeTheme;
}

/** 桌面端八套场景主题的固定背景层：纯背景动画与互动，不参与指针命中测试 */
const DesktopSceneBackdrop: React.FC<DesktopSceneBackdropProps> = ({ theme }) => {
  // 回调 ref + state：确保容器稳定后再挂载 SceneStage，避免 React.memo 与雪引擎 effect 因 null → DOM 抖动
  const [container, setContainer] = useState<HTMLDivElement | null>(null);

  return (
    <div className="desktop-scene-backdrop" ref={setContainer} aria-hidden="true">
      {container && (
        <SceneStage theme={theme} ambient container={container} densityScale={0.6} />
      )}
    </div>
  );
};

export default DesktopSceneBackdrop;
