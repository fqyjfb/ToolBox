import React, { useEffect, useRef, useState } from 'react';
import fireflyIconUrl from '../../../assets/firefly/firefly-icon.svg';
import { FireflyLoader } from './FireflyIcons';
import { THEME_OPTIONS, readWebHomeTheme, type WebHomeTheme } from './webHomeTheme';
import './ThemeToggleButton.css';

interface GlyphProps {
  /** 章节导航显示罗马数字；主题按钮不传，采用方形取景 */
  numeral?: string;
  /** 选中 / 发光态 */
  active?: boolean;
}

/** 雪花 / 冰晶灵光：doc/资料/雪镜/index.html §3 隐藏式导航 A 同一几何，导航与切换按钮共用 */
export const SnowflakeGlyph: React.FC<GlyphProps> = ({ numeral, active = false }) => (
  <svg
    viewBox={numeral ? '0 0 48 72' : '6 20 36 36'}
    aria-hidden="true"
    focusable="false"
    className={`ls-flk${active ? ' ls-flk--active' : ''}`}
  >
    <circle className="ls-flk__halo" cx="24" cy="38" r="18" />
    <g className="ls-flk__dust">
      <circle cx="10" cy="30" r="1.4" />
      <circle cx="38" cy="33" r="1.2" />
      <circle cx="24" cy="60" r="1.3" />
    </g>
    <g className="ls-flk__body">
      <ellipse cx="24" cy="38" rx="2.6" ry="11" />
      <ellipse cx="24" cy="38" rx="2.6" ry="11" transform="rotate(60 24 38)" />
      <ellipse cx="24" cy="38" rx="2.6" ry="11" transform="rotate(120 24 38)" />
    </g>
    <circle className="ls-flk__inner" cx="24" cy="38" r="3.6" />
    {numeral && <text className="ls-flk__num" x="24" y="66" textAnchor="middle">{numeral}</text>}
  </svg>
);

/** 曦光灵光：doc/资料/晨曦/index.html §3 隐藏式导航 A 同一几何，导航与切换按钮共用 */
export const SunspotGlyph: React.FC<GlyphProps> = ({ numeral, active = false }) => (
  <svg
    viewBox={numeral ? '0 0 48 72' : '6 20 36 36'}
    aria-hidden="true"
    focusable="false"
    className={`ld-spot${active ? ' ld-spot--active' : ''}`}
  >
    <circle className="ld-spot__halo" cx="24" cy="38" r="18" />
    <g className="ld-spot__dust">
      <circle cx="10" cy="30" r="1.4" />
      <circle cx="38" cy="33" r="1.2" />
      <circle cx="24" cy="60" r="1.3" />
    </g>
    <g className="ld-spot__body">
      <circle cx="24" cy="38" r="7" />
      <ellipse cx="24" cy="38" rx="13" ry="2.2" />
      <ellipse cx="24" cy="38" rx="2.2" ry="13" />
    </g>
    <circle className="ld-spot__inner" cx="24" cy="38" r="4" />
    {numeral && <text className="ld-spot__num" x="24" y="66" textAnchor="middle">{numeral}</text>}
  </svg>
);

/** 潮汐灵光：doc/资料/听海/index.html §3 隐藏式导航 A 同一几何，导航与切换按钮共用 */
export const TideGlyph: React.FC<GlyphProps> = ({ numeral, active = false }) => (
  <svg
    viewBox={numeral ? '0 0 48 72' : '6 20 36 36'}
    aria-hidden="true"
    focusable="false"
    className={`sw-tide${active ? ' sw-tide--active' : ''}`}
  >
    <circle className="sw-tide__halo" cx="24" cy="38" r="18" />
    <g className="sw-tide__body">
      <path d="M24 30c4 6 7 9 7 13a7 7 0 0 1-14 0c0-4 3-7 7-13Z" />
      <ellipse cx="24" cy="44" rx="13" ry="2.4" />
    </g>
    <circle className="sw-tide__inner" cx="24" cy="42" r="3.4" />
    {numeral && <text className="sw-tide__num" x="24" y="66" textAnchor="middle">{numeral}</text>}
  </svg>
);

