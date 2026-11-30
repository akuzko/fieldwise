# v2 type prototype

A type-only sketch of the fieldwise v2 API proposed in
[discussion #19](https://github.com/akuzko/fieldwise/discussions/19). Nothing
here runs: the functions are `declare`d. The goal is to check that TypeScript
can express the API before it is implemented.

```sh
npm run typecheck:v2   # tsc -p prototype/v2
```

| File | Contents |
|---|---|
| `paths.ts` | `Path<T>`, `PathValue<T, P>`, `ArrayPath<T>`, `PathOf<T, V>` |
| `standardSchema.ts` | The Standard Schema v1 interface, copied per the spec |
| `api.ts` | The declared public API: builder, hooks, field/array/form APIs, errors, validators, plugins |
| `test/paths.test-d.ts` | Path type tests |
| `test/api.test-d.ts` | API tests against real zod 4 schemas |
| `test/consumers.test-d.ts` | Requirements raised by consumers in #19 |
| `perf/generate.mjs` | Generator for synthetic forms used to measure compile time |

The `.test-d.ts` files contain `expectTypeOf` assertions and `@ts-expect-error`
lines; they are type-checked only and are not picked up by `vitest run`.

## What the API looks like

```tsx
const order = fieldwise(initialValues).schema(orderSchema);   // any Standard Schema

function CustomerName() {
  const name = order.useField('customer.name');        // Field<string>
  return <TextInput {...name.input()} />;
}

function Items() {
  const items = order.useArray('items');                // only array paths
  return items.items.map((item) => <ItemRow key={item.key} index={item.index} />);
}

function ItemRow({ index }: { index: number }) {
  const qty = order.useField(`items.${index}.qty`);     // typed from a template literal
  ...
}

<AddressFields form={order.scope('shipping')} />        // reusable sub-form components

const { submit, setErrors } = order.useForm();
submit((output, values) => save(output));               // output: schema output type
setErrors({ 'items.2.sku': 'Unknown SKU', '': 'Could not save' }); // plain JSON
```

## Decisions the prototype makes

- **Dotted string paths** (`'items.0.name'`), not tuples. They read like the
  data, work as React `name` attributes and as keys of a plain errors object,
  and template literals (`` `items.${i}.name` ``) type-check. Cost: a record key
  containing a dot can't be addressed.
- **Errors are a flat object keyed by path**, with `''` for the form itself.
  This replaces the 1.x `FORM_ERROR` symbol, the `withIssues` side channel and
  the `WeakMap` that lost nested issues when errors were copied. Server errors
  can be passed in as they arrive.
- **`FieldState.error` is the error at exactly that path**; `errorsBelow` maps
  the errors below it by relative path (`{ '2': 'already taken' }`), and
  `invalid` says whether there is any error at or below it. `isTouched` and
  `isDirty` likewise cover the subtree. `errorsBelow` is also part of
  `input()`, so a single controlled list or key/value editor can mark its rows.
- **Errors can sit inside a single value**, e.g. `'config.retries'` under a
  string field holding JSON. Only runtime issue lists (`setErrors(list)`,
  `addIssues`) can put them there; typed APIs reject such paths. They are read
  through `errorsBelow` and the `errors` map, and count for `invalid`.
- **Schemas through Standard Schema** (zod 3.24+/4, Valibot, ArkType, ...) with
  `.schema(schema)`. Form values are checked against the schema *input*; the
  schema *output* becomes `submit`'s first argument. No zod peer dependency.
- **Custom validators are added with `.check(fn)` or `.check(path, fn)`** and
  report through `addError` instead of returning an errors object (see
  findings), or `addIssues` for runtime paths. They never change the output
  type. They run as an ordered pipeline (see Behaviour), so a check can depend
  on what the schema found. The builder methods are named `.schema()` / `.check()` so
  that `validate()` only ever means "run validation now".
- **`validate()` returns a discriminated `ValidationResult`** (`valid: true`
  with `output`, or `valid: false` with `errors`) instead of an event with
  positional arguments.
- **Typed methods instead of `emit('change', key, value)`**: `setValue(path,
  value)` checks the value against the path.
- **Plugins receive the form API plus `on(event)`** and may return a cleanup.
  They can't change the output type, so the `.use()` overloads and hidden type
  tags from 1.1 go away. `fieldwise.defaults({ plugins })` applies plugins to
  every form created afterwards (e.g. `logEvents()`, replacing 1.x
  `Form.debugMode`). Validating while editing is a plugin:
  `validateOn('change', { afterSubmit: true })`.
- **`i(path)` stays on `useForm()` and `useSlice()`** results, for fields that
  can't have their own hook call (e.g. shown only for one option of a select).
  On a slice it accepts the subscribed paths only.
- **`useField` and `scope` also accept `keyof T`**, which TypeScript can check
  for a generic `T`; together with whole-form operations that don't take a path
  (`submit`, `reset`, `setErrors(list)`, `setError('')`, `isDirty`), this lets a
  generic helper over `T extends { common: Common }` work without casts.
- **Minimum versions:** React 18, TypeScript 5.0.
- **`scope(path)`** returns the same hooks for a nested value, with relative
  paths, so `AddressFields` works on `shipping` and `billing` alike.

## Findings

1. **Path types work** for nested objects, optional and nullable parents, arrays,
   tuples, records, interfaces, `Date`/`Blob`/`Map`/`Set` as atomic values,
   `any`/`unknown` (any sub-path allowed), and template literal paths built from
   a `number`. Typos and wrong value types are rejected at the call site.
2. **Recursive types need a depth limit.** `Path<T>` stops at 8 segments
   (`MaxDepth`); without a bound, the paths of a self-referencing type never
   terminate. A tree
   with four recursive edges still costs ~0.9s to check because the path union
   grows exponentially with depth. The docs should recommend typing deep
   recursive parts as atomic or `unknown`; a configurable depth is an open
   question.
3. **Returned error objects aren't checked for unknown keys.** TypeScript skips
   excess-property checks on object literals returned from callbacks, so
   `check(() => ({ 'customer.phone': 'x' }))` would compile even though the path
   doesn't exist. That is why validators use `addError`, where paths are checked.
   `setErrors({...})` with a literal is checked.
4. **Generic components need care.** Inside `function TextField<T>`, `PathValue<T,
   P>` stays unresolved, so a generic component can't know its value type.
   There are three patterns that do work, all in `api.test-d.ts`: `scope()` with a
   concrete sub-type (`FormHooks<Address>`), `PathOf<T, string>` props, and
   passing an already-subscribed `FieldApi<string, string>`. `PathOf` and
   `ArrayPath` are wrapped in `Extract<..., Path<T>>` so TypeScript can see in
   generic code that they are valid paths. Generic helpers over the *whole* form
   (`T extends { common: Common }`) work through the `keyof T` overloads: in
   `consumers.test-d.ts`, `scope('common')` on a generic `T` is accepted where a
   `FormHooks<Common>` is expected, and `scope('other')` with a different type
   is rejected.
5. **Compile time is acceptable for realistic forms.** Measured with TypeScript
   5.9 on synthetic forms mixing `useField`, template-literal paths, `useArray`,
   `useSlice` and `setErrors`:

   | Form | Paths | Hook calls | Check time |
   |---|---|---|---|
   | small | ~135 | 50 | 0.18s |
   | medium | ~540 | 200 | 0.33s |
   | large | ~1,280 | 400 | 0.71s |
   | very large | ~3,200 | 400 | 1.63s |

   A naive `ArrayPath`/`PathOf` (computing `PathValue` for every path) cost 1.5s
   on the very large form for the first `useArray` call alone; collecting
   matching paths in the same traversal as `Path` brought it to ~0.4s.
6. **zod 4 types `z.coerce.number()` input as `unknown`**, zod 3 as `number`.
   With zod 4 a coerced field's value type is `unknown`; with zod 3 a string
   initial value is rejected. This is the same behaviour as 1.1, now for every
   Standard Schema library. Checked against zod 4.3.5 and 3.25.76.
7. **Paths come from the form values type, not the schema.** Fields the schema
   marks optional and that are absent from the initial values have no paths
   unless the values are typed, e.g. `fieldwise<z.input<typeof schema>>(...)`.
8. **Minimum TypeScript: 5.0** (`const` type parameters for `useSlice`). Checked
   with 5.0.4 and 5.9.3.

## Behaviour

Rules the types can't express, as specified in `api.ts`:

- **Editing clears errors.** `setValue(path)` (and every `useArray` operation,
  as an edit of the array path) clears the error at `path`, every error below
  it, and every error above it up to and including the root error. Errors at
  sibling paths stay until the next validation. Forms validated only on submit
  rely on this: a server error disappears once the field is edited.
- **Validation is an ordered pipeline.** The schema and checks run one after
  another, in the order `.schema()` and `.check()` were added. Each check
  waits for the ones before it and receives their errors as
  `context.errors`, so it can skip work: 1.x's "run the async uniqueness check
  only if the schema passed" is `if (errors.name) return` in a whole-form
  check, or simply a field check.
- **Field checks (`.check(path, fn)`) are skipped** when the validators
  before them reported an error at or below their path. When a single path is
  validated (`validate(path)`, used by `validateOn`), only that path's field
  checks run, so editing `email` doesn't repeat the `name` uniqueness request.
- **Whole-form checks always run,** even after errors, so every problem shows
  at once. All checks receive the raw values, never the schema output.
- **Order is part of the API.** Slow async checks belong last: errors are
  applied when the pipeline finishes, so a slow check delays everything after
  it. Independent requests that should run in parallel can share one check
  with `Promise.all`.
- **A new run aborts the previous one.** Checks get `context.signal` to cancel
  requests; results of an aborted run are discarded. If a check throws, the
  run rejects and errors are left unchanged.
- **The first error per path wins,** in pipeline order (and in list order for
  `setErrors(list)` / `addIssues`). A friendlier check added before the schema
  overrides the schema's message for the same path.
- **Issues with no path or `path: []` go to the root** (`''`, exported as
  `ROOT`).
- **`setErrors` replaces all errors;** paths it doesn't mention are cleared.
- **`reset(values)` sets the `isDirty` baseline** and clears errors and touched
  state. `isDirty` compares structurally: adding a row and removing it again is
  clean, reordering rows is dirty. Stable array keys don't affect it.

## Resolved questions

From discussion #19:

- Root error key: `''`, exported as `ROOT`. It is what `path: []` maps to.
- Error-dependent validators: replaced by the ordered pipeline. Each check
  sees the errors reported before it, and field checks skip paths that
  already have errors. (An earlier revision dropped them; that removed the
  1.x pattern of running an async check only after the schema passed.)
- Validating while editing: a plugin (`validateOn`).
- `i(path)`: kept on `useForm()` and `useSlice()`.
- `useSlice`: kept.
- Builder naming: `.schema()` and `.check()`.
- `MaxDepth`: 8, not configurable for now.
- React: 18+.
