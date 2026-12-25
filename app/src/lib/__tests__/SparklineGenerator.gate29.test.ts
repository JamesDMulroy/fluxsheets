import { describe, expect, it } from 'vitest';
import { getBarHeights, shouldShowSparklineAxis } from '../../components/SparklineGenerator';
import { clampZoom, getStatusSheetName } from '../../components/StatusBar';

describe('SparklineGenerator gate 29', () => {
  it('draws an axis when showAxis is enabled', () => {
    expect(shouldShowSparklineAxis(true)).toBe(true);
  });

  it('scales bars from zero so the minimum and zero are represented', () => {
    expect(getBarHeights([0, 5, 10], 40)).toEqual([0, 20, 40]);
  });

  it('clamps persisted zoom to the display range', () => {
    expect(clampZoom(2.5)).toBe(2);
    expect(clampZoom(0.2)).toBe(0.5);
  });

  it('handles an empty sheet list without reading sheet fields', () => {
    expect(getStatusSheetName(undefined)).toBe('');
  });
});
