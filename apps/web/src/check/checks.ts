/** The parts a problem expects, for the built-in check (section 6.2). */
import { z } from 'zod';

const id = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);
const label = z.string().min(1).max(200);
const hint = z.string().min(1).max(500);
const alias = z.string().min(1).max(80);
const many = <T extends z.ZodType>(item: T) => z.array(item).max(40);

const expect = z.strictObject({
  id,
  label,
  aliases: z.array(alias).min(3).max(30),
  weight: z.number().positive().max(10).optional(),
  /** A criterion of the step; unset counts for every one of them. */
  criterion: id.optional(),
  hint,
});

export const problemChecksSchema = z.strictObject({
  requirements: many(expect),
  entities: many(expect),
  api: many(expect.extend({ method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).optional() })),
  components: many(
    z.strictObject({
      id,
      label,
      /** Component kinds, or words one may be called. */
      anyOf: z.array(alias).min(1).max(30),
      required: z.boolean(),
      hint,
    }),
  ),
  /** Kinds a main request passes through, in order. `a|b` is either. */
  flows: many(z.strictObject({ id, label, path: z.array(alias).min(2).max(8), hint })),
  deepDives: many(expect),
  estimates: many(z.strictObject({ id, label, quantity: z.enum(['users', 'qps', 'storage', 'bandwidth']) })),
});

export type ProblemChecks = z.infer<typeof problemChecksSchema>;
