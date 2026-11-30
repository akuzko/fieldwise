/**
 * The v2 entry point as seen by the type tests. Runtime values that aren't
 * implemented yet are `declare`d here and replaced by real exports as they
 * land; at the end this becomes a re-export of `src/index.ts`.
 */
import type {
  Fieldwise,
  FormBuilder,
  LogEventsOptions,
  Plugin,
  RootPath,
  UseFieldwiseResult,
  ValidateOnOptions,
  ValidateOnTrigger
} from '../../types/api.js';

export type * from '../../types/api.js';

/** The root path: errors that belong to the form as a whole. */
export declare const ROOT: RootPath;

export declare const fieldwise: Fieldwise;

/** A form owned by a component; re-created when `deps` change. */
export declare function useFieldwise<T, O>(
  factory: () => FormBuilder<T, O>,
  deps?: readonly unknown[]
): UseFieldwiseResult<T, O>;

/** Logs form events to the console. */
export declare function logEvents(options?: LogEventsOptions): Plugin<any, any>;

/**
 * Validates while the user edits: `validate(path)` for the changed or blurred
 * path, so field checks for other paths (e.g. a uniqueness request) don't
 * run. With `afterSubmit`, only once the form has been submitted, so errors
 * don't appear before the first attempt.
 */
export declare function validateOn(
  trigger: ValidateOnTrigger,
  options?: ValidateOnOptions
): Plugin<any, any>;
