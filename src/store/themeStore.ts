import { create } from 'zustand';
import localStorageService, { STORAGE_KEYS } from '../services/localStorageService';
import {
  CUSTOM_THEME_STORAGE_FULL,
  CustomTheme,
  CustomThemeColorSnapshot,
  getDefaultTheme,
  withThemeDefaults,
} from '../types/theme';
import { CUSTOM_THEME_VARS } from '../constants/theme';
import { applyBaseClass, applyCustomTheme, applySceneMode, clearCustomThemeStyles, clearSceneMode } from '../utils/themeInject';
import { SCENE_THEME_BASE, persistWebHomeTheme, readStoredSceneTheme, type WebHomeTheme } from '../components/home/web/webHomeTheme';

interface ThemeStore {
  /** 明暗基色（true = dark），自定义 / 场景模式下仍然有效：主进程 / 托盘 / 悬浮球只感知它 */
  isDark: boolean;
  /** 当前是否处于自定义主题模式 */
  isCustomTheme: boolean;
  /** 当前桌面端场景主题；非场景模式为 null */
  sceneTheme: WebHomeTheme | null;
  /** 最近一次保存的自定义主题配置；退出自定义模式时保留，便于再次启用 */
  customTheme: CustomTheme | null;
  toggleTheme: () => void;
  /** 切换到明暗预设（会退出自定义与场景模式，但保留 customTheme 配置） */
  setTheme: (dark: boolean | 'light' | 'dark') => void;
  /** 仅切换明暗基色，不改变自定义 / 场景模式的激活状态（预设模板跨基色时使用） */
  setBaseTheme: (dark: boolean | 'light' | 'dark') => void;
  /** 预览草稿配色：仅把配色注入 --ct-* 让全站即时生效，不落盘、不修改 customTheme */
  previewCustomTheme: (theme: CustomTheme, isDark: boolean) => void;
  /** 放弃草稿：把 --ct-* 恢复成已保存的 customTheme（无自定义主题则清掉覆盖层） */
  restoreSavedTheme: () => void;
  /** 保存并立即激活自定义主题 */
  setCustomTheme: (theme: CustomTheme) => void;
  /** 删除自定义主题配置并切回当前明暗预设 */
  deleteCustomTheme: () => void;
  /** 切换到 Web / 手机端共用的八套场景主题之一 */
  setSceneTheme: (theme: WebHomeTheme) => void;
}

const toIsDark = (dark: boolean | 'light' | 'dark'): boolean =>
  typeof dark === 'boolean' ? dark : dark === 'dark';

const getStoredThemeMode = (): string | undefined => localStorageService.getString(STORAGE_KEYS.THEME);

const getInitialTheme = (): boolean => {
  const mode = getStoredThemeMode();
  if (mode === 'dark') return true;
  if (mode === 'scene') {
    const scene = readStoredSceneTheme();
    if (scene) return SCENE_THEME_BASE[scene] === 'dark';
    // 非法场景配置：纠正为旧明暗预设，不写入 WEB_HOME_THEME
    const fallbackDark = localStorageService.getString('theme-isDark') === 'true';
    localStorageService.setString(STORAGE_KEYS.THEME, fallbackDark ? 'dark' : 'light');
    return fallbackDark;
  }
  // 兼容旧版本写入的 theme-isDark
  return localStorageService.getString('theme-isDark') === 'true';
};

// 已同步给主进程的主题值（null = 尚未同步过）
let syncedIsDark: boolean | null = null;

// 主题同步的唯一出口：主进程收到后会刷新 nativeTheme（托盘菜单等原生 UI）
// 并向悬浮球窗口广播主题。放在这里可保证所有入口（头部按钮 / 设置页 / 后续新增入口）都生效。
const syncThemeToMain = (isDark: boolean) => {
  // 主进程回广播 setting-changed 会再次触发 setTheme，值未变时不再回发，避免 IPC 循环
  if (syncedIsDark === isDark) return;
  syncedIsDark = isDark;
  if (window.electron) {
    void window.electron.updateSetting({ name: 'systemTheme', value: isDark ? 'dark' : 'light' });
  }
};

/** 补全默认值后取出全部颜色字段（体积最大的背景图不进快照） */
const buildSnapshot = (theme: CustomTheme, isDark: boolean): CustomThemeColorSnapshot => {
  const base = getDefaultTheme(isDark);
  const full = withThemeDefaults(theme, isDark);
  const snapshot = {} as CustomThemeColorSnapshot;
  (Object.keys(CUSTOM_THEME_VARS) as (keyof typeof CUSTOM_THEME_VARS)[]).forEach((key) => {
    // 与 applyCustomTheme 保持同一兜底策略：空字段回退到当前基色默认值，
    // 保证锁屏等独立窗口与主窗口渲染结果一致
    snapshot[key] = full[key]?.trim() || base[key] || '';
  });
  return snapshot;
};

// 已同步给主进程的快照指纹（含明暗基色；配色为 null 时仍要区分明暗）
let syncedSnapshotKey: string | null = null;

/**
 * 自定义主题同步主进程的唯一出口：主进程用它给锁屏等独立窗口上色（这些窗口读不到 localStorage）。
 * 刻意与 systemTheme 通道分开 —— App 收到 setting-changed 后只按明暗基色调用 setBaseTheme，
 * 不会退出自定义模式。
 */
