import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { fieldwise } from '../fieldwise.js';
import { z } from 'zod';
import { zod } from '../zod.js';
import { Form } from '../Form.js';

describe('fieldwise', () => {
  describe('useForm hook', () => {
    it('should return initial values', () => {
      const { useForm } = fieldwise({ name: '', email: '' }).hooks();
      const { result } = renderHook(() => useForm());

      expect(result.current.fields.name.value).toBe('');
      expect(result.current.fields.email.value).toBe('');
    });

    it('should update field value', async () => {
      const { useForm } = fieldwise({ name: '' }).hooks();
      const { result } = renderHook(() => useForm());

      await act(async () => {
        result.current.emit('change', 'name', 'John');
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      expect(result.current.fields.name.value).toBe('John');
    });

    it('should mark field as touched after change', async () => {
      const { useForm } = fieldwise({ name: '' }).hooks();
      const { result } = renderHook(() => useForm());

      expect(result.current.isTouched).toBe(false);

      await act(async () => {
        result.current.emit('change', 'name', 'John');
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      expect(result.current.isTouched).toBe(true);
    });

    it('should reset form', async () => {
      const { useForm } = fieldwise({ name: 'John' }).hooks();
      const { result } = renderHook(() => useForm());

      await act(async () => {
        result.current.emit('change', 'name', 'Jane');
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      expect(result.current.fields.name.value).toBe('Jane');

      await act(async () => {
        result.current.emit('reset');
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      expect(result.current.fields.name.value).toBe('John');
    });
  });

  describe('useSlice hook', () => {
    it('should only include specified fields', () => {
      const { useSlice } = fieldwise({ name: '', email: '', age: 0 }).hooks();
      const { result } = renderHook(() => useSlice(['name', 'email']));

      expect(result.current.fields).toHaveProperty('name');
      expect(result.current.fields).toHaveProperty('email');
      expect(result.current.fields).not.toHaveProperty('age');
    });

    it('should update when subscribed field changes', async () => {
      const { useSlice } = fieldwise({ name: '', email: '' }).hooks();
      const { result } = renderHook(() => useSlice(['name']));

      await act(async () => {
        result.current.emit('change', 'name', 'John');
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      expect(result.current.fields.name.value).toBe('John');
    });
  });

  describe('input helper (i)', () => {
    it('should generate input props', () => {
      const { useForm } = fieldwise({ email: '' }).hooks();
      const { result } = renderHook(() => useForm());
      const props = result.current.i('email');

      expect(props.name).toBe('email');
      expect(props.value).toBe('');
      expect(props.error).toBe(null);
      expect(typeof props.onChange).toBe('function');
    });

    it('should update value through onChange', async () => {
      const { useForm } = fieldwise({ email: '' }).hooks();
      const { result } = renderHook(() => useForm());

      await act(async () => {
        result.current.i('email').onChange('test@example.com');
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      expect(result.current.fields.email.value).toBe('test@example.com');
    });
  });

  describe('validation', () => {
    it('should validate with Zod schema', async () => {
      const schema = z.object({
        email: z.email('Invalid email')
      });
      const { useForm } = fieldwise({ email: '' }).use(zod(schema)).hooks();
      const { result } = renderHook(() => useForm());

      await act(async () => {
        result.current.once('validated', (_values, errors) => {
          if (errors) {
            result.current.emit('errors', errors);
          }
        });

        result.current.emit('validate');
        await new Promise((resolve) => setTimeout(resolve, 10));
      });

      expect(result.current.fields.email.error).toBe('Invalid email');
    });

    it('should clear errors on valid input', async () => {
      const schema = z.object({
        email: z.email('Invalid email')
      });
      const { useForm } = fieldwise({ email: '' }).use(zod(schema)).hooks();
      const { result } = renderHook(() => useForm());

      // First, validate with invalid email
      await act(async () => {
        result.current.once('validated', (_values, errors) => {
          if (errors) {
            result.current.emit('errors', errors);
          }
        });

        result.current.emit('validate');
        await new Promise((resolve) => setTimeout(resolve, 10));
      });

      expect(result.current.fields.email.error).toBe('Invalid email');

      // Then, update to valid email and validate again
      await act(async () => {
        result.current.emit('change', 'email', 'valid@example.com');

        result.current.once('validated', (_values, errors) => {
          if (errors) {
            result.current.emit('errors', errors);
          }
        });

        result.current.emit('validate');
        await new Promise((resolve) => setTimeout(resolve, 10));
      });

      expect(result.current.fields.email.error).toBe(null);
    });
  });

  describe('touch events', () => {
    it('should mark field as touched', async () => {
      const { useForm } = fieldwise({ name: 'John' }).hooks();

      const { result } = renderHook(() => useForm());

      expect(result.current.fields.name.isTouched).toBe(false);

      await act(async () => {
        result.current.emit('touch', 'name');
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      expect(result.current.fields.name.isTouched).toBe(true);
      expect(result.current.fields.name.value).toBe('John');
    });

    it('should mark multiple fields as touched', async () => {
      const { useForm } = fieldwise({ name: '', email: '', age: 0 }).hooks();

      const { result } = renderHook(() => useForm());

      await act(async () => {
        result.current.emit('touchMany', ['name', 'email']);
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      expect(result.current.fields.name.isTouched).toBe(true);
      expect(result.current.fields.email.isTouched).toBe(true);
      expect(result.current.fields.age.isTouched).toBe(false);
    });
  });

  describe('emit.later', () => {
    it('should defer event to next event loop', async () => {
      const { useForm } = fieldwise({ name: '' }).hooks();
      const { result } = renderHook(() => useForm());
      let validationRan = false;

      result.current.once('validate', () => {
        validationRan = true;
      });

      result.current.emit.later('validate');

      expect(validationRan).toBe(false);

      // Wait for setTimeout to execute
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
      });

      expect(validationRan).toBe(true);
    });
  });

  describe('subscription stability', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('useForm does not resubscribe on re-render', () => {
      const subscribeSpy = vi.spyOn(Form.prototype, 'subscribeField');
      const onSpy = vi.spyOn(Form.prototype, 'on');
      const { useForm } = fieldwise({ name: '', email: '' }).hooks();
      const { rerender } = renderHook(() => useForm());

      const subscribeCalls = subscribeSpy.mock.calls.length;
      const onCalls = onSpy.mock.calls.length;
      expect(subscribeCalls).toBe(2);

      rerender();
      rerender();

      expect(subscribeSpy).toHaveBeenCalledTimes(subscribeCalls);
      expect(onSpy).toHaveBeenCalledTimes(onCalls);
    });

    it('useSlice with an inline array literal does not resubscribe on re-render', () => {
      const subscribeSpy = vi.spyOn(Form.prototype, 'subscribeField');
      const { useSlice } = fieldwise({ name: '', email: '', age: 0 }).hooks();
      const { rerender } = renderHook(() => useSlice(['name', 'email']));

      expect(subscribeSpy).toHaveBeenCalledTimes(2);

      rerender();
      rerender();

      expect(subscribeSpy).toHaveBeenCalledTimes(2);
    });

    it('useSlice resubscribes when the set of keys changes', async () => {
      const subscribeSpy = vi.spyOn(Form.prototype, 'subscribeField');
      const { useSlice } = fieldwise({ name: '', email: '', age: 0 }).hooks();
      const { result, rerender } = renderHook(
        ({ keys }: { keys: ('name' | 'email' | 'age')[] }) => useSlice(keys),
        { initialProps: { keys: ['name'] } }
      );

      expect(subscribeSpy.mock.calls.map(([key]) => key)).toEqual(['name']);

      rerender({ keys: ['name', 'email'] });

      expect(subscribeSpy.mock.calls.map(([key]) => key)).toEqual([
        'name',
        'name',
        'email'
      ]);
      expect(Object.keys(result.current.fields)).toEqual(['name', 'email']);

      await act(async () => {
        result.current.emit('change', 'email', 'john@example.com');
      });

      expect(
        (result.current.fields as Record<string, { value: unknown }>).email
          .value
      ).toBe('john@example.com');
    });

    it('isTouched updates after a change with stable keys', async () => {
      const { useSlice } = fieldwise({ name: '', email: '' }).hooks();
      const { result } = renderHook(() => useSlice(['name']));

      expect(result.current.isTouched).toBe(false);

      await act(async () => {
        result.current.emit('change', 'name', 'John');
      });

      expect(result.current.isTouched).toBe(true);
    });

    it('leaves no field subscribers behind after re-renders and unmount', () => {
      const builder = fieldwise({ name: '', email: '' });
      const form = (builder as unknown as { form: Form<{ name: string; email: string }> }).form;
      const subscriberCount = () =>
        [...(form['fieldSubscribers'] as Map<unknown, Set<unknown>>).values()]
          .reduce((sum, set) => sum + set.size, 0);
      const { useForm } = builder.hooks();
      const { rerender, unmount } = renderHook(() => useForm());

      rerender();
      expect(subscriberCount()).toBe(2);

      unmount();
      expect(subscriberCount()).toBe(0);
    });
  });
});
