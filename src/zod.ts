import { z } from 'zod';
import { withOutput } from './Form';
import type { Form, Values, Errors } from './Form';
import type { OutputPlugin } from './fieldwise';

/**
 * Validates form values with a Zod schema. Form values must be assignable to
 * the schema's input type; on success, `parsed` (in `validated` handlers and
 * `submit` callbacks) is the schema's output, so coercions, defaults and
 * transforms are applied.
 */
export function zod<S extends z.ZodType>(
  schema: S
): OutputPlugin<z.input<S>, z.output<S>> {
  const plugin = (form: Form<Values, unknown>): void => {
    form.registerValidator((values) => {
      const result = schema.safeParse(values);

      if (result.success) {
        return withOutput(null, result.data);
      }

      // Validation failed - convert Zod errors to Form format
      const errors: Errors<Values> = {};

      result.error.issues.forEach((issue) => {
        const path = issue.path[0];
        if (path && typeof path === 'string' && !errors[path]) {
          errors[path] = issue.message;
        }
      });

      return errors;
    });
  };

  return plugin as OutputPlugin<z.input<S>, z.output<S>>;
}
