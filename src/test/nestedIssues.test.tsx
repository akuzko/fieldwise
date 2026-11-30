import { describe, it, expect, vi, expectTypeOf } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { z } from 'zod';
import { fieldwise, FormBuilder } from '../fieldwise.js';
import { zod } from '../zod.js';
import { Form, withIssues } from '../Form.js';
import type { FieldIssue, Values } from '../Form.js';

const schema = z.object({
  title: z.string().min(1, 'Title is required'),
  tags: z.array(z.string().min(1, 'Tag must not be empty')),
  headers: z.record(z.string(), z.string().min(1, 'Header value is required')),
  items: z.array(z.object({ name: z.string().min(1, 'Item name is required') }))
});

type FormValues = z.input<typeof schema>;

const valid: FormValues = {
  title: 'Post',
  tags: ['a', 'b'],
  headers: { 'X-Token': 'abc' },
  items: [{ name: 'first' }]
};

const formOf = <T extends Values, O>(builder: FormBuilder<T, O>) =>
  (builder as unknown as { form: Form<T, O> }).form;

// The documented manual flow: validate, then apply errors as received.
const validateAndApply = async (
  emit: (...args: any[]) => void,
  once: (...args: any[]) => void
) => {
  await act(async () => {
    once('validated', (_values: unknown, errors: unknown) => {
      if (errors) emit('errors', errors);
    });
    emit('validate');
  });
};

const render = (values: FormValues) => {
  const { useForm } = fieldwise(values).use(zod(schema)).hooks();
  return renderHook(() => useForm());
};

describe('nested issues from the zod plugin', () => {
  it('keeps the field-level error and exposes the path inside an array', async () => {
    const { result } = render({ ...valid, tags: ['a', 'b', ''] });

    await validateAndApply(result.current.emit, result.current.once);

    expect(result.current.fields.tags.error).toBe('Tag must not be empty');
    expect(result.current.fields.tags.issues).toEqual([
      { path: [2], message: 'Tag must not be empty' }
    ]);
  });

  it('exposes the key inside a record', async () => {
    const { result } = render({ ...valid, headers: { 'X-Token': '', Accept: 'json' } });

    await validateAndApply(result.current.emit, result.current.once);

    expect(result.current.fields.headers.error).toBe('Header value is required');
    expect(result.current.fields.headers.issues).toEqual([
      { path: ['X-Token'], message: 'Header value is required' }
    ]);
  });

  it('keeps every nested issue of a field, in order, with deeper paths', async () => {
    const { result } = render({
      ...valid,
      tags: ['', 'ok', ''],
      items: [{ name: 'ok' }, { name: '' }]
    });

    await validateAndApply(result.current.emit, result.current.once);

    expect(result.current.fields.tags.issues).toEqual([
      { path: [0], message: 'Tag must not be empty' },
      { path: [2], message: 'Tag must not be empty' }
    ]);
    expect(result.current.fields.items.issues).toEqual([
      { path: [1, 'name'], message: 'Item name is required' }
    ]);
  });

  it('does not change anything for flat values', async () => {
    const { result } = render({ ...valid, title: '' });

    await validateAndApply(result.current.emit, result.current.once);

    expect(result.current.fields.title.error).toBe('Title is required');
    expect(result.current.fields.title.issues).toEqual([]);
    expect(result.current.fields.tags.error).toBeNull();
    expect(result.current.fields.tags.issues).toEqual([]);
  });

  it('passes the same errors object to validated handlers as before', async () => {
    const form = formOf(
      fieldwise({ ...valid, tags: ['', 'b'] }).use(zod(schema))
    );
    const handler = vi.fn();
    form.once('validated', handler);

    form.emit('validate');

    expect(handler).toHaveBeenCalledWith(expect.anything(), {
      tags: 'Tag must not be empty'
    });
  });

  it('applies issues through submit', async () => {
    const { result } = render({ ...valid, tags: ['a', ''] });

    await act(async () => {
      await result.current.submit(vi.fn())();
    });

    expect(result.current.fields.tags.issues).toEqual([
      { path: [1], message: 'Tag must not be empty' }
    ]);
  });

  it('is visible to useSlice subscribers', async () => {
    const { useForm, useSlice } = fieldwise({ ...valid, tags: [''] })
      .use(zod(schema))
      .hooks();
    const form = renderHook(() => useForm());
    const slice = renderHook(() => useSlice(['tags']));

    await validateAndApply(form.result.current.emit, form.result.current.once);

    expect(slice.result.current.fields.tags.issues).toEqual([
      { path: [0], message: 'Tag must not be empty' }
    ]);
  });

  it('re-renders when only the nested issues change', async () => {
    const { result } = render({ ...valid, tags: ['', 'b'] });

    await validateAndApply(result.current.emit, result.current.once);
    expect(result.current.fields.tags.issues[0].path).toEqual([0]);

    await act(async () => {
      result.current.emit('change', 'tags', ['a', '']);
    });
    await validateAndApply(result.current.emit, result.current.once);

    // Same field-level message, different entry.
    expect(result.current.fields.tags.error).toBe('Tag must not be empty');
    expect(result.current.fields.tags.issues).toEqual([
      { path: [1], message: 'Tag must not be empty' }
    ]);
  });
});

