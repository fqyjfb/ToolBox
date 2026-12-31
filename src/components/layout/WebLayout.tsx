import React from 'react';
import OfflineBanner from './OfflineBanner';
import { useSceneTheme, WEB_LOADER_BACKGROUND } from '../home/web/webHomeTheme';
import './WebLayout.css';

interface WebLayoutProps {
  children: React.ReactNode;
}

/** Web 端首页壳：8 主题底色 + 全屏内容；功能页由 App 层统一以抽屉承载，不再保留旧版独立壳体 */
const WebLayout: React.FC<WebLayoutProps> = ({ children }) => {
  const [sceneTheme] = useSceneTheme();

  return (
    <div className="web-page" style={{ background: WEB_LOADER_BACKGROUND[sceneTheme] }}>
      <OfflineBanner />
      <main className="web-page__main">{children}</main>
    </div>
  );
};

export default WebLayout;
