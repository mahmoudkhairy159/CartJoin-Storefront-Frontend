import { contrastRatio } from './contrast';

describe('contrastRatio', () => {
  it('is 21 for black on white and symmetric', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 1);
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 1);
  });

  it('matches the design-system accent pairs', () => {
    // Ivory accent on canvas and on-accent text are AA for text.
    expect(contrastRatio('#755825', '#f2efec')).toBeGreaterThan(4.5);
    expect(contrastRatio('#755825', '#fdfcfb')).toBeGreaterThan(4.5);
    // A pale tenant accent with white text fails and must be guarded.
    expect(contrastRatio('#f5d76e', '#ffffff')).toBeLessThan(4.5);
  });
});
