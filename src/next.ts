/**
 * The v2 public API. Becomes `src/index.ts` when 1.x is removed.
 */
import type { RootPath } from './types/api.js';

export type * from './types/api.js';
export type { StandardSchemaV1 } from './types/standardSchema.js';

export { fieldwise } from './builder.js';
export { useFieldwise } from './react/useFieldwise.js';
export { logEvents } from './plugins/logEvents.js';
export { validateOn } from './plugins/validateOn.js';

/** The root path: errors that belong to the form as a whole. */
export const ROOT: RootPath = '';
