import React from 'react';
import MobileNavbar from './MobileNavbar';
import OfflineBanner from './OfflineBanner';
import SceneStage from '../home/web/SceneStage';
import ThemeToggleButton from '../home/web/ThemeToggleButton';
import { useSceneTheme } from '../home/web/webHomeTheme';

interface MobileLayoutProps {
  children: React.ReactNode;
}

const MobileLayout: React.FC<MobileLayoutProps> = ({ children }) => {
  const [sceneTheme, setSceneTheme] = useSceneTheme();

  return (
    <div className="mobile-shell h-screen flex flex-col overflow-hidden" data-scene-theme={sceneTheme}>
      <SceneStage theme={sceneTheme} densityScale={0.5} />
      <OfflineBanner />
      <MobileNavbar />
      <main
        className="mobile-shell__main lf-main flex-1 overflow-y-auto scrollbar-5px"
        style={{ paddingBottom: 'calc(var(--mobile-bottom-nav-height) + var(--space-3))' }}
      >
        {children}
      </main>
      <ThemeToggleButton theme={sceneTheme} onSelect={setSceneTheme} variant="touch" />
    </div>
  );
};

export default MobileLayout;