const syncThemeSnapshot = (theme: CustomTheme | null, isDark: boolean) => {
  if (!window.electron?.setThemeSnapshot) return;
  const snapshot = theme ? buildSnapshot(theme, isDark) : null;
  // 基色必须进指纹：预设模式下切明暗时 snapshot 同为 null，
  // 否则会被去重短路，常驻的翻译浮层收不到 theme-changed。
  const key = `${isDark ? 'dark' : 'light'}:${snapshot ? JSON.stringify(snapshot) : ''}`;
  if (syncedSnapshotKey === key) return;
  syncedSnapshotKey = key;
  void window.electron.setThemeSnapshot(snapshot);
};

const persistMode = (mode: 'light' | 'dark' | 'custom' | 'scene', isDark: boolean) => {
  localStorageService.setString(STORAGE_KEYS.THEME, mode);
  // 自定义 / 场景模式下 THEME 只记录模式名，明暗基色单独落盘，
  // 供重启时 getInitialTheme 恢复（深色主题不会以浅色基色加载）
  localStorageService.setString('theme-isDark', String(isDark));
};

/** 切回明暗预设：清理自定义与场景注入，但保留已保存的配置，允许用户再次启用 */
const switchToPreset = (isDark: boolean) => {
  clearCustomThemeStyles();
  clearSceneMode();
  applyBaseClass(isDark);
  persistMode(isDark ? 'dark' : 'light', isDark);
  syncThemeToMain(isDark);
  syncThemeSnapshot(null, isDark);
};

// ── 模块级初始化（先于 React 首帧执行，避免主题闪烁）──
const initialIsDark = getInitialTheme();
const initialSceneTheme: WebHomeTheme | null = getStoredThemeMode() === 'scene'
  ? readStoredSceneTheme()
  : null;
if (initialSceneTheme) applySceneMode(initialSceneTheme);
applyBaseClass(initialIsDark);

const storedCustomTheme = localStorageService.get<CustomTheme | null>(STORAGE_KEYS.CUSTOM_THEME, null);
const initialCustomTheme = storedCustomTheme ? withThemeDefaults(storedCustomTheme, initialIsDark) : null;
const initialIsCustom = initialCustomTheme !== null && getStoredThemeMode() === 'custom';

if (initialIsCustom && initialCustomTheme) {
  applyCustomTheme(initialCustomTheme, initialIsDark);
}

syncThemeSnapshot(initialIsCustom ? initialCustomTheme : null, initialIsDark);

export const useThemeStore = create<ThemeStore>((set, get) => ({
  isDark: initialIsDark,
  isCustomTheme: initialIsCustom,
  sceneTheme: initialSceneTheme,
  customTheme: initialCustomTheme,

  toggleTheme: () => set((state) => {
    const isDark = !state.isDark;
    switchToPreset(isDark);
    return { isDark, isCustomTheme: false, sceneTheme: null };
  }),

  setTheme: (dark) => {
    const isDark = toIsDark(dark);
    switchToPreset(isDark);
    set({ isDark, isCustomTheme: false, sceneTheme: null });
  },

  setBaseTheme: (dark) => {
    const isDark = toIsDark(dark);
    const { isDark: currentIsDark, isCustomTheme, customTheme, sceneTheme } = get();
    if (isDark === currentIsDark) return;

    applyBaseClass(isDark);
    syncThemeToMain(isDark);
    // 未配置的可选字段按新基色重新兜底
    if (isCustomTheme && customTheme) applyCustomTheme(customTheme, isDark);
    persistMode(sceneTheme ? 'scene' : isCustomTheme ? 'custom' : isDark ? 'dark' : 'light', isDark);
    syncThemeSnapshot(isCustomTheme ? customTheme : null, isDark);
    set({ isDark });
  },

  previewCustomTheme: (theme, isDark) => {
    // 基色与配色必须同帧生效：只翻 .dark 会让 dark: 变体类抢先于自定义配色变化，出现混搭
    applyBaseClass(isDark);
    applyCustomTheme(theme, isDark);
  },

  // 刻意不回退 syncThemeSnapshot：预览从未同步过快照，无需反向撤销
  restoreSavedTheme: () => {
    const { isDark, isCustomTheme, customTheme } = get();
    applyBaseClass(isDark);
    if (isCustomTheme && customTheme) applyCustomTheme(customTheme, isDark);
    else clearCustomThemeStyles();
  },

  setCustomTheme: (theme) => {
    if (!localStorageService.set(STORAGE_KEYS.CUSTOM_THEME, theme)) {
      throw new Error(CUSTOM_THEME_STORAGE_FULL);
    }
    const isDark = get().isDark;
    clearSceneMode();
    applyCustomTheme(theme, isDark);
    persistMode('custom', isDark);
    // 同步明暗基色：保证 systemTheme 原为 'system' 时，插件窗口/原生 UI 也能正确跟随
    syncThemeToMain(isDark);
    syncThemeSnapshot(theme, isDark);
    set({ customTheme: theme, isCustomTheme: true, sceneTheme: null });
  },

  deleteCustomTheme: () => {
    localStorageService.remove(STORAGE_KEYS.CUSTOM_THEME);
    switchToPreset(get().isDark);
    set({ customTheme: null, isCustomTheme: false, sceneTheme: null });
  },

  setSceneTheme: (theme) => {
    const isDark = SCENE_THEME_BASE[theme] === 'dark';
    persistWebHomeTheme(theme);
    clearCustomThemeStyles();
    applySceneMode(theme);
    applyBaseClass(isDark);
    persistMode('scene', isDark);
    syncThemeToMain(isDark);
    syncThemeSnapshot(null, isDark);
    set({ isDark, isCustomTheme: false, sceneTheme: theme });
  },
}));
