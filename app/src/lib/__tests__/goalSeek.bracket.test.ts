import { describe, expect, it } from 'vitest';
import { goalSeek } from '../goalSeek';

const params = (method: 'bisection' | 'brent') => ({
  targetCell: 'A1',
  targetValue: 50,
  changingCell: 'B1',
  initialGuess: 5,
  tolerance: 1e-6,
  maxIterations: 100,
  method,
  lowerBound: 0,
  upperBound: 10,
});

describe('goal seek bracket validation', () => {
  it('bisection: target outside bounds returns success=false', () => {
    const result = goalSeek(params('bisection'), x => x);

    expect(result.success).toBe(false);
    expect(result.message).toBe('Target not bracketed');
  });

  it('brent: target outside bounds returns success=false and message names bracketing', () => {
    const result = goalSeek(params('brent'), x => x);

    expect(result.success).toBe(false);
    expect(result.message.toLowerCase()).toContain('bracket');
  });
});
