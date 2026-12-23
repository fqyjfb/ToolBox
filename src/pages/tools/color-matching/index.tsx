import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Clipboard, Copy, Loader2, Palette, Shuffle } from 'lucide-react';
import { apiService } from '../../../services/api';
import { localStorageService, STORAGE_KEYS } from '../../../services/localStorageService';
import { useToolPage } from '../../../hooks/useToolPage';
import type { ColorMatchingData, ColorMatchingPaletteColor } from '../../../types/colorMatching';
import ColorMatchingCard from './ColorMatchingCard';
import './ColorMatching.css';

const DEFAULT_HEX = '#33AAFF';
const RECENT_LIMIT = 8;

const normalizeHex = (value: string): string | null => {
  const cleaned = value.trim().replace(/[^0-9a-fA-F#]/g, '');
  const withHash = cleaned.startsWith('#') ? cleaned : `#${cleaned}`;
  return /^#[0-9a-fA-F]{6}$/.test(withHash) ? withHash.toUpperCase() : null;
};

const hexToRgb = (hex: string) => ({
  r: parseInt(hex.slice(1, 3), 16),
  g: parseInt(hex.slice(3, 5), 16),
  b: parseInt(hex.slice(5, 7), 16),
});

const rgbToHsl = (r: number, g: number, b: number) => {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  let h = 0;
  let s = 0;
  if (d !== 0) {
    s = d / (1 - Math.abs(2 * l - 1));
    switch (max) {
      case rn: h = ((gn - bn) / d) % 6; break;
      case gn: h = (bn - rn) / d + 2; break;
      default: h = (rn - gn) / d + 4; break;
    }
    h = Math.round(h * 60);
    if (h < 0) h += 360;
  }
  return { h, s: Math.round(s * 100), l: Math.round(l * 100) };
};

const ColorMatchingPage: React.FC = () => {
  const { handleCopy, addToast } = useToolPage();

  const [hex, setHex] = useState(DEFAULT_HEX);
  const [inputValue, setInputValue] = useState(DEFAULT_HEX);
  const [data, setData] = useState<ColorMatchingData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeScheme, setActiveScheme] = useState(0);
  const [refreshKey, setRefreshKey] = useState(0);
  const [recentColors, setRecentColors] = useState<string[]>(() =>
    localStorageService.get<string[]>(STORAGE_KEYS.COLOR_MATCHING_RECENT, [])
  );
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    const timer = window.setTimeout(() => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      apiService.getColorPalettes(hex, { signal: controller.signal })
        .then((result) => {
          if (controller.signal.aborted) return;
          setData(result);
          setActiveScheme(0);
          setLoading(false);
        })
        .catch((err: Error) => {
          if (controller.signal.aborted) return;
          setError(err.message || '获取配色方案失败');
          setLoading(false);
        });
    }, 300);

    return () => {
      window.clearTimeout(timer);
      abortRef.current?.abort();
    };
  }, [hex, refreshKey]);

  const updateColor = useCallback((value: string, notify = false): boolean => {
    const normalized = normalizeHex(value);
    if (!normalized) {
      if (notify) addToast({ message: '无效的颜色值', type: 'error' });
      return false;
    }
    setHex(normalized);
    setInputValue(normalized);
    setRecentColors((prev) => {
      const next = [normalized, ...prev.filter((item) => item !== normalized)].slice(0, RECENT_LIMIT);
      localStorageService.set(STORAGE_KEYS.COLOR_MATCHING_RECENT, next);
      return next;
    });
    return true;
  }, [addToast]);

  const handleInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    if (/^#?[0-9a-fA-F]*$/.test(value)) setInputValue(value);
  }, []);

  const handleInputConfirm = useCallback(() => {
    if (!updateColor(inputValue, true)) setInputValue(hex);
  }, [inputValue, hex, updateColor]);

  const handleInputKeyDown = useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') handleInputConfirm();
  }, [handleInputConfirm]);

  const handlePaste = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText();
      const cleaned = text.trim().replace(/[^0-9a-fA-F#]/g, '');
      if (updateColor(cleaned, true)) {
        addToast({ message: '已粘贴', type: 'success' });
      }
    } catch {
      addToast({ message: '粘贴失败，请手动输入 HEX', type: 'error' });
    }
  }, [updateColor, addToast]);

  const handleRandom = useCallback(() => {
    const r = Math.floor(Math.random() * 256).toString(16).padStart(2, '0');
    const g = Math.floor(Math.random() * 256).toString(16).padStart(2, '0');
    const b = Math.floor(Math.random() * 256).toString(16).padStart(2, '0');
    updateColor(`#${r}${g}${b}`);
  }, [updateColor]);

  const handleCopyHex = useCallback((colorHex: string, color?: ColorMatchingPaletteColor) => {
    handleCopy(colorHex, color ? `已复制 ${color.name} ${colorHex}` : `已复制 ${colorHex}`);
  }, [handleCopy]);

  const previewRgb = hexToRgb(hex);
  const previewHsl = rgbToHsl(previewRgb.r, previewRgb.g, previewRgb.b);
  const formats = [
    { label: 'HEX', value: hex },
    { label: 'RGB', value: `rgb(${previewRgb.r}, ${previewRgb.g}, ${previewRgb.b})` },
    { label: 'HSL', value: `hsl(${previewHsl.h}, ${previewHsl.s}%, ${previewHsl.l}%)` },
  ];

  const palettes = data?.palettes ?? [];
  const currentPalette = palettes[Math.min(activeScheme, Math.max(palettes.length - 1, 0))];

  return (
    <div className="h-full flex flex-col">
      <div className="flex items-center gap-3 mb-4">
        <Palette className="w-6 h-6 text-content-secondary" />
        <h2 className="text-lg font-semibold text-content-primary">色彩搭配</h2>
      </div>

      <div className="flex-1 flex flex-col lg:flex-row gap-4 min-h-0 overflow-hidden">
        <div className="w-full lg:w-80 flex-shrink-0 flex flex-col gap-3 overflow-y-auto">
          <div className="rounded-lg shadow-md p-3 transition-colors" style={{ backgroundColor: hex }}>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <input
                  type="text"
                  value={inputValue}
                  onChange={handleInputChange}
                  onBlur={handleInputConfirm}
                  onKeyDown={handleInputKeyDown}
                  className="w-full px-3 py-2 pr-9 rounded-lg bg-white text-[#18181b] font-mono text-sm shadow-sm outline-none"
                  placeholder="#33AAFF"
                  maxLength={7}
                  aria-label="输入 HEX 颜色值"
                />
                <button
                  type="button"
                  title="从剪贴板粘贴"
                  aria-label="粘贴 HEX"
                  onClick={handlePaste}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-[#71717a] hover:bg-menu-hover hover:text-[#18181b] transition-colors"
                >
                  <Clipboard size={14} />
                </button>
              </div>
              <input
                type="color"
                value={hex}
                onChange={(e) => updateColor(e.target.value)}
                className="cm-color-input w-9 h-9 rounded-lg bg-white shadow-sm cursor-pointer flex-shrink-0 border-0"
                aria-label="选择颜色"
              />
            </div>
            <div className="mt-2">
              <button
                type="button"
                onClick={handleRandom}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/90 text-[#18181b] text-xs font-medium shadow-sm hover:bg-white transition-colors"
              >
                <Shuffle size={13} />
                随机颜色
              </button>
            </div>
            <div className="mt-2 text-xs text-[#3f3f46] font-medium" style={{ textShadow: '0 1px 2px rgba(255,255,255,0.5)' }}>
              输入 HEX 或选择颜色生成配色
            </div>
          </div>

          <div className="bg-surface-secondary rounded-lg p-3">
            <h3 className="text-xs font-semibold text-content-secondary mb-2">颜色格式</h3>
            <div className="flex flex-col gap-1.5">
              {formats.map((item) => (
                <div key={item.label} className="flex items-center gap-2">
                  <span className="w-7 flex-shrink-0 text-xs text-content-secondary font-medium">{item.label}</span>
                  <div className="relative flex-1 min-w-0">
                    <input
                      type="text"
                      value={item.value}
                      readOnly
                      aria-label={item.label}
                      className="w-full px-2.5 py-1.5 pr-7 rounded-lg bg-surface text-content-primary font-mono text-xs outline-none"
                    />
                    <button
                      type="button"
                      title={`复制 ${item.label}`}
                      aria-label={`复制 ${item.label}`}
                      onClick={() => handleCopy(item.value)}
                      className="absolute right-1 top-1/2 -translate-y-1/2 p-0.5 rounded text-content-secondary hover:bg-menu-hover hover:text-content-primary transition-colors"
                    >
                      <Copy size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-surface-secondary rounded-lg p-3">
            <h3 className="text-xs font-semibold text-content-secondary mb-2">配色方案（{palettes.length}）</h3>
            <div className="flex flex-wrap gap-1.5">
              {palettes.map((palette, index) => (
                <button
                  key={palette.name}
                  type="button"
                  aria-pressed={index === activeScheme}
                  onClick={() => setActiveScheme(index)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                    index === activeScheme
                      ? 'bg-[#f59e0b] text-white'
                      : 'bg-surface text-content-primary hover:bg-menu-hover'
                  }`}
                >
                  {palette.name}
                </button>
              ))}
            </div>
          </div>

          {recentColors.length > 0 && (
            <div className="bg-surface-secondary rounded-lg p-3">
              <h3 className="text-xs font-semibold text-content-secondary mb-2">最近使用</h3>
              <div className="flex flex-wrap gap-1.5">
                {recentColors.map((color) => (
                  <button
                    key={color}
                    type="button"
                    style={{ backgroundColor: color }}
                    title={color}
                    aria-label={`使用颜色 ${color}`}
                    onClick={() => updateColor(color)}
                    className="w-6 h-6 rounded-md cursor-pointer shadow-[inset_0_0_0_1px_rgba(0,0,0,0.08)] transition-transform hover:scale-110"
                  />
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex-1 min-w-0 bg-surface rounded-lg shadow-md overflow-y-auto cm-main">
          <div className="p-4">
            {error ? (
              <div className="flex flex-col items-center justify-center gap-2 min-h-[240px] text-content-secondary text-center">
                <Palette className="w-10 h-10 text-content-tertiary" />
                <p className="text-sm m-0">{error}</p>
                <p className="text-xs text-content-tertiary m-0">请检查「设置 → 网络配置 → 60S API」的地址源是否可用</p>
                <button
                  type="button"
                  onClick={() => setRefreshKey((key) => key + 1)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-primary text-button-text rounded-lg text-xs font-medium hover:bg-primary-hover transition-colors"
                >
                  重试
                </button>
              </div>
            ) : loading && !data ? (
              <div className="flex flex-col items-center justify-center gap-2 min-h-[240px] text-content-secondary">
                <Loader2 size={28} className="animate-spin text-content-tertiary" />
                <p className="text-sm m-0">正在生成配色方案…</p>
              </div>
            ) : currentPalette ? (
              <>
                <div className="flex flex-wrap gap-1.5 mb-3">
                  {currentPalette.colors.map((color, index) => (
                    <button
                      key={`${color.hex}-${index}`}
                      type="button"
                      title={`点击复制 ${color.hex}`}
                      onClick={() => handleCopyHex(color.hex, color)}
                      className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-surface-secondary hover:bg-menu-hover text-xs transition-colors"
                    >
                      <span
                        className="w-5 h-5 rounded flex-shrink-0 shadow-[inset_0_0_0_1px_rgba(0,0,0,0.08)]"
                        style={{ backgroundColor: color.hex }}
                      />
                      <span className="font-medium text-content-primary">{color.name}</span>
                      <span className="font-mono text-content-primary">{color.hex.toUpperCase()}</span>
                    </button>
                  ))}
                </div>

                <div className="flex items-center justify-between gap-3 mb-2">
                  <h3 className="text-sm font-semibold text-content-primary m-0">
                    {currentPalette.name}
                    {loading && <Loader2 size={13} className="animate-spin inline ml-2 text-content-tertiary" />}
                  </h3>
                  <button
                    type="button"
                    onClick={() => handleCopy(currentPalette.colors.map((c) => c.hex).join('\n'), '已复制整组 HEX')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-primary text-button-text rounded-lg text-xs font-medium hover:bg-primary-hover transition-colors flex-shrink-0"
                  >
                    <Copy size={13} />
                    复制整组 HEX
                  </button>
                </div>

                <div className="cm-card-grid">
                  {palettes.map((palette, index) => (
                    <ColorMatchingCard
                      key={palette.name}
                      palette={palette}
                      isActive={index === activeScheme}
                      onSelect={() => setActiveScheme(index)}
                      onCopyHex={(colorHex, color) => handleCopyHex(colorHex, color)}
                    />
                  ))}
                </div>
              </>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ColorMatchingPage;
