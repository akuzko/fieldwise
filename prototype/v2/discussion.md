# fieldwise v2: nested forms, Standard Schema, and a typed API (request for feedback)

fieldwise 1.1 added `useFieldwise`, `isDirty`, `submit`, parsed validation output, nested issues and form-level errors. Each of these had to fit into the 1.x API without breaking it, and several needed workarounds. The biggest remaining limitation, flat forms only, can't be fixed that way at all.

This post proposes **v2**: a redesign with all of these features planned together from the start, and with **arbitrary nesting** as the headline feature. Nothing is implemented yet. The API below is backed by a type-only prototype (#18) that checks the types compile and stay fast.

Feedback on anything is welcome. The [open questions](#open-questions) at the end are where input would help most.

## Why a major version

These are the workarounds 1.1 needed, and what v2 would do instead:

| In 1.1 | Why | In v2 |
|---|---|---|
| Forms must be flat; nested data has to be flattened by hand | Fields are top-level keys | Fields are addressed by path: `'customer.address.city'`, `'items.0.qty'` |
| Validators mark output and nested issues with `withOutput` / `withIssues` | A validator could only return an errors object | Output comes from the schema; custom validators report errors with `addError(path, message)` |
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
}).validate(orderSchema);
```

`.validate(schema)` checks at compile time that the form values are valid schema input. The schema's output type becomes the type that `submit` receives.

### Fields

```tsx
function CustomerName() {
  const name = order.useField('customer.name'); // re-renders only for this path

  name.value;      // string
  name.error;      // string | null: the error at exactly this path
  name.invalid;    // this path or anything below it has an error
  name.isTouched;  // this path or anything below it was touched
  name.isDirty;    // differs from the initial / last reset value

  name.setValue('Jane');
  name.setValue((previous) => previous.trim());

  return <TextInput {...name.input()} />; // name, value, onChange, onBlur, error
}
```

Paths are checked as you type: `useField('customer.nmae')` is a compile error, and so is `setValue(1)` on a string field.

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

`useArray` re-renders when items are added, removed or moved, not when an item's contents change. It also provides `prepend`, `insert`, `remove`, `move`, `swap` and `replace`. Errors, touched and dirty state move with their items.

### Reusable sub-forms

```tsx
function AddressFields({ form }: { form: FormHooks<Address> }) {
  const city = form.useField('city'); // paths relative to the address
  ...
}

<AddressFields form={order.scope('shipping')} />
<AddressFields form={order.scope('billing')} />
```

### Several fields, or the whole form

```tsx
const { fields, setValue } = order.useSlice(['customer.name', 'items.0.sku']);
fields['customer.name'].value; // string

const { values, errors, formError, isValid, isDirty, isSubmitting, submit, reset } =
  order.useForm(); // re-renders on any change
```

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

`setErrors` replaces all errors, so fields that aren't mentioned are cleared. Errors inside a list or record are ordinary path errors: `useField('tags.2').error` is `'already taken'`, and `useField('tags').invalid` is true, so list and key/value inputs can highlight the entry that's wrong. A literal errors object is checked against the form's paths. An issue list is runtime data and isn't checked.

### Custom validators

```ts
order.validate(async (values, { addError }) => {
  for (const [index, item] of values.items.entries()) {
    if (!(await skuExists(item.sku))) addError(`items.${index}.sku`, 'Unknown SKU');
  }
});
```

Validators report errors with `addError(path, message)`, which checks the path, instead of returning an errors object. TypeScript doesn't check object literals returned from a callback for unknown keys, so a misspelled path in a returned object would compile. Several `.validate()` calls can be chained. All of them run, and their errors are merged.

### Plugins and per-component forms

```ts
const persist = (form: FormInstance<OrderValues>) =>
  form.on('change', () => localStorage.setItem('order', JSON.stringify(form.getValues())));

fieldwise(initial).validate(orderSchema).use(persist);

