import { describe, it, expect, vi, expectTypeOf } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { z } from 'zod';
import { fieldwise, useFieldwise, FormBuilder } from '../fieldwise.js';
import { zod } from '../zod.js';
import { Form, withOutput } from '../Form.js';
import type { Errors } from '../Form.js';

const itemSchema = z.object({
  name: z.string().trim().min(1, 'Name is required'),
  price: z.coerce.number().positive('Price must be positive'),
  tags: z
    .string()
    .transform((value) => value.split(',').filter(Boolean)),
  notes: z.string().optional().default('none')
});

type ItemFormValues = {
  name: string;
  price: string;
  tags: string;
  notes?: string;
};

const validItem: ItemFormValues = {
  name: '  Lamp ',
  price: '19.5',
  tags: 'home,light'
};

const parsedItem = {
  name: 'Lamp',
  price: 19.5,
  tags: ['home', 'light'],
  notes: 'none'
};

const formOf = <T extends Record<string, unknown>, O>(
  builder: FormBuilder<T, O>
) => (builder as unknown as { form: Form<T, O> }).form;

// Runs validation on a bare form and returns the `validated` arguments.
const validate = <T extends Record<string, unknown>, O>(form: Form<T, O>) =>
  new Promise<[T, Errors<T> | null, O | undefined]>((resolve) => {
    form.once('validated', (values, errors, parsed) =>
      resolve([values, errors, parsed])
    );
    form.emit('validate');
  });

describe('parsed output in validated', () => {
  it('passes the zod schema output as the third argument', async () => {
    const form = formOf(fieldwise(validItem).use(zod(itemSchema)));

    const [values, errors, parsed] = await validate(form);

    expect(errors).toBeNull();
    expect(values).toEqual(validItem);
    expect(parsed).toEqual(parsedItem);
  });

  it('passes undefined as parsed when there are errors', async () => {
    const form = formOf(
      fieldwise({ ...validItem, price: '-1' }).use(zod(itemSchema))
    );

    const [, errors, parsed] = await validate(form);

    expect(errors).toEqual({ price: 'Price must be positive' });
    expect(parsed).toBeUndefined();
  });

  it('falls back to the raw values when no validator provides output', async () => {
    const form = formOf(fieldwise({ name: 'John' }));
    form.registerValidator(() => null);

    const [values, errors, parsed] = await validate(form);

    expect(errors).toBeNull();
    expect(parsed).toBe(values);
  });

  it('falls back to the raw values when there are no validators', async () => {
    const form = formOf(fieldwise({ name: 'John' }));

    const [values, , parsed] = await validate(form);

    expect(parsed).toEqual(values);
  });

  it('uses the output of the last registered validator that provides one', async () => {
    const form = formOf(fieldwise({ name: 'John' }));
    form.registerValidator(() => withOutput(null, 'first'));
    form.registerValidator(() => withOutput(null, 'second'));
    form.registerValidator(() => null); // no output: does not override

    const [, , parsed] = await validate(form);

    expect(parsed).toBe('second');
  });

  it('orders output by registration, not by sync/async completion', async () => {
    const form = formOf(fieldwise({ name: 'John' }));
    // Registered first but resolves last.
    form.registerValidator(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return withOutput(null, 'async first');
    });
    form.registerValidator(() => withOutput(null, 'sync second'));
    // Error-dependent validators run after pure ones but keep their
    // registration position.
    form.registerValidator((_values, _syncErrors) =>
      withOutput(null, 'dependent third')
    );

    const [, , parsed] = await validate(form);

    expect(parsed).toBe('dependent third');
  });

  it('ignores output when any validator reports errors', async () => {
    const form = formOf(fieldwise({ name: '' }));
    form.registerValidator(() => withOutput(null, 'output'));
    form.registerValidator((values) =>
      values.name ? null : { name: 'Required' }
    );

    const [, errors, parsed] = await validate(form);

    expect(errors).toEqual({ name: 'Required' });
    expect(parsed).toBeUndefined();
  });

  it('merges errors returned through withOutput', async () => {
    const form = formOf(fieldwise({ name: '', email: '' }));
    form.registerValidator(() => withOutput({ name: 'Name error' }, 'ignored'));
    form.registerValidator(() => ({ email: 'Email error' }));

    const [, errors, parsed] = await validate(form);

    expect(errors).toEqual({ name: 'Name error', email: 'Email error' });
    expect(parsed).toBeUndefined();
  });

  it('passes withOutput errors on to error-dependent validators', async () => {
    const form = formOf(fieldwise({ name: '' }));
    form.registerValidator(() => withOutput({ name: 'Required' }, null));
    const dependent = vi.fn((_values: unknown, _syncErrors: unknown) => null);
    form.registerValidator(dependent);

    await validate(form);

    expect(dependent).toHaveBeenCalledWith({ name: '' }, { name: 'Required' });
  });

  it('treats plain errors for fields named "errors" or "output" as errors', async () => {
    const form = formOf(fieldwise({ errors: '', output: '' }));
    form.registerValidator(() => ({ errors: 'Bad errors', output: 'Bad output' }));

    const [, errors, parsed] = await validate(form);

    expect(errors).toEqual({ errors: 'Bad errors', output: 'Bad output' });
    expect(parsed).toBeUndefined();
  });

  it('leaves two-argument validated handlers unaffected', async () => {
    const form = formOf(fieldwise(validItem).use(zod(itemSchema)));
    const handler = vi.fn((_values: ItemFormValues, _errors: unknown) => {});
    form.once('validated', handler);

    form.emit('validate');

    expect(handler).toHaveBeenCalledWith(validItem, null, parsedItem);
  });
});

