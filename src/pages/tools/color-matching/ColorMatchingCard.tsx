import React, { useState } from 'react';
import { Palette } from 'lucide-react';
import type { ColorMatchingPalette, ColorMatchingPaletteColor } from '../../../types/colorMatching';
import './ColorMatching.css';

interface ColorMatchingCardProps {
  palette: ColorMatchingPalette;
  isActive: boolean;
  onSelect: () => void;
  onCopyHex: (hex: string, color: ColorMatchingPaletteColor) => void;
}

const PaletteGlyph: React.FC<{ size?: number }> = ({ size = 22 }) => (
  <Palette width={size} height={size} strokeWidth={1.8} aria-hidden="true" />
);

/** 按 sRGB 感知亮度判断色块上的图标与文字用深色还是浅色 */
const isLightHex = (hex: string): boolean => {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 150;
};

const ColorMatchingCard: React.FC<ColorMatchingCardProps> = ({ palette, isActive, onSelect, onCopyHex }) => {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const strips = palette.colors.slice(0, 4);
  const baseWidth = 320 / Math.max(strips.length, 1);
  const revealIndex = hoveredIndex ?? 0;
  const revealColor = strips[revealIndex];
  const revealLeft = baseWidth * revealIndex + baseWidth / 2 + 20;
  const revealLight = revealColor ? isLightHex(revealColor.hex) : false;

  const cardVars = {
    '--cm-strip-count': strips.length,
    '--cm-c1': strips[0]?.hex,
    '--cm-c2': strips[1]?.hex,
    '--cm-c3': strips[2]?.hex,
    '--cm-c4': strips[3]?.hex,
  } as React.CSSProperties;

  return (
    <div className={`cm-card ${isActive ? 'is-active' : ''}`} style={cardVars}>
      <div className={`cm-reveal ${hoveredIndex !== null ? 'is-visible' : ''}`} style={{
        left: `${revealLeft}px`,
        backgroundColor: revealColor?.hex,
        color: revealLight ? '#18181B' : '#FFFFFF',
      }} aria-hidden="true">
        <PaletteGlyph size={20} />
      </div>
      <div className="cm-strips">
        {strips.map((color, index) => {
          const light = isLightHex(color.hex);
          return (
            <div
              key={`${color.hex}-${index}`}
              className={`cm-cores cm-cor${index + 1} ${hoveredIndex === index ? 'is-hovered' : ''}`}
              onMouseEnter={() => setHoveredIndex(index)}
              onMouseLeave={() => setHoveredIndex(null)}
              onFocus={() => setHoveredIndex(index)}
              onBlur={() => setHoveredIndex(null)}
            >
              <button
                type="button"
                className="cm-strip"
                style={{ '--cm-strip-text': light ? '#18181B' : '#FFFFFF' } as React.CSSProperties}
                title={`${color.name} ${color.hex}`}
                aria-label={`${color.name} ${color.hex}，点击复制`}
                onClick={() => onCopyHex(color.hex, color)}
              >
                {index === 0 && <span className="cm-func">悬停查看</span>}
              </button>
              <div className="cm-nome">{color.hex.replace('#', '').toUpperCase()}</div>
            </div>
          );
        })}
      </div>
      <button type="button" className="cm-card-meta" onClick={onSelect} aria-pressed={isActive}>
        <span className="cm-card-name">
          <PaletteGlyph size={14} />
          {palette.name}
        </span>
        <span className="cm-card-count">{palette.colors.length} 色</span>
      </button>
    </div>
  );
};

export default ColorMatchingCard;
