import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

const PART = /\/data\/problems\/[\w-]+\.json\?(brief|checks)$/;
/** A made-up id, so that nothing takes the module for the JSON file it is read from. */
const MADE = /^\0problem-(brief|checks):(.+)$/;

/**
 * Splits a problem file in two: `?brief` is all but its expected parts, for the lists and cards the app
 * starts with, and `?checks` is those parts alone, fetched when a board is checked. The file on disk stays
 * whole, as section 6.2 has it.
 */
export function problemParts(): Plugin {
  return {
    name: 'aakar-problem-parts',
    enforce: 'pre',
    async resolveId(source, importer) {
      const part = PART.exec(source)?.[1];
      if (!part) return null;
      const file = await this.resolve(source.slice(0, source.indexOf('?')), importer, { skipSelf: true });
      return file && `\0problem-${part}:${file.id.slice(0, -'.json'.length)}`;
    },
    load(id) {
      const made = MADE.exec(id);
      if (!made) return null;
      const [, part, path] = made;
      const file = `${path}.json`;
      this.addWatchFile(file);
      const { checks, ...brief } = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
      // Parsed from a string, which is quicker to read than an object written out as code.
      const data = JSON.stringify(JSON.stringify(part === 'checks' ? (checks ?? null) : brief));
      return `export default JSON.parse(${data});`;
    },
  };
}