describe('submit', () => {
  it('calls onValid with the parsed output and the raw values', async () => {
    const { useForm } = fieldwise(validItem).use(zod(itemSchema)).hooks();
    const { result } = renderHook(() => useForm());
    const onValid = vi.fn();
    const preventDefault = vi.fn();

    await act(async () => {
      await result.current.submit(onValid)({ preventDefault });
    });

    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(onValid).toHaveBeenCalledWith(parsedItem, validItem);
  });

  it('emits errors and calls onInvalid instead of onValid on failure', async () => {
    const { useForm } = fieldwise({ ...validItem, name: '   ' })
      .use(zod(itemSchema))
      .hooks();
    const { result } = renderHook(() => useForm());
    const onValid = vi.fn();
    const onInvalid = vi.fn();

    await act(async () => {
      await result.current.submit(onValid, onInvalid)();
    });

    expect(onValid).not.toHaveBeenCalled();
    expect(onInvalid).toHaveBeenCalledWith(
      { name: 'Name is required' },
      expect.objectContaining({ name: '   ' })
    );
    expect(result.current.fields.name.error).toBe('Name is required');
  });

  it('emits errors on failure without an onInvalid callback', async () => {
    const { useForm } = fieldwise({ ...validItem, price: 'abc' })
      .use(zod(itemSchema))
      .hooks();
    const { result } = renderHook(() => useForm());

    await act(async () => {
      await result.current.submit(vi.fn())();
    });

    expect(result.current.fields.price.error).not.toBeNull();
  });

  it('passes the raw values as parsed without output-producing validators', async () => {
    const { useForm } = fieldwise({ name: 'John' }).hooks();
    const { result } = renderHook(() => useForm());
    const onValid = vi.fn();

    await act(async () => {
      await result.current.submit(onValid)();
    });

    expect(onValid).toHaveBeenCalledWith({ name: 'John' }, { name: 'John' });
  });

  it('waits for async validators and an async onValid', async () => {
    const builder = fieldwise({ name: 'John' });
    formOf(builder).registerValidator(async (values) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return withOutput(null, { name: values.name.toUpperCase() });
    });
    const { result } = renderHook(() => builder.useForm());
    const saved: unknown[] = [];

    await act(async () => {
      await result.current.submit(async (parsed) => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        saved.push(parsed);
      })();
    });

    expect(saved).toEqual([{ name: 'JOHN' }]);
  });

  it('rejects when onValid throws', async () => {
    const { useForm } = fieldwise({ name: 'John' }).hooks();
    const { result } = renderHook(() => useForm());

    await act(async () => {
      await expect(
        result.current.submit(() => {
          throw new Error('save failed');
        })()
      ).rejects.toThrow('save failed');
    });
  });

  it('rejects when an async onValid rejects', async () => {
    const { useForm } = fieldwise({ name: 'John' }).hooks();
    const { result } = renderHook(() => useForm());

    await act(async () => {
      await expect(
        result.current.submit(async () => {
          throw new Error('save failed');
        })()
      ).rejects.toThrow('save failed');
    });
  });

  it('is stable across re-renders', () => {
    const { useForm } = fieldwise({ name: 'John' }).hooks();
    const { result, rerender } = renderHook(() => useForm());
    const first = result.current.submit;

    rerender();

    expect(result.current.submit).toBe(first);
  });

  it('works with useFieldwise and useSlice', async () => {
    const { result } = renderHook(() =>
      useFieldwise(() => fieldwise(validItem).use(zod(itemSchema)))
    );
    const slice = renderHook(() => result.current.useSlice(['name']));
    const onValid = vi.fn();

    await act(async () => {
      await slice.result.current.submit(onValid)();
    });

    expect(onValid).toHaveBeenCalledWith(parsedItem, validItem);
  });
});

