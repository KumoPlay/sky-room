import { en, type Strings } from './en';

/** The language in use. Add more by importing them here (see en.ts). */
const strings: Strings = en;

type Key = { [K in keyof Strings]: Strings[K] extends string ? K : never }[keyof Strings];

/** A string by key, with {placeholders} filled in. */
export function t(key: Key, values: Record<string, string | number> = {}): string {
  return strings[key].replace(/\{(\w+)\}/g, (match, name: string) => (name in values ? String(values[name]) : match));
}

/** A room's name: from the language file if it has one, otherwise from the room file. */
export function roomName(id: string, fallback: string): string {
  return strings.rooms[id] ?? fallback;
}

export function residentName(id: string, fallback: string): string {
  return strings.residents[id] ?? fallback;
}

/** The strings as an object, for sections with many strings (settings, install): s.settings.title. */
export const s = strings;

/** Fills {placeholders} in a string. */
export function fmt(text: string, values: Record<string, string | number> = {}): string {
  return text.replace(/\{(\w+)\}/g, (match, name: string) => (name in values ? String(values[name]) : match));
}
