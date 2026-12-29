import localStorageService, { STORAGE_KEYS } from '../../../services/localStorageService';

/** Web 首页场景主题（与全站明暗 / 自定义主题完全隔离） */
export type WebHomeTheme = 'lumina' | 'snowmirror' | 'daybreak' | 'seawatch' | 'voyage' | 'storm' | 'bloom' | 'jiangnan';

const VALID_WEB_HOME_THEMES: readonly WebHomeTheme[] = ['lumina', 'snowmirror', 'daybreak', 'seawatch', 'voyage', 'storm', 'bloom', 'jiangnan'];

/** Web 加载页背景随场景主题切换，避免刷新时闪现其他主题底色 */
export const WEB_LOADER_BACKGROUND: Record<WebHomeTheme, string> = {
  lumina: 'radial-gradient(circle at 50% 40%, #102b2a, #071415 75%)',
  snowmirror: 'radial-gradient(circle at 50% 40%, #0e1a34, #06101f 75%)',
  daybreak: 'radial-gradient(circle at 50% 40%, #221b34, #0b0f22 75%)',
  seawatch: 'radial-gradient(circle at 50% 40%, #1a2a3c, #08121e 75%)',
  voyage: 'radial-gradient(circle at 50% 40%, #0e1a36, #050813 75%)',
  storm: 'radial-gradient(circle at 50% 40%, #11202e, #070d15 75%)',
  bloom: 'radial-gradient(circle at 50% 40%, #b0dcf8, #7ec4f0 75%)',
  jiangnan: 'radial-gradient(circle at 50% 40%, #d6e2de, #b8c8c6 75%)',
};

/** 首次进入随机落定一套主题并持久化：加载底色与实际主题一致，且尊重后续手动选择 */
export const readWebHomeTheme = (): WebHomeTheme => {
  const stored = localStorageService.getString(STORAGE_KEYS.WEB_HOME_THEME);
  if (VALID_WEB_HOME_THEMES.includes(stored as WebHomeTheme)) return stored as WebHomeTheme;
  const picked = VALID_WEB_HOME_THEMES[Math.floor(Math.random() * VALID_WEB_HOME_THEMES.length)];
  persistWebHomeTheme(picked);
  return picked;
};

export const persistWebHomeTheme = (theme: WebHomeTheme): void => {
  localStorageService.setString(STORAGE_KEYS.WEB_HOME_THEME, theme);
};