/** 星轨灵光：遨游深空巨行星与星环几何，呼应 VoyageStage 巨行星章，与风暴风信星标区分 */
export const VoyageGlyph: React.FC<GlyphProps> = ({ numeral, active = false }) => (
  <svg
    viewBox={numeral ? '0 0 48 72' : '6 20 36 36'}
    aria-hidden="true"
    focusable="false"
    className={`vy-orbit${active ? ' vy-orbit--active' : ''}`}
  >
    <circle className="vy-orbit__halo" cx="24" cy={numeral ? 30 : 38} r="13" />
    <g transform={numeral ? undefined : 'translate(0 8)'}>
      <g className="vy-orbit__body">
        <path fillRule="evenodd" transform="rotate(-24 24 30)" d="M8 30 A16 5 0 1 0 40 30 A16 5 0 1 0 8 30 Z M12 30 A12 2.6 0 1 1 36 30 A12 2.6 0 1 1 12 30 Z" />
        <circle cx="24" cy="30" r="7.6" />
      </g>
      <circle className="vy-orbit__inner" cx="21" cy="27" r="2.2" />
    </g>
    {numeral && <text className="vy-orbit__num" x="24" y="62" textAnchor="middle">{numeral}</text>}
  </svg>
);

/** 风信星标：doc/资料/风暴/index.html §3 隐藏式导航 A 同一几何，对齐其它灵光中心 */
export const StormGlyph: React.FC<GlyphProps> = ({ numeral, active = false }) => (
  <svg
    viewBox={numeral ? '0 0 48 72' : '6 20 36 36'}
    aria-hidden="true"
    focusable="false"
    className={`st-wp${active ? ' st-wp--active' : ''}`}
  >
    <circle className="st-wp__halo" cx="24" cy="38" r="13" />
    <path className="st-wp__body" d="M24 22 L28 34 L40 38 L28 42 L24 54 L20 42 L8 38 L20 34 Z" />
    <path className="st-wp__inner" d="M24 31 L26 36 L31 38 L26 40 L24 45 L22 40 L17 38 L22 36 Z" />
    {numeral && <text className="st-wp__num" x="24" y="66" textAnchor="middle">{numeral}</text>}
  </svg>
);

/** 花信星标：doc/资料/繁花/index.html §3 隐藏式导航 A 五瓣花几何，导航与切换按钮共用 */
export const BloomGlyph: React.FC<GlyphProps> = ({ numeral, active = false }) => (
  <svg
    viewBox={numeral ? '0 0 48 72' : '6 20 36 36'}
    aria-hidden="true"
    focusable="false"
    className={`bf-blm${active ? ' bf-blm--active' : ''}`}
  >
    <circle className="bf-blm__halo" cx="24" cy={numeral ? 30 : 38} r="13" />
    <g transform={numeral ? undefined : 'translate(0 8)'}>
      <path className="bf-blm__body" d="M20.5 25.1Q19.6 17.2 24.0 15.0Q28.4 17.2 27.5 25.1Q34.8 21.9 38.3 25.4Q37.5 30.2 29.7 31.9Q35.1 37.7 32.8 42.1Q27.9 42.9 24.0 36.0Q20.1 42.9 15.2 42.1Q12.9 37.7 18.3 31.9Q10.5 30.2 9.7 25.4Q13.2 21.9 20.5 25.1Z" />
      <circle className="bf-blm__inner" cx="24" cy="30" r="3.6" />
    </g>
    {numeral && <text className="bf-blm__num" x="24" y="62" textAnchor="middle">{numeral}</text>}
  </svg>
);

/** 雨滴灵光：doc/资料/江南/index.html §3 隐藏式导航 A 水滴几何，导航与切换按钮共用 */
export const JiangnanGlyph: React.FC<GlyphProps> = ({ numeral, active = false }) => (
  <svg
    viewBox={numeral ? '0 0 48 72' : '6 20 36 36'}
    aria-hidden="true"
    focusable="false"
    className={`jn-drop${numeral ? ' jn-drop--numeral' : ''}${active ? ' jn-drop--active' : ''}`}
  >
    <circle className="jn-drop__halo" cx="24" cy={numeral ? 30 : 38} r="13" />
    <g transform={numeral ? undefined : 'translate(0 8)'}>
      <path className="jn-drop__body" d="M24 14C24 14 14 27 14 34.5A10 10 0 0 0 34 34.5C34 27 24 14 24 14Z" />
      <circle className="jn-drop__inner" cx="24" cy="35" r="3.4" />
    </g>
    {numeral && <text className="jn-drop__num" x="24" y="62" textAnchor="middle">{numeral}</text>}
  </svg>
);

