import React from 'react';
import { useLocation } from 'react-router-dom';
import MobileNavbar from './MobileNavbar';
import OfflineBanner from './OfflineBanner';
import MobileSceneBackdrop from '../home/mobile/MobileSceneBackdrop';
import ThemeToggleButton from '../home/web/ThemeToggleButton';
import { useSceneTheme } from '../home/web/webHomeTheme';

interface MobileLayoutProps {
  children: React.ReactNode;
}

const MobileLayout: React.FC<MobileLayoutProps> = ({ children }) => {
  const [sceneTheme, setSceneTheme] = useSceneTheme();
  const location = useLocation();
  /* 仅首页挂载连续舞台动画；子页由 .mobile-shell[data-scene-theme] 保持同一套主题色板 */
  const isHome = location.pathname === '/';

  return (
    <div className="mobile-shell h-screen w-full max-w-full flex flex-col overflow-hidden overflow-x-clip" data-scene-theme={sceneTheme}>
      {isHome && <MobileSceneBackdrop theme={sceneTheme} densityScale={0.5} />}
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
