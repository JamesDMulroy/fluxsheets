import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { getSparklinePreviewData } from '../../components/SparklineGenerator';

const grid: Record<string, number | string | null> = { '0,0': 3, '1,0': 7, '2,0': 'text', '3,0': 5 };
const getter = (row: number, col: number) => grid[`${row},${col}`] ?? null;

describe('FSD7 sparkline preview data', () => {
  it('reads numbers from a valid range', () => {
    expect(getSparklinePreviewData('A1:A4', getter)).toEqual([3, 7, 5]);
  });

  it('returns an empty list for an empty range', () => {
    expect(getSparklinePreviewData('C1:C5', getter)).toEqual([]);
    expect(getSparklinePreviewData('', getter)).toEqual([]);
  });

  it('returns an empty list for an invalid range', () => {
    expect(getSparklinePreviewData('not a range', getter)).toEqual([]);
    expect(getSparklinePreviewData('A1', getter)).toEqual([]);
  });

  it('source has no dropped options and no sample data', () => {
    const src = readFileSync(resolve(__dirname, '../../components/SparklineGenerator.tsx'), 'utf8');
    expect(src).not.toContain('Show data points');
    expect(src).not.toContain('Show axis');
    expect(src).not.toContain('sampleData');
  });
});
