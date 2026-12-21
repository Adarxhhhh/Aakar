/**
 * The user's own local server: Ollama or anything that speaks the OpenAI chat protocol on this computer
 * (section 10.11). The app installs, pulls and starts nothing. Only loopback addresses are accepted, and the page's
 * policy lets it reach `127.0.0.1` and nothing else outside its own origin, so `localhost` is read as `127.0.0.1`.
 */
import { z } from 'zod';
import { cancelled, classify, RouteError, type Ask, type Generator } from '../route.ts';

/** An address the page may call, as a base such as `http://127.0.0.1:11434/v1`, or `null` for anything else. */
export function loopbackBase(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' || url.username || url.password || url.search || url.hash) return null;
  if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') return null;
  url.hostname = '127.0.0.1';
  return url.href.replace(/\/+$/, '');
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
  const origin = new URL(base).origin;
  let last: unknown;
  for (const url of [`${origin}/api/tags`, `${base}/models`]) {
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
