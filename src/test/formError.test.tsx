import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { z } from 'zod';
import { fieldwise, FormBuilder } from '../fieldwise.js';
import { zod } from '../zod.js';
import { Form, FORM_ERROR } from '../Form.js';
import type { Values } from '../Form.js';

const passwordSchema = z
  .object({
    password: z.string().min(1, 'Password is required'),
    confirmPassword: z.string()
  })
  // No `path`: the issue is about the form as a whole.
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords must match'
  });

const mismatched = { password: 'secret', confirmPassword: 'other' };
const matching = { password: 'secret', confirmPassword: 'secret' };

const formOf = <T extends Values, O>(builder: FormBuilder<T, O>) =>
  (builder as unknown as { form: Form<T, O> }).form;

const validatedArgs = <T extends Values, O>(form: Form<T, O>) => {
  const handler = vi.fn();
  form.once('validated', handler);
  form.emit('validate');
  return handler.mock.calls[0];
};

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

describe('schema-level issues without a field path', () => {
  it('make the form invalid (regression: they were dropped)', () => {
    const form = formOf(fieldwise(mismatched).use(zod(passwordSchema)));

    const [, errors, parsed] = validatedArgs(form);

    expect(errors).not.toBeNull();
    expect(errors[FORM_ERROR]).toBe('Passwords must match');
    expect(Object.keys(errors)).toEqual([]);
    expect(parsed).toBeUndefined();
  });

  it('pass when the refinement holds', () => {
    const form = formOf(fieldwise(matching).use(zod(passwordSchema)));

    const [, errors] = validatedArgs(form);

    expect(errors).toBeNull();
  });

  it('come from superRefine issues without a path too', () => {
    const schema = z.object({ a: z.string() }).superRefine((_data, ctx) => {
      ctx.addIssue({ code: 'custom', message: 'Root problem' });
    });
    const form = formOf(fieldwise({ a: '' }).use(zod(schema)));

    const [, errors] = validatedArgs(form);

    expect(errors[FORM_ERROR]).toBe('Root problem');
  });

  it('are reported alongside field errors', () => {
    const form = formOf(
      fieldwise({ password: '', confirmPassword: 'x' }).use(zod(passwordSchema))
    );

    const [, errors] = validatedArgs(form);

    expect(errors.password).toBe('Password is required');
    // Non-aborting field checks (like `min`) don't stop the refinement.
    expect(errors[FORM_ERROR]).toBe('Passwords must match');
  });

  it('keep refinements with a path as field errors', () => {
    const schema = z
      .object({ password: z.string(), confirmPassword: z.string() })
      .refine((data) => data.password === data.confirmPassword, {
        message: 'Passwords must match',
        path: ['confirmPassword']
      });
    const form = formOf(fieldwise(mismatched).use(zod(schema)));

    const [, errors] = validatedArgs(form);

    expect(errors).toEqual({ confirmPassword: 'Passwords must match' });
    expect(errors[FORM_ERROR]).toBeUndefined();
  });
});

describe('formError in hooks', () => {
  it('is set by the manual errors flow and visible to slices', async () => {
    const { useForm, useSlice } = fieldwise(mismatched)
      .use(zod(passwordSchema))
      .hooks();
    const form = renderHook(() => useForm());
    const slice = renderHook(() => useSlice(['password']));

    expect(form.result.current.formError).toBeNull();

    await validateAndApply(form.result.current.emit, form.result.current.once);

    expect(form.result.current.formError).toBe('Passwords must match');
    expect(slice.result.current.formError).toBe('Passwords must match');
    expect(form.result.current.fields.password.error).toBeNull();
  });

  it('keeps submit from calling onValid', async () => {
    const { useForm } = fieldwise(mismatched).use(zod(passwordSchema)).hooks();
    const { result } = renderHook(() => useForm());
    const onValid = vi.fn();
    const onInvalid = vi.fn();

    await act(async () => {
      await result.current.submit(onValid, onInvalid)();
    });

    expect(onValid).not.toHaveBeenCalled();
    expect(onInvalid).toHaveBeenCalledTimes(1);
    expect(onInvalid.mock.calls[0][0][FORM_ERROR]).toBe('Passwords must match');
    expect(result.current.formError).toBe('Passwords must match');
  });

  it('survives copying the errors object', async () => {
    const { useForm } = fieldwise(mismatched).use(zod(passwordSchema)).hooks();
    const { result } = renderHook(() => useForm());

    await act(async () => {
      result.current.once('validated', (_values, errors) => {
        if (errors) result.current.emit('errors', { ...errors });
      });
      result.current.emit('validate');
    });

    expect(result.current.formError).toBe('Passwords must match');
  });

  it('can be set directly, e.g. for a failed save', async () => {
    const { useForm } = fieldwise({ name: 'John' }).hooks();
    const { result } = renderHook(() => useForm());

    await act(async () => {
      result.current.emit('errors', { [FORM_ERROR]: 'Could not save' });
    });

    expect(result.current.formError).toBe('Could not save');
    expect(result.current.fields.name.error).toBeNull();
  });

  it('clears when any field changes', async () => {
    const { useForm } = fieldwise(mismatched).use(zod(passwordSchema)).hooks();
    const { result } = renderHook(() => useForm());
    await validateAndApply(result.current.emit, result.current.once);

    await act(async () => {
      result.current.emit('change', 'confirmPassword', 'secret');
    });

    expect(result.current.formError).toBeNull();
  });

  it('clears on reset and when errors are replaced without it', async () => {
    const { useForm } = fieldwise({ name: 'John' }).hooks();
    const { result } = renderHook(() => useForm());

    await act(async () => {
      result.current.emit('errors', { [FORM_ERROR]: 'Could not save' });
    });
    await act(async () => {
      result.current.emit('errors', { name: 'Taken' });
    });
    expect(result.current.formError).toBeNull();

    await act(async () => {
      result.current.emit('errors', { [FORM_ERROR]: 'Could not save' });
    });
    await act(async () => {
      result.current.emit('reset');
    });
    expect(result.current.formError).toBeNull();
  });

  it('makes custom validators fail validation', () => {
    const form = formOf(fieldwise({ name: 'John' }));
    form.registerValidator(() => ({ [FORM_ERROR]: 'Nope' }));

    const [, errors] = validatedArgs(form);

    expect(errors).toEqual({ [FORM_ERROR]: 'Nope' });
  });
});
