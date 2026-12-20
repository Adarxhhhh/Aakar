/**
 * Everything in one `.zip` (section 12.4): a `.aakar` file per board, a file for each saved template,
 * and `settings.json`, which holds preferences only. Sizes are checked from the zip's own listing
 * before anything is unpacked.
 */
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { z } from 'zod';
import { FILE_LIMIT, ImportError } from './aakar.ts';
import { readTemplate, type TemplateRow } from './template.ts';

export const ARCHIVE_LIMITS = { bytes: 200 * 1024 * 1024, unpacked: 500 * 1024 * 1024, entries: 2000 };

/** Board ids are this long, which is how one is found again at the end of a file name. */
const NAMED = /-([A-Za-z0-9_-]{21})\.aakar$/;

const settingsSchema = z.object({
  type: z.literal('aakar-settings'),
  version: z.literal(1),
  theme: z.enum(['system', 'light', 'dark']).optional(),
});

export type Settings = Omit<z.infer<typeof settingsSchema>, 'type' | 'version'>;

/** A title as part of a file name. Anything that could be a path is left out. */
export const slug = (title: string): string =>
  title
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .slice(0, 40)
    .trim()
    .replaceAll(' ', '-') || 'board';

export const fileName = (title: string, id: string): string => `${slug(title)}-${id}.aakar`;

export interface Entry {
  /** The board's id, if the file name carries one. */
  id: string | null;
  title: string;
  text: string;
}

const TEMPLATE = '.template.json';

export function writeArchive(
  boards: readonly { id: string; title: string; text: string }[],
  settings: Settings,
  templates: readonly TemplateRow[] = [],
): Uint8Array<ArrayBuffer> {
  const files: Zippable = {
    'settings.json': strToU8(JSON.stringify({ type: 'aakar-settings', version: 1, ...settings })),
  };
  for (const { id, title, text } of boards) files[fileName(title, id)] = strToU8(text);
  for (const row of templates) files[`${row.id}${TEMPLATE}`] = strToU8(JSON.stringify(row));
  return new Uint8Array(zipSync(files));
}

function unpack(bytes: Uint8Array): Record<string, Uint8Array> {
  let count = 0;
  let total = 0;
  return unzipSync(bytes, {
    filter: ({ name, originalSize }) => {
      const wanted = name.endsWith('.aakar') || name.endsWith(TEMPLATE) || name === 'settings.json';
      if (!wanted) return false;
      count += 1;
      total += originalSize;
      // The unpacked buffer is made this size and no larger, whatever the data says.
      if (count > ARCHIVE_LIMITS.entries || total > ARCHIVE_LIMITS.unpacked || originalSize > FILE_LIMIT) {
        throw new ImportError('size');
      }
      return true;
    },
  });
}

function readSettings(bytes: Uint8Array | undefined): Settings {
  if (!bytes) return {};
  try {
    const { theme } = settingsSchema.parse(JSON.parse(strFromU8(bytes)));
    return theme ? { theme } : {};
  } catch {
    // Preferences that cannot be read are not worth losing the boards over.
    return {};
  }
}

/** A template that is not wholly valid is left out. */
function readRow(bytes: Uint8Array): TemplateRow[] {
  try {
    const row: unknown = JSON.parse(strFromU8(bytes));
    return readTemplate(row) ? [row as TemplateRow] : [];
  } catch {
    return [];
  }
}

export function readArchive(bytes: Uint8Array): {
  boards: Entry[];
  settings: Settings;
  templates: TemplateRow[];
} {
  if (bytes.length > ARCHIVE_LIMITS.bytes) throw new ImportError('size');
  let files: Record<string, Uint8Array>;
  try {
    files = unpack(bytes);
  } catch (error) {
    throw error instanceof ImportError ? error : new ImportError('type');
  }
  const boards = Object.entries(files)
    .filter(([name]) => name.endsWith('.aakar'))
    .map(([name, data]) => ({ id: NAMED.exec(name)?.[1] ?? null, title: name, text: strFromU8(data) }));
  if (!boards.length) throw new ImportError('type');
  const templates = Object.entries(files)
    .filter(([name]) => name.endsWith(TEMPLATE))
    .flatMap(([, data]) => readRow(data));
  return { boards, settings: readSettings(files['settings.json']), templates };
}

/** A zip starts with these two letters; a board file starts with a brace. */
export const isArchive = (bytes: Uint8Array): boolean => bytes[0] === 0x50 && bytes[1] === 0x4b;
