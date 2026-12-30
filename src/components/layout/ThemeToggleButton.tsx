import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useShallow } from 'zustand/shallow';
import Tooltip from '../ui/Tooltip';
import { ThemeOptionIcon } from '../home/web/ThemeToggleButton';
import { THEME_OPTIONS } from '../home/web/webHomeTheme';
import { useThemeStore } from '../../store/themeStore';
import './ThemeToggleButton.css';

interface MenuRect {
  top: number;
  right: number;
}

// 主题切换按钮：原样抽取自 Content.tsx 头部按钮组，Content 与 CompactTitleBar 共用
const ThemeToggleButton: React.FC = () => {
  const { isDark, sceneTheme, setSceneTheme } = useThemeStore(useShallow((s) => ({
    isDark: s.isDark,
    sceneTheme: s.sceneTheme,
    setSceneTheme: s.setSceneTheme,
  })));
  const [menuRect, setMenuRect] = useState<MenuRect | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuRect) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setMenuRect(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuRect(null);
    };
    const onDismiss = () => setMenuRect(null);
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onDismiss);
    window.addEventListener('scroll', onDismiss, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onDismiss);
      window.removeEventListener('scroll', onDismiss, true);
    };
  }, [menuRect]);

  const toggleMenu = () => {
    if (menuRect) {
      setMenuRect(null);
      return;
    }
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    setMenuRect({ top: rect.bottom + 6, right: Math.max(8, window.innerWidth - rect.right) });
  };

  return (
    <>
      <Tooltip title={menuRect ? '' : '切换主题'} position="bottom">
        <button
          ref={buttonRef}
          className="w-9 h-9 flex items-center justify-center text-content-secondary transition-colors duration-200 hover:bg-menu-hover"
          onClick={toggleMenu}
          aria-haspopup="menu"
          aria-expanded={menuRect !== null}
          aria-label="切换主题"
        >
          {isDark ? (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
            </svg>
          ) : (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
            </svg>
          )}
        </button>
      </Tooltip>
      {menuRect && createPortal(
        <div
          ref={menuRef}
          className="desktop-theme-menu"
          role="menu"
          aria-label="场景主题"
          style={{ top: menuRect.top, right: menuRect.right }}
        >
          {THEME_OPTIONS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="menuitem"
              className={`desktop-theme-menu__item${sceneTheme === id ? ' is-active' : ''}`}
              aria-pressed={sceneTheme === id}
              onClick={() => {
                setSceneTheme(id);
                setMenuRect(null);
              }}
            >
              <span className="desktop-theme-menu__icon" aria-hidden="true">
                <ThemeOptionIcon theme={id} />
              </span>
              <span>{label}</span>
            </button>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
};

export default ThemeToggleButton;
