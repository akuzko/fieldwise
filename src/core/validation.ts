/**
 * The validation pipeline: schemas and checks run one after another, in the
 * order they were added, each seeing the errors reported before it.
 */
import type { Issue } from '../types/api.js';
import type { StandardSchemaV1 } from '../types/standardSchema.js';
import { getIn, isAtOrBelow, isRelated, issuePath, joinPath } from './path.js';
import type { ErrorRecord, FormStore } from './store.js';

export type CheckContext = {
  readonly errors: ErrorRecord;
  readonly signal: AbortSignal;
  addError(path: string, message: string): void;
  addIssues(issues: readonly Issue[], at?: string): void;
};

export type FieldCheckContext<T> = {
  readonly values: T;
  readonly errors: ErrorRecord;
  readonly signal: AbortSignal;
  addError(message: string): void;
  addIssues(issues: readonly Issue[]): void;
};

export type Step<T> =
  | { kind: 'schema'; schema: StandardSchemaV1 }
  | {
      kind: 'check';
      check: (values: T, context: CheckContext) => void | Promise<void>;
    }
  | {
      kind: 'field';
      path: string;
      check: (value: unknown, context: FieldCheckContext<T>) => void | Promise<void>;
    };

export type RunResult<T> =
  | { readonly valid: true; readonly values: T; readonly output: unknown }
  | { readonly valid: false; readonly values: T; readonly errors: ErrorRecord };

/** The paths a run covers; `null` is the whole form. */
type Scope = readonly string[] | null;

const inScope = (scope: Scope, path: string) =>
  scope === null || scope.some((scopePath) => isRelated(path, scopePath));

export class Validation<T> {
  private steps: Step<T>[] = [];
  private controller: AbortController | null = null;
  private latest: Promise<RunResult<T>> | null = null;
  /** The scope of the run in progress, if any. */
  private pending: Scope | undefined = undefined;

  constructor(private store: FormStore<T>) {}

  add(step: Step<T>): void {
    this.steps.push(step);
  }

  get hasSchema(): boolean {
    return this.steps.some((step) => step.kind === 'schema');
  }

  /**
   * Validates the current values and applies the errors found.
   *
   * With `path`, only field checks related to it (at, above or below it) run,
   * and only errors at related paths are applied: sibling fields keep theirs.
   *
   * Starting a run aborts the previous one; an aborted run resolves with the
   * result of the run that replaced it, which also covers the aborted run's
   * paths (editing `a` and then `b` quickly still validates both). If a step
   * throws, the run rejects and errors are left unchanged.
   */
  validate(path?: string): Promise<RunResult<T>> {
    let scope: Scope = path === undefined ? null : [path];
    if (this.pending !== undefined) {
      scope =
        this.pending === null || scope === null ? null : [...this.pending, ...scope];
    }
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    this.pending = scope;
    const run = this.run(controller.signal, scope).then(
      (result) => {
        if (controller.signal.aborted) return this.latest!;
        this.finish(result, scope);
        return result;
      },
      (error: unknown) => {
        if (controller.signal.aborted) return this.latest!;
        this.controller = null;
        this.pending = undefined;
        this.store.setStatus({ isValidating: false });
        throw error;
      }
    );
    this.latest = run;
    return run;
  }

  private finish(result: RunResult<T>, scope: Scope): void {
    this.controller = null;
    this.pending = undefined;
    const errors = new Map(
      Object.entries(result.valid ? {} : result.errors) as [string, string][]
    );
    this.store.replaceErrors(errors, (errorPath) => inScope(scope, errorPath));
    this.store.setStatus({ isValidating: false });
    this.store.emit('validated', result);
  }

  private async run(signal: AbortSignal, scope: Scope): Promise<RunResult<T>> {
    const store = this.store;
    const values = store.getValues();
    store.setStatus({ isValidating: true });
    store.emit('validate', { values });

    const errors = new Map<string, string>();
    const report = (path: string, message: string) => {
      if (!errors.has(path)) errors.set(path, message);
    };
    const reportIssues = (issues: readonly Issue[], at = '') => {
      for (const issue of issues) report(joinPath(at, issuePath(issue.path)), issue.message);
    };
    const errorsSoFar = (): ErrorRecord => Object.freeze(Object.fromEntries(errors));

    let output: unknown = values;
    for (const step of this.steps) {
      if (signal.aborted) break;
      if (step.kind === 'schema') {
        const result = await step.schema['~standard'].validate(values);
        if (result.issues) reportIssues(result.issues);
        else output = result.value;
      } else if (step.kind === 'check') {
        await step.check(values, {
          errors: errorsSoFar(),
          signal,
          addError: report,
          addIssues: reportIssues
        });
      } else {
        if (!inScope(scope, step.path)) continue;
        const alreadyInvalid = [...errors.keys()].some((path) =>
          isAtOrBelow(path, step.path)
        );
        if (alreadyInvalid) continue;
        await step.check(getIn(values, step.path), {
          values,
          errors: errorsSoFar(),
          signal,
          addError: (message) => report(step.path, message),
          addIssues: (issues) => reportIssues(issues, step.path)
        });
      }
    }

    return errors.size === 0
      ? { valid: true, values, output }
      : { valid: false, values, errors: Object.fromEntries(errors) };
  }
}
