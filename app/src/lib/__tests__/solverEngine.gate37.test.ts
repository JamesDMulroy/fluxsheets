import { describe, expect, it } from 'vitest';
import { createScenario, generateScenarioSummary, getScenarios, resetScenarios } from '../solverEngine';
import { solveCooperatively } from '../solverOptimizer';

describe('G37 solver regressions', () => {
  it('deep clones nested scenario values returned by getScenarios', () => {
    resetScenarios();
    createScenario('nested', '', { A1: { nested: { value: 1 } } as never });
    const copy = getScenarios();
    (copy[0].values.A1 as unknown as { nested: { value: number } }).nested.value = 2;
    expect((getScenarios()[0].values.A1 as unknown as { nested: { value: number } }).nested.value).toBe(1);
  });

  it('limits scenario summary results to requested cells', () => {
    resetScenarios();
    createScenario('only requested', '', {});
    const summary = generateScenarioSummary(['A1' as never], () => ({ A1: 1, B1: 2 } as never));
    expect(summary[0].results).toEqual({ A1: 1 });
  });

  it('restores caller state when a cooperative solver hook throws', async () => {
    const original = { value: 1 };
    let state = original;
    await expect(solveCooperatively(
      { objective: 'max', variables: [], constraints: [] } as never,
      () => ({ value: 0 } as never), [],
      { policy: { sliceMs: 0, timeBudgetMs: 1000 }, beforeYield: () => { state = { value: 2 }; throw new Error('hook'); }, onResume: () => { state = original; } },
    )).rejects.toThrow('hook');
    expect(state).toBe(original);
  });
});
