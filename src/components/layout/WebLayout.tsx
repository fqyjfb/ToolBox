import React from 'react';
import { useLocation } from 'react-router-dom';
import WebNavbar from './WebNavbar';
import OfflineBanner from './OfflineBanner';
import { useWebDrawer } from './WebDrawer';
import { useSceneTheme, WEB_LOADER_BACKGROUND } from '../home/web/webHomeTheme';

interface WebLayoutProps {
  children: React.ReactNode;
}

const WebLayout: React.FC<WebLayoutProps> = ({ children }) => {
  const location = useLocation();
  const { background } = useWebDrawer();
  const [sceneTheme] = useSceneTheme();
  // 首页全屏动画模式：抽屉打开时背景仍按首页路径保持全屏，无导航头部与页脚
  const isImmersiveHome = (background?.pathname ?? location.pathname) === '/';

  return (
    <div
      className="h-screen flex flex-col overflow-hidden web-page"
      style={isImmersiveHome ? { background: WEB_LOADER_BACKGROUND[sceneTheme] } : {
        backgroundColor: 'var(--color-bg-primary)',
        backgroundImage: 'radial-gradient(circle, var(--color-border-light) 1px, transparent 1px)',
        backgroundSize: '24px 24px',
        backgroundAttachment: 'fixed',
      }}
    >
      <OfflineBanner />
      {!isImmersiveHome && <WebNavbar />}
      <main
        className="flex-1 overflow-y-auto scrollbar-hide w-full mx-auto"
        style={isImmersiveHome ? { padding: 0, maxWidth: 'none' } : {
          padding: 'var(--space-4)',
          paddingTop: 'var(--space-3)',
          maxWidth: '80rem',
        }}
      >
        {children}
      </main>
      {!isImmersiveHome && (
        <footer className="flex-shrink-0" style={{ marginTop: 'var(--space-5)', padding: 'var(--space-4)' }}>
          <div className="max-w-7xl mx-auto">
            <div className="text-center" style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-tertiary)' }}>
              <p>ToolBox Web Edition - 高效便捷的在线工具平台</p>
              <p style={{ marginTop: 'var(--space-1)' }}>© 2026 ToolBox. All rights reserved.</p>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
};

export default WebLayout;
