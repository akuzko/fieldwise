# fieldwise v2: nested forms, Standard Schema, and a typed API (request for feedback)

fieldwise 1.1 added `useFieldwise`, `isDirty`, `submit`, parsed validation output, nested issues and form-level errors. Each of these had to fit into the 1.x API without breaking it, and several needed workarounds. The biggest remaining limitation, flat forms only, can't be fixed that way at all.

This post proposes **v2**: a redesign with all of these features planned together from the start, and with **arbitrary nesting** as the headline feature. Nothing is implemented yet. The API below is backed by a type-only prototype (#18) that checks the types compile and stay fast.

Feedback on anything is welcome.

> **Updated after the first round of feedback** (see the comments): the builder methods are now `.schema()` and `.check()`; validation runs as an ordered pipeline in which each check sees the errors before it, so async checks can depend on the schema as in 1.x; fields expose `errorsBelow`; errors can sit inside a single value; generic helpers over several forms type-check; and the behaviour that clears errors on edit, orders validators and tracks `isDirty` is spelled out. The open questions are resolved; see [Decisions](#decisions).

## Why a major version

These are the workarounds 1.1 needed, and what v2 would do instead:

| In 1.1 | Why | In v2 |
|---|---|---|
| Forms must be flat; nested data has to be flattened by hand | Fields are top-level keys | Fields are addressed by path: `'customer.address.city'`, `'items.0.qty'` |
| Validators mark output and nested issues with `withOutput` / `withIssues` | A validator could only return an errors object | Output comes from the schema; custom checks report errors with `addError(path, message)` |
| Nested issues are attached to the errors object through a hidden map, so a copy (`{ ...errors }`) loses them | Errors only exist for top-level fields | Errors are a plain object keyed by path; nested errors are ordinary entries |
| Form-level errors live under a `FORM_ERROR` symbol | No key for "the whole form" | The `''` path |
| `once('validated', (values, errors, parsed?) => ...)` | A single result object would have broken existing handlers | `await validate()` returns `{ valid, output }` or `{ valid, errors }` |
| `emit('change', key, value)` accepts any field's value type | Event-name API | `setValue(path, value)` checks the value against the path |
| `zod` is a peer dependency, and zod 3 and 4 need separate handling | One schema library | Any [Standard Schema](https://standardschema.dev) library: zod 3.24+ and 4, Valibot, ArkType, ... |
| Doesn't load in Node without a bundler | Packaging | ESM with explicit file extensions |

## Goals

- Nested objects and arrays at any depth, with fully typed paths.
- Fine-grained subscriptions stay the core idea: a component re-renders only when the paths it reads change.
- One validation model: a schema for structure and output types, plus small functions for anything else.
- Errors as plain JSON, so server responses can be applied as they arrive.
- Keep the 1.x feel: a builder, module-level hooks, and `useFieldwise` for per-component forms.

**Non-goals:** form UI components, a field registration API (`register()`), non-React bindings in 2.0.

## The API

### Creating a form

```tsx
import { fieldwise } from 'fieldwise';
import { z } from 'zod'; // or valibot, arktype, ...

const orderSchema = z.object({
  customer: z.object({ name: z.string().trim().min(1), email: z.email() }),
  shipping: addressSchema,
  billing: addressSchema.optional(),
  items: z
    .array(z.object({ sku: z.string(), qty: z.coerce.number().int().positive() }))
    .min(1)
});

export const order = fieldwise<z.input<typeof orderSchema>>({
  customer: { name: '', email: '' },
  shipping: { street: '', city: '' },
  items: [{ sku: '', qty: '1' }]
}).schema(orderSchema);
```

`.schema(schema)` checks at compile time that the form values are valid schema input. The schema's output type becomes the type that `submit` receives.

### Fields

```tsx
function CustomerName() {
  const name = order.useField('customer.name'); // re-renders only for this path

  name.value;      // string
  name.error;       // string | null: the error at exactly this path
  name.errorsBelow; // errors below this path, by relative path: { '2': 'already taken' }
  name.invalid;     // there is an error at or below this path
  name.isTouched;   // this path or anything below it was touched
  name.isDirty;     // differs from the initial / last reset value

  name.setValue('Jane');
  name.setValue((previous) => previous.trim());

  return <TextInput {...name.input()} />; // name, value, onChange, onBlur, error, errorsBelow
}
```

Paths are checked as you type: `useField('customer.nmae')` is a compile error, and so is `setValue(1)` on a string field.

`errorsBelow` is for a single controlled component that renders a whole list or record itself: `<TagsEditor {...tags.input()} />` can mark the rows that are wrong without a component per row.

**Editing clears errors.** `setValue` clears the error at the edited path, every error below it (they described the old value), and every error above it up to the form-level error (`items.2`, `items`, `''`: an array-level "at least one item" error described the old value too). Errors at sibling paths stay until the next validation. Forms validated only on submit rely on this: "Name already taken" from the server goes away as soon as the name is edited.

**`isDirty`** compares with the initial values, or with the values of the last `reset(values)`, e.g. `reset(saved)` after a successful save. The comparison is structural: adding a row and removing it again leaves the form clean, and reordering rows makes it dirty.

### Arrays

```tsx
function Items() {
  const items = order.useArray('items'); // only array paths are accepted

  return (
    <>
      {items.items.map((item) => (
        <ItemRow key={item.key} index={item.index} /> // `key` is stable across moves
      ))}
      <button onClick={() => items.append({ sku: '', qty: '1' })}>Add</button>
    </>
  );
}

function ItemRow({ index }: { index: number }) {
  const qty = order.useField(`items.${index}.qty`); // template literals are typed too
  ...
}
```

`useArray` re-renders when items are added, removed or moved, not when an item's contents change. It also provides `prepend`, `insert`, `remove`, `move`, `swap` and `replace`. Errors, touched and dirty state move with their items. Every array operation counts as an edit of the array path, so it clears errors as described above.

### Reusable sub-forms

```tsx
function AddressFields({ form }: { form: FormHooks<Address> }) {
  const city = form.useField('city'); // paths relative to the address
  ...
}

<AddressFields form={order.scope('shipping')} />
<AddressFields form={order.scope('billing')} />
```

This also works in generic code shared by several forms with common fields:

```tsx
function useEntityForm<T extends { common: Common }>(initial: T, schema: StandardSchemaV1<T>) {
  const form = useFieldwise(() => fieldwise(initial).schema(schema), []);
  const common = form.scope('common'); // accepted where a FormHooks<Common> is expected
  const onSubmit = form.submit(save);  // submit, reset, isDirty, setErrors(list), setError('') work for any T
  ...
}
```

### Several fields, or the whole form

```tsx
const { fields, setValue, i } = order.useSlice(['customer.name', 'items.0.sku']);
fields['customer.name'].value; // string

const { values, errors, formError, isValid, isDirty, isSubmitting, submit, reset, i } =
  order.useForm(); // re-renders on any change

// `i(path)` gives input props without a hook call, e.g. for a field that is only
// shown for one option of a select:
{values.kind === 'advanced' && <TextInput {...i('advanced.endpoint')} />}
```

On a slice, `i()` accepts only the paths the slice subscribes to.

### Submitting

```tsx
const { submit } = order.useForm();

<form
  onSubmit={submit(
    async (output, values) => {
      // `output` is the schema output: trimmed, coerced (`qty` is a number), defaults applied
      await api.saveOrder(output);
    },
    (errors) => console.warn(errors) // optional
  )}
/>
```

`submit` validates first and calls `onValid` only if validation passes. Otherwise it shows the errors and calls `onInvalid`. `isSubmitting` is true until the returned promise settles. Validation can also run on its own:

```ts
const { validate } = order.useForm();

const result = await validate();
if (result.valid) result.output;
else result.errors;
```

### Errors

Errors are a plain object keyed by path. `''` is the form itself:

```ts
type Errors = {
  'customer.email'?: string;
  'items.2.sku'?: string;
  ''?: string; // e.g. a schema `.refine()` without a path, or "Could not save"
  ...
};

// Server-side errors can be applied as they are:
setErrors({ 'customer.email': 'Already registered', '': 'Please fix the errors below' });
setError('', 'Could not save');

// ...including a list of issues with array paths, the shape schema libraries
// and many APIs use (#17):
setErrors([
  { path: ['tags', 2], message: 'already taken' },
  { path: ['headers', 'X-Token'], message: 'Invalid token' }
]);
```

- `setErrors` replaces all errors, so fields that aren't mentioned are cleared.
- Errors inside a list or record are ordinary path errors: `useField('tags.2').error` is `'already taken'`, `useField('tags').errorsBelow` is `{ '2': 'already taken' }`, and `useField('tags').invalid` is true.
- Issues with no path, or `path: []`, become the form-level error. `''` is also exported as `ROOT`.
- For a path with several messages, the first one wins.
- A literal errors object is checked against the form's paths. An issue list is runtime data and isn't checked.

**Errors inside a single value.** An issue list can also point *inside* a value that has no sub-paths of its own, such as a string field holding JSON: `{ path: ['config', 'retries'], message: 'must be a whole number' }`. The typed APIs reject such a path, since a string has no fields, but the error is kept: it shows in `useField('config').errorsBelow` as `{ retries: '...' }`, in the `errors` map, and in `invalid`.

### Custom checks

Validation is an **ordered pipeline**: the schema and the checks run one after another, in the order they were added, and each check sees the errors reported before it. This keeps the 1.x pattern of running an expensive async check only after the schema has accepted the value:

```ts
const user = fieldwise(initial)
  .schema(userSchema) // name: min(1)

  // A field check: skipped if the schema (or an earlier check) already
  // reported an error at 'name', so the request is only made for a valid name.
  .check('name', async (name, { addError, signal }) => {
    if (await isTaken(name, { signal })) addError('Already taken');
  })

  // A whole-form check, with the errors reported so far:
  .check(async (values, { errors, addError }) => {
    if (errors.email || errors.name) return;
    if (await isBlocked(values.email)) addError('email', 'This address is blocked');
  });

// Issues with runtime paths, e.g. from validating a JSON field with its own schema:
settings.check((values, { addIssues }) => {
  const result = configSchema.safeParse(JSON.parse(values.config));
  if (!result.success) addIssues(result.error.issues, 'config'); // paths relative to `config`
});
```

- **Order is the whole rule.** Each check waits for the ones before it and receives their errors as `errors`. There are no dependency options to learn.
- **Field checks** (`.check(path, fn)`) are skipped when their path already has an error at or below it. When a single path is validated (`validate(path)`, which `validateOn` uses), only that path's field checks run, so editing `email` doesn't repeat the `name` uniqueness request.
- **Whole-form checks always run,** even after errors, so every problem shows at once. They can return early by looking at `errors`.
- **For a path with several errors, the first one wins,** in pipeline order. A friendlier check added before the schema overrides the schema's message.
- **Put slow async checks last.** Errors are applied when the pipeline finishes, so a slow check delays everything after it. Independent requests that should run in parallel can share one check with `Promise.all`.
- **A new run aborts the previous one.** `signal` lets a check cancel its request, and the results of an aborted run are discarded.
- Checks report errors with `addError` instead of returning an errors object, because TypeScript doesn't check object literals returned from a callback for unknown keys. They receive the raw form values, never the schema output.
- The builder methods are `.schema()` and `.check()`, so `validate()` only ever means "run validation now".

### Plugins and per-component forms

```ts
const persist = (form: FormInstance<OrderValues>) =>
  form.on('change', () => localStorage.setItem('order', JSON.stringify(form.getValues())));

fieldwise(initial).schema(orderSchema).use(persist);

// A form owned by a component, re-created when `deps` change:
const form = useFieldwise(() => fieldwise(toValues(item)).schema(schema), [item.id]);

// Plugins for every form created afterwards, e.g. debug logging:
fieldwise.defaults({ plugins: [logEvents({ only: ['reset', 'validate', 'validated'] })] });

// Validating while editing is a plugin too:
fieldwise(initial).schema(orderSchema).use(validateOn('change', { afterSubmit: true }));
```

A plugin can return a cleanup function.

## TypeScript

- **TypeScript 5.0 or later, React 18 or later.**
- **Paths stop at 8 segments.** Without a limit, a self-referencing type such as a tree would produce paths forever. `items.0.name` is 3 segments.
- **Compile time** with the prototype on synthetic forms:

  | Form size | Hook calls | Type-check time |
  |---|---|---|
  | ~540 paths | 200 | 0.3s |
  | ~3,200 paths | 400 | 1.6s |

- **`Date`, `Blob`, `Map`, `Set` and functions are single values,** with no sub-paths. `unknown` and `any` fields accept any sub-path.
- **Keys containing a dot can't be addressed** (e.g. a record key `'a.b'`).
- **Interfaces work as the values type.** Values are constrained with `object`, not an index signature.
- **Paths come from the form values type.** If you validate with a schema, type the values as the schema input (`fieldwise<z.input<typeof schema>>(...)`) so that optional fields missing from the initial values still have paths.

## Migrating from 1.x

| 1.x | 2.0 |
|---|---|
| `fieldwise(values).use(zod(schema))` | `fieldwise(values).schema(schema)` |
| `form.registerValidator((values) => errors)` in a plugin | `.check((values, { addError }) => ...)` |
| Error-dependent validators (`(values, syncErrors) => ...`) | Checks added after the schema: `.check('name', fn)` (skipped if `name` already has an error), or `.check((values, { errors }) => ...)` |
| `useSlice(['name', 'email'])` | `useSlice(['name', 'email'])` (paths) or `useField('name')` |
| `fields.name.value / error / isTouched / isDirty` | Same, from `useField`, `useSlice` or `useForm().values` |
| `fields.tags.issues`, `withIssues` | `useField('tags').errorsBelow`, or errors at the nested paths (`errors['tags.2']`), settable from anywhere with `setErrors` |
| `i('email')` | `i('email')` from `useForm()` / `useSlice()`, or `useField('email').input()` |
| `emit('change', 'name', value)` | `setValue('name', value)` |
| `emit('changeMany', values)` | `setValue` per path, or `reset(values)` |
| `emit('touch', 'name')` | `touch('name')` |
| `emit('reset', values?)` | `reset(values?)` |
| `emit('validate')` + `once('validated', ...)` | `await validate()` |
| `emit('errors', errors)` | `setErrors(errors)` |
| `FORM_ERROR` key, `setFormError` | `''` path (`ROOT`): `setError('', message)`, `formError` |
| `withOutput` | Removed: output comes from the schema |
| `submit(onValid, onInvalid)` | Unchanged |
| `useFieldwise(factory, deps)` | Unchanged |
| `Form.debugMode = { only: [...] }` | `fieldwise.defaults({ plugins: [logEvents({ only: [...] })] })` |
| Editing a field clears its error | Unchanged, extended to nested paths (see Fields) |

1.x stays on a `1.x` branch and gets bug fixes. 2.0 will ship first as `2.0.0-alpha.*` releases under the `next` npm tag.

## Decisions

The open questions from the first version of this post, as resolved with the feedback below:

1. **Root error key:** `''`, also exported as `ROOT`. It is what an issue's `path: []` maps to, so issue lists need no translation.
2. **Error-dependent validators:** replaced by the ordered pipeline. Each check sees the errors reported before it, and field checks are skipped for paths that already have errors. (An earlier revision of this post removed them. That was a mistake, since it dropped the 1.x pattern of running an async uniqueness check only after the schema passed.)
3. **Validation while editing:** a plugin, `validateOn('change' | 'blur', { afterSubmit })`.
4. **Input helper:** `i(path)` stays on `useForm()` and `useSlice()`.
5. **`useSlice`:** kept.
6. **Naming:** the builder methods are `.schema()` and `.check()`; the hooks' `validate()` runs validation.
7. **Depth limit:** 8 path segments, not configurable for now.
8. **React:** 18 or later.

Still open: **anything missing** that would stop you from moving a real form to v2?
