import { describe, expect, it } from 'vitest';
import { titleHue } from './cover';

describe('titleHue', () => {
  it('is stable, in 0..359, and tells different titles apart', () => {
    expect(titleHue('Kokoro')).toBe(titleHue('Kokoro'));
    for (const t of ['', 'a', '吾輩は猫である', 'x'.repeat(500)]) {
      expect(titleHue(t)).toBeGreaterThanOrEqual(0);
      expect(titleHue(t)).toBeLessThan(360);
    }
    expect(titleHue('Dune')).not.toBe(titleHue('Emma'));
  });
});
