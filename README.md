# Fieldwise

[![npm version](https://img.shields.io/npm/v/fieldwise.svg)](https://www.npmjs.com/package/fieldwise)
[![npm bundle size](https://img.shields.io/bundlephobia/minzip/fieldwise)](https://bundlephobia.com/package/fieldwise)
[![codecov](https://codecov.io/gh/akuzko/fieldwise/branch/main/graph/badge.svg)](https://codecov.io/gh/akuzko/fieldwise)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Documentation](https://img.shields.io/badge/docs-fieldwise.dev-blue)](https://fieldwise.dev)

**Type-safe, reactive form management for React, with nested paths and fine-grained field subscriptions.**

Components subscribe to the paths they read, such as `'customer.name'` or `'items.2.qty'`, and re-render only when those change. Paths are fully typed: a typo or a wrong value type is a compile error.

> This is the README for **fieldwise 2**. For 1.x, see the [`1.x` branch](https://github.com/akuzko/fieldwise/tree/1.x). Coming from 1.x? See [Migrating from 1.x](#migrating-from-1x).

## Features

- **Nested forms:** objects and arrays at any depth, addressed by typed dotted paths.
- **Fine-grained subscriptions:** a field re-renders only when its value, its errors or its state change.
- **Any schema library:** validation through [Standard Schema](https://standardschema.dev): zod (3.24+ and 4), Valibot, ArkType and others. The schema's output type flows into `submit`.
- **Ordered validation pipeline:** async checks that run only when earlier validation passed, such as a uniqueness check after the schema accepts the value.
- **Errors as plain JSON**, keyed by path. Server responses can be applied as they arrive.
- **Arrays with stable keys**: rows keep their identity (and their errors) when items are added, removed or moved.
- **`isDirty`** against the initial or last saved values, compared structurally.
- **Native ES module**, no dependencies besides React.

## Installation

```bash
npm install fieldwise
```

**Peer dependency:** React 18 or 19. **TypeScript:** 5.0 or later. Install a schema library if you want one, e.g. `npm install zod`.

## Quick Start

```tsx
import { fieldwise } from 'fieldwise';
import { z } from 'zod';

const userSchema = z.object({
  name: z.string().trim().min(1, 'Name is required'),
  email: z.email('Invalid email'),
  address: z.object({ city: z.string().min(1, 'City is required') })
});

type UserValues = z.input<typeof userSchema>;

const user = fieldwise<UserValues>({
  name: '',
  email: '',
  address: { city: '' }
}).schema(userSchema);

function TextInput({ label, value, onChange, onBlur, error }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onBlur: () => void;
  error: string | null;
}) {
  return (
    <label>
      {label}
      <input value={value} onChange={(e) => onChange(e.target.value)} onBlur={onBlur} />
      {error && <span className="error">{error}</span>}
    </label>
  );
}

function NameField() {
  const name = user.useField('name'); // re-renders only for 'name'
  return <TextInput label="Name" {...name.input()} />;
}

function CityField() {
  const city = user.useField('address.city');
  return <TextInput label="City" {...city.input()} />;
}

function UserForm() {
  const { submit, isSubmitting, formError } = user.useForm();

  return (
    <form
      onSubmit={submit(async (output) => {
        await api.saveUser(output); // output: z.output<typeof userSchema>
      })}
    >
      <NameField />
      <CityField />
      {formError && <p className="error">{formError}</p>}
      <button disabled={isSubmitting}>Save</button>
    </form>
  );
}
```

## Core concepts

### Paths

Every value in the form has a path: `'name'`, `'address.city'`, `'items.0.sku'`, `'headers.X-Token'`. Paths are checked against the values type, and so are values written to them:

```ts
user.useField('address.city'); // FieldApi<string>
user.useField('address.cty'); // compile error
const qty = order.useField(`items.${index}.qty`); // template literals are typed too
```

`''` is the root path: the whole form. Errors there are form-level errors (exported as `ROOT`).

`Date`, `Blob`, `Map`, `Set`, functions and primitives are single values with no sub-paths. Record keys that contain a dot can't be addressed.

### Fine-grained subscriptions

A hook subscribes to a path and re-renders when anything **at, above or below** that path changes, never for sibling paths. It also keeps its previous result when nothing it reads has changed. `useField('customer.name')` doesn't re-render when `items` change, and `useArray('items')` re-renders only when items are added, removed or moved.

### Module-level forms and per-component forms

`fieldwise()` creates a form you can define once and use from any component:

```ts
export const order = fieldwise(initialValues).schema(orderSchema);
// in components: order.useField(...), order.useForm(), ...
```

When each component instance needs its own form, for example an edit dialog per record, use [`useFieldwise`](#usefieldwisefactory-deps).

## API reference

### `fieldwise(initialValues, options?)`

Creates a form builder. The builder has the [hooks](#hooks) as properties, plus:

| Method | |
|---|---|
| `.schema(schema)` | Adds a [Standard Schema](https://standardschema.dev) step to the [validation pipeline](#validation). Form values must be acceptable schema input; the schema output becomes the output passed to `submit`. |
| `.check(fn)` | Adds a whole-form check: `(values, { errors, signal, addError, addIssues }) => void \| Promise<void>`. |
| `.check(path, fn)` | Adds a field check: `(value, { values, errors, signal, addError, addIssues }) => void \| Promise<void>`. |
| `.use(plugin)` | Applies a [plugin](#plugins). |
| `.hooks()` | Returns the hooks without the builder methods, for exporting from a module. |

Options:
- `isEqual(a, b)`: the comparator for `isDirty`. The default compares arrays, plain objects and `Date`s structurally.

### `fieldwise.defaults({ plugins?, isEqual? })`

Sets plugins and options for every form created afterwards, e.g. debug logging in development:

```ts
if (import.meta.env.DEV) {
  fieldwise.defaults({ plugins: [logEvents({ only: ['validate', 'validated'] })] });
}
```

### Hooks

#### `useField(path)`

```ts
const name = order.useField('customer.name');

name.value;       // the value at the path
name.error;       // string | null: the error at exactly this path
name.errorsBelow; // errors below this path, by relative path: { '2': 'already taken' }
name.invalid;     // there is an error at or below this path
name.isTouched;   // this path or anything below it was changed or touched
name.isDirty;     // differs from the initial / last reset value

name.setValue('Jane');
name.setValue((previous) => previous.trim());
name.touch();
name.input();     // { name, value, onChange, onBlur, error, errorsBelow }
```

`errorsBelow` lets a single controlled component that renders a whole list or record itself mark the entries that are wrong: `<TagsEditor {...tags.input()} />`.

#### `useArray(path)`

Only accepts paths whose value is an array.

```tsx
function Items() {
  const items = order.useArray('items');

  return (
    <>
      {items.items.map((item) => (
        <ItemRow key={item.key} index={item.index} />
      ))}
      <button onClick={() => items.append({ sku: '', qty: 1 })}>Add</button>
    </>
  );
}
```

- `items`: `{ key, index, path }` per item. `key` is stable across moves and removals.
- `append(...items)`, `prepend(...items)`, `insert(index, ...items)`, `remove(index)`, `move(from, to)`, `swap(a, b)`, `replace(items)`.
- Re-renders when items are added, removed or moved, not when an item's contents change.
- Errors and touched state move with their items. See [Arrays](#arrays) for details.

#### `useForm()`

Re-renders on any change. Returns the form state, the [commands](#commands) and `i(path)`:

```ts
const {
  values, errors, formError, isValid, isDirty, isTouched,
  isValidating, isSubmitting, submitCount,
  submit, reset, setValue, setErrors, validate, i, ...
} = order.useForm();
```

`i(path)` returns input props for any path without a hook call. Use it for a field that is only shown for some option of a select, which can't have its own conditional `useField`:

```tsx
{values.kind === 'advanced' && <TextInput {...i('advanced.endpoint')} />}
```

#### `useSlice(paths)`

Subscribes to several paths. Returns `fields` keyed by path, `i(path)` for those paths, and the [commands](#commands):

```ts
const { fields, i } = order.useSlice(['customer.name', 'items.0.sku']);
fields['customer.name'].value; // string
```

#### `scope(path)`

The same hooks for a nested value, with paths relative to it. A component for an `Address` works wherever an `Address` is nested:

```tsx
function AddressFields({ form }: { form: FormHooks<Address> }) {
  const city = form.useField('city');
  // ...
}

<AddressFields form={order.scope('shipping')} />
<AddressFields form={order.scope('billing')} />
```

`useForm()` on a scope returns the state of that part of the form: its values, its errors (relative paths), and its own `isDirty`. Its `reset()` reverts only that part.

### `useFieldwise(factory, deps?)`

Creates and owns a form per component, for one form definition used for many records. `factory` runs on mount and again when `deps` change (compared with `Object.is`). Plugin cleanups run on unmount.

```tsx
function EditItemDialog({ item }: { item: Item }) {
  const form = useFieldwise(
    () => fieldwise(toFormValues(item)).schema(itemSchema),
    [item.id]
  );
  // form: useForm() state and commands, plus useField, useArray, scope, ...
  const title = form.useField('title');
  // ...
}
```

### Commands

Available from `useForm()`, `useSlice()`, `useFieldwise()` and plugins. They are stable across renders.

| Command | |
|---|---|
| `getValues()`, `getValue(path)` | Read the current values. |
| `setValue(path, value)` | Sets a value and clears the errors it invalidates (see [Editing clears errors](#editing-clears-errors)). |
| `touch(path)` | Marks a path touched (e.g. on blur). |
| `reset(values?)` | Replaces the values and makes them the new `isDirty` baseline; defaults to the initial values. Clears errors and touched state. |
| `setError(path, message \| null)` | Sets or clears one error. `''` is the form-level error. |
| `setErrors(errors)` | Replaces all errors with an errors object or an [issue list](#server-errors). |
| `validate(path?)` | Runs the [validation pipeline](#validation); resolves to `{ valid: true, output, values }` or `{ valid: false, errors, values }`. |
| `submit(onValid, onInvalid?)` | Returns an event handler that validates, then calls `onValid(output, values)` or `onInvalid(errors, values)`. `isSubmitting` is true until the callbacks settle; rejections propagate. |

## Validation

Validation is an **ordered pipeline**. The schemas and checks run one after another, in the order they were added, and each check sees the errors reported before it.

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
```

- **Order is the rule.** Each check waits for the ones before it and receives their errors as `errors`.
- **Field checks** are skipped when their path already has an error at or below it.
- **Whole-form checks always run**, even after errors, so every problem shows at once. They can return early by looking at `errors`.
- **The first error per path wins.** A friendlier check added before the schema overrides the schema's message for that path.
- **Put slow async checks last.** Errors are applied when the pipeline finishes, so a slow check delays everything after it. Independent requests that should run in parallel can share one check with `Promise.all`.
- **A new run aborts the previous one.** `signal` lets a check cancel its request. The aborted run's results are discarded, and its promise resolves with the newer run's result.
- **A check that throws** rejects the run and leaves errors unchanged.
- Checks receive the raw form values, never the schema output. They report errors with `addError` (paths checked at compile time) rather than returning an object, because TypeScript doesn't check object literals returned from callbacks for unknown keys.
- `addIssues(issues, at?)` reports issues with runtime paths, e.g. from validating a JSON string field with its own schema: `addIssues(result.error.issues, 'config')`.

**The output** passed to `submit` is the output of the last schema, or the raw values when there is no schema.

### Validating one path

`validate(path)` runs the schemas and whole-form checks, but only the field checks related to `path`, and applies errors only at related paths (at, above and below it). Sibling fields keep their errors. Ancestors are included because editing a path clears the errors above it.

### Validating while editing

```ts
import { validateOn } from 'fieldwise';

fieldwise(initial)
  .schema(schema)
  .use(validateOn('change', { afterSubmit: true })); // or 'blur'
```

Validates the edited (or blurred) path. With `afterSubmit`, it starts only after the first submit, so errors don't appear before the first attempt.

## Errors

Errors are a plain object keyed by path. `''` is the form itself:

```ts
const { errors, formError } = order.useForm();
errors['customer.email']; // string | undefined
errors['items.2.sku'];
formError; // errors['']: e.g. a schema .refine() without a path
```

### Editing clears errors

`setValue(path)` clears:
- the error at `path`,
- every error below it (they described the old value),
- every error above it, up to and including the form-level error (`items.2`, `items`, `''`): an array-level "at least one item" error described the old value too.

Errors at sibling paths stay until the next validation. Forms validated only on submit rely on this: a server error such as "Name already taken" goes away as soon as the name is edited.

### Server errors

`setErrors` replaces all errors; paths it doesn't mention are cleared. It accepts an errors object, whose keys are checked at compile time:

```ts
setErrors({ 'customer.email': 'Already registered', '': 'Please fix the errors below' });
```

or a list of issues with array paths from the form root, the shape schema libraries and many APIs use:

```ts
setErrors([
  { path: ['tags', 2], message: 'already taken' },
  { path: ['headers', 'X-Token'], message: 'Invalid token' },
  { path: [], message: 'Could not save' } // no path, or an empty one: form-level
]);
```

An issue list is runtime data and isn't checked. For a path with several messages, the first one wins.

### Errors inside a single value

An issue list can also point inside a value that has no sub-paths of its own, such as a string field holding JSON: `{ path: ['config', 'retries'], message: 'must be a whole number' }`. The error is kept. It shows in `useField('config').errorsBelow` as `{ retries: '…' }`, in the `errors` object, and in `invalid`.

## Dirty state

`isDirty` compares values with a baseline: the initial values, or the values of the last `reset(values)`. After a successful save, `reset(saved)` makes the form clean again:

```tsx
const { submit, reset, isDirty } = item.useForm();

<form onSubmit={submit(async (output) => reset(await api.save(output)))}>
  ...
  <button disabled={!isDirty}>Save</button>
</form>
```

The comparison is structural: adding a row and removing it again leaves the form clean, and reordering rows makes it dirty.

## Arrays

- Every array operation counts as an edit of the array: it clears errors at the array path and above it, and the errors of removed items.
- Errors, touched state and keys of the remaining items move with them.
- Writing an array directly (`setValue('items', [...])`, `reset`) keeps the key at each index, so rows don't remount and inputs keep focus.

## Reusable components

There are three patterns, depending on what the component needs:

```tsx
// 1. A component for a sub-object, used wherever that object is nested:
function AddressFields({ form }: { form: FormHooks<Address> }) { /* form.useField('city') */ }
<AddressFields form={order.scope('shipping')} />

// 2. A field component that takes a form and a path to a string value:
function TextField<T>({ form, path }: { form: FormHooks<T>; path: PathOf<T, string> }) {
  return <TextInput {...form.useField(path).input()} />;
}
<TextField form={order} path="customer.name" />

// 3. A component that takes an already-subscribed field:
function TextInputField({ field }: { field: FieldApi<string, string> }) { /* ... */ }
<TextInputField field={order.useField('customer.email')} />
```

Generic helpers over several forms that share fields work too. `useField` and `scope` accept `keyof T`, and the commands that take no path (`submit`, `reset`, `setErrors(list)`, `setError('')`) type-check for a generic `T`:

```ts
function useEntityForm<T extends { common: Common }>(initial: T, schema: StandardSchemaV1<T>) {
  const form = useFieldwise(() => fieldwise(initial).schema(schema), []);
  const common = form.scope('common'); // accepted where a FormHooks<Common> is expected
  // ...
}
```

## Plugins

A plugin is a function that receives the form: the [commands](#commands), `getState()` and `on(event, handler)`. It may return a cleanup function.

```ts
const persist = (form: FormInstance<OrderValues>) =>
  form.on('change', () => localStorage.setItem('order', JSON.stringify(form.getValues())));

fieldwise(initial).use(persist);
```

Events: `change` (`{ path, value, previous }`), `touch` (`{ path }`), `reset` (`{ values }`), `validate` (`{ values }`), `validated` (the validation result), `submit` (`{ values }`).

Built-in plugins:
- `logEvents({ only? })`: logs events to the console as `[fieldwise] <event>: <payload>`.
- `validateOn(trigger, { afterSubmit? })`: see [Validating while editing](#validating-while-editing).

## TypeScript

- **TypeScript 5.0 or later.**
- **Interfaces work as the values type.**
- **Paths stop at 8 segments** (`items.0.name` is 3). This bounds self-referencing types such as trees. Prefer typing deep recursive parts as `unknown` or a single value.
- **Paths come from the form values type, not the schema.** When validating with a schema, type the values as the schema input (`fieldwise<z.input<typeof schema>>(...)`), so that optional fields missing from the initial values still have paths.
- **Compile time** stays low for realistic forms: about 0.3s for ~540 paths and 200 hook calls, 1.6s for ~3,200 paths and 400 hook calls.
- **zod's `z.coerce.number()`** has input type `unknown` in zod 4 and `number` in zod 3, which decides what values the form accepts for that field.

## Migrating from 1.x

| 1.x | 2.0 |
|---|---|
| `fieldwise(values).use(zod(schema))` | `fieldwise(values).schema(schema)` |
| `form.registerValidator((values) => errors)` in a plugin | `.check((values, { addError }) => ...)` |
| Error-dependent validators (`(values, syncErrors) => ...`) | Checks added after the schema: `.check('name', fn)` (skipped if `name` already has an error), or `.check((values, { errors }) => ...)` |
| `useSlice(['name', 'email'])` | `useSlice(['name', 'email'])` (paths) or `useField('name')` |
| `fields.name.value / error / isTouched / isDirty` | The same, from `useField`, `useSlice` or `useForm().values` |
| `fields.tags.issues`, `withIssues` | `useField('tags').errorsBelow`, or errors at nested paths (`errors['tags.2']`) |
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
| `useFieldwise(factory, deps)` | Unchanged, returns hooks for child components too |
| `Form.debugMode = { only: [...] }` | `fieldwise.defaults({ plugins: [logEvents({ only: [...] })] })` |
| Editing a field clears its error | Unchanged, extended to nested paths |
| `zod` peer dependency | Any Standard Schema library; no peer dependency besides React |

The design and its discussion are in [discussion #19](https://github.com/akuzko/fieldwise/discussions/19).

## Contributing

Contributions are welcome. Please:

- keep the core (`src/core`) free of React,
- add tests for new behaviour, and type tests (`src/test/types`) for new types,
- run `npm test` and `npm run typecheck`,
- document public API changes here and in the CHANGELOG.

## License

MIT

## Credits

Extracted from a production application managing 15+ complex forms with dynamic validation, conditional fields, and multi-step flows.
