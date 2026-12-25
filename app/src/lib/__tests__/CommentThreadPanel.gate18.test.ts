import { describe, expect, it } from 'vitest';
import { confirmThreadDelete, nextMentionSelection, mentionInputAria } from '../../components/CommentThreadPanel';
import { clampTooltipTop } from '../../components/CommentTooltip';

describe('CommentThreadPanel gate 18 regressions', () => {
  it('requires confirmation before deleting a thread', () => {
    expect(confirmThreadDelete(() => false)).toBe(false);
    expect(confirmThreadDelete(() => true)).toBe(true);
  });

  it('supports keyboard movement and combobox listbox semantics for mentions', () => {
    expect(nextMentionSelection('ArrowDown', -1, 2)).toBe(0);
    expect(nextMentionSelection('ArrowUp', 0, 2)).toBe(1);
    expect(mentionInputAria(true)).toEqual({ role: 'combobox', ariaAutocomplete: 'list', ariaExpanded: true });
  });

  it('clamps tooltip position using its measured height', () => {
    expect(clampTooltipTop(700, 180, 768)).toBe(580);
  });
});
