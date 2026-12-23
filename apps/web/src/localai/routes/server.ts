/**
 * The user's own local server: Ollama or anything that speaks the OpenAI chat protocol on this computer
 * (section 10.11). The app installs, pulls and starts nothing. Only loopback addresses are accepted, and the page's
 * policy lets it reach `127.0.0.1` and nothing else outside its own origin, so `localhost` is read as `127.0.0.1`.
 */
import { z } from 'zod';
import { cancelled, classify, RouteError, type Ask, type Generator } from '../route.ts';

/** Where the `aakar` command passes three fixed paths to the person's own Ollama (section 10.8). */
export const COMMAND_PATH = '/ollama';
/** The header the command puts on every answer, which is how the page knows that it is the one answering. */
const COMMAND_HEADER = 'x-aakar-command';

/** The command's base, on the page's own origin, so that the browser needs no set-up of Ollama's allowed origins. */
export const commandBase = (origin: string): string => `${origin}${COMMAND_PATH}/v1`;

/**
 * The command's base if this page was served by it, or `null`. A page served by anything else has no such path,
 * and nothing is asked of any other address.
 */
export async function findCommand(origin: string, signal: AbortSignal): Promise<string | null> {
  try {
    const response = await fetch(`${origin}${COMMAND_PATH}/api/tags`, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(3_000)]),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    void response.body?.cancel();
    return response.headers.get(COMMAND_HEADER) === '1' ? commandBase(origin) : null;
  } catch {
    return null;
  }
}

function withoutTrailingSlashes(text: string): string {
  let end = text.length;
  while (end > 0 && text[end - 1] === '/') end -= 1;
  return text.slice(0, end);
}

/**
 * An address the page may call, as a base such as `http://127.0.0.1:11434/v1`, or `null` for anything else.
 * `own` is the page's own origin: the command's path there is kept as it is, since it is not a cross-origin call.
 */
export function loopbackBase(input: string, own?: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' || url.username || url.password || url.search || url.hash) return null;
  if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') return null;
  if (own !== undefined && url.origin === own) return withoutTrailingSlashes(url.href);
  url.hostname = '127.0.0.1';
  return withoutTrailingSlashes(url.href);
}

const PATIENCE = 120_000;

const models = z.union([
  z.object({ data: z.array(z.object({ id: z.string().max(200) })).max(500) }),
  z.object({ models: z.array(z.object({ name: z.string().max(200) })).max(500) }),
]);

async function getJson(url: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  if (!response.ok) throw new RouteError('unreachable', `The server answered ${response.status}.`);
  return response.json();
}

/** The models the server says it has: Ollama's own list first, then the OpenAI one. Throws if neither answers. */
export async function listServerModels(base: string, signal: AbortSignal): Promise<string[]> {
  // Ollama's own list sits beside its `/v1`, at `/api/tags`; the command's is at the same place under its path.
  const root = base.replace(/\/v1$/, '');
  let last: unknown;
  for (const url of [`${root}/api/tags`, `${base}/models`]) {
    try {
      const read = models.safeParse(await getJson(url, signal));
      if (read.success) {
        return 'data' in read.data
          ? read.data.data.map((one) => one.id)
          : read.data.models.map((one) => one.name);
      }
    } catch (error) {
      if (signal.aborted) throw cancelled();
      last = error;
    }
  }
  throw new RouteError('unreachable', last instanceof Error ? last.message : 'No server answered.');
}

const reply = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullable() }) })).min(1),
});

export function serverGenerator(base: string, model: string): Generator {
  return {
    label: model,
    async generate({ system, user, schema, maxTokens, signal }: Ask) {
      try {
        const response = await fetch(`${base}/chat/completions`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          signal: AbortSignal.any([signal, AbortSignal.timeout(PATIENCE)]),
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: system },
              { role: 'user', content: user },
            ],
            temperature: 0.2,
            max_tokens: maxTokens,
            stream: false,
            response_format: { type: 'json_schema', json_schema: { name: 'reply', schema, strict: true } },
          }),
        });
        if (!response.ok) throw new RouteError('unreachable', `The server answered ${response.status}.`);
        return reply.parse(await response.json()).choices[0]!.message.content ?? '';
      } catch (error) {
        if (signal.aborted) throw cancelled();
        throw error instanceof RouteError
          ? error
          : new RouteError(classify(error), 'The server could not be reached.');
      }
    },
    close() {},
  };
}
