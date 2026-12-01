import { describe, it, expect } from 'vitest';
import { isEqual } from '../../isEqual.js';

describe('isEqual', () => {
  it('compares primitives with Object.is', () => {
    expect(isEqual('a', 'a')).toBe(true);
    expect(isEqual(1, 1)).toBe(true);
    expect(isEqual(NaN, NaN)).toBe(true);
    expect(isEqual(null, null)).toBe(true);
    expect(isEqual(undefined, undefined)).toBe(true);
    expect(isEqual('1', 1)).toBe(false);
    expect(isEqual(null, undefined)).toBe(false);
    expect(isEqual(0, -0)).toBe(false);
  });

  it('compares arrays structurally', () => {
    expect(isEqual(['a', 'b'], ['a', 'b'])).toBe(true);
    expect(isEqual([], [])).toBe(true);
    expect(isEqual(['a', 'b'], ['b', 'a'])).toBe(false);
    expect(isEqual(['a'], ['a', 'b'])).toBe(false);
    expect(isEqual([], {})).toBe(false);
    expect(isEqual({ 0: 'a', length: 1 }, ['a'])).toBe(false);
  });

  it('compares plain objects structurally, regardless of key order', () => {
    expect(isEqual({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1 })).toBe(
      true
    );
    expect(isEqual({ a: 1 }, { a: 1, b: undefined })).toBe(false);
    expect(isEqual({ a: 1, b: undefined }, { a: 1, c: undefined })).toBe(false);
    expect(isEqual({ a: { b: 1 } }, { a: { b: 2 } })).toBe(false);
    expect(isEqual(Object.create(null), {})).toBe(true);
  });

  it('compares dates by time', () => {
    expect(isEqual(new Date(0), new Date(0))).toBe(true);
    expect(isEqual(new Date(0), new Date(1))).toBe(false);
    expect(isEqual(new Date(0), 0)).toBe(false);
    expect(isEqual(new Date(0), {})).toBe(false);
  });

  it('treats other objects as equal only to themselves', () => {
    class Point {
      constructor(public x: number) {}
    }
    const point = new Point(1);
    expect(isEqual(point, point)).toBe(true);
    expect(isEqual(new Point(1), new Point(1))).toBe(false);
    expect(isEqual(new Point(1), { x: 1 })).toBe(false);
    expect(isEqual(new Map(), new Map())).toBe(false);
  });
});
