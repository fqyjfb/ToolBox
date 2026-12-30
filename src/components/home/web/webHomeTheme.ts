import { useCallback, useSyncExternalStore } from 'react';
import localStorageService, { STORAGE_KEYS } from '../../../services/localStorageService';

/** Web 首页场景主题（与全站明暗 / 自定义主题完全隔离） */
export type WebHomeTheme = 'lumina' | 'snowmirror' | 'daybreak' | 'seawatch' | 'voyage' | 'storm' | 'bloom' | 'jiangnan';

const VALID_WEB_HOME_THEMES: readonly WebHomeTheme[] = ['lumina', 'snowmirror', 'daybreak', 'seawatch', 'voyage', 'storm', 'bloom', 'jiangnan'];

/** 八套场景主题的唯一 ID / 中文名清单，供 Web / 手机端切换按钮与桌面端设置页共用 */
export const THEME_OPTIONS: { id: WebHomeTheme; label: string }[] = [
  { id: 'lumina', label: '萤森' },
  { id: 'snowmirror', label: '雪境' },
  { id: 'daybreak', label: '晨曦' },
  { id: 'seawatch', label: '听海' },
  { id: 'voyage', label: '遨游' },
  { id: 'storm', label: '风暴' },
  { id: 'bloom', label: '繁花' },
  { id: 'jiangnan', label: '江南' },
];

/** 场景主题的基础明暗倾向，供桌面端场景模式同步 html.dark 使用 */
export const SCENE_THEME_BASE: Record<WebHomeTheme, 'dark' | 'light'> = {
  lumina: 'dark',
  snowmirror: 'dark',
  daybreak: 'dark',
  seawatch: 'dark',
  voyage: 'dark',
  storm: 'dark',
  bloom: 'light',
  jiangnan: 'light',
};

/** Web 加载页背景随场景主题切换，避免刷新时闪现其他主题底色（与桌面端方案共用） */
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

const readStoredTheme = (): WebHomeTheme | null => {
  const stored = localStorageService.getString(STORAGE_KEYS.WEB_HOME_THEME);
  return VALID_WEB_HOME_THEMES.includes(stored as WebHomeTheme) ? (stored as WebHomeTheme) : null;
};

/** 只读校验后返回，不随机落定：供桌面端初始化与加载底色使用 */
export const readStoredSceneTheme = (): WebHomeTheme | null => readStoredTheme();

let cachedTheme: WebHomeTheme | null = null;

const themeListeners = new Set<() => void>();

/** 同 tab 切换与跨 tab storage 事件统一出口，Web / 手机端共享同一份主题状态 */
const subscribeWebHomeTheme = (listener: () => void): (() => void) => {
  themeListeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEYS.WEB_HOME_THEME) {
      cachedTheme = readStoredTheme() ?? cachedTheme;
      listener();
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    themeListeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
};

export const persistWebHomeTheme = (theme: WebHomeTheme): void => {
  cachedTheme = theme;
  localStorageService.setString(STORAGE_KEYS.WEB_HOME_THEME, theme);
  themeListeners.forEach((listener) => listener());
};

/** 启动期一次性落定并缓存：首次访问随机落定一套并持久化，此后为纯读取 */
export const resolveWebHomeTheme = (): WebHomeTheme => {
  if (cachedTheme) return cachedTheme;
  const stored = readStoredTheme();
  if (stored) {
    cachedTheme = stored;
    return stored;
  }
  const picked = VALID_WEB_HOME_THEMES[Math.floor(Math.random() * VALID_WEB_HOME_THEMES.length)];
  persistWebHomeTheme(picked);
  return picked;
};

/** useSyncExternalStore 的纯 getSnapshot：不产生随机与写盘副作用 */
export const readWebHomeTheme = (): WebHomeTheme => cachedTheme ?? resolveWebHomeTheme();

/** Web 首页与手机端共用的场景主题状态：以 localStorage 为唯一真源 */
export const useSceneTheme = (): [WebHomeTheme, (theme: WebHomeTheme) => void] => {
  const theme = useSyncExternalStore(subscribeWebHomeTheme, readWebHomeTheme, readWebHomeTheme);
  const setTheme = useCallback((next: WebHomeTheme) => {
    if (next === readWebHomeTheme()) return;
    persistWebHomeTheme(next);
  }, []);
  return [theme, setTheme];
};
