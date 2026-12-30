import React from 'react';
import { Check, Palette } from 'lucide-react';
import { useShallow } from 'zustand/shallow';
import SettingSection from './SettingSection';
import { useThemeStore } from '../../store/themeStore';
import { useToastStore } from '../../store/toastStore';
import ThemeCustomEditor from './ThemeCustomEditor';
import { CUSTOM_THEME_STORAGE_FULL, getDefaultTheme } from '../../types/theme';
import { toCssUrl } from '../../utils/themeInject';
import { ThemeOptionIcon } from '../home/web/ThemeToggleButton';
import { THEME_OPTIONS, type WebHomeTheme } from '../home/web/webHomeTheme';

const LIGHT_BG = 'url("data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%201600%20900%27%20width=%271600%27%20height=%27900%27%20preserveAspectRatio=%27xMidYMid%20slice%27%3E%3Cdefs%3E%3Cfilter%20id=%27f%27%20x=%27-10%25%27%20y=%27-10%25%27%20width=%27120%25%27%20height=%27120%25%27%3E%3CfeGaussianBlur%20stdDeviation=%2760%27/%3E%3C/filter%3E%3CradialGradient%20id=%27rg0%27%20cx=%2722%25%27%20cy=%2720%25%27%20r=%2760%25%27%3E%3Cstop%20offset=%270%25%27%20stop-color=%27%23e2eaf4%27/%3E%3Cstop%20offset=%27100%25%27%20stop-color=%27%23e2eaf4%27%20stop-opacity=%270%27/%3E%3C/radialGradient%3E%3CradialGradient%20id=%27rg1%27%20cx=%2778%25%27%20cy=%2770%25%27%20r=%2758%25%27%3E%3Cstop%20offset=%270%25%27%20stop-color=%27%23e8e4f0%27/%3E%3Cstop%20offset=%27100%25%27%20stop-color=%27%23e8e4f0%27%20stop-opacity=%270%27/%3E%3C/radialGradient%3E%3CradialGradient%20id=%27rg2%27%20cx=%2750%25%27%20cy=%2785%25%27%20r=%2750%25%27%3E%3Cstop%20offset=%270%25%27%20stop-color=%27%23e2ede8%27/%3E%3Cstop%20offset=%27100%25%27%20stop-color=%27%23e2ede8%27%20stop-opacity=%270%27/%3E%3C/radialGradient%3E%3C/defs%3E%3Crect%20width=%271600%27%20height=%27900%27%20fill=%27%23f7f8fb%27/%3E%3Cg%20filter=%27url(%23f)%27%3E%3Crect%20x=%27-400%27%20y=%27-300%27%20width=%272400%27%20height=%271500%27%20fill=%27url(%23rg0)%27/%3E%3Crect%20x=%27-400%27%20y=%27-300%27%20width=%272400%27%20height=%271500%27%20fill=%27url(%23rg1)%27/%3E%3Crect%20x=%27-400%27%20y=%27-300%27%20width=%272400%27%20height=%271500%27%20fill=%27url(%23rg2)%27/%3E%3C/g%3E%3C/svg%3E")';
const DARK_BG  = 'url("data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20viewBox=%270%200%201600%20900%27%20width=%271600%27%20height=%27900%27%20preserveAspectRatio=%27xMidYMid%20slice%27%3E%3Cdefs%3E%3CradialGradient%20id=%27rg0%27%20cx=%2718%25%27%20cy=%2716%25%27%20r=%2772%25%27%3E%3Cstop%20offset=%270%25%27%20stop-color=%27%23765038%27/%3E%3Cstop%20offset=%27100%25%27%20stop-color=%27%23765038%27%20stop-opacity=%270%27/%3E%3C/radialGradient%3E%3CradialGradient%20id=%27rg1%27%20cx=%2755%25%27%20cy=%2750%25%27%20r=%2762%25%27%3E%3Cstop%20offset=%270%25%27%20stop-color=%27%232c2848%27/%3E%3Cstop%20offset=%27100%25%27%20stop-color=%27%232c2848%27%20stop-opacity=%270%27/%3E%3C/radialGradient%3E%3CradialGradient%20id=%27rg2%27%20cx=%2786%25%27%20cy=%2782%25%27%20r=%2766%25%27%3E%3Cstop%20offset=%270%25%27%20stop-color=%27%231c4066%27/%3E%3Cstop%20offset=%27100%25%27%20stop-color=%27%231c4066%27%20stop-opacity=%270%27/%3E%3C/radialGradient%3E%3C/defs%3E%3Crect%20width=%271600%27%20height=%27900%27%20fill=%27%230c131a%27/%3E%3Crect%20x=%27-200%27%20y=%27-200%27%20width=%272000%27%20height=%271300%27%20fill=%27url(%23rg0)%27/%3E%3Crect%20x=%27-200%27%20y=%27-200%27%20width=%272000%27%20height=%271300%27%20fill=%27url(%23rg1)%27/%3E%3Crect%20x=%27-200%27%20y=%27-200%27%20width=%272000%27%20height=%271300%27%20fill=%27url(%23rg2)%27/%3E%3C/svg%3E")';

