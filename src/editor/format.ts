/**
 * Writes content files the way they are kept in the project: two-space JSON,
 * with short arrays of numbers on one line ([x, y, w, h]) so files stay easy
 * to read and to compare.
 */
export function formatJson(value: unknown): string {
  const text = JSON.stringify(value, null, 2);
  // Join arrays that only hold numbers (and short strings) onto one line.
  return `${text.replace(/\[\s*([-\d.,\s]+?)\s*\]/g, (_m, inner: string) => `[${inner.split(/\s*,\s*/).map((s) => s.trim()).join(', ')}]`)}\n`;
}

/** Rounds every number in plain data to one decimal place. */
export function tidy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (_k, v: unknown) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v))) as T;
}
