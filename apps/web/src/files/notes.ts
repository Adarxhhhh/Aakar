/** Per-step notes (section 6.5). */
import { z } from 'zod';

const line = z.string().max(10_000);
const lines = z.array(line).max(1000);
const list = <T extends z.ZodType>(item: T) => z.array(item).max(1000);

export const notesSchema = z.strictObject({
  requirements: z
    .strictObject({
      functional: lines,
      nonFunctional: list(z.strictObject({ text: line, target: line.optional() })),
      outOfScope: lines,
      assumptions: lines,
      clarifyingQs: list(z.strictObject({ q: line, a: line.optional() })),
      estimates: z.record(z.string().max(64), z.json()).optional(),
    })
    .optional(),
  core_entities: z
    .strictObject({
      entities: list(
        z.strictObject({ name: line, description: line.optional(), keyFields: lines.optional() }),
      ),
    })
    .optional(),
  api: z
    .strictObject({
      endpoints: list(
        z.strictObject({
          method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'RPC', 'WS']),
          path: line,
          request: line.optional(),
          response: line.optional(),
          notes: line.optional(),
        }),
      ),
      auth: line.optional(),
      pagination: line.optional(),
    })
    .optional(),
  data_flow: z.strictObject({ steps: lines }).optional(),
  high_level_design: z
    .strictObject({
      summary: line.optional(),
      decisions: list(z.strictObject({ decision: line, reason: line.optional() })),
    })
    .optional(),
  deep_dives: z
    .strictObject({
      topics: list(
        z.strictObject({
          title: line,
          frameId: z.string().max(64).optional(),
          notes: line.optional(),
          tradeoffs: line.optional(),
        }),
      ),
      wrapUp: z
        .strictObject({
          bottlenecks: line.optional(),
          failureModes: line.optional(),
          monitoring: line.optional(),
          futureWork: line.optional(),
        })
        .optional(),
    })
    .optional(),
  /** One list for each step of a framework that has no forms of its own, by step id. */
  custom: z.record(z.string().max(64), lines).optional(),
});

export type Notes = z.infer<typeof notesSchema>;
