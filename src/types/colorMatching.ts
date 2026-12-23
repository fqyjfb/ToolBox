// 60S API 配色接口类型定义（对应 doc/资料/配色API.md）

export interface ColorMatchingHsl {
  h: number;
  s: number;
  l: number;
}

export interface ColorMatchingRgb {
  r: number;
  g: number;
  b: number;
}

export interface ColorMatchingInput {
  hex: string;
  rgb: ColorMatchingRgb;
  hsl: ColorMatchingHsl;
  name: string;
}

export interface ColorMatchingMetadata {
  applications: string[];
  color_theory: string;
  total_palettes: number;
}

export interface ColorMatchingPaletteColor {
  hex: string;
  name: string;
  role: string;
  theory: string;
}

export interface ColorMatchingPalette {
  name: string;
  description: string;
  colors: ColorMatchingPaletteColor[];
}

export interface ColorMatchingResponse {
  code: number;
  message: string;
  data?: {
    input: ColorMatchingInput;
    palettes: ColorMatchingPalette[];
    metadata: ColorMatchingMetadata;
  };
}

export type ColorMatchingData = NonNullable<ColorMatchingResponse['data']>;
