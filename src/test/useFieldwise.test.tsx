import { StrictMode, createElement } from 'react';
import type { ReactNode } from 'react';
import { describe, it, expect, vi, expectTypeOf } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { z } from 'zod';
import { fieldwise, useFieldwise, FormBuilder } from '../fieldwise.js';
import { zod } from '../zod.js';
import type { Form } from '../Form.js';

type Item = { id: number; name: string; email: string };

const itemSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  email: z.string().email('Invalid email')
});

const toFormValues = (item: Item) => ({ name: item.name, email: item.email });

const itemA: Item = { id: 1, name: 'Alice', email: 'alice@example.com' };
const itemB: Item = { id: 2, name: 'Bob', email: 'bob@example.com' };

// Counts every field subscriber and event handler registered on a form.
const listenerCount = (form: Form<Record<string, unknown>>) => {
  const sizes = (map: Map<unknown, Set<unknown>>) =>
    [...map.values()].reduce((sum, set) => sum + set.size, 0);
  return {
    fields: sizes(form['fieldSubscribers'] as Map<unknown, Set<unknown>>),
    events: sizes(form['eventHandlers'] as Map<unknown, Set<unknown>>)
  };
};

const formOf = (builder: FormBuilder<any>) =>
  (builder as unknown as { form: Form<Record<string, unknown>> }).form;

const validate = async (
  emit: ReturnType<typeof useFieldwise>['emit'],
  once: ReturnType<typeof useFieldwise>['once']
) => {
  await act(async () => {
    once('validated', (_values, errors) => {
      if (errors) emit('errors', errors);
    });
    emit('validate');
  });
};

