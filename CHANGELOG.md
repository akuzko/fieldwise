# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.0.0-alpha.0] - Unreleased

fieldwise 2 is a redesign around nested forms, designed up front with the features 1.1 had to add without breaking changes. The API was discussed in [#19](https://github.com/akuzko/fieldwise/discussions/19); see "Migrating from 1.x" in the README. 1.x continues on the `1.x` branch.

### Added

- **Nested forms** - Values at any depth are addressed by typed dotted paths (`'customer.address.city'`, `` `items.${i}.qty` ``). Paths and the values written to them are checked at compile time.
- **Hooks** - `useField(path)`, `useArray(path)`, `useSlice(paths)`, `useForm()` and `scope(path)`, each subscribing only to what it reads. `useField` returns the field state (`value`, `error`, `errorsBelow`, `invalid`, `isTouched`, `isDirty`), `setValue`, `touch` and `input()`.
- **Arrays with stable keys** - `useArray` provides item keys that survive reordering, and `append`, `prepend`, `insert`, `remove`, `move`, `swap` and `replace`. Errors and touched state move with their items.
- **Reusable sub-forms** - `scope(path)` returns the same hooks with relative paths, so a component typed for `FormHooks<Address>` works on any nested address.
- **Standard Schema validation** - `.schema(schema)` accepts any [Standard Schema](https://standardschema.dev) (zod 3.24+ and 4, Valibot, ArkType, ...). Form values are checked against the schema input; the schema output types `submit`.
- **Ordered validation pipeline** - `.check(fn)` and `.check(path, fn)` run after the steps added before them and see their errors, so an async check can run only when the schema accepted the value. The first error per path wins; a new run aborts the previous one (`signal`).
- **Path-keyed errors** - Errors are a plain object keyed by path, with `''` (`ROOT`) for form-level errors. `setErrors` accepts that object or a list of issues with array paths, e.g. from a server ([#17](https://github.com/akuzko/fieldwise/issues/17)). Issue lists can point inside single values (e.g. a JSON string), exposed through `errorsBelow`.
- **`validate(path)`** - Validates one path and its related paths, leaving sibling fields alone.
- **`submitCount`**, **`isSubmitting`** and **`isValid`** in the form state.
- **Plugins** - Receive the form commands, `getState()` and `on(event)`, and may return a cleanup. `fieldwise.defaults({ plugins })` applies plugins to every form; built in: `logEvents({ only })` and `validateOn('change' | 'blur', { afterSubmit })`.
- **Native ES module** - The package can be imported from plain Node, without a bundler.

### Changed

- **Validation is configured with `.schema()` and `.check()`** instead of plugins that register validators. `zod(schema)` is replaced by `.schema(schema)`.
- **Commands replace events** - `setValue`, `touch`, `reset`, `setError`, `setErrors`, `validate` and `submit` replace `emit('change' | 'changeMany' | 'touch' | 'reset' | 'validate' | 'errors')` and `once('validated')`.
- **Editing clears errors at, below and above the edited path**, up to the form-level error. In 1.x only the edited field's error and the form-level error were cleared.
- **`useFieldwise`** also returns the form's hooks (`useField`, `useArray`, `scope`, ...) for child components.

### Removed

- `Form` class, `FormBuilder.use(zod(...))`, the `zod` plugin and the `zod` peer dependency.
- `emit`, `once` and the event names of 1.x.
- `withOutput`, `withIssues`, `FORM_ERROR`, `Field.issues` (replaced by path errors and `errorsBelow`).
- Error-dependent validators (replaced by the ordered pipeline).
- `Form.debugMode` (replaced by `logEvents()` and `fieldwise.defaults`).
- `getValues(fields)` helper.

## [1.1.0] - 2026-11-29

This release focuses on edit forms for many records: one form definition used for many items, each loaded from an API, validated with a Zod schema that transforms values, and saved only when changed. All additions are backwards compatible at runtime; see "Changed" for stricter or adjusted types.

### Added

- **`useFieldwise(factory, deps?)` hook** - Creates and owns a form instance per component, for one form definition used for many records (e.g. an "edit item" form whose initial values come from an API). The factory reuses the existing builder and plugins (`() => fieldwise(values).use(zod(schema))`), runs on mount and again when `deps` change, and the instance's subscriptions are released on unmount. Returns the same shape as `useForm()`, plus a `useSlice` hook bound to the instance for child components. Module-level `.hooks()` is unchanged ([#3](https://github.com/akuzko/fieldwise/issues/3)).
- **`UseFieldwiseResult<T>` type** - The return type of `useFieldwise`.
- **`isDirty`** - Whether current values differ from the snapshot taken at creation or at the last `reset`. Available form-wide on the result of `useForm()`, `useSlice(keys)` (subscribed keys only) and `useFieldwise()`, and per field as `fields.name.isDirty`. Unlike `isTouched`, it returns to `false` when a field is changed back. `emit('reset', values)` makes `values` the new snapshot, so calling it with the saved values after a save makes the form clean again ([#5](https://github.com/akuzko/fieldwise/issues/5)).
- **Parsed validation output** - The `validated` event gets a third argument, `parsed`: the validators' output when validation passes. With `zod(schema)` it is the schema output (coercions, defaults and transforms applied), typed as `z.output<typeof schema>`; without an output-producing validator it is the raw values. Existing `(values, errors)` handlers are unaffected ([#4](https://github.com/akuzko/fieldwise/issues/4)).
- **`submit(onValid, onInvalid?)`** - On `useForm()`, `useSlice()` and `useFieldwise()`. Wraps a submit handler: prevents the default event action, validates, then calls `onValid(parsed, values)`, or emits `errors` and calls `onInvalid(errors, values)`. Replaces the `emit.later('validate')` + `once('validated')` boilerplate.
- **`withOutput(errors, output)`** - Lets custom validators contribute output. With several validators, the last registered one that provides output wins.
- **Nested validation issues** - `fields.name.issues` lists validation issues inside a field's structured value as `{ path, message }`, with paths relative to the field (e.g. `[{ path: [2], message: '...' }]` for an issue at `['tags', 2]`). The `zod` plugin reports them for array, record and object values; the field-level `error` is unchanged and flat fields always have `issues: []`. Issues are applied together with the errors by `submit` or `emit('errors', errors)` ([#7](https://github.com/akuzko/fieldwise/issues/7)).
- **`withIssues(errors, issues)`** - Lets custom validators report nested issues.
- **Form-level errors** - Errors objects can hold a form-level error under the exported `FORM_ERROR` symbol key, exposed as `formError` on the result of `useForm()`, `useSlice()` and `useFieldwise()`. It makes validation fail like a field error, clears on any change and on reset, and can be set directly, e.g. `emit('errors', { [FORM_ERROR]: 'Could not save' })`.
- **`fieldwise(initialValues, options?)`** - New optional `options` argument with `isEqual`, a custom comparator for `isDirty`. The default compares arrays, plain objects and `Date`s structurally.

### Changed

- **`zod(schema)` typing** - Form values are now checked against the schema's **input** type instead of its output type, so `z.coerce`, `.default()` and `.transform()` schemas work with the raw values inputs hold (e.g. a string for `z.coerce.number()` with Zod 4). `zod` is now generic over the schema (`zod<S extends z.ZodType>`) rather than the values type.
- **Typed `once` / `emit` on hook results** - `once` was typed loosely (`Form<any>['once']`); it is now typed for the form's values, so handler parameters are inferred.
- **`Field<T>` type** - Gains the required properties `isDirty: boolean` and `issues: FieldIssue[]`. Code that only reads fields is unaffected; code that builds `Field` objects by hand needs to add them.
- **`Errors<T>` type** - Gains an optional form-level entry, `[FORM_ERROR]?: string`. An errors object can therefore be non-null while `Object.keys(errors)` is empty; check `if (errors)` to detect failed validation.
- **`Form#setError(key, error, issues?)`** - Takes optional nested issues; calling it without them clears the field's issues.
- `useForm` / `useSlice` returned by `.hooks()` now have a stable identity per builder (`builder.hooks().useForm === builder.hooks().useForm`).

### Fixed

- **Zod issues without a field path were dropped** - A schema-level `.refine()` or `superRefine` issue without a `path` was ignored, so a form failing only that check counted as **valid** and was submitted. Such issues are now reported as the form-level error (`formError`), and validation fails.
- **Stable subscriptions in `useForm` / `useSlice`** - The hooks no longer unsubscribe and resubscribe every field (and the `validationStart` / `validated` listeners) on every render. Subscriptions are now keyed on the contents of the `keys` array rather than its identity, so inline literals like `useSlice(['a', 'b'])` and `useForm()` subscribe once per mount ([#6](https://github.com/akuzko/fieldwise/issues/6)).
- **`useSlice` with a changed set of keys** - When the keys passed to `useSlice` change, `fields` is refreshed immediately instead of keeping the previous slice until the next field change.

## [1.0.1] - 2026-02-19

### Fixed

- **Cursor position preservation in text inputs** - Removed microtask batching in favor of synchronous React state updates. Previously, the `useSlice` and `useForm` hooks queued state updates using `queueMicrotask`, which caused a delay between input change events and React state updates. This delay broke React's controlled component contract, causing the cursor to jump to the end of the input when editing text in the middle. Now updates are applied synchronously, maintaining proper cursor position during editing.

### Changed

- **Documentation updates** - Updated all documentation to reflect synchronous update behavior instead of microtask batching terminology.

## [1.0.0] - 2026-01-14

### Added

- **Core Form Class** with event-driven architecture
  - Fine-grained field subscriptions for optimal performance
  - Event system supporting `change`, `changeMany`, `touch`, `touchMany`, `validate`, `validated`, `reset`
  - Subscription-based reactivity - no React state in Form class
  - Automatic cleanup on component unmount

- **React Integration**
  - `fieldwise()` builder pattern for creating form hooks
  - `useForm()` hook - subscribe to all fields
  - `useSlice(keys)` hook - subscribe to specific fields only
  - Input helper `i()` for easy input binding
  - Type-safe API with full TypeScript inference

- **Validation System**
  - Plugin-based validation architecture with `registerValidator` API
  - Support for multiple validators (sync and async)
  - Parallel async validation execution
  - Error-dependent validators with access to sync validation results
  - Built-in Zod schema validation via `zod()` plugin
  - Touch state tracking per field
  - `isValidating` flag for async validation states

- **Plugin System**
  - Extensible architecture for custom behavior
  - `zod()` plugin for Zod schema validation
  - `logFormEvents()` debug plugin with formatted console output
  - Simple plugin API - receive Form instance, listen/emit events

- **Developer Experience**
  - 100% TypeScript with full type inference
  - Generic form values with mapped FieldSet type
  - Type-safe event handlers
  - Debug mode with configurable event logging
  - Comprehensive API documentation
  - Multiple usage examples and patterns

- **Performance Optimizations**
  - Synchronous state updates for proper controlled input behavior
  - No unnecessary re-renders with fine-grained subscriptions
  - Efficient subscription cleanup
  - Immutable value updates for React reconciliation

- **Testing**
  - 100% code coverage (81 passing tests)
  - Unit tests for Form class
  - Integration tests for React hooks
  - Tests for validation, plugins, and edge cases

- **Documentation**
  - Comprehensive README with examples
  - Migration guides from Formik and React Hook Form
  - Testing patterns and best practices
  - Troubleshooting section
  - Clear documentation of current limitations

### Design Decisions

- **One form per `fieldwise()` call** - Consistent with industry standards (React Hook Form, Formik)
- **Flat data structures** - Nested structures planned for future releases
- **Event-driven state** - All state lives in Form class, React only subscribes
- **Zod for validation** - Built-in support for Zod, extensible for other libraries

### Known Limitations

- Nested data structures not yet supported (planned for 1.x release)
- Field arrays not yet supported (planned for future release)
- Workarounds available and documented for common nested use cases

[1.1.0]: https://github.com/akuzko/fieldwise/releases/tag/v1.1.0
[1.0.1]: https://github.com/akuzko/fieldwise/releases/tag/v1.0.1
[1.0.0]: https://github.com/akuzko/fieldwise/releases/tag/v1.0.0