// A form owned by a component, re-created when `deps` change:
const form = useFieldwise(() => fieldwise(toValues(item)).validate(schema), [item.id]);
```

A plugin can return a cleanup function. Debug logging becomes a plugin.

## TypeScript

- **TypeScript 5.0 or later.**
- **Paths stop at 8 segments.** Without a limit, a self-referencing type such as a tree would produce paths forever. `items.0.name` is 3 segments.
- **Compile time** with the prototype on synthetic forms:

  | Form size | Hook calls | Type-check time |
  |---|---|---|
  | ~540 paths | 200 | 0.3s |
  | ~3,200 paths | 400 | 1.6s |

- **`Date`, `Blob`, `Map`, `Set` and functions are single values,** with no sub-paths. `unknown` and `any` fields accept any sub-path.
- **Keys containing a dot can't be addressed** (e.g. a record key `'a.b'`).
- **Paths come from the form values type.** If you validate with a schema, type the values as the schema input (`fieldwise<z.input<typeof schema>>(...)`) so that optional fields missing from the initial values still have paths.

## Migrating from 1.x

| 1.x | 2.0 |
|---|---|
| `fieldwise(values).use(zod(schema))` | `fieldwise(values).validate(schema)` |
| `form.registerValidator((values) => errors)` in a plugin | `.validate((values, { addError }) => ...)` |
| Error-dependent validators (`(values, syncErrors) => ...`) | See open questions |
| `useSlice(['name', 'email'])` | `useSlice(['name', 'email'])` (paths) or `useField('name')` |
| `fields.name.value / error / isTouched / isDirty` | Same, from `useField`, `useSlice` or `useForm().values` |
| `fields.tags.issues`, `withIssues` | Errors at the nested paths: `errors['tags.2']`, settable from anywhere with `setErrors` |
| `i('email')` | `useField('email').input()` |
| `emit('change', 'name', value)` | `setValue('name', value)` |
| `emit('changeMany', values)` | `setValue` per path, or `reset(values)` |
| `emit('touch', 'name')` | `touch('name')` |
| `emit('reset', values?)` | `reset(values?)` |
| `emit('validate')` + `once('validated', ...)` | `await validate()` |
| `emit('errors', errors)` | `setErrors(errors)` |
| `FORM_ERROR` key, `setFormError` | `''` path: `setError('', message)`, `formError` |
| `withOutput` | Removed: output comes from the schema |
| `submit(onValid, onInvalid)` | Unchanged |
| `useFieldwise(factory, deps)` | Unchanged |
| `Form.debugMode = true` | `.use(logEvents())` |

1.x stays on a `1.x` branch and gets bug fixes. 2.0 will ship first as `2.0.0-alpha.*` releases under the `next` npm tag.

## Open questions

1. **Root error key:** `''` (short, matches "the path of the whole value") or a named key like `'$form'` (more readable in server responses)?
2. **Error-dependent validators:** 1.x lets a validator receive the errors found so far, e.g. to skip an expensive async check. Keep it (e.g. `.validate(fn, { after: 'errors' })`), or leave ordering to a single validator function?
3. **Validation while editing:** should validating on change or blur, per field, be built-in options (`fieldwise(values, { validateOn: 'blur' })`) or a plugin?
4. **Input helper on whole-form hooks:** keep `i(path)` on `useForm()` / `useSlice()` results, or only `useField(path).input()`?
5. **`useSlice`:** still useful next to `useField` and `useForm`?
6. **Naming:** the builder's `.validate(schema)` adds a validator, while the hooks' `validate()` runs validation. Is that confusing enough to rename one of them (e.g. `.schema(schema)` / `.check(fn)`)?
7. **Depth limit:** is 8 path segments enough? Should it be configurable?
8. **Minimum React version:** keep 18, or require 19 (actions, `useOptimistic`)?
9. **Anything missing** that would stop you from moving a real form to v2?
