import { describe, it, expect, vi, afterEach } from 'vitest';
import { createElement, StrictMode } from 'react';
import { act, render, renderHook } from '@testing-library/react';
import { z } from 'zod';
import {
  fieldwise,
  logEvents,
  useFieldwise,
  validateOn,
  ROOT,
  type FormInstance
} from '../../index.js';

const userSchema = z.object({
  name: z.string().trim().min(1, 'Name is required'),
  email: z.email('Invalid email'),
  tags: z.array(z.string().min(1, 'Empty tag'))
});

type User = z.input<typeof userSchema>;

const user: User = { name: 'Jane', email: 'jane@example.com', tags: ['a'] };

afterEach(() => {
  fieldwise.defaults({});
  vi.restoreAllMocks();
});

describe('fieldwise()', () => {
  it('exposes hooks on the builder and through hooks()', () => {
    const form = fieldwise(user);
    const hooks = form.hooks();

    expect(form.useField).toBe(hooks.useField);
    const { result } = renderHook(() => hooks.useField('tags.0'));
    expect(result.current.value).toBe('a');
  });

  it('validates with a schema and submits its output', async () => {
    const form = fieldwise({ ...user, name: '  Joan ' }).schema(userSchema);
    const { result } = renderHook(() => form.useForm());
    const onValid = vi.fn();

    await act(() => result.current.submit(onValid)());

    expect(onValid).toHaveBeenCalledWith(
      { ...user, name: 'Joan' },
      { ...user, name: '  Joan ' }
    );
  });

  it('runs an async field check only after the schema accepted the value', async () => {
    const isTaken = vi.fn(async (name: string) => name === 'Taken');
    const form = fieldwise({ ...user, name: '' })
      .schema(userSchema)
      .check('name', async (name, { addError, signal }) => {
        expect(signal).toBeInstanceOf(AbortSignal);
        if (await isTaken(name)) addError('Already taken');
      });
    const { result } = renderHook(() => form.useForm());

    await act(() => result.current.validate());
    expect(isTaken).not.toHaveBeenCalled();
    expect(result.current.errors).toEqual({ name: 'Name is required' });

    act(() => result.current.setValue('name', 'Taken'));
    await act(() => result.current.validate());
    expect(isTaken).toHaveBeenCalledWith('Taken');
    expect(result.current.errors).toEqual({ name: 'Already taken' });
  });

  it('lets whole-form checks look at earlier errors', async () => {
    const blocked = vi.fn();
    const form = fieldwise({ ...user, email: 'nope' })
      .schema(userSchema)
      .check((values, { errors, addError }) => {
        if (errors.email) return;
        blocked(values.email);
        addError('email', 'Blocked');
      });

    const { result: hook } = renderHook(() => form.useForm());
    await act(() => hook.current.validate());

    expect(blocked).not.toHaveBeenCalled();
    expect(hook.current.errors).toEqual({ email: 'Invalid email' });
  });

  it('applies server errors, including root and nested ones, and clears them on edit', async () => {
    const form = fieldwise(user).schema(userSchema);
    const { result } = renderHook(() => form.useForm());
    const tags = renderHook(() => form.useField('tags'));

    await act(() =>
      result.current.submit(() => {
        result.current.setErrors([
          { path: [], message: 'Could not save' },
          { path: ['tags', 0], message: 'already taken' }
        ]);
      })()
    );

    expect(result.current.formError).toBe('Could not save');
    expect(tags.result.current.errorsBelow).toEqual({ '0': 'already taken' });

    act(() => result.current.setValue('tags.0', 'b'));
    expect(result.current.errors).toEqual({});
  });

  it('accepts ROOT for form-level errors', () => {
    const form = fieldwise(user);
    const { result } = renderHook(() => form.useForm());

    act(() => result.current.setError(ROOT, 'Could not save'));

    expect(result.current.formError).toBe('Could not save');
  });
});

describe('plugins', () => {
  it('receive the form instance', () => {
    const changes: string[] = [];
    const persist = (form: FormInstance<User>) =>
      form.on('change', ({ path }) => changes.push(`${path}=${String(form.getValue(path))}`));
    const form = fieldwise(user).use(persist);
    const { result } = renderHook(() => form.useForm());

    act(() => result.current.setValue('name', 'Joan'));

    expect(changes).toEqual(['name=Joan']);
  });

  it('apply defaults to every form created afterwards', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    fieldwise.defaults({ plugins: [logEvents({ only: ['reset'] })] });

    const a = fieldwise(user);
    const b = fieldwise({ x: 1 });
    renderHook(() => a.useForm()).result.current.reset();
    renderHook(() => b.useForm()).result.current.reset();

    expect(log).toHaveBeenCalledTimes(2);
  });

  it('validate on change after the first submit', async () => {
    const form = fieldwise(user)
      .schema(userSchema)
      .use(validateOn('change', { afterSubmit: true }));
    const { result } = renderHook(() => form.useForm());

    act(() => result.current.setValue('email', 'nope'));
    expect(result.current.errors).toEqual({});

    await act(() => result.current.submit(vi.fn())());
    expect(result.current.errors).toEqual({ email: 'Invalid email' });

    await act(async () => {
      result.current.setValue('email', 'jane@example.com');
      await result.current.validate('email');
    });
    expect(result.current.errors).toEqual({});
  });
});

describe('useFieldwise', () => {
  it('owns a form per component and re-creates it when deps change', () => {
    const factory = vi.fn((id: number) => fieldwise({ id, title: '' }));
    const { result, rerender } = renderHook(
      ({ id }) => useFieldwise(() => factory(id), [id]),
      { initialProps: { id: 1 } }
    );

    act(() => result.current.setValue('title', 'Draft'));
    rerender({ id: 1 });
    expect(result.current.values).toEqual({ id: 1, title: 'Draft' });

    rerender({ id: 2 });
    expect(factory).toHaveBeenCalledTimes(2);
    expect(result.current.values).toEqual({ id: 2, title: '' });
  });

  it('returns hooks for child components', () => {
    const { result } = renderHook(() =>
      useFieldwise(() => fieldwise({ tags: ['a'] }))
    );
    const tags = renderHook(() => result.current.useArray('tags'));

    act(() => tags.result.current.append('b'));

    expect(result.current.values.tags).toEqual(['a', 'b']);
  });

  it('cleans up plugins on unmount, and survives StrictMode re-runs', () => {
    const cleanup = vi.fn();
    const setup = vi.fn(() => cleanup);
    let api!: { setValue: (path: 'name', value: string) => void };
    const changes: string[] = [];
    const Component = () => {
      const form = useFieldwise(() =>
        fieldwise({ name: '' })
          .use(setup)
          .use((instance) => instance.on('change', ({ path }) => changes.push(path)))
      );
      api = form;
      return null;
    };

    const { unmount } = render(createElement(StrictMode, null, createElement(Component)));
    act(() => api.setValue('name', 'x'));

    // Plugins are active exactly once after StrictMode's extra cleanup/setup.
    expect(changes).toEqual(['name']);
    expect(setup.mock.calls.length - cleanup.mock.calls.length).toBe(1);

    unmount();
    expect(setup.mock.calls.length).toBe(cleanup.mock.calls.length);
  });
});
