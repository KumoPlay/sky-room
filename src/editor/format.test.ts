import { describe, expect, it } from 'vitest';
import { formatJson, tidy } from './format';

describe('editor file format', () => {
  it('keeps number lists on one line and rounds numbers', () => {
    const text = formatJson(tidy({ id: 'x', rect: [1.234, 2, 3, 4], items: ['a', 'b'] }));
    expect(text).toContain('"rect": [1.2, 2, 3, 4]');
    expect(JSON.parse(text)).toEqual({ id: 'x', rect: [1.2, 2, 3, 4], items: ['a', 'b'] });
    expect(text.endsWith('\n')).toBe(true);
  });
});
