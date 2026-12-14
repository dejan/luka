import { describe, expect, test } from 'bun:test';
import { BLOCK_HELP } from './help';
import { toolbox } from './toolbox';

describe('block help', () => {
  test('every block in the sidebar has help', () => {
    const types = new Set(['variables_set', 'variables_get', 'math_change']);
    for (const category of toolbox.contents as { contents?: { kind: string; type?: string }[] }[])
      for (const item of category.contents ?? []) if (item.kind === 'block' && item.type) types.add(item.type);
    const missing = [...types].filter((t) => !BLOCK_HELP[t]);
    expect(missing).toEqual([]);
  });

  test('quotes and backticks are paired, so the popup can mark them', () => {
    for (const [type, help] of Object.entries(BLOCK_HELP))
      for (const text of [help.about, ...(help.how ?? []), help.example ?? '']) {
        expect({ type, text, quotes: (text.match(/"/g) ?? []).length % 2 }).toEqual({ type, text, quotes: 0 });
        expect({ type, text, ticks: (text.match(/`/g) ?? []).length % 2 }).toEqual({ type, text, ticks: 0 });
      }
  });
});