describe('useFieldwise', () => {
  it('starts from the factory initial values', () => {
    const { result } = renderHook(() =>
      useFieldwise(() => fieldwise(toFormValues(itemA)))
    );

    expect(result.current.fields.name.value).toBe('Alice');
    expect(result.current.fields.email.value).toBe('alice@example.com');
    expect(result.current.isTouched).toBe(false);
  });

  it('keeps state across re-renders and runs the factory once', async () => {
    const factory = vi.fn(() => fieldwise(toFormValues(itemA)));
    const { result, rerender } = renderHook(() =>
      useFieldwise(factory, [itemA.id])
    );

    await act(async () => {
      result.current.emit('change', 'name', 'Alicia');
    });
    rerender();
    rerender();

    expect(result.current.fields.name.value).toBe('Alicia');
    expect(result.current.isTouched).toBe(true);
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('gives each component an independent instance', async () => {
    const factory = () => fieldwise(toFormValues(itemA)).use(zod(itemSchema));
    const first = renderHook(() => useFieldwise(factory));
    const second = renderHook(() => useFieldwise(factory));

    await act(async () => {
      first.result.current.emit('change', 'name', '');
    });
    await validate(first.result.current.emit, first.result.current.once);

    expect(first.result.current.fields.name.value).toBe('');
    expect(first.result.current.fields.name.error).toBe('Name is required');
    expect(second.result.current.fields.name.value).toBe('Alice');
    expect(second.result.current.fields.name.error).toBeNull();
    expect(second.result.current.isTouched).toBe(false);
  });

  it('runs validation per instance', async () => {
    const factory = () => fieldwise(toFormValues(itemA)).use(zod(itemSchema));
    const first = renderHook(() => useFieldwise(factory));
    const second = renderHook(() => useFieldwise(factory));
    const secondValidated = vi.fn();
    second.result.current.once('validated', secondValidated);

    await validate(first.result.current.emit, first.result.current.once);

    expect(secondValidated).not.toHaveBeenCalled();
    expect(second.result.current.isValidating).toBe(false);
  });

  it('starts from fresh initial values after remount', async () => {
    const factory = () => fieldwise(toFormValues(itemA));
    const first = renderHook(() => useFieldwise(factory));

    await act(async () => {
      first.result.current.emit('change', 'name', 'Changed');
    });
    first.unmount();

    const second = renderHook(() => useFieldwise(factory));

    expect(second.result.current.fields.name.value).toBe('Alice');
    expect(second.result.current.isTouched).toBe(false);
  });

  it('re-creates the instance when deps change', async () => {
    const factory = vi.fn((item: Item) =>
      fieldwise(toFormValues(item)).use(zod(itemSchema))
    );
    const { result, rerender } = renderHook(
      ({ item }: { item: Item }) => useFieldwise(() => factory(item), [item.id]),
      { initialProps: { item: itemA } }
    );

    await act(async () => {
      result.current.emit('change', 'email', 'not-an-email');
    });
    await validate(result.current.emit, result.current.once);
    expect(result.current.fields.email.error).toBe('Invalid email');

    rerender({ item: itemB });

    // The first render after the deps change already shows the new instance.
    expect(result.current.fields.name.value).toBe('Bob');
    expect(result.current.fields.email.value).toBe('bob@example.com');
    expect(result.current.fields.email.error).toBeNull();
    expect(result.current.isTouched).toBe(false);
    expect(factory).toHaveBeenCalledTimes(2);

    // And it is live: changes and validation go to the new instance.
    await act(async () => {
      result.current.emit('change', 'name', 'Robert');
    });
    expect(result.current.fields.name.value).toBe('Robert');
  });

  it('keeps the instance when deps are unchanged but other props change', () => {
    const factory = vi.fn((item: Item) => fieldwise(toFormValues(item)));
    const { result, rerender } = renderHook(
      ({ item }: { item: Item }) => useFieldwise(() => factory(item), [item.id]),
      { initialProps: { item: itemA } }
    );

    rerender({ item: { ...itemA, name: 'Refetched' } });

    expect(result.current.fields.name.value).toBe('Alice');
    expect(factory).toHaveBeenCalledTimes(1);
  });

  it('releases all subscriptions on unmount', () => {
    let builder!: FormBuilder<{ name: string; email: string }>;
    const { unmount } = renderHook(() =>
      useFieldwise(() => (builder = fieldwise(toFormValues(itemA))))
    );
    const form = formOf(builder);
    const before = listenerCount(form);

    expect(before.fields).toBe(2);

    unmount();

    const after = listenerCount(form);
    expect(after.fields).toBe(0);
    // Only the handlers the form registers on itself remain
    // (`change`, `validate`, `errors`, ...), none from the hook.
    expect(after.events).toBe(before.events - 2);
  });

  it('releases subscriptions of the previous instance when deps change', () => {
    const builders: FormBuilder<{ name: string; email: string }>[] = [];
    const { rerender } = renderHook(
      ({ item }: { item: Item }) =>
        useFieldwise(() => {
          const builder = fieldwise(toFormValues(item));
          builders.push(builder);
          return builder;
        }, [item.id]),
      { initialProps: { item: itemA } }
    );

    rerender({ item: itemB });

    expect(builders).toHaveLength(2);
    expect(listenerCount(formOf(builders[0])).fields).toBe(0);
    expect(listenerCount(formOf(builders[1])).fields).toBe(2);
  });

  it('works under StrictMode', async () => {
    const wrapper = ({ children }: { children: ReactNode }) =>
      createElement(StrictMode, null, children);
    const { result } = renderHook(
      () => useFieldwise(() => fieldwise(toFormValues(itemA)), [itemA.id]),
      { wrapper }
    );

    await act(async () => {
      result.current.emit('change', 'name', 'Strict');
    });

    expect(result.current.fields.name.value).toBe('Strict');
  });

  describe('useSlice', () => {
    it('subscribes child components to the same instance', async () => {
      const parent = renderHook(() =>
        useFieldwise(() => fieldwise(toFormValues(itemA)))
      );
      const child = renderHook(() =>
        parent.result.current.useSlice(['email'])
      );

      expect(child.result.current.fields.email.value).toBe('alice@example.com');

      await act(async () => {
        parent.result.current.emit('change', 'email', 'new@example.com');
      });
      expect(child.result.current.fields.email.value).toBe('new@example.com');

      await act(async () => {
        child.result.current.emit('change', 'email', 'child@example.com');
      });
      expect(parent.result.current.fields.email.value).toBe(
        'child@example.com'
      );
    });

    it('has a stable identity while the instance is kept', () => {
      const { result, rerender } = renderHook(() =>
        useFieldwise(() => fieldwise(toFormValues(itemA)))
      );
      const first = result.current.useSlice;

      rerender();

      expect(result.current.useSlice).toBe(first);
    });
  });

  it('infers types from the factory initial values', () => {
    const { result } = renderHook(() =>
      useFieldwise(() => fieldwise({ name: '', age: 0 }))
    );

    expectTypeOf(result.current.fields.name.value).toEqualTypeOf<string>();
    expectTypeOf(result.current.fields.age.value).toEqualTypeOf<number>();
    expectTypeOf(result.current.i('age').value).toEqualTypeOf<number>();

    // Compile-time only: never called.
    const typeErrors = () => {
      // @ts-expect-error unknown key
      result.current.i('missing');
      // @ts-expect-error unknown key
      result.current.emit('change', 'missing', 1);
      // @ts-expect-error value is not any of the form's value types
      result.current.emit('change', 'age', true);
    };
    expect(typeErrors).toBeTypeOf('function');
  });
});

describe('module-level hooks', () => {
  it('keep a stable identity per builder', () => {
    const builder = fieldwise({ name: '' });

    expect(builder.hooks().useForm).toBe(builder.hooks().useForm);
    expect(builder.hooks().useSlice).toBe(builder.hooks().useSlice);
  });
});
