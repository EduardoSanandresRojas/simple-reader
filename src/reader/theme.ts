import type { FontChoice, Theme, ViewSettings } from '../types';

/** The name of the custom highlight that underlines saved words (word-marks.ts). */
export const WORD_MARK = 'sr-saved-word';

export const THEMES: Record<Theme, { bg: string; fg: string }> = {
  light: { bg: '#ffffff', fg: '#1a1a1a' },
  dark: { bg: '#121212', fg: '#e6e6e6' },
  sepia: { bg: '#f4ecd8', fg: '#433422' },
};

const FONTS: Record<FontChoice, string> = {
  book: '',
  serif: `Georgia, 'Yu Mincho', 'Hiragino Mincho ProN', 'Noto Serif JP', 'Noto Serif CJK JP', serif`,
  sans: `system-ui, 'Segoe UI', Roboto, 'Yu Gothic', 'Hiragino Sans', 'Noto Sans JP', 'Noto Sans CJK JP', sans-serif`,
};

/** CSS injected into every EPUB section document. */
export function epubCss({ theme, fontSize, font, lineHeight, writing }: ViewSettings): string {
  const { bg, fg } = THEMES[theme];
  // 'horizontal' overrides the book's vertical layout. The override must reach every element, because
  // a book can set writing-mode on its own descendants (e.g. ruby or headings) and those would stay vertical.
  const horizontal = writing === 'horizontal'
    ? `html { writing-mode: horizontal-tb !important; -webkit-writing-mode: horizontal-tb !important; direction: ltr !important; text-orientation: mixed !important; }
       body { writing-mode: horizontal-tb !important; -webkit-writing-mode: horizontal-tb !important; direction: ltr !important; text-orientation: mixed !important; }
       body * { writing-mode: horizontal-tb !important; -webkit-writing-mode: horizontal-tb !important; text-orientation: mixed !important; }`
    : '';
  // Light keeps the book's own colours; the other themes override them or dark books stay unreadable.
  const force =
    theme === 'light'
      ? ''
      : `body *:not(a) { color: inherit !important; background-color: transparent !important; }
         a { color: ${theme === 'dark' ? '#8ab4f8' : '#7a4a1d'} !important; }`;
  return `
    html { background: ${bg} !important; color: ${fg} !important; ${fontSize === 100 ? '' : `font-size: ${fontSize}% !important;`} }
    body { background: transparent !important; color: ${fg} !important; }
    ${force}${horizontal}
    ${FONTS[font] && `body, body *:not(pre, code, kbd, samp, pre *, code *) { font-family: ${FONTS[font]} !important; }`}
    ${lineHeight ? `body, body :is(p, li, dd, dt, blockquote, div, section, article, span, em, i, b, strong, a) { line-height: ${lineHeight / 100} !important; }` : ''}
    ::highlight(${WORD_MARK}) { text-decoration: underline 2px ${theme === 'sepia' ? '#3f9a5b' : '#35c27a'}; }
    ::selection { background: ${theme === 'dark' ? '#3b5b8a' : '#b3d4fc'}; color: inherit; }
    rt, rp { user-select: none !important; -webkit-user-select: none !important; }
  `;
}