describe('types', () => {
  it('types parsed as the zod schema output', () => {
    const { result } = renderHook(() =>
      fieldwise(validItem).use(zod(itemSchema)).useForm()
    );

    type Output = z.output<typeof itemSchema>;
    const typeChecks = () => {
      result.current.submit((parsed, values) => {
        expectTypeOf(parsed).toEqualTypeOf<Output>();
        expectTypeOf(parsed.price).toEqualTypeOf<number>();
        expectTypeOf(values).toEqualTypeOf<ItemFormValues>();
      });
      result.current.once('validated', (values, errors, parsed) => {
        expectTypeOf(values).toEqualTypeOf<ItemFormValues>();
        expectTypeOf(errors).toEqualTypeOf<Errors<ItemFormValues> | null>();
        expectTypeOf(parsed).toEqualTypeOf<Output | undefined>();
      });
    };
    expect(typeChecks).toBeTypeOf('function');
  });

  it('types parsed as the raw values without zod', () => {
    const { result } = renderHook(() => fieldwise({ name: '' }).useForm());

    const typeChecks = () => {
      result.current.submit((parsed) => {
        expectTypeOf(parsed).toEqualTypeOf<{ name: string }>();
      });
    };
    expect(typeChecks).toBeTypeOf('function');
  });

  it('keeps the output type through plain plugins and useFieldwise', () => {
    const plain = (_form: Form<ItemFormValues>) => {};
    const builder = fieldwise(validItem).use(zod(itemSchema)).use(plain);
    expectTypeOf(builder).toEqualTypeOf<
      FormBuilder<ItemFormValues, z.output<typeof itemSchema>>
    >();

    const { result } = renderHook(() =>
      useFieldwise(() => fieldwise(validItem).use(zod(itemSchema)))
    );
    const typeChecks = () => {
      result.current.submit((parsed) => {
        expectTypeOf(parsed.tags).toEqualTypeOf<string[]>();
      });
    };
    expect(typeChecks).toBeTypeOf('function');
  });

  it('checks form values against the schema input', () => {
    const schema = z.object({ name: z.string(), age: z.coerce.number() });

    const typeChecks = () => {
      // Coerced fields accept the raw input value (here a string).
      fieldwise({ name: '', age: '' }).use(zod(schema));
      fieldwise({ name: '', age: 0 }).use(zod(schema));
      // @ts-expect-error name must be a string
      fieldwise({ name: 0, age: 0 }).use(zod(schema));
    };
    expect(typeChecks).toBeTypeOf('function');
  });
});