interface ThemeOptionProps {
  label: string;
  /** 基础主题缩略图；场景主题通过 data-scene-theme 从 sceneThemes.css 读取色板 */
  bg?: string;
  sceneTheme?: WebHomeTheme;
  selected: boolean;
  onClick: () => void;
}

const ThemeOption: React.FC<ThemeOptionProps> = ({ label, bg, sceneTheme, selected, onClick }) => (
  <button
    onClick={onClick}
    className={`${sceneTheme ? 'theme-scene-card' : 'theme-option-bg'} inline-flex relative rounded-lg overflow-hidden cursor-pointer transition-all duration-200 min-w-[120px] max-w-[180px] aspect-video ${
      selected ? 'theme-option-selected shadow-sm' : 'hover:border-gray-300 dark:hover:border-gray-600'
    }`}
    data-scene-theme={sceneTheme}
    title={`切换为${label}`}
    aria-pressed={selected}
  >
    <div
      className={sceneTheme ? 'theme-scene-card__bg absolute inset-0' : 'absolute inset-0 bg-cover bg-center'}
      style={bg ? { backgroundImage: bg } : undefined}
    />
    {sceneTheme && (
      <span className="theme-scene-card__glyph" aria-hidden="true">
        <ThemeOptionIcon theme={sceneTheme} />
      </span>
    )}
    <div className="theme-option-gradient absolute inset-0 flex flex-col justify-end p-2">
      {selected && (
        <span
          className="absolute top-1.5 left-1.5 inline-flex items-center gap-0.5 px-1 py-0.5 rounded-full text-[10px] font-semibold text-button-text bg-primary"
        >
          <Check size={9} />
        </span>
      )}
      <span className="theme-option-label text-xs font-semibold text-gray-900 dark:text-white">{label}</span>
    </div>
  </button>
);

const ThemeTab: React.FC = () => {
  const { isDark, isCustomTheme, sceneTheme, customTheme, setCustomTheme, setSceneTheme } = useThemeStore(
    useShallow((s) => ({
      isDark: s.isDark,
      isCustomTheme: s.isCustomTheme,
      sceneTheme: s.sceneTheme,
      customTheme: s.customTheme,
      setCustomTheme: s.setCustomTheme,
      setSceneTheme: s.setSceneTheme,
    }))
  );

  const addToast = useToastStore((s) => s.addToast);

  // 启用自定义：优先用上次保存的配置（切回预设不会清除它），否则以当前明暗基色默认值起步
  const handleCustomClick = () => {
    if (isCustomTheme) return;
    try {
      setCustomTheme(customTheme ?? getDefaultTheme(isDark));
    } catch (error) {
      addToast({
        type: 'warning',
        message:
          error instanceof Error && error.message === CUSTOM_THEME_STORAGE_FULL
            ? '存储空间不足，请移除背景图或改用更小的图片'
            : '启用自定义主题失败',
      });
    }
  };

  const customBg = customTheme?.bgImage
    ? toCssUrl(customTheme.bgImage)
    : isDark ? DARK_BG : LIGHT_BG;

  return (
    <SettingSection title="主题设置" icon={<Palette size={14} />}>
      <div className="theme-scene-grid flex flex-wrap items-start gap-2 p-4" role="group" aria-label="场景主题">
        {THEME_OPTIONS.map(({ id, label }) => (
          <ThemeOption
            key={id}
            label={label}
            sceneTheme={id}
            selected={sceneTheme === id}
            onClick={() => setSceneTheme(id)}
          />
        ))}
        <ThemeOption
          label="自定义"
          bg={customBg}
          selected={isCustomTheme}
          onClick={handleCustomClick}
        />
      </div>
      {isCustomTheme && <ThemeCustomEditor />}
    </SettingSection>
  );
};

export default ThemeTab;
