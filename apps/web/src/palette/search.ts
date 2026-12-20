/** A small fuzzy search, shared by the sidebar, quick connect and the command palette. */

export interface Searchable {
  label: string;
  /** Other words it can be found by. */
  words?: readonly string[];
}

/** Whether the letters of `part` appear in order in `text`, the first of them beginning a word. */
function scattered(part: string, text: string): boolean {
  let at = 0;
  let before = ' ';
  for (const letter of text) {
    if (letter === part[at] && (at > 0 || before === ' ')) at++;
    before = letter;
  }
  return at === part.length;
}

const startsAWord = (part: string, text: string) => text.startsWith(part) || text.includes(` ${part}`);

/** How well one typed word matches; zero if not at all. */
function matchWord(part: string, label: string, other: string): number {
  if (startsAWord(part, label)) return 8;
  if (label.includes(part)) return 5;
  if (startsAWord(part, other)) return 3;
  if (other.includes(part)) return 2;
  // Skipped letters, as in "ldbl" for load balancer, but only within the name.
  return part.length > 2 && scattered(part, label) ? 1 : 0;
}

/** Zero if any typed word matches nothing. */
export function score(query: string, item: Searchable): number {
  const parts = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!parts.length) return 1;
  const label = item.label.toLowerCase();
  const other = (item.words ?? []).join(' ').toLowerCase();
  let total = 0;
  for (const part of parts) {
    const found = matchWord(part, label, other);
    if (!found) return 0;
    total += found;
  }
  return label.startsWith(parts.join(' ')) ? total + 10 : total;
}

/** The matches, best first, keeping their order where they match equally well. */
export function search<T extends Searchable>(query: string, items: readonly T[]): T[] {
  return items
    .map((item) => ({ item, value: score(query, item) }))
    .filter(({ value }) => value > 0)
    .sort((a, b) => b.value - a.value)
    .map(({ item }) => item);
}
