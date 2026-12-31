import React, { useLayoutEffect, useRef, useState } from 'react';
import SceneStage from '../web/SceneStage';
import type { WebHomeTheme } from '../web/webHomeTheme';
import './MobileSceneBackdrop.css';

interface MobileSceneBackdropProps {
  theme: WebHomeTheme;
}

/** 手机端舞台隔离宿主：保留 8 套原始 Web 舞台画面，逐帧 --lf-* 只写在此层，不污染 .mobile-shell */
const MobileSceneBackdrop: React.FC<MobileSceneBackdropProps> = ({ theme }) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);

  /* 首帧绘制前同步取到宿主节点，避免空宿主 → 二次渲染之间的可见层抖动 */
  useLayoutEffect(() => {
    setContainer(hostRef.current);
  }, []);

  return (
    <div className="mobile-scene-backdrop" ref={hostRef} data-scene-theme={theme} aria-hidden="true">
      {container && <SceneStage theme={theme} densityScale={0.5} container={container} mobile />}
    </div>
  );
};

export default MobileSceneBackdrop;
