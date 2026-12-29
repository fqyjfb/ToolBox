/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { Location } from 'react-router-dom';
import { X } from 'lucide-react';
import './WebDrawer.css';

export interface DrawerContextValue {
  open: (path: string) => void;
  close: () => void;
  openLogin: () => void;
  closeLogin: () => void;
  background: Location | null;
  /** Web 抽屉或登录模态框打开时为 true，首页隐藏悬浮导航避免星图弹层压过抽屉 */
  isOverlayOpen: boolean;
}

export const DrawerContext = createContext<DrawerContextValue>({
  open: () => {},
  close: () => {},
  openLogin: () => {},
  closeLogin: () => {},
  background: null,
  isOverlayOpen: false,
});

export const useWebDrawer = () => useContext(DrawerContext);

const EXIT_DURATION = 340;

const WebDrawer: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { close } = useWebDrawer();
  const closeRef = useRef(close);
  closeRef.current = close;
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    timerRef.current = window.setTimeout(() => closeRef.current(), EXIT_DURATION);
  }, []);

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') requestClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      previousFocus?.focus?.();
    };
  }, [requestClose]);

  return (
    <div className={`web-drawer${closing ? ' web-drawer--closing' : ''}`}>
      <div className="web-drawer__backdrop" onClick={requestClose} aria-hidden="true" />
      <div className="web-drawer__panel" role="dialog" aria-modal="true" aria-label="功能抽屉" tabIndex={-1} ref={panelRef}>
        <div className="web-drawer__body">{children}</div>
      </div>
    </div>
  );
};

const LOGIN_EXIT_DURATION = 280;

/** 登录模态框：独立于右侧抽屉，居中浮于当前页面上 */
export const WebLoginModal: React.FC<{ children: React.ReactNode; onClose: () => void }> = ({ children, onClose }) => {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    timerRef.current = window.setTimeout(() => onCloseRef.current(), LOGIN_EXIT_DURATION);
  }, []);

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') requestClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      previousFocus?.focus?.();
    };
  }, [requestClose]);

  return (
    <div className={`web-login-modal${closing ? ' web-login-modal--closing' : ''}`}>
      <div className="web-login-modal__mask" onClick={requestClose} />
      <div className="web-login-modal__dialog" role="dialog" aria-modal="true" aria-label="登录" tabIndex={-1} ref={dialogRef}>
        <button type="button" className="web-login-modal__close" onClick={requestClose} aria-label="关闭登录窗口" title="关闭">
          <X className="w-4 h-4" />
        </button>
        {children}
      </div>
    </div>
  );
};

export default WebDrawer;
