import { describe, expect, it } from 'vitest';
import { matchPages, parseMokuro } from './mokuro';

const page = (img_path: string, blocks: unknown[] = []) => ({ img_width: 1000, img_height: 2000, img_path, blocks });
const parse = (...pages: unknown[]) => parseMokuro(JSON.stringify({ version: '0.2', pages }));

describe('parseMokuro', () => {
  it('reads a bubble as fractions of the page, cut to it, with a text size that fits', () => {
    const [p] = parse(page('1.jpg', [{ box: [900, 100, 1100, 700], vertical: true, font_size: 400, lines: ['こんにちは', '世界'] }]));
    expect(p!.blocks).toEqual([{ x: 0.9, y: 0.05, w: 0.1, h: 0.3, vertical: true, size: 0.05, lines: ['こんにちは', '世界'] }]);
  });

  it('drops what it cannot place and refuses what is not a mokuro file', () => {
    const bad = [null, { lines: ['a'] }, { box: [0, 0, 'x', 1], lines: ['a'] }, { box: [5, 5, 5, 9], lines: ['a'] }, { box: [0, 0, 9, 9], lines: [3, ' '] }];
    expect(parse(page('1.jpg', bad), null, { img_path: 4, img_width: 0, blocks: 'x' }).map((p) => p.blocks)).toEqual([[], [], []]);
    expect(() => parseMokuro('{"pages":5}')).toThrow();
    expect(() => parseMokuro('null')).toThrow();
  });
});

describe('matchPages', () => {
  const paths = (names: string[], ...ocr: string[]) => matchPages(names, parse(...ocr.map((p) => page(p)))).map((p) => p?.path);
  it('by path, whatever folder wraps the images and whatever type they were converted to', () => {
    expect(paths(['Vol 1/ch1/01.webp', 'Vol 1/ch2/01.webp', 'Vol 1/extra.webp'], 'ch2\\01.jpg', 'ch1/01.jpg')).toEqual(['ch1/01.jpg', 'ch2\\01.jpg', undefined]);
  });
  it('by position when no name matches and there are as many', () => {
    expect(paths(['a.jpg', 'b.jpg'], '10.png', '2.png')).toEqual(['2.png', '10.png']);
    expect(paths(['a.jpg'], '10.png', '2.png')).toEqual([undefined]);
  });
});
