import type { CSSProperties } from 'react';

export const headingFonts = ['Mea Culpa', 'Great Vibes', 'Allura', 'Cormorant Garamond', 'Playfair Display'] as const;
export const detailsFonts = ['Poppins', 'Inter', 'Montserrat', 'Lato', 'DM Sans'] as const;
export const fontStyles = ['normal', 'bold', 'italic', 'bold-italic'] as const;
export type WeddingFontStyle = (typeof fontStyles)[number];

export interface SectionTypography {
  headingFont?: (typeof headingFonts)[number];
  detailsFont?: (typeof detailsFonts)[number];
  headingColor?: string;
  detailsColor?: string;
  headingFontStyle?: WeddingFontStyle;
  detailsFontStyle?: WeddingFontStyle;
}

export function normalizeSectionTypography(input: unknown): SectionTypography | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return undefined;
  const raw = input as Record<string, unknown>;
  const value: SectionTypography = {};
  const headingFont = headingFonts.find(font => font === raw.headingFont);
  const detailsFont = detailsFonts.find(font => font === raw.detailsFont);
  if (headingFont) value.headingFont = headingFont;
  if (detailsFont) value.detailsFont = detailsFont;
  if (typeof raw.headingColor === 'string' && /^#[0-9a-f]{6}$/i.test(raw.headingColor)) value.headingColor = raw.headingColor.toUpperCase();
  if (typeof raw.detailsColor === 'string' && /^#[0-9a-f]{6}$/i.test(raw.detailsColor)) value.detailsColor = raw.detailsColor.toUpperCase();
  const headingStyle = fontStyles.find(style => style === raw.headingFontStyle);
  const detailsStyle = fontStyles.find(style => style === raw.detailsFontStyle);
  if (headingStyle) value.headingFontStyle = headingStyle;
  if (detailsStyle) value.detailsFontStyle = detailsStyle;
  return Object.keys(value).length ? value : undefined;
}

export function mergeSectionTypography(draft: SectionTypography | undefined, source: SectionTypography | undefined, baseline: SectionTypography | undefined): SectionTypography | undefined {
  const edited = normalizeSectionTypography(draft);
  const saved = normalizeSectionTypography(baseline);
  const current = normalizeSectionTypography(source);
  return normalizeSectionTypography({
    headingFont: edited?.headingFont !== saved?.headingFont ? edited?.headingFont : current?.headingFont,
    detailsFont: edited?.detailsFont !== saved?.detailsFont ? edited?.detailsFont : current?.detailsFont,
    headingColor: edited?.headingColor !== saved?.headingColor ? edited?.headingColor : current?.headingColor,
    detailsColor: edited?.detailsColor !== saved?.detailsColor ? edited?.detailsColor : current?.detailsColor,
    headingFontStyle: edited?.headingFontStyle !== saved?.headingFontStyle ? edited?.headingFontStyle : current?.headingFontStyle,
    detailsFontStyle: edited?.detailsFontStyle !== saved?.detailsFontStyle ? edited?.detailsFontStyle : current?.detailsFontStyle,
  });
}

export function typographyTextStyle(typography: SectionTypography | undefined, kind: 'heading' | 'details'): CSSProperties | undefined {
  const appearance = normalizeSectionTypography(typography);
  const font = kind === 'heading' ? appearance?.headingFont : appearance?.detailsFont;
  const color = kind === 'heading' ? appearance?.headingColor : appearance?.detailsColor;
  const style = kind === 'heading' ? appearance?.headingFontStyle : appearance?.detailsFontStyle;
  if (!font && !color && !style) return undefined;
  return {
    fontFamily: font ? `"${font}", ${kind === 'heading' ? 'serif' : 'sans-serif'}` : undefined,
    color,
    ...(style ? {
      fontWeight: style === 'bold' || style === 'bold-italic' ? 700 : 400,
      fontStyle: style === 'italic' || style === 'bold-italic' ? 'italic' : 'normal',
    } : {}),
  };
}
