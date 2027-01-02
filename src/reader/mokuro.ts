// The text of a manga as mokuro wrote it (https://github.com/kha-white/mokuro): one JSON per volume with the speech bubbles of
// each page, in pixels of its image. The file sits inside the archive or was added next to it. It is untrusted input.
import { sortPageNames } from './manga-nav';

export interface OcrBlock {
  /** Left, top, width and height as fractions of the page. */
  x: number;
  y: number;
  w: number;
  h: number;
  vertical: boolean;
  /** Text height as a fraction of the page's width. */
  size: number;
  lines: string[];
}
export interface OcrPage {
  path: string;
  blocks: OcrBlock[];
}

const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;
const clamp = (n: number, max: number) => Math.min(max, Math.max(0, n));

function readBlock(raw: any, width: number, height: number): OcrBlock[] {
  const lines = Array.isArray(raw?.lines) ? raw.lines.filter((l: unknown): l is string => typeof l === 'string' && !!l.trim()) : [];
  if (!lines.length || !Array.isArray(raw.box) || raw.box.length !== 4 || !raw.box.every((n: unknown) => Number.isFinite(n))) return [];
  const [x0, x1] = [clamp(raw.box[0], width), clamp(raw.box[2], width)];
  const [y0, y1] = [clamp(raw.box[1], height), clamp(raw.box[3], height)];
  if (x1 <= x0 || y1 <= y0) return [];
  const vertical = raw.vertical === true;
  // The detected size is a guess: the longest line must fit the bubble, and so must the lines side by side.
  const longest = Math.max(...lines.map((l: string) => [...l].length));
  const [along, across] = vertical ? [y1 - y0, x1 - x0] : [x1 - x0, y1 - y0];
  const size = Math.min(positive(raw.font_size) ? raw.font_size : Infinity, along / longest, across / lines.length);
  return [{ x: x0 / width, y: y0 / height, w: (x1 - x0) / width, h: (y1 - y0) / height, vertical, size: size / width, lines }];
}

/** The pages of a .mokuro file; throws when it is not one. */
export function parseMokuro(json: string): OcrPage[] {
  const pages = (JSON.parse(json) as { pages?: unknown } | null)?.pages;
  if (!Array.isArray(pages)) throw new Error('not a mokuro file');
  return pages.map((p: any) => ({
    path: typeof p?.img_path === 'string' ? p.img_path : '',
    blocks: positive(p?.img_width) && positive(p?.img_height) && Array.isArray(p.blocks) ? p.blocks.flatMap((b: unknown) => readBlock(b, p.img_width, p.img_height)) : [],
  }));
}

const key = (path: string) => path.replaceAll('\\', '/').toLowerCase().replace(/\.[^./]*$/, '');

/**
 * The text of each image of the archive. By path, whatever folder wraps it and whatever the images were converted to; when no
 * name matches (renamed pages) and there are as many pages as images, by position.
 */
export function matchPages(names: string[], pages: OcrPage[]): (OcrPage | undefined)[] {
  const byPath = new Map(pages.map((p) => [key(p.path), p]));
  const found = names.map((name) => {
    const parts = key(name).split('/');
    for (let i = 0; i < parts.length; i++) {
      const page = byPath.get(parts.slice(i).join('/'));
      if (page) return page;
    }
    return undefined;
  });
  if (found.some(Boolean) || names.length !== pages.length) return found;
  const inOrder = sortPageNames(pages.map((p) => p.path));
  return inOrder.length === pages.length ? inOrder.map((path) => byPath.get(key(path))) : pages;
}

/** The text over a page's image: invisible until the pointer or a tap is on a bubble, and always selectable. */
export function textLayer(page: OcrPage, img: HTMLImageElement): HTMLElement {
  const layer = document.createElement('div');
  layer.className = 'sr-ocr-layer';
  for (const b of page.blocks) {
    const p = document.createElement('p');
    p.className = 'sr-ocr';
    p.lang = 'ja';
    p.style.cssText = `left:${b.x * 100}%;top:${b.y * 100}%;width:${b.w * 100}%;height:${b.h * 100}%;font-size:${b.size * 100}cqw;` +
      // Lines share the bubble evenly, as they do in the drawing.
      `line-height:${((b.vertical ? b.w : b.h) * 100) / b.lines.length}${b.vertical ? 'cqw' : 'cqh'};writing-mode:${b.vertical ? 'vertical-rl' : 'horizontal-tb'}`;
    for (const line of b.lines) {
      const span = document.createElement('span');
      span.textContent = line;
      p.append(span);
    }
    layer.append(p);
  }
  // The image is letterboxed inside its box (object-fit: contain): the layer covers the picture, not the box.
  new ResizeObserver(() => {
    if (!img.naturalWidth) return;
    const scale = Math.min(img.clientWidth / img.naturalWidth, img.clientHeight / img.naturalHeight);
    const [w, h] = [img.naturalWidth * scale, img.naturalHeight * scale];
    layer.style.width = `${w}px`;
    layer.style.height = `${h}px`;
    layer.style.left = `${img.offsetLeft + (img.clientWidth - w) / 2}px`;
    layer.style.top = `${img.offsetTop + (img.clientHeight - h) / 2}px`;
  }).observe(img);
  return layer;
}
