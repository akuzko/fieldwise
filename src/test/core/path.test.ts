import { describe, it, expect } from 'vitest';
import {
  ancestors,
  getIn,
  isAtOrBelow,
  isBelow,
  isRelated,
  issuePath,
  joinPath,
  relativePath,
  setIn,
  toSegments
} from '../../core/path.js';

describe('path helpers', () => {
  it('splits and joins paths', () => {
    expect(toSegments('')).toEqual([]);
    expect(toSegments('items.0.name')).toEqual(['items', '0', 'name']);
    expect(joinPath('items', '', '0')).toBe('items.0');
    expect(joinPath('', '')).toBe('');
  });

  it('relates paths by prefix, not by string prefix', () => {
    expect(isAtOrBelow('items.0', 'items')).toBe(true);
    expect(isAtOrBelow('items', 'items')).toBe(true);
    expect(isAtOrBelow('itemsCount', 'items')).toBe(false);
    expect(isAtOrBelow('anything', '')).toBe(true);
    expect(isBelow('items', 'items')).toBe(false);
    expect(isBelow('items.0', 'items')).toBe(true);
    expect(isRelated('items', 'items.0.name')).toBe(true);
    expect(isRelated('items.0.name', 'items')).toBe(true);
    expect(isRelated('items.0', 'items.1')).toBe(false);
  });

  it('computes relative paths and ancestors', () => {
    expect(relativePath('items.0.name', 'items')).toBe('0.name');
    expect(relativePath('items', '')).toBe('items');
    expect(ancestors('items.0.name')).toEqual(['items.0', 'items', '']);
    expect(ancestors('name')).toEqual(['']);
    expect(ancestors('')).toEqual([]);
  });

  it('converts Standard Schema issue paths', () => {
    expect(issuePath(undefined)).toBe('');
    expect(issuePath([])).toBe('');
    expect(issuePath(['tags', 2])).toBe('tags.2');
    expect(issuePath([{ key: 'headers' }, { key: 'X-Token' }])).toBe(
      'headers.X-Token'
    );
  });
});

describe('getIn', () => {
  const value = { items: [{ name: 'a' }], meta: null, when: new Date(0) };

  it('reads nested values', () => {
    expect(getIn(value, '')).toBe(value);
    expect(getIn(value, 'items.0.name')).toBe('a');
    expect(getIn(value, 'items.0')).toBe(value.items[0]);
  });

  it('returns undefined for missing parts', () => {
    expect(getIn(value, 'items.3.name')).toBeUndefined();
    expect(getIn(value, 'meta.x')).toBeUndefined();
    expect(getIn(value, 'items.0.name.length')).toBeUndefined();
  });
});

describe('setIn', () => {
  const value = {
    customer: { name: 'John', address: { city: 'Kyiv' } },
    items: [{ sku: 'a' }, { sku: 'b' }]
  };

  it('copies only the containers along the path', () => {
    const next = setIn(value, 'items.1.sku', 'c');

    expect(next.items[1].sku).toBe('c');
    expect(value.items[1].sku).toBe('b');
    expect(next).not.toBe(value);
    expect(next.items).not.toBe(value.items);
    expect(Array.isArray(next.items)).toBe(true);
    expect(next.items[0]).toBe(value.items[0]);
    expect(next.customer).toBe(value.customer);
  });

  it('returns the same value when nothing changes', () => {
    expect(setIn(value, 'customer.name', 'John')).toBe(value);
  });

  it('replaces the root', () => {
    expect(setIn(value, '', 1)).toBe(1);
  });

  it('creates missing containers', () => {
    expect(setIn({}, 'a.b', 1)).toEqual({ a: { b: 1 } });
    expect(setIn({ list: undefined }, 'list.0.name', 'x')).toEqual({
      list: [{ name: 'x' }]
    });
    expect(setIn({ a: null }, 'a.key', 1)).toEqual({ a: { key: 1 } });
  });

  it('adds keys that were absent', () => {
    expect(setIn({ a: 1 } as Record<string, unknown>, 'b', undefined)).toEqual({
      a: 1,
      b: undefined
    });
  });

  it('refuses to set inside a primitive', () => {
    expect(() => setIn({ name: 'John' }, 'name.first', 'x')).toThrow(
      "can't set 'first' inside a string value"
    );
  });
});
