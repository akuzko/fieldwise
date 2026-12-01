import { describe, it, expect, vi, afterEach } from 'vitest';
import { z } from 'zod';
import { FormCore } from '../../core/form.js';
import { logEvents } from '../../plugins/logEvents.js';
import { validateOn } from '../../plugins/validateOn.js';

type User = { name: string; tags: string[] };

const schema = z.object({
  name: z.string().trim().min(1, 'Name is required'),
  tags: z.array(z.string().min(1, 'Empty tag'))
});

const create = (values: User = { name: ' Jane ', tags: ['a'] }) => {
  const form = new FormCore<User, z.output<typeof schema>>(values);
  form.addStep({ kind: 'schema', schema });
  return form;
};

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
};

describe('submit', () => {
  it('prevents the default action and calls onValid with the output and values', async () => {
    const form = create();
    const onValid = vi.fn();
    const preventDefault = vi.fn();

    await form.submit(onValid)({ preventDefault });

    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(onValid).toHaveBeenCalledWith(
      { name: 'Jane', tags: ['a'] },
      { name: ' Jane ', tags: ['a'] }
    );
  });

  it('applies errors and calls onInvalid instead', async () => {
    const form = create({ name: '', tags: [''] });
    const onValid = vi.fn();
    const onInvalid = vi.fn();

    await form.submit(onValid, onInvalid)();

    const errors = { name: 'Name is required', 'tags.0': 'Empty tag' };
    expect(onValid).not.toHaveBeenCalled();
    expect(onInvalid).toHaveBeenCalledWith(errors, { name: '', tags: [''] });
    expect(form.getState().errors).toEqual(errors);
  });

  it('tracks isSubmitting until the callback settles, and counts submits', async () => {
    const form = create();
    const saving = deferred();
    const submitted = vi.fn();
    form.on('submit', submitted);

    const run = form.submit(() => saving.promise)();
    expect(form.getState().isSubmitting).toBe(true);
    expect(form.getState().submitCount).toBe(1);
    expect(submitted).toHaveBeenCalledWith({ values: form.getValues() });

    saving.resolve();
    await run;
    expect(form.getState().isSubmitting).toBe(false);
  });

  it('rejects when the callback throws, and still ends submitting', async () => {
    const form = create();

    await expect(
      form.submit(async () => {
        throw new Error('save failed');
      })()
    ).rejects.toThrow('save failed');
    expect(form.getState().isSubmitting).toBe(false);
  });

  it('lets server errors be applied after a failed save', async () => {
    const form = create();

    await form.submit(() => {
      form.setErrors([{ path: ['name'], message: 'Already registered' }]);
    })();

    expect(form.store.getField('name').error).toBe('Already registered');
    form.setValue('name', 'Joan');
    expect(form.store.getField('name').error).toBeNull();
  });
});

describe('array commands', () => {
  it('append, insert, move, swap, remove and replace', () => {
    const form = create({ name: 'x', tags: ['a'] });

    form.append('tags', 'b', 'c');
    form.prepend('tags', 'z');
    form.insert('tags', 1, 'y');
    expect(form.getValue('tags')).toEqual(['z', 'y', 'a', 'b', 'c']);

    form.move('tags', 0, 4);
    form.swap('tags', 0, 1);
    form.remove('tags', 2);
    expect(form.getValue('tags')).toEqual(['a', 'y', 'c', 'z']);

    form.replace('tags', ['q']);
    expect(form.getValue('tags')).toEqual(['q']);
  });
});

describe('plugins', () => {
  it('run once and clean up on dispose', () => {
    const form = create();
    const cleanup = vi.fn();
    form.use(() => cleanup);

    form.dispose();
    form.dispose();

    expect(cleanup).toHaveBeenCalledTimes(1);
  });
});

describe('logEvents', () => {
  afterEach(() => vi.restoreAllMocks());

  it('logs every event by default', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const form = create();
    form.use(logEvents() as never);

    form.setValue('name', 'Joan');
    form.touch('name');
    await form.validate();
    form.reset();

    expect(log.mock.calls.map(([label]) => label)).toEqual([
      '[fieldwise] change:',
      '[fieldwise] touch:',
      '[fieldwise] validate:',
      '[fieldwise] validated:',
      '[fieldwise] reset:'
    ]);
    expect(log).toHaveBeenCalledWith('[fieldwise] change:', {
      path: 'name',
      value: 'Joan',
      previous: ' Jane '
    });
  });

  it('logs only the given events and stops on dispose', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const form = create();
    form.use(logEvents({ only: ['reset'] }) as never);

    form.setValue('name', 'Joan');
    form.reset();
    form.dispose();
    form.reset();

    expect(log).toHaveBeenCalledTimes(1);
  });
});

describe('validateOn', () => {
  it("validates the changed path on 'change'", async () => {
    const form = create({ name: 'Jane', tags: ['a'] });
    form.use(validateOn('change') as never);

    form.setValue('tags.0', '');
    form.setValue('name', 'Joan');
    await form.validate('name'); // let the pending runs settle

    expect(form.getState().errors).toEqual({ 'tags.0': 'Empty tag' });
  });

  it("validates the touched path on 'blur', leaving untouched fields alone", async () => {
    const form = create({ name: '', tags: [''] });
    form.use(validateOn('blur') as never);

    form.touch('name');
    await form.validate('name');

    expect(form.getState().errors).toEqual({ name: 'Name is required' });
  });

  it('waits for the first submit with afterSubmit', async () => {
    const form = create({ name: 'Jane', tags: ['a'] });
    form.use(validateOn('change', { afterSubmit: true }) as never);

    form.setValue('name', '');
    await Promise.resolve();
    expect(form.getState().errors).toEqual({});

    await form.submit(vi.fn())();
    form.setValue('name', 'Joan');
    form.setValue('name', '');
    await form.validate('name');
    expect(form.getState().errors).toEqual({ name: 'Name is required' });
  });
});
