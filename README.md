# Fieldwise

[![npm version](https://img.shields.io/npm/v/fieldwise.svg)](https://www.npmjs.com/package/fieldwise)
[![npm bundle size](https://img.shields.io/bundlephobia/minzip/fieldwise)](https://bundlephobia.com/package/fieldwise)
[![codecov](https://codecov.io/gh/akuzko/fieldwise/branch/main/graph/badge.svg)](https://codecov.io/gh/akuzko/fieldwise)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Documentation](https://img.shields.io/badge/docs-fieldwise.dev-blue)](https://fieldwise.dev)

**Type-safe, reactive form management for React with fine-grained field subscriptions.**

Fieldwise is a lightweight, event-driven form library that provides precise control over component re-renders through field-level subscriptions. No more unnecessary re-renders from unrelated field changes.

## Features

- **Fine-grained reactivity** - Subscribe to specific fields, not entire form state
- **Type-safe** - Full TypeScript support with type inference
- **Lightweight** - Event-driven architecture with no state in React components
- **Plugin system** - Extensible with custom validation and behavior
- **Performance** - Fine-grained subscriptions prevent unnecessary re-renders
- **Zod validation** - Built-in Zod schema validation
- **Per-component instances** - One form definition for many records with `useFieldwise`

## Installation

```bash
npm install fieldwise zod
# or
yarn add fieldwise zod
# or
pnpm add fieldwise zod
```

**Peer dependencies:**

- React 18+ or React 19+
- Zod 3.x, 4.x (optional, only if using validation)

## Quick Start

```typescript
import { fieldwise, zod } from 'fieldwise';
import { z } from 'zod';

// Define your schema
const userSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  email: z.string().email('Invalid email address')
});

// Create form hooks
const { useForm, useSlice } = fieldwise({
  name: '',
  email: ''
})
  .use(zod(userSchema))
  .hooks();

// Export for use in components
export { useForm as useUserForm, useSlice as useUserSlice };
```

```typescript
// In your component
import { useUserForm } from './userForm';
import Input from 'components/Input';
// ^- Input is a simple custom wrapper that consumes 4 properties generated
// by `i` function call: `name`, `value`, `onChange(value: <InferredType>) => void`
// and `error`.

function UserForm() {
  const { i, submit, isValidating } = useUserForm();

  // Validates the form, then calls back with the schema output on success.
  // On failure, errors are assigned to the inputs instead.
  const handleSubmit = submit((user) => {
    console.log('Submitting:', user);
  });

  return (
    <form onSubmit={handleSubmit}>
      <Input {...i('name')} placeholder="Name" />
      <Input {...i('email')} type="email" placeholder="Email" />

      <button type="submit" disabled={isValidating}>
        {isValidating ? 'Validating...' : 'Submit'}
      </button>
    </form>
  );
}
```

## Core Concepts

### Fine-Grained Subscriptions

Unlike traditional form libraries, Fieldwise allows you to subscribe to specific fields:

```typescript
// Subscribe to ALL fields (re-renders on any change)
const { fields } = useUserForm();

// Subscribe to SPECIFIC fields only (re-renders only when email changes)
const { fields } = useUserSlice(['email']);
```

### Event-Driven Architecture

Fieldwise uses an event system for all state changes:

```typescript
const { emit, once, fields } = useUserForm();

// Update a field
emit('change', 'name', 'John Doe');

// Trigger validation
emit.later('validate');

// Listen for validation results (one-time)
once('validated', (values, errors) => {
  // Handle result
});

// Reset form
emit('reset'); // to initial values
emit('reset', newValues); // to specific values
```

### Input Helper

The `i()` function generates all necessary props for controlled inputs:

```typescript
<input {...i('email')} />

// Expands to:
{
  name: 'email',
  value: fields.email.value,
  onChange: (value) => emit('change', 'email', value),
  error: fields.email.error
}
```

## API Reference

### `fieldwise(initialValues, options?)`

Creates a form builder with the specified initial values.

```typescript
const builder = fieldwise({ name: '', email: '' });
```

**Options:**

- `isEqual?: (a: unknown, b: unknown) => boolean` - How a field's value is compared with its snapshot value to compute `isDirty`. Defaults to a structural comparison: primitives compare with `Object.is`, arrays and plain objects compare recursively, and `Date`s compare by time. Other objects (class instances, `Map`, `Set`) are equal only to themselves.

```typescript
const builder = fieldwise(
  { name: '' },
  { isEqual: (a, b) => String(a).trim() === String(b).trim() }
);
```

### `.use(plugin)`

Applies a plugin to the form. Plugins can add validation, logging, or custom behavior.

```typescript
builder.use(zod(schema)).use(myEventHandler); // Chain multiple plugins
```

### `.hooks()`

Generates React hooks for the form.

```typescript
const { useForm, useSlice } = builder.hooks();
```

### `useForm()`

Hook that subscribes to all form fields.

**Returns:**

- `fields: FieldSet<T>` - Object containing all fields with `{ value, error, isTouched, isDirty, issues }` (see [Errors Inside Structured Values](#errors-inside-structured-values) for `issues`)
- `emit: EmitFn` - Function to trigger events
- `once: OneTimeFn` - Function to listen to events once
- `submit: SubmitFn` - Wraps a submit handler with validation (see [`submit`](#submitonvalid-oninvalid))
- `isTouched: boolean` - Whether any field has been modified. Stays `true` once set, until `reset`.
- `isDirty: boolean` - Whether any field's value differs from the snapshot taken at creation or at the last `reset`. Changing a field and changing it back makes it clean again.
- `isValidating: boolean` - Whether async validation is currently running
- `formError: string | null` - The form-level error: a message about the form as a whole rather than one field (see [Form-Level Errors](#form-level-errors))
- `i: InputHelper` - Function to generate input props

### `useSlice(keys)`

Hook that subscribes to specific form fields.

```typescript
const { fields, emit, i } = useUserSlice(['email', 'name']);
// Only re-renders when email or name changes
```

Returns the same shape as `useForm()`, with `isTouched` and `isDirty` computed from the subscribed fields only.

### `useFieldwise(factory, deps?)`

Hook that creates and owns a form instance for the calling component. Use it when one form definition is used for many records, such as an "edit item" form whose initial values come from the item being edited.

```tsx
function EditItem({ item }: { item: Item }) {
  const { fields, i, emit, once, isValidating, useSlice } = useFieldwise(
    () => fieldwise(toFormValues(item)).use(zod(itemSchema)),
    [item.id] // re-create the instance when these change
  );
  // ...
}
```

- `factory` builds the form with `fieldwise(...)` and any plugins. It runs on mount and again when `deps` change (compared with `Object.is`, like `useMemo`). Without `deps`, the instance lives as long as the component.
- Unchanged `deps` keep the current values, errors and touched state across re-renders, even if `factory` would now produce different initial values.
- Subscriptions are released on unmount and when the instance is re-created.

**Returns:** everything `useForm()` returns, plus:

- `useSlice: (keys) => ...` - A `useSlice` hook bound to this instance. Pass it to child components (via props or context) so they subscribe to a subset of fields. Its identity only changes when the instance is re-created.

```tsx
function EditItem({ item }: { item: Item }) {
  const { emit, once, useSlice } = useFieldwise(
    () => fieldwise(toFormValues(item)).use(zod(itemSchema)),
    [item.id]
  );

  return (
    <>
      <ContactFields useSlice={useSlice} />
      {/* ... */}
    </>
  );
}

function ContactFields({ useSlice }: { useSlice: UseFieldwiseResult<ItemValues>['useSlice'] }) {
  const { i } = useSlice(['email', 'phone']);
  return (
    <>
      <Input {...i('email')} />
      <Input {...i('phone')} />
    </>
  );
}
```

### `submit(onValid, onInvalid?)`

Returned by `useForm()`, `useSlice()` and `useFieldwise()`. Builds a submit handler that:

1. calls `event.preventDefault()` when given an event,
2. validates the form,
3. on success, calls `onValid(parsed, values)`,
4. on failure, emits `errors` (so inputs show them) and calls `onInvalid(errors, values)` if given.

`parsed` is the validators' output: with `zod(schema)`, the schema **output** (coercions, defaults and transforms applied), typed as `z.output<typeof schema>`. Without an output-producing validator, `parsed` is the raw form values.

```tsx
const { submit } = useForm();

<form onSubmit={submit((parsed, values) => save(parsed))}>…</form>;

// With a failure callback:
const handleSubmit = submit(
  async (item) => {
    await api.saveItem(item);
  },
  (errors) => toast.error(`${Object.keys(errors).length} fields need attention`)
);
```

The handler returns a promise that resolves after the callback finishes (and rejects if the callback throws), which is handy in tests: `await handleSubmit()`.

### Events

Available events:

- `change` - Field value changed: `emit('change', key, value)`
- `changeMany` - Multiple fields changed: `emit('changeMany', { field1: value1, field2: value2 })`
- `touch` - Mark field as touched: `emit('touch', key)`
- `touchMany` - Mark multiple fields as touched: `emit('touchMany', [key1, key2])`
- `validate` - Validation requested: `emit('validate')`
- `validated` - Validation completed: `once('validated', (values, errors, parsed) => {})`. `parsed` is the validators' output when `errors` is `null` (see [Validation Output](#validation-output)), and `undefined` otherwise.
- `reset` - Form reset: `emit('reset', snapshot?)`. Replaces all values, clears errors and touched state, and makes `snapshot` (or the initial values, when omitted) the new baseline for `isDirty`.

## Validation

### Zod Schema Validation

```typescript
import { zod } from 'fieldwise';
import { z } from 'zod';

const schema = z
  .object({
    email: z.email(),
    password: z.string().min(8, 'Must be at least 8 characters'),
    confirmPassword: z.string()
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords must match',
    path: ['confirmPassword']
  });
type UserValues = z.infer<typeof schema>;

const emptyUser: UserValues = { email: '', password: '', confirmPassword: '' };
const { useForm } = fieldwise(emptyUser).use(zod(schema)).hooks();
```

The validation plugin:

- Handles schema refinements with custom paths
- Reports refinements without a `path` (and other issues not about a single field) as the form-level error, `formError`
- Returns errors as strings (can be integrated with i18n libraries if needed)
- Supports `z.coerce` for HTML input type coercion
- Error format: `{ field: 'error message' }` as `Record<keyof T, string | null>`
- Produces the schema **output** as `parsed` on success (see below)
- Reports issues inside array and object field values as `fields.name.issues` (see [Errors Inside Structured Values](#errors-inside-structured-values))

### Validation Output

Form values are what inputs hold (often strings); a schema can turn them into something else with `z.coerce`, `.default()`, `.trim()`, `.transform()` or `.pipe()`. The `zod` plugin checks form values against the schema's **input** type and hands the schema's **output** to `submit` callbacks and `validated` handlers:

```typescript
const itemSchema = z.object({
  name: z.string().trim().min(1),
  price: z.coerce.number().positive(), // <input type="number"> holds a string
  tags: z.string().transform((value) => value.split(',')),
  notes: z.string().optional().default('')
});

const { useForm } = fieldwise({ name: '', price: '', tags: '' })
  .use(zod(itemSchema))
  .hooks();

function ItemForm() {
  const { submit } = useForm();

  const handleSubmit = submit((item) => {
    // item: z.output<typeof itemSchema>
    // { name: 'Lamp', price: 19.5, tags: ['home', 'light'], notes: '' }
    api.createItem(item);
  });
  // ...
}
```

The same value is the third argument of `validated`:

```typescript
once('validated', (values, errors, parsed) => {
  if (!errors) save(parsed!); // parsed is typed `Output | undefined`
});
```

> With Zod 3, `z.coerce.number()` declares its input as `number`, so a form value typed `string` doesn't match it. Zod 4 declares coerced input as `unknown`, which accepts any form value.

Custom validators contribute output by wrapping their result with `withOutput(errors, output)`:

```typescript
import { withOutput } from 'fieldwise';

const normalize = (form) => {
  form.registerValidator((values) =>
    withOutput(null, { ...values, email: values.email.toLowerCase() })
  );
};
```

With several validators:

- `parsed` comes from the **last registered** validator that provides output, regardless of whether validators are sync or async or the order they finish in.
- Validators that return plain errors (or `null`) don't affect `parsed`.
- Output is ignored when any validator reports errors: `parsed` is then `undefined`.
- Without any output-producing validator, `parsed` is the raw form values.

### Form-Level Errors

Some errors are about the form as a whole rather than one field: a schema-level `.refine()` without a `path`, or a failed save. They are stored under the `FORM_ERROR` key of an errors object and exposed as `formError` on the hook result:

```tsx
import { FORM_ERROR } from 'fieldwise';

const schema = z
  .object({ password: z.string(), confirmPassword: z.string() })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords must match' // no `path`: a form-level error
  });

function SignUp() {
  const { i, submit, emit, formError } = useForm();

  const handleSubmit = submit(async (user) => {
    try {
      await api.signUp(user);
    } catch {
      emit('errors', { [FORM_ERROR]: 'Could not sign up, please try again' });
    }
  });

  return (
    <form onSubmit={handleSubmit}>
      {formError && <p role="alert">{formError}</p>}
      <Input {...i('password')} type="password" />
      <Input {...i('confirmPassword')} type="password" />
    </form>
  );
}
```

- A form-level error makes validation fail, like a field error. `validated` receives a non-null errors object even if no field has an error, so check `if (errors)` rather than `Object.keys(errors).length`.
- `formError` clears when any field changes and on `reset`. Applying errors without `FORM_ERROR` clears it too.
- To show a refinement's message on a field instead, give it a `path` (e.g. `path: ['confirmPassword']`).

### Errors Inside Structured Values

A field can hold a structured value, such as a `string[]` edited by a list input or a `Record<string, string>` edited by a key/value input. A field gets one `error` string, so it can't say *which* entry is invalid. That detail is available in `fields.name.issues`: the validation issues inside the value, with paths relative to the field.

```typescript
const schema = z.object({
  tags: z.array(z.string().min(1, 'Tag must not be empty')),
  headers: z.record(z.string(), z.string().min(1, 'Value is required'))
});

// After validating { tags: ['a', 'b', ''], headers: { 'X-Token': '' } }:
fields.tags.error;    // 'Tag must not be empty' (as before)
fields.tags.issues;   // [{ path: [2], message: 'Tag must not be empty' }]
fields.headers.issues; // [{ path: ['X-Token'], message: 'Value is required' }]
```

A list input can then highlight the offending entries:

```tsx
function TagsInput({ value, onChange, error, issues }: TagsInputProps) {
  const errorAt = (index: number) =>
    issues.find((issue) => issue.path[0] === index)?.message;

  return (
    <div>
      {value.map((tag, index) => (
        <input
          key={index}
          value={tag}
          aria-invalid={!!errorAt(index)}
          title={errorAt(index)}
          onChange={(e) =>
            onChange(value.map((t, i) => (i === index ? e.target.value : t)))
          }
        />
      ))}
      {error && <span className="error">{error}</span>}
    </div>
  );
}

<TagsInput {...i('tags')} issues={fields.tags.issues} />;
```

- `issues` only lists issues *inside* the value (non-empty paths). Errors on the field as a whole are in `error`, unchanged, and fields with flat values always have `issues: []`.
- Issues are applied together with the errors, either by `submit` or by `emit('errors', errors)` with the object your `validated` handler received. If you emit a copy or your own errors object, fields get no issues.
- Changing a field clears its `issues`, as it does its `error`. `reset` clears them too.

Custom validators report nested issues with `withIssues(errors, issues)`. A field's issues apply only if that field also has an error:

```typescript
import { withIssues } from 'fieldwise';

form.registerValidator((values) => {
  const index = values.tags.findIndex((tag) => tag.length > 20);
  if (index < 0) return null;
  return withIssues(
    { tags: 'Tags are limited to 20 characters' },
    { tags: [{ path: [index], message: 'Too long' }] }
  );
});
```

Issues from several validators are concatenated in registration order.

### Custom Validation Plugin

Create custom validators using `registerValidator`:

```typescript
const customValidation = (form) => {
  form.registerValidator(async (values, syncErrors) => {
    // syncErrors contains results from sync validators that ran before this
    // Use it to skip expensive async operations
    if (syncErrors && Object.keys(syncErrors).length > 0) {
      return null; // Skip if there are already errors
    }

    // Your async validation logic
    const errors = await validateAsync(values);
    return errors;
  });
};

fieldwise(initialValues).use(customValidation).hooks();
```

### Multiple Validators

Fieldwise supports multiple validators that run in sequence:

```typescript
const syncValidator = (form) => {
  form.registerValidator((values) => {
    // Sync validation (runs first)
    if (!values.email) return { email: 'Required' };
    return null;
  });
};

const asyncValidator = (form) => {
  form.registerValidator(async (values) => {
    // Async validation (only runs if sync validation passes)
    const available = await checkEmailAvailability(values.email);
    return available ? null : { email: 'Email already taken' };
  });
};

fieldwise(initialValues)
  .use(zod(schema)) // Validator 1: Zod schema (sync)
  .use(syncValidator) // Validator 2: Custom sync
  .use(asyncValidator) // Validator 3: Async (skipped if errors exist)
  .hooks();
```

**Validation flow:**

1. Validators are partitioned by arity (`validator.length < 2` = pure, `>= 2` = error-dependent)
2. All pure validators are called and results collected (mix of sync/async)
3. Sync errors from pure validators are merged
4. All error-dependent validators are called with merged errors
5. All async results (from both groups) are awaited in parallel
6. All results are merged and emitted via `validated` event

## Advanced Usage

### Conditional Fields

```typescript
function RegistrationForm() {
  const { fields, emit, i } = useForm();

  // Show/hide based on field value
  return (
    <form>
      <Select {...i('accountType')}>
        <option value="personal">Personal</option>
        <option value="business">Business</option>
      </select>

      {fields.accountType.value === 'business' && (
        <Input {...i('companyName')} placeholder="Company Name" />
      )}
    </form>
  );
}
```

### Save Only When Changed

`isDirty` compares current values with the snapshot taken at creation or at the last `reset`. Unlike `isTouched`, it becomes `false` again when the user changes a field back. Use it to enable "Save" only when there is something to save, to warn about unsaved changes, or to mark modified fields:

```tsx
function EditItem({ item }: { item: Item }) {
  const { fields, i, emit, submit, isDirty } = useFieldwise(
    () => fieldwise(toFormValues(item)).use(zod(itemSchema)),
    [item.id]
  );

  const handleSubmit = submit(async (parsed) => {
    const saved = await api.updateItem(item.id, parsed);
    // Make the saved values the new baseline, so isDirty is false again.
    emit('reset', toFormValues(saved));
  });

  return (
    <form onSubmit={handleSubmit}>
      <Input {...i('name')} placeholder="Name" />
      {fields.name.isDirty && <small>Modified</small>}
      <button type="submit" disabled={!isDirty}>Save</button>
    </form>
  );
}
```

Fields compare structurally by default, so a field holding `string[]` or a plain object is clean whenever its contents match the snapshot, even if it is a new array or object. Pass `isEqual` to `fieldwise()` to compare differently.

Values are compared, not mutated: update array and object fields immutably (`emit('change', 'tags', [...tags, tag])`), as with any change.

### Debug Mode

Enable debug logging by setting `Form.debugMode`:

```typescript
import { Form } from 'fieldwise';

// Log all events
Form.debugMode = true;

// Log only specific events
Form.debugMode = { only: ['reset', 'validate', 'validated'] };
```

Debug plugin is attached automatically when debug mode is enabled.

### Material-UI Integration

**Note**: Material-UI inputs require custom wrappers since their API slightly
differs from fieldwise input interface. You'll need to create wrapper components
that adapt the `i()` helper props to Material-UI's expected props.

```typescript
import TextField from '@mui/material/TextField';

const TextFieldWrapper = ({ name, value, onChange, error }) => (
  <TextField
    name={name}
    value={value}
    onChange={(e) => onChange(e.target.value)}
    label={name}
    helperText={error}
    error={!!error}
  />
);

function MyForm() {
  const { i } = useMyForm();

  return <TextFieldWrapper {...i('email')} />;
}
```

## Performance Optimization

### Prevent Unnecessary Re-renders

```typescript
// ❌ Bad: Re-renders on ANY field change
const { fields } = useUserForm();

// ✅ Good: Only re-renders when email or password changes
const { fields } = useUserSlice(['email', 'password']);
```

### Synchronous Updates

Fieldwise updates React state synchronously when field values change. This ensures controlled inputs maintain cursor position during editing:

```typescript
emit('change', 'name', 'John');
emit('change', 'email', 'john@example.com');
// Each update triggers its own re-render for proper input control
```

### Validation Deferral

Use `emit.later()` to defer validation to the next event loop:

```typescript
const handleSubmit = () => {
  emit.later('validate'); // Defers to next event loop

  once('validated', (values, errors) => {
    // Validation completes after current execution context
  });
};
```

### isValidating State

The `isValidating` flag helps provide feedback during async validation:

```typescript
const { isValidating, emit, once, i } = useForm();

const handleSubmit = () => {
  emit.later('validate');
  once('validated', (values, errors) => {
    if (!errors) submitForm(values);
  });
};

return (
  <form>
    <Input {...i('email')} />
    <button disabled={isValidating}>
      {isValidating ? 'Validating...' : 'Submit'}
    </button>
  </form>
);
```

## TypeScript Support

Fieldwise is written in TypeScript and provides full type inference:

```typescript
type User = {
  name: string;
  email: string;
  age: number;
};

const { useForm } = fieldwise<User>({
  name: '',
  email: '',
  age: 0
}).hooks();

const { fields, emit, i } = useForm();

// ✅ Type-safe
emit('change', 'name', 'John');
fields.name.value; // string

// ❌ Type errors
emit('change', 'invalid', 'value'); // Error: 'invalid' is not a valid key
emit('change', 'age', 'not a number'); // Error: expected number
```

## Migration Guide

### From Formik

```typescript
// Formik
const formik = useFormik({
  initialValues: { email: '' },
  validationSchema: schema,
  onSubmit: (values) => { ... }
});

// Fieldwise
const { fields, emit, once, i } = useForm();
const handleSubmit = () => {
  emit.later('validate');
  once('validated', (values, errors) => {
    if (!errors) onSubmit(values);
  });
};
```

### From React Hook Form

```typescript
// React Hook Form
const {
  register,
  handleSubmit,
  formState: { errors }
} = useForm();

// Fieldwise
const { i, emit, once, fields } = useForm();
// Errors available at fields.fieldName.error
```

## Limitations & Design Decisions

### Multiple Forms

Each `fieldwise()` call creates hooks for a single form instance. To use multiple forms on the same page, create separate hook sets:

```typescript
// Separate forms with different hook names
const { useForm: useUserForm } = fieldwise(userDefaults).hooks();
const { useForm: useCheckoutForm } = fieldwise(checkoutDefaults).hooks();

function MyComponent() {
  const userForm = useUserForm();
  const checkoutForm = useCheckoutForm();
  // Each form operates independently
}
```

This is intentional - it provides clear separation and follows patterns from other form libraries (React Hook Form, Formik).

### Module-Level Hooks vs Per-Component Instances

`fieldwise(...).hooks()` creates **one** form instance at module scope, shared by every component that calls its `useForm` / `useSlice`. [`useFieldwise`](#usefieldwisefactory-deps) creates one instance **per component**.

| Use module-level `.hooks()` when... | Use `useFieldwise` when... |
| --- | --- |
| The app shows one instance of the form at a time (sign-up, checkout, settings) | One form definition is used for many records (edit item A, then item B) |
| Initial values are known at import time | Initial values are only known on mount, e.g. from an API response |
| Distant components should share the form without passing anything down | Several instances can be mounted at once (side-by-side editors, list rows) |
| Form state should survive the component unmounting | Each mount should start fresh, with no leftover values or errors |

With `.hooks()`, editing different records requires `emit('reset', values)` whenever the record changes, and two editors mounted at once would edit the same values. `useFieldwise` avoids both: key the instance on the record (`[item.id]`) and each mount gets its own values, errors and validation.

### Nested Data Structures

**Current Limitation:** Fieldwise currently supports flat form structures only. Nested objects are not supported:

```typescript
// ❌ Not currently supported
const form = fieldwise({
  user: {
    name: '',
    address: {
      street: '',
      city: ''
    }
  }
});

// ✅ Current workaround - flatten the structure
const form = fieldwise({
  userName: '',
  userAddressStreet: '',
  userAddressCity: ''
});
```

Fields can still *hold* structured values (arrays, records), and validation issues inside them are reported per entry. See [Errors Inside Structured Values](#errors-inside-structured-values).

**Roadmap:** Support for nested data structures is planned for a future release. This will include:

- Dot notation for nested field paths (`user.address.street`)
- Type-safe nested field subscriptions
- Validation path mapping for nested schemas
- Nested field grouping in `useSlice()`

For now, if you need complex nested structures, consider:

1. Flattening your form data
2. Using separate forms for nested sections
3. Transforming data shape on submit

## Plugin Development

Create custom plugins to extend Fieldwise:

```typescript
const myPlugin = (form) => {
  // Listen to events
  form.on('change', (key, value) => {
    console.log(`${key} changed to ${value}`);
  });

  // Add custom validation
  form.registerValidator((values) => {
    // Custom validation logic
    return null; // or errors object
  });
};

fieldwise(initialValues).use(myPlugin).hooks();
```

## Contributing

Contributions are welcome! Please follow these guidelines:

- Maintain zero React state in Form class
- Keep plugins composable and single-responsibility
- Add tests for new features
- Document all public API changes

## License

MIT

## Credits

Extracted from a production application managing 15+ complex forms with dynamic validation, conditional fields, and multi-step flows.
