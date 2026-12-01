/**
 * Runtime helpers for dotted paths: `'items.0.name'`. The empty path `''` is
 * the root (the whole value).
 */
import type { StandardSchemaV1 } from '../types/standardSchema.js';

/** `'items.0.name'` → `['items', '0', 'name']`; `''` → `[]`. */
export function toSegments(path: string): string[] {
  return path === '' ? [] : path.split('.');
}

/** Joins path parts, skipping empty ones: `joinPath('items', '', '0')` → `'items.0'`. */
export function joinPath(...parts: string[]): string {
  return parts.filter((part) => part !== '').join('.');
}

/** Whether `path` is `base` or below it. Every path is at or below the root. */
export function isAtOrBelow(path: string, base: string): boolean {
  return base === '' || path === base || path.startsWith(base + '.');
}

/** Whether `path` is strictly below `base`. */
export function isBelow(path: string, base: string): boolean {
  return path !== base && isAtOrBelow(path, base);
}

/** Whether one path is at or below the other. */
export function isRelated(a: string, b: string): boolean {
  return isAtOrBelow(a, b) || isAtOrBelow(b, a);
}

/** `path` relative to `base`, which must be at or above it: `('items.0.name', 'items')` → `'0.name'`. */
export function relativePath(path: string, base: string): string {
  return base === '' ? path : path.slice(base.length + 1);
}

/** The strict ancestors of `path`, nearest first, ending with the root `''`. */
export function ancestors(path: string): string[] {
  const segments = toSegments(path);
  const result: string[] = [];
  for (let length = segments.length - 1; length >= 0; length--) {
    result.push(segments.slice(0, length).join('.'));
  }
  return result;
}

const isIndex = (segment: string) => /^(0|[1-9]\d*)$/.test(segment);

const isContainer = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** The value at `path`, or `undefined` if any part of it is missing. */
export function getIn(value: unknown, path: string): unknown {
  let current = value;
  for (const segment of toSegments(path)) {
    if (!isContainer(current)) return undefined;
    current = current[segment];
  }
  return current;
}

/**
 * Returns a copy of `value` with `next` at `path`. Only the containers along
 * the path are copied; everything else is shared. Missing containers are
 * created: an array when the next segment is an index, an object otherwise.
 */
export function setIn<T>(value: T, path: string, next: unknown): T {
  return setSegments(value, toSegments(path), next) as T;
}

function setSegments(value: unknown, segments: string[], next: unknown): unknown {
  if (segments.length === 0) return next;
  const [segment, ...rest] = segments;

  if (value === undefined || value === null) {
    value = isIndex(segment) ? [] : {};
  } else if (!isContainer(value)) {
    throw new TypeError(
      `fieldwise: can't set '${segment}' inside a ${typeof value} value`
    );
  }
  const container = value as Record<string, unknown>;
  const child = setSegments(container[segment], rest, next);
  if (Object.is(container[segment], child) && segment in container) {
    return container;
  }
  const copy = Array.isArray(container)
    ? (container.slice() as unknown as Record<string, unknown>)
    : { ...container };
  copy[segment] = child;
  return copy;
}

/**
 * Converts a Standard Schema issue path (keys, or `{ key }` segments) to a
 * dotted path. A missing or empty path is the root `''`.
 */
export function issuePath(
  path: StandardSchemaV1.Issue['path'] | undefined
): string {
  if (!path) return '';
  return path
    .map((segment) =>
      String(typeof segment === 'object' && segment !== null ? segment.key : segment)
    )
    .join('.');
}