describe('clearing nested issues', () => {
  it('clears issues when the field changes', async () => {
    const { result } = render({ ...valid, tags: [''] });
    await validateAndApply(result.current.emit, result.current.once);

    await act(async () => {
      result.current.emit('change', 'tags', ['fixed']);
    });

    expect(result.current.fields.tags.error).toBeNull();
    expect(result.current.fields.tags.issues).toEqual([]);
  });

  it('clears issues when errors are replaced without them', async () => {
    const { result } = render({ ...valid, tags: [''] });
    await validateAndApply(result.current.emit, result.current.once);

    await act(async () => {
      result.current.emit('errors', { tags: 'Server says no' });
    });

    expect(result.current.fields.tags.error).toBe('Server says no');
    expect(result.current.fields.tags.issues).toEqual([]);
  });

  it('clears issues on reset', async () => {
    const { result } = render({ ...valid, tags: [''] });
    await validateAndApply(result.current.emit, result.current.once);

    await act(async () => {
      result.current.emit('reset');
    });

    expect(result.current.fields.tags.issues).toEqual([]);
  });

  it('does not carry issues over to a copy of the errors object', async () => {
    const { result } = render({ ...valid, tags: [''] });

    await act(async () => {
      result.current.once('validated', (_values, errors) => {
        if (errors) result.current.emit('errors', { ...errors });
      });
      result.current.emit('validate');
    });

    expect(result.current.fields.tags.error).toBe('Tag must not be empty');
    expect(result.current.fields.tags.issues).toEqual([]);
  });
});

describe('withIssues', () => {
  it('lets custom validators provide nested issues', async () => {
    const builder = fieldwise({ tags: ['a', ''] });
    formOf(builder).registerValidator((values) =>
      withIssues(
        { tags: 'Tags must not be empty' },
        { tags: [{ path: [values.tags.indexOf('')], message: 'Empty tag' }] }
      )
    );
    const { result } = renderHook(() => builder.useForm());

    await validateAndApply(result.current.emit, result.current.once);

    expect(result.current.fields.tags.error).toBe('Tags must not be empty');
    expect(result.current.fields.tags.issues).toEqual([
      { path: [1], message: 'Empty tag' }
    ]);
  });

  it('concatenates issues from several validators in registration order', async () => {
    const builder = fieldwise({ tags: ['', ''] });
    const form = formOf(builder);
    form.registerValidator(async () =>
      withIssues({ tags: 'First' }, { tags: [{ path: [0], message: 'First' }] })
    );
    form.registerValidator(() =>
      withIssues({}, { tags: [{ path: [1], message: 'Second' }] })
    );
    const { result } = renderHook(() => builder.useForm());

    await validateAndApply(result.current.emit, result.current.once);

    expect(result.current.fields.tags.issues).toEqual([
      { path: [0], message: 'First' },
      { path: [1], message: 'Second' }
    ]);
  });

  it('ignores issues for fields without an error', async () => {
    const builder = fieldwise({ tags: [''], title: '' });
    formOf(builder).registerValidator(() =>
      // Explicit type argument: inferred from `errors`, `withIssues` would
      // reject issues for a field without an error at compile time.
      withIssues<{ tags: string[]; title: string }>(
        { title: 'Required' },
        { tags: [{ path: [0], message: 'Orphan' }] }
      )
    );
    const { result } = renderHook(() => builder.useForm());

    await validateAndApply(result.current.emit, result.current.once);

    expect(result.current.fields.tags.error).toBeNull();
    expect(result.current.fields.tags.issues).toEqual([]);
  });

  it('does not make a form invalid on its own', async () => {
    const form = formOf(fieldwise({ tags: [''] }));
    form.registerValidator(() =>
      withIssues(null, { tags: [{ path: [0], message: 'Ignored' }] })
    );
    const handler = vi.fn();
    form.once('validated', handler);

    form.emit('validate');

    expect(handler).toHaveBeenCalledWith({ tags: [''] }, null, { tags: [''] });
  });
});

describe('types', () => {
  it('types field issues', () => {
    const { result } = render(valid);

    expectTypeOf(result.current.fields.tags.issues).toEqualTypeOf<
      FieldIssue[]
    >();
    expectTypeOf<FieldIssue['path']>().toEqualTypeOf<(string | number)[]>();
  });
});
