/** A template from `data/check-messages.json` with its blanks filled in. */
export const fill = (words: string, values: Readonly<Record<string, string | number>>): string =>
  words.replace(/\{\{(\w+)\}\}/g, (_, key: string) => String(values[key]));
