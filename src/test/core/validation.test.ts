import { describe, it, expect, vi } from 'vitest';
import { z } from 'zod';
import { z as z3 } from 'zod3';
import { FormStore } from '../../core/store.js';
import { Validation, type Step } from '../../core/validation.js';
import type { StandardSchemaV1 } from '../../types/standardSchema.js';

type User = { name: string; email: string; tags: string[]; config: string };

const valid: User = {
  name: 'Jane',
  email: 'jane@example.com',
  tags: ['a'],
  config: '{}'
};

const userSchema = z.object({
  name: z.string().trim().min(1, 'Name is required'),
  email: z.email('Invalid email'),
  tags: z.array(z.string().min(1, 'Empty tag')),
  config: z.string()
});

const setup = (values: User, ...steps: Step<User>[]) => {
  const store = new FormStore(values);
  const validation = new Validation(store);
  steps.forEach((step) => validation.add(step));
  return { store, validation };
};

/** A promise the test resolves when it wants to. */
const deferred = <T = void>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
};

describe('schemas', () => {
  it('returns the schema output when valid', async () => {
    const { validation, store } = setup({ ...valid, name: '  Jane ' }, {
      kind: 'schema',
      schema: userSchema
    });

    const result = await validation.validate();

    expect(result).toEqual({
      valid: true,
      values: store.getValues(),
      output: { ...valid, name: 'Jane' }
    });
  });

  it('applies schema issues as path errors', async () => {
    const { validation, store } = setup(
      { ...valid, name: '', tags: ['a', ''] },
      { kind: 'schema', schema: userSchema }
    );

    const result = await validation.validate();

    expect(result.valid).toBe(false);
    expect(store.getSnapshot().errors).toEqual({
      name: 'Name is required',
      'tags.1': 'Empty tag'
    });
  });

  it('puts refinements without a path on the root', async () => {
    const schema = userSchema.refine((user) => user.name !== user.email, {
      message: 'Name and email must differ'
    });
    const { validation, store } = setup(
      { ...valid, name: 'x@y.z', email: 'x@y.z' },
      { kind: 'schema', schema }
    );

    await validation.validate();

    expect(store.getSnapshot().formError).toBe('Name and email must differ');
  });

  it('works with zod 3', async () => {
    const schema = z3.object({ name: z3.string().min(1, 'Required'), email: z3.string() });
    const { validation, store } = setup(
      { ...valid, name: '' },
      { kind: 'schema', schema: schema as unknown as StandardSchemaV1 }
    );

    await validation.validate();

    expect(store.getSnapshot().errors).toEqual({ name: 'Required' });
  });

  it('works with any Standard Schema, sync or async', async () => {
    const schema: StandardSchemaV1<User, string> = {
      '~standard': {
        version: 1,
        vendor: 'test',
        validate: async (value) => {
          const user = value as User;
          return user.name
            ? { value: user.name.toUpperCase() }
            : { issues: [{ message: 'Required', path: [{ key: 'name' }] }] };
        }
      }
    };

    const ok = await setup(valid, { kind: 'schema', schema }).validation.validate();
    expect(ok).toMatchObject({ valid: true, output: 'JANE' });

    const failing = setup({ ...valid, name: '' }, { kind: 'schema', schema });
    await failing.validation.validate();
    expect(failing.store.getSnapshot().errors).toEqual({ name: 'Required' });
  });

  it('uses the raw values as output without a schema', async () => {
    const { validation, store } = setup(valid);

    expect(await validation.validate()).toEqual({
      valid: true,
      values: store.getValues(),
      output: store.getValues()
    });
  });
});

describe('ordered pipeline', () => {
  it('runs steps in order; each check sees the errors before it', async () => {
    const seen: unknown[] = [];
    const { validation } = setup(
      { ...valid, name: '' },
      {
        kind: 'check',
        check: (_values, { errors, addError }) => {
          seen.push(errors);
          addError('email', 'From the first check');
        }
      },
      { kind: 'schema', schema: userSchema },
      {
        kind: 'check',
        check: (_values, { errors }) => {
          seen.push(errors);
        }
      }
    );

    await validation.validate();

    expect(seen).toEqual([
      {},
      { email: 'From the first check', name: 'Name is required' }
    ]);
  });

  it('keeps the first error per path, so an earlier check overrides the schema', async () => {
    const { validation, store } = setup(
      { ...valid, name: '' },
      {
        kind: 'check',
        check: (values, { addError }) => {
          if (!values.name) addError('name', 'Please tell us your name');
        }
      },
      { kind: 'schema', schema: userSchema }
    );

    await validation.validate();

    expect(store.getField('name').error).toBe('Please tell us your name');
  });

  it('runs whole-form checks even after errors, with the raw values', async () => {
    const check = vi.fn();
    const { validation } = setup(
      { ...valid, name: '  ' },
      { kind: 'schema', schema: userSchema },
      { kind: 'check', check }
    );

    await validation.validate();

    expect(check).toHaveBeenCalledWith(
      expect.objectContaining({ name: '  ' }),
      expect.anything()
    );
  });

  it('waits for async checks one after another', async () => {
    const order: string[] = [];
    const first = deferred();
    const { validation } = setup(
      valid,
      {
        kind: 'check',
        check: async () => {
          order.push('first:start');
          await first.promise;
          order.push('first:end');
        }
      },
      { kind: 'check', check: () => void order.push('second') }
    );

    const run = validation.validate();
    await Promise.resolve();
    expect(order).toEqual(['first:start']);
    first.resolve();
    await run;

    expect(order).toEqual(['first:start', 'first:end', 'second']);
  });

  it('reports issues with runtime paths, relative to `at`', async () => {
    const { validation, store } = setup(valid, {
      kind: 'check',
      check: (_values, { addIssues }) => {
        addIssues([{ path: ['retries'], message: 'must be a whole number' }], 'config');
        addIssues([{ message: 'Root problem' }]);
      }
    });

    await validation.validate();

    expect(store.getSnapshot().errors).toEqual({
      'config.retries': 'must be a whole number',
      '': 'Root problem'
    });
  });
});

