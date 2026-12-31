import React, { useState } from 'react';
import SceneStage from '../web/SceneStage';
import type { WebHomeTheme } from '../web/webHomeTheme';
import './MobileSceneBackdrop.css';

interface MobileSceneBackdropProps {
  theme: WebHomeTheme;
  densityScale?: number;
}

/** 手机端舞台隔离宿主：保留 8 套原始画面，逐帧 --lf-* 只写在此层，不污染 .mobile-shell 顶栏/底栏/悬浮球 */
const MobileSceneBackdrop: React.FC<MobileSceneBackdropProps> = ({ theme, densityScale = 0.5 }) => {
  const [container, setContainer] = useState<HTMLDivElement | null>(null);

  return (
    <div className="mobile-scene-backdrop" ref={setContainer} aria-hidden="true">
      {container && <SceneStage theme={theme} densityScale={densityScale} container={container} mobile />}
    </div>
  );
};

export default MobileSceneBackdrop;
