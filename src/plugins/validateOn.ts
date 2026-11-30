import type { FormCore } from '../core/form.js';
import type {
  Plugin,
  ValidateOnOptions,
  ValidateOnTrigger
} from '../types/api.js';

/**
 * Validates while the user edits: `validate(path)` for the changed (or, with
 * `'blur'`, touched) path, so field checks for other paths, e.g. a
 * uniqueness request, don't run. With `afterSubmit`, only once the form has
 * been submitted, so errors don't appear before the first attempt.
 */
export function validateOn(
  trigger: ValidateOnTrigger,
  options: ValidateOnOptions = {}
): Plugin<any, any> {
  const plugin = (form: FormCore<unknown, unknown>) => {
    const run = ({ path }: { path: string }) => {
      if (options.afterSubmit && form.getState().submitCount === 0) return;
      form.validate(path).catch((error: unknown) => {
        console.error('[fieldwise] validation failed:', error);
      });
    };
    return trigger === 'change' ? form.on('change', run) : form.on('touch', run);
  };
  return plugin as unknown as Plugin<any, any>;
}
