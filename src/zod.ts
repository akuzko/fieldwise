import { z } from 'zod';
import { withOutput, withIssues, FORM_ERROR } from './Form.js';
import type { Form, Values, Errors, Issues } from './Form.js';
import type { OutputPlugin } from './fieldwise.js';

/**
 * Validates form values with a Zod schema. Form values must be assignable to
 * the schema's input type; on success, `parsed` (in `validated` handlers and
 * `submit` callbacks) is the schema's output, so coercions, defaults and
 * transforms are applied.
 *
 * Each field gets the message of its first issue as its error. Issues nested
 * inside a field's value (e.g. `['tags', 2]`) are also available as
 * `fields.tags.issues`, with paths relative to the field (`[2]`). Issues
 * that aren't about a single field (such as a schema-level `.refine()`
 * without a `path`) become the form-level error, `formError`.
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
      const issues: Issues<Values> = {};

      result.error.issues.forEach((issue) => {
        const [field, ...rest] = issue.path;
        if (!field || typeof field !== 'string') {
          // Not about a single field, e.g. a schema-level `.refine()` without
          // a `path`: report it as the form-level error.
          if (!errors[FORM_ERROR]) errors[FORM_ERROR] = issue.message;
          return;
        }

        if (!errors[field]) {
          errors[field] = issue.message;
        }
        if (rest.length > 0) {
          (issues[field] ??= []).push({
            path: rest.map((segment) =>
              typeof segment === 'symbol' ? String(segment) : segment
            ),
            message: issue.message
          });
        }
      });

      return withIssues(errors, issues);
    });
  };

  return plugin as OutputPlugin<z.input<S>, z.output<S>>;
}
