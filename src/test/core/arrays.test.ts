import { describe, it, expect, vi } from 'vitest';
import { FormStore } from '../../core/store.js';
import {
  insertOrder,
  moveOrder,
  removeOrder,
  swapOrder
} from '../../core/arrays.js';

type Values = {
  title: string;
  items: { sku: string; tags: string[] }[];
};

const initial: Values = {
  title: 'Order',
  items: [
    { sku: 'a', tags: ['a1'] },
    { sku: 'b', tags: ['b1', 'b2'] },
    { sku: 'c', tags: [] }
  ]
};

const skus = (store: FormStore<Values>) =>
  store.getValues().items.map((item) => item.sku);

describe('order helpers', () => {
  it('describe each operation as old indices per new item', () => {
    expect(insertOrder(3, 1, 2)).toEqual([0, null, null, 1, 2]);
    expect(insertOrder(2, 9, 1)).toEqual([0, 1, null]);
    expect(removeOrder(3, 1)).toEqual([0, 2]);
    expect(moveOrder(4, 0, 2)).toEqual([1, 2, 0, 3]);
    expect(moveOrder(4, 3, 0)).toEqual([3, 0, 1, 2]);
    expect(moveOrder(3, 0, 99)).toEqual([1, 2, 0]);
    expect(swapOrder(3, 0, 2)).toEqual([2, 1, 0]);
    expect(swapOrder(3, 0, 5)).toEqual([0, 1, 2]);
  });
});

describe('array keys', () => {
  it('creates one key per item and keeps the same array until it changes', () => {
    const store = new FormStore(initial);
    const keys = store.getArrayKeys('items');

    expect(keys).toHaveLength(3);
    expect(new Set(keys).size).toBe(3);
    expect(store.getArrayKeys('items')).toBe(keys);
  });

  it('moves keys with their items', () => {
    const store = new FormStore(initial);
    const [a, b, c] = store.getArrayKeys('items');

    store.rearrange('items', moveOrder(3, 0, 2));
    expect(skus(store)).toEqual(['b', 'c', 'a']);
    expect(store.getArrayKeys('items')).toEqual([b, c, a]);

    store.rearrange('items', removeOrder(3, 1));
    expect(store.getArrayKeys('items')).toEqual([b, a]);

    store.rearrange('items', insertOrder(2, 0, 1), [{ sku: 'n', tags: [] }]);
    const keys = store.getArrayKeys('items');
    expect(skus(store)).toEqual(['n', 'b', 'a']);
    expect(keys.slice(1)).toEqual([b, a]);
    expect([a, b, c]).not.toContain(keys[0]);
  });

  it('keeps keys by index on direct writes and resets', () => {
    const store = new FormStore(initial);
    const [a, b] = store.getArrayKeys('items');

    store.setValue('items', [
      { sku: 'x', tags: [] },
      { sku: 'y', tags: [] }
    ]);
    expect(store.getArrayKeys('items')).toEqual([a, b]);

    store.reset();
    const keys = store.getArrayKeys('items');
    expect(keys.slice(0, 2)).toEqual([a, b]);
    expect(keys).toHaveLength(3);
  });
});

describe('array operations', () => {
  it('move errors, touched state and nested keys with their items', () => {
    const store = new FormStore(initial);
    const nestedKeys = store.getArrayKeys('items.1.tags');
    store.touch('items.1.sku');
    store.setErrors({
      'items.0.sku': 'Unknown A',
      'items.1.tags.1': 'Duplicate tag',
      'items.2.sku': 'Unknown C'
    });

    // b moves to the front.
    store.rearrange('items', moveOrder(3, 1, 0));

    expect(skus(store)).toEqual(['b', 'a', 'c']);
    expect(store.getSnapshot().errors).toEqual({
      'items.1.sku': 'Unknown A',
      'items.0.tags.1': 'Duplicate tag',
      'items.2.sku': 'Unknown C'
    });
    expect(store.getField('items.0.sku').isTouched).toBe(true);
    expect(store.getField('items.1.sku').isTouched).toBe(false);
    expect(store.getArrayKeys('items.0.tags')).toBe(nestedKeys);
  });

  it('drop the errors of removed items', () => {
    const store = new FormStore(initial);
    store.setErrors({ 'items.0.sku': 'Unknown A', 'items.1.sku': 'Unknown B' });

    store.rearrange('items', removeOrder(3, 0));

    expect(store.getSnapshot().errors).toEqual({ 'items.0.sku': 'Unknown B' });
  });

  it('count as an edit of the array: clear errors at and above it', () => {
    const store = new FormStore(initial);
    store.setErrors({
      '': 'Please fix the errors below',
      items: 'Duplicate entries',
      title: 'Required',
      'items.2.sku': 'Unknown C'
    });

    store.rearrange('items', insertOrder(3, 3, 1), [{ sku: 'd', tags: [] }]);

    expect(store.getSnapshot().errors).toEqual({
      title: 'Required',
      'items.2.sku': 'Unknown C'
    });
    expect(store.getField('items').isTouched).toBe(true);
  });

  it('notify the array path and emit a change', () => {
    const store = new FormStore(initial);
    const items = vi.fn();
    const title = vi.fn();
    const change = vi.fn();
    store.subscribe('items', items);
    store.subscribe('title', title);
    store.on('change', change);

    store.rearrange('items', swapOrder(3, 0, 2));

    expect(items).toHaveBeenCalledTimes(1);
    expect(title).not.toHaveBeenCalled();
    expect(change).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'items', previous: initial.items })
    );
  });

  it('leave the form clean after adding and removing a row', () => {
    const store = new FormStore(initial);

    store.rearrange('items', insertOrder(3, 3, 1), [{ sku: 'd', tags: [] }]);
    expect(store.getSnapshot().isDirty).toBe(true);
    store.rearrange('items', removeOrder(4, 3));
    expect(store.getSnapshot().isDirty).toBe(false);

    store.rearrange('items', swapOrder(3, 0, 1));
    expect(store.getSnapshot().isDirty).toBe(true);
  });
});
