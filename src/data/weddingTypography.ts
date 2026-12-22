import type { CSSProperties } from 'react';

export const headingFonts = ['Mea Culpa', 'Great Vibes', 'Allura', 'Cormorant Garamond', 'Playfair Display'] as const;
export const detailsFonts = ['Poppins', 'Inter', 'Montserrat', 'Lato', 'DM Sans'] as const;

export interface SectionTypography {
  headingFont?: (typeof headingFonts)[number];
  detailsFont?: (typeof detailsFonts)[number];
  headingColor?: string;
  detailsColor?: string;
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
  });
}

export function typographyTextStyle(typography: SectionTypography | undefined, kind: 'heading' | 'details'): CSSProperties | undefined {
  const appearance = normalizeSectionTypography(typography);
  const font = kind === 'heading' ? appearance?.headingFont : appearance?.detailsFont;
  const color = kind === 'heading' ? appearance?.headingColor : appearance?.detailsColor;
  if (!font && !color) return undefined;
  return {
    fontFamily: font ? `"${font}", ${kind === 'heading' ? 'serif' : 'sans-serif'}` : undefined,
    color,
  };
}