/** 非萤森主题灵光几何统一出口：主题按钮、导航与探索按钮共用同一视觉家族 */
export const ThemeGlyph: React.FC<{ theme: WebHomeTheme; active?: boolean }> = ({ theme, active = false }) => {
  if (theme === 'jiangnan') return <JiangnanGlyph active={active} />;
  if (theme === 'bloom') return <BloomGlyph active={active} />;
  if (theme === 'voyage') return <VoyageGlyph active={active} />;
  if (theme === 'storm') return <StormGlyph active={active} />;
  if (theme === 'seawatch') return <TideGlyph active={active} />;
  if (theme === 'daybreak') return <SunspotGlyph active={active} />;
  if (theme === 'snowmirror') return <SnowflakeGlyph active={active} />;
  return null;
};

/** 主题图标：萤森用项目萤火虫 SVG，其余主题复用灵光几何 */
export const ThemeOptionIcon: React.FC<{ theme: WebHomeTheme }> = ({ theme }) =>
  theme === 'lumina'
    ? <img className="lf-theme-toggle__firefly" src={fireflyIconUrl} alt="" aria-hidden="true" />
    : <ThemeGlyph theme={theme} active />;

interface ThemeToggleButtonProps {
  theme: WebHomeTheme;
  onSelect: (theme: WebHomeTheme) => void;
  /** hover = Web 端悬停展开；touch = 手机端点击展开（默认 hover，保持 Web 行为不变） */
  variant?: 'hover' | 'touch';
}

/** 场景主题切换：Web 端悬停向左展开，手机端点击向上弹出，共用同一套主题选项与图标 */
const ThemeToggleButton: React.FC<ThemeToggleButtonProps> = ({ theme, onSelect, variant = 'hover' }) => {
  const currentLabel = THEME_OPTIONS.find((item) => item.id === theme)?.label ?? '萤森';
  const [expanded, setExpanded] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (variant !== 'touch' || !expanded) return;
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setExpanded(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setExpanded(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [variant, expanded]);

  const handleSelect = (next: WebHomeTheme) => {
    onSelect(next);
    if (variant === 'touch') setExpanded(false);
  };

  const isTouch = variant === 'touch';

  return (
    <div
      ref={rootRef}
      className={`lf-theme-toggle${isTouch ? ' lf-theme-toggle--touch' : ''}${isTouch && expanded ? ' is-expanded' : ''}`}
      role="group"
      aria-label="场景主题切换"
    >
      <div className="lf-theme-toggle__options">
        {THEME_OPTIONS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            className={`lf-theme-toggle__option${theme === id ? ' is-active' : ''}`}
            aria-label={`切换到${label}主题`}
            aria-pressed={theme === id}
            title={`切换到${label}主题`}
            onClick={() => handleSelect(id)}
          >
            <span className="lf-theme-toggle__option-icon" aria-hidden="true"><ThemeOptionIcon theme={id} /></span>
            <span className="lf-theme-toggle__option-label">{label}</span>
          </button>
        ))}
      </div>
      <button
        type="button"
        className="lf-theme-toggle__ball"
        aria-label={isTouch ? `当前${currentLabel}主题，点击展开主题列表` : `当前${currentLabel}主题，悬停展开主题列表`}
        aria-haspopup={isTouch ? 'true' : undefined}
        aria-expanded={isTouch ? expanded : undefined}
        title={`当前${currentLabel}主题`}
        onClick={isTouch ? () => setExpanded(prev => !prev) : undefined}
      >
        <ThemeOptionIcon theme={theme} />
      </button>
    </div>
  );
};

interface SceneLoaderProps {
  size?: 'sm' | 'lg';
  label?: string;
  /** 未传时按本地存储读取当前 Web 首页场景主题 */
  theme?: WebHomeTheme;
}

