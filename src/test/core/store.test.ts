import { describe, it, expect, vi } from 'vitest';
import { FormStore, toErrorMap } from '../../core/store.js';

type Order = {
  customer: { name: string; email: string };
  items: { sku: string; qty: number }[];
  tags: string[];
  config: string;
};

const initial: Order = {
  customer: { name: 'John', email: 'john@example.com' },
  items: [
    { sku: 'a', qty: 1 },
    { sku: 'b', qty: 2 }
  ],
  tags: ['x', 'y'],
  config: '{}'
};

const create = () => new FormStore(initial);

describe('values', () => {
  it('reads and writes nested values with structural sharing', () => {
    const store = create();

    store.setValue('items.1.qty', 5);

    expect(store.getValue('items.1.qty')).toBe(5);
    expect(store.getValues().items[0]).toBe(initial.items[0]);
    expect(store.getValues().customer).toBe(initial.customer);
    expect(initial.items[1].qty).toBe(2);
  });

  it('emits change events with the previous value', () => {
    const store = create();
    const handler = vi.fn();
    store.on('change', handler);

    store.setValue('customer.name', 'Jane');

    expect(handler).toHaveBeenCalledWith({
      path: 'customer.name',
      value: 'Jane',
      previous: 'John'
    });
  });
});

describe('subscriptions', () => {
  it('notifies listeners at, above and below the changed path only', () => {
    const store = create();
    const calls: string[] = [];
    for (const path of ['', 'items', 'items.1', 'items.1.qty', 'items.0', 'customer']) {
      store.subscribe(path, () => calls.push(path));
    }

    store.setValue('items.1', { sku: 'c', qty: 3 });

    expect(calls.sort()).toEqual(['', 'items', 'items.1', 'items.1.qty']);
  });

  it('notifies whole-form listeners on any change and unsubscribes', () => {
    const store = create();
    const listener = vi.fn();
    const unsubscribe = store.subscribeForm(listener);

    store.setValue('config', '[]');
    unsubscribe();
    store.setValue('config', '{}');

    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('notifies each listener once per change', () => {
    const store = create();
    const listener = vi.fn();
    store.subscribe('customer', listener);
    store.setError('customer', 'Invalid customer');
    listener.mockClear();

    // Clears 'customer' (an ancestor) and changes 'customer.name': one call.
    store.setValue('customer.name', 'Jane');

    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('field state', () => {
  it('starts clean', () => {
    expect(create().getField('customer.name')).toEqual({
      value: 'John',
      error: null,
      errorsBelow: {},
      invalid: false,
      isTouched: false,
      isDirty: false
    });
  });

  it('tracks touched for the path and its ancestors', () => {
    const store = create();

    store.touch('items.1.qty');

    expect(store.getField('items.1.qty').isTouched).toBe(true);
    expect(store.getField('items').isTouched).toBe(true);
    expect(store.getField('').isTouched).toBe(true);
    expect(store.getField('items.0').isTouched).toBe(false);
  });

  it('marks edited paths touched', () => {
    const store = create();

    store.setValue('customer.email', 'x@y.z');

    expect(store.getField('customer.email').isTouched).toBe(true);
    expect(store.getSnapshot().isTouched).toBe(true);
  });

  it('compares values structurally for isDirty', () => {
    const store = create();

    store.setValue('tags', ['x', 'y', 'z']);
    expect(store.getField('tags').isDirty).toBe(true);
    expect(store.getSnapshot().isDirty).toBe(true);

    // A new array with the original contents is clean again.
    store.setValue('tags', ['x', 'y']);
    expect(store.getField('tags').isDirty).toBe(false);
    expect(store.getSnapshot().isDirty).toBe(false);

    // Reordering is a change.
    store.setValue('tags', ['y', 'x']);
    expect(store.getField('tags').isDirty).toBe(true);
  });

  it('uses a custom comparator', () => {
    const store = new FormStore(
      { name: 'John' },
      { isEqual: (a, b) => JSON.stringify(a).toLowerCase() === JSON.stringify(b).toLowerCase() }
    );

    store.setValue('name', 'JOHN');

    expect(store.getField('name').isDirty).toBe(false);
  });
});

describe('reset', () => {
  it('sets a new isDirty baseline and clears errors and touched state', () => {
    const store = create();
    const saved = { ...initial, config: '{"retries":1}' };
    store.setValue('config', saved.config);
    store.setError('config', 'Invalid');
    const handler = vi.fn();
    store.on('reset', handler);

    store.reset(saved);

    const snapshot = store.getSnapshot();
    expect(snapshot.values).toBe(saved);
    expect(snapshot.isDirty).toBe(false);
    expect(snapshot.isTouched).toBe(false);
    expect(snapshot.errors).toEqual({});
    expect(handler).toHaveBeenCalledWith({ values: saved });

    store.setValue('config', '{}');
    expect(store.getSnapshot().isDirty).toBe(true);
  });

  it('defaults to the initial values', () => {
    const store = create();
    store.setValue('config', '[]');

    store.reset();

    expect(store.getValues()).toBe(initial);
  });
});

describe('errors', () => {
  it('exposes errors below a path by relative path', () => {
    const store = create();
    store.setErrors({ tags: 'Some tags are invalid', 'tags.1': 'already taken' });

    const tags = store.getField('tags');
    expect(tags.error).toBe('Some tags are invalid');
    expect(tags.errorsBelow).toEqual({ '1': 'already taken' });
    expect(tags.invalid).toBe(true);
    expect(store.getField('tags.0').invalid).toBe(false);
  });

  it('counts errors below a path as invalid even without its own error', () => {
    const store = create();
    store.setError('items.0.sku', 'Unknown SKU');

    expect(store.getField('items').error).toBeNull();
    expect(store.getField('items').invalid).toBe(true);
    expect(store.getField('').invalid).toBe(true);
  });

  it('keeps errors inside single values (from issue lists)', () => {
    const store = create();

    store.setErrors([
      { path: ['config', 'retries'], message: 'must be a whole number' }
    ]);

    expect(store.getField('config').errorsBelow).toEqual({
      retries: 'must be a whole number'
    });
    expect(store.getField('config').invalid).toBe(true);
    expect(store.getSnapshot().errors).toEqual({
      'config.retries': 'must be a whole number'
    });
  });

  it('replaces all errors with setErrors', () => {
    const store = create();
    store.setErrors({ 'customer.name': 'Required', config: 'Invalid' });

    store.setErrors({ config: 'Still invalid' });

    expect(store.getSnapshot().errors).toEqual({ config: 'Still invalid' });
  });

  it('puts issues without a path on the root and keeps the first message per path', () => {
    const store = create();

    store.setErrors([
      { path: [], message: 'Could not save' },
      { message: 'Ignored: root already has a message' },
      { path: ['tags', 0], message: 'first' },
      { path: ['tags', 0], message: 'second' },
      { path: [{ key: 'customer' }, { key: 'email' }], message: 'Taken' }
    ]);

    const snapshot = store.getSnapshot();
    expect(snapshot.formError).toBe('Could not save');
    expect(snapshot.errors).toEqual({
      '': 'Could not save',
      'tags.0': 'first',
      'customer.email': 'Taken'
    });
    expect(snapshot.isValid).toBe(false);
  });

  it('ignores undefined entries in error objects', () => {
    expect(toErrorMap({ a: undefined, b: 'x' })).toEqual(new Map([['b', 'x']]));
  });

  it('notifies only the paths whose errors changed', () => {
    const store = create();
    store.setErrors({ 'customer.name': 'Required' });
    const name = vi.fn();
    const email = vi.fn();
    store.subscribe('customer.name', name);
    store.subscribe('customer.email', email);

    store.setErrors({ 'customer.name': 'Required', config: 'Invalid' });
    expect(name).not.toHaveBeenCalled();
    expect(email).not.toHaveBeenCalled();

    store.setErrors({});
    expect(name).toHaveBeenCalledTimes(1);
    expect(email).not.toHaveBeenCalled();
  });
});

describe('editing clears errors', () => {
  const withErrors = () => {
    const store = create();
    store.setErrors({
      '': 'Please fix the errors below',
      items: 'Duplicate entries',
      'items.1': 'Invalid item',
      'items.1.qty': 'Too many',
      'items.1.sku': 'Unknown SKU',
      'items.0.sku': 'Unknown SKU',
      'customer.email': 'Taken'
    });
    return store;
  };

  it('clears the edited path, everything below it and everything above it', () => {
    const store = withErrors();

    store.setValue('items.1', { sku: 'c', qty: 1 });

    expect(store.getSnapshot().errors).toEqual({
      'items.0.sku': 'Unknown SKU',
      'customer.email': 'Taken'
    });
  });

  it('leaves siblings alone', () => {
    const store = withErrors();

    store.setValue('items.1.qty', 1);

    expect(store.getSnapshot().errors).toEqual({
      'items.1.sku': 'Unknown SKU',
      'items.0.sku': 'Unknown SKU',
      'customer.email': 'Taken'
    });
  });

  it('clears a server error once the field is edited', () => {
    const store = create();
    store.setErrors({ 'customer.email': 'Already registered' });

    store.setValue('customer.email', 'jane@example.com');

    expect(store.getField('customer.email').error).toBeNull();
    expect(store.getSnapshot().isValid).toBe(true);
  });
});

describe('snapshot', () => {
  it('is the same object until something changes', () => {
    const store = create();
    const first = store.getSnapshot();

    expect(store.getSnapshot()).toBe(first);
    store.touch('config');
    expect(store.getSnapshot()).not.toBe(first);
  });

  it('reports status changes to whole-form listeners only', () => {
    const store = create();
    const form = vi.fn();
    const field = vi.fn();
    store.subscribeForm(form);
    store.subscribe('config', field);

    store.setStatus({ isValidating: true });
    store.setStatus({ isValidating: true });

    expect(form).toHaveBeenCalledTimes(1);
    expect(field).not.toHaveBeenCalled();
    expect(store.getSnapshot().isValidating).toBe(true);
  });
});