describe('field checks', () => {
  const isTaken = vi.fn(async (name: string) => name === 'taken');

  const uniqueName: Step<User> = {
    kind: 'field',
    path: 'name',
    check: async (name, { addError }) => {
      if (await isTaken(name as string)) addError('Already taken');
    }
  };

  it('run only when the field passed the steps before them', async () => {
    isTaken.mockClear();
    const { validation, store } = setup(
      { ...valid, name: '' },
      { kind: 'schema', schema: userSchema },
      uniqueName
    );

    await validation.validate();
    expect(isTaken).not.toHaveBeenCalled();
    expect(store.getField('name').error).toBe('Name is required');

    store.setValue('name', 'taken');
    await validation.validate();
    expect(isTaken).toHaveBeenCalledWith('taken');
    expect(store.getField('name').error).toBe('Already taken');
  });

  it('are skipped when there is an error below their path', async () => {
    const check = vi.fn();
    const { validation } = setup(
      { ...valid, tags: [''] },
      { kind: 'schema', schema: userSchema },
      { kind: 'field', path: 'tags', check }
    );

    await validation.validate();

    expect(check).not.toHaveBeenCalled();
  });

  it('get the field value, all values and relative issue paths', async () => {
    const { validation, store } = setup(valid, {
      kind: 'field',
      path: 'config',
      check: (value, { values, addIssues }) => {
        expect(value).toBe('{}');
        expect(values).toBe(store.getValues());
        addIssues([{ path: ['retries'], message: 'Required' }]);
      }
    });

    await validation.validate();

    expect(store.getField('config').errorsBelow).toEqual({ retries: 'Required' });
  });
});

describe('validating one path', () => {
  it('runs only the field checks related to the path', async () => {
    const nameCheck = vi.fn();
    const tagsCheck = vi.fn();
    const { validation } = setup(
      valid,
      { kind: 'field', path: 'name', check: nameCheck },
      { kind: 'field', path: 'tags', check: tagsCheck }
    );

    await validation.validate('tags.0');

    expect(nameCheck).not.toHaveBeenCalled();
    expect(tagsCheck).toHaveBeenCalledTimes(1);
  });

  it('applies errors at, above and below the path, leaving siblings alone', async () => {
    const schema = userSchema.extend({
      tags: z
        .array(z.string().min(1, 'Empty tag'))
        .refine((tags) => new Set(tags).size === tags.length, 'Duplicate tags')
    });
    const { validation, store } = setup(
      { ...valid, name: '', tags: ['a', 'a', ''] },
      { kind: 'schema', schema }
    );

    await validation.validate('tags.2');

    // `name` is a sibling: not shown yet. `tags` is above the path, so its
    // error (zod 4 runs the refinement even when an item fails) is applied.
    expect(store.getSnapshot().errors).toEqual({
      'tags.2': 'Empty tag',
      tags: 'Duplicate tags'
    });

    store.setValue('tags', ['a', 'a']);
    await validation.validate('tags.1');
    expect(store.getSnapshot().errors).toEqual({ tags: 'Duplicate tags' });
  });
});

describe('runs', () => {
  it('track isValidating and emit validate / validated', async () => {
    const gate = deferred();
    const { validation, store } = setup(valid, {
      kind: 'check',
      check: () => gate.promise
    });
    const events: string[] = [];
    store.on('validate', () => events.push('validate'));
    store.on('validated', () => events.push('validated'));

    const run = validation.validate();
    expect(store.getSnapshot().isValidating).toBe(true);
    gate.resolve();
    await run;

    expect(store.getSnapshot().isValidating).toBe(false);
    expect(events).toEqual(['validate', 'validated']);
  });

  it('abort the previous run, which resolves with the newer result', async () => {
    const gate = deferred();
    const signals: AbortSignal[] = [];
    let calls = 0;
    const { validation, store } = setup(valid, {
      kind: 'check',
      check: async (values, { signal, addError }) => {
        signals.push(signal);
        if (calls++ === 0) await gate.promise;
        addError('name', `Checked ${values.name}`);
      }
    });

    const first = validation.validate();
    store.setValue('name', 'Joan');
    const second = validation.validate();
    expect(signals[0].aborted).toBe(true);
    gate.resolve();

    expect(await first).toBe(await second);
    expect(store.getField('name').error).toBe('Checked Joan');
    expect(store.getSnapshot().isValidating).toBe(false);
  });

  it('cover the paths of the run they abort', async () => {
    const gate = deferred();
    let calls = 0;
    const { validation, store } = setup(
      { ...valid, name: '', tags: [''] },
      {
        kind: 'check',
        check: async () => {
          if (calls++ === 0) await gate.promise;
        }
      },
      { kind: 'schema', schema: userSchema }
    );

    const first = validation.validate('tags.0');
    const second = validation.validate('name');
    gate.resolve();
    await Promise.all([first, second]);

    expect(store.getSnapshot().errors).toEqual({
      'tags.0': 'Empty tag',
      name: 'Name is required'
    });
  });

  it('reject when a check throws, leaving errors unchanged', async () => {
    const { validation, store } = setup(valid, {
      kind: 'check',
      check: () => {
        throw new Error('network down');
      }
    });
    store.setErrors({ email: 'Taken' });

    await expect(validation.validate()).rejects.toThrow('network down');

    expect(store.getSnapshot().errors).toEqual({ email: 'Taken' });
    expect(store.getSnapshot().isValidating).toBe(false);
  });
});