/** 灵光类加载动画共用骨架：三枚错时巡游 + 柔光晕，参照 FireflyLoader 结构 */
const GlyphLoader: React.FC<{
  variant: 'ls-flk' | 'ld-spot' | 'sw-tide' | 'vy-orbit' | 'st-storm' | 'bf-blm' | 'jn-drop';
  glyph: React.ReactNode;
  size: 'sm' | 'lg';
  label: string;
}> = ({ variant, glyph, size, label }) => (
  <div className={`scene-glyph-loader scene-glyph-loader--${variant} scene-glyph-loader--${size}`} role="status" aria-label={label}>
    <div className="scene-glyph-loader__stage" aria-hidden="true">
      <span className="scene-glyph-loader__glow" />
      {[34, 26, 20].map((px, i) => (
        <span
          key={px}
          className="scene-glyph-loader__item"
          style={{ '--glyph-load-size': `${px}px`, '--glyph-load-delay': i ? `${-i * 0.95}s` : '0s' } as React.CSSProperties}
        >{glyph}</span>
      ))}
    </div>
    {size === 'lg' && <span className="scene-glyph-loader__text">{label}</span>}
  </div>
);

export const SnowflakeLoader: React.FC<Omit<SceneLoaderProps, 'theme'>> = ({ size = 'sm', label = '落雪引路，加载中…' }) => (
  <GlyphLoader variant="ls-flk" glyph={<SnowflakeGlyph active />} size={size} label={label} />
);

export const DaybreakLoader: React.FC<Omit<SceneLoaderProps, 'theme'>> = ({ size = 'sm', label = '微光引路，加载中…' }) => (
  <GlyphLoader variant="ld-spot" glyph={<SunspotGlyph active />} size={size} label={label} />
);

export const TideLoader: React.FC<Omit<SceneLoaderProps, 'theme'>> = ({ size = 'sm', label = '潮声引路，加载中…' }) => (
  <GlyphLoader variant="sw-tide" glyph={<TideGlyph active />} size={size} label={label} />
);

export const VoyageLoader: React.FC<Omit<SceneLoaderProps, 'theme'>> = ({ size = 'sm', label = '星辉引路，加载中…' }) => (
  <GlyphLoader variant="vy-orbit" glyph={<VoyageGlyph active />} size={size} label={label} />
);

/** 风暴加载动画：风信星标骨架，柔光晕雷青色与文案区分 */
export const StormLoader: React.FC<Omit<SceneLoaderProps, 'theme'>> = ({ size = 'sm', label = '风雨引路，加载中…' }) => (
  <GlyphLoader variant="st-storm" glyph={<StormGlyph active />} size={size} label={label} />
);

export const BloomLoader: React.FC<Omit<SceneLoaderProps, 'theme'>> = ({ size = 'sm', label = '花风引路，加载中…' }) => (
  <GlyphLoader variant="bf-blm" glyph={<BloomGlyph active />} size={size} label={label} />
);

export const JiangnanLoader: React.FC<Omit<SceneLoaderProps, 'theme'>> = ({ size = 'sm', label = '烟雨引路，加载中…' }) => (
  <GlyphLoader variant="jn-drop" glyph={<JiangnanGlyph active />} size={size} label={label} />
);

/** Web 加载动画统一出口：萤森萤火虫、雪镜雪花、晨曦曦光、听海潮汐、遨游星轨、风暴风信星标、繁花花信、江南雨滴 */
export const SceneLoader: React.FC<SceneLoaderProps> = ({ size = 'sm', label, theme }) => {
  const activeTheme = theme ?? readWebHomeTheme();
  if (activeTheme === 'snowmirror') return <SnowflakeLoader size={size} label={label} />;
  if (activeTheme === 'daybreak') return <DaybreakLoader size={size} label={label} />;
  if (activeTheme === 'seawatch') return <TideLoader size={size} label={label} />;
  if (activeTheme === 'voyage') return <VoyageLoader size={size} label={label} />;
  if (activeTheme === 'storm') return <StormLoader size={size} label={label} />;
  if (activeTheme === 'bloom') return <BloomLoader size={size} label={label} />;
  if (activeTheme === 'jiangnan') return <JiangnanLoader size={size} label={label} />;
  return <FireflyLoader size={size} label={label} />;
};

export default ThemeToggleButton;
