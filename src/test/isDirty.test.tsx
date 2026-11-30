import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { fieldwise, useFieldwise } from '../fieldwise.js';
import { Form } from '../Form.js';
import { isEqual } from '../isEqual.js';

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

describe('Form isDirty', () => {
  it('starts clean and tracks changes against the initial values', () => {
    const form = new Form({ name: 'John', age: 30 });

    expect(form.get('name').isDirty).toBe(false);

    form.setValue('name', 'Jane');
    expect(form.get('name').isDirty).toBe(true);
    expect(form.get('age').isDirty).toBe(false);

    form.setValue('name', 'John');
    expect(form.get('name').isDirty).toBe(false);
    expect(form.get('name').isTouched).toBe(true);
  });

  it('notifies subscribers when a field becomes clean again', () => {
    const form = new Form({ name: 'John' });
    const subscriber = vi.fn();
    form.subscribeField('name', subscriber);

    form.setValue('name', 'Jane');
    form.setValue('name', 'John');

    expect(subscriber).toHaveBeenCalledTimes(2);
    expect(subscriber).toHaveBeenLastCalledWith(
      expect.objectContaining({ value: 'John', isDirty: false })
    );
  });

  it('rebaselines on reset', () => {
    const form = new Form({ name: 'John' });

    form.setValue('name', 'Jane');
    form.reset({ name: 'Jane' });
    expect(form.get('name').isDirty).toBe(false);

    form.setValue('name', 'John');
    expect(form.get('name').isDirty).toBe(true);
  });

  it('uses a custom comparator when given one', () => {
    const isEqualIgnoringCase = vi.fn(
      (a: unknown, b: unknown) =>
        String(a).toLowerCase() === String(b).toLowerCase()
    );
    const form = new Form({ name: 'John' }, { isEqual: isEqualIgnoringCase });

    form.setValue('name', 'JOHN');
    expect(form.get('name').isDirty).toBe(false);
    expect(isEqualIgnoringCase).toHaveBeenCalledWith('JOHN', 'John');

    form.setValue('name', 'Jane');
    expect(form.get('name').isDirty).toBe(true);
  });
});

describe('isDirty in hooks', () => {
  it('returns to false when a field is changed back, while isTouched stays true', async () => {
    const { useForm } = fieldwise({ name: 'John', email: '' }).hooks();
    const { result } = renderHook(() => useForm());

    expect(result.current.isDirty).toBe(false);
    expect(result.current.fields.name.isDirty).toBe(false);

    await act(async () => {
      result.current.emit('change', 'name', 'Jane');
    });
    expect(result.current.isDirty).toBe(true);
    expect(result.current.fields.name.isDirty).toBe(true);
    expect(result.current.fields.email.isDirty).toBe(false);

    await act(async () => {
      result.current.emit('change', 'name', 'John');
    });
    expect(result.current.isDirty).toBe(false);
    expect(result.current.fields.name.isDirty).toBe(false);
    expect(result.current.isTouched).toBe(true);
    expect(result.current.fields.name.isTouched).toBe(true);
  });

  it('compares array and object values structurally by default', async () => {
    const { useForm } = fieldwise({
      tags: ['a', 'b'],
      headers: { 'X-Token': 'abc' } as Record<string, string>
    }).hooks();
    const { result } = renderHook(() => useForm());

    await act(async () => {
      result.current.emit('change', 'tags', ['a', 'b', 'c']);
      result.current.emit('change', 'headers', { 'X-Token': 'xyz' });
    });
    expect(result.current.fields.tags.isDirty).toBe(true);
    expect(result.current.fields.headers.isDirty).toBe(true);

    // New array / object instances with the original contents.
    await act(async () => {
      result.current.emit('change', 'tags', ['a', 'b']);
      result.current.emit('change', 'headers', { 'X-Token': 'abc' });
    });
    expect(result.current.fields.tags.isDirty).toBe(false);
    expect(result.current.fields.headers.isDirty).toBe(false);
    expect(result.current.isDirty).toBe(false);
  });

  it('rebaselines on reset(values), e.g. after a successful save', async () => {
    const { useForm } = fieldwise({ name: 'John' }).hooks();
    const { result } = renderHook(() => useForm());

    await act(async () => {
      result.current.emit('change', 'name', 'Jane');
    });
    expect(result.current.isDirty).toBe(true);

    await act(async () => {
      result.current.emit('reset', { name: 'Jane' });
    });
    expect(result.current.isDirty).toBe(false);
    expect(result.current.fields.name.value).toBe('Jane');

    await act(async () => {
      result.current.emit('change', 'name', 'John');
    });
    expect(result.current.isDirty).toBe(true);
  });

  it('rebaselines to the initial values on reset() without arguments', async () => {
    const { useForm } = fieldwise({ name: 'John' }).hooks();
    const { result } = renderHook(() => useForm());

    await act(async () => {
      result.current.emit('reset', { name: 'Jane' });
    });
    await act(async () => {
      result.current.emit('reset');
    });

    expect(result.current.fields.name.value).toBe('John');
    expect(result.current.isDirty).toBe(false);
  });

  it('useSlice reports isDirty for the subscribed keys only', async () => {
    const { useSlice } = fieldwise({ name: 'John', email: '' }).hooks();
    const name = renderHook(() => useSlice(['name']));
    const email = renderHook(() => useSlice(['email']));

    await act(async () => {
      name.result.current.emit('change', 'email', 'john@example.com');
    });

    expect(email.result.current.isDirty).toBe(true);
    expect(name.result.current.isDirty).toBe(false);
  });

  it('accepts a custom comparator through fieldwise options', async () => {
    const { useForm } = fieldwise(
      { name: 'John' },
      {
        isEqual: (a, b) =>
          String(a).trim().toLowerCase() === String(b).trim().toLowerCase()
      }
    ).hooks();
    const { result } = renderHook(() => useForm());

    await act(async () => {
      result.current.emit('change', 'name', '  JOHN ');
    });

    expect(result.current.isDirty).toBe(false);
    expect(result.current.isTouched).toBe(true);
  });

  it('works with useFieldwise', async () => {
    const { result } = renderHook(() =>
      useFieldwise(() => fieldwise({ name: 'John' }))
    );

    await act(async () => {
      result.current.emit('change', 'name', 'Jane');
    });
    expect(result.current.isDirty).toBe(true);

    await act(async () => {
      result.current.emit('change', 'name', 'John');
    });
    expect(result.current.isDirty).toBe(false);
  });
});
