# v2 type prototype

A type-only sketch of the proposed fieldwise v2 API. Nothing here runs: the
functions are `declare`d. The goal is to check that TypeScript can express the
API before it is posted for discussion and implemented.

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
| `perf/generate.mjs` | Generator for synthetic forms used to measure compile time |

The `.test-d.ts` files contain `expectTypeOf` assertions and `@ts-expect-error`
lines; they are type-checked only and are not picked up by `vitest run`.

## What the API looks like

```tsx
const order = fieldwise(initialValues).validate(orderSchema); // any Standard Schema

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
- **`FieldState.error` is the error at exactly that path**; `invalid` says
  whether that path *or anything below it* has an error. `isTouched` and
  `isDirty` likewise cover the subtree.
- **Schemas through Standard Schema** (zod 3.24+/4, Valibot, ArkType, ...) with
  `.validate(schema)`. Form values are checked against the schema *input*; the
  schema *output* becomes `submit`'s first argument. No zod peer dependency.
- **Custom validators report through `addError(path, message)`** instead of
  returning an errors object (see findings). They never change the output type.
- **`validate()` returns a discriminated `ValidationResult`** (`valid: true`
  with `output`, or `valid: false` with `errors`) instead of an event with
  positional arguments.
- **Typed methods instead of `emit('change', key, value)`**: `setValue(path,
  value)` checks the value against the path.
- **Plugins receive the form API plus `on(event)`** and may return a cleanup.
  They can't change the output type, so the `.use()` overloads and hidden type
  tags from 1.1 go away.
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
   `validate(() => ({ 'customer.phone': 'x' }))` compiles even though the path
   doesn't exist. That is why validators use `addError`, where paths are checked.
   `setErrors({...})` with a literal is checked.
4. **Generic components need care.** Inside `function TextField<T>`, `PathValue<T,
   P>` stays unresolved, so a generic component can't know its value type.
   There are three patterns that do work, all in `api.test-d.ts`: `scope()` with a
   concrete sub-type (`FormHooks<Address>`), `PathOf<T, string>` props, and
   passing an already-subscribed `FieldApi<string, string>`. `PathOf` and
   `ArrayPath` are wrapped in `Extract<..., Path<T>>` so TypeScript can see in
   generic code that they are valid paths.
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

## Open questions for the discussion

- Root error key: `''`, or a named key such as `'$form'`?
- Should validators get the 1.x "error-dependent" mode (run after others, with
  their errors), or is ordering left to a single function validator?
- Per-field validation (on change / on blur) as built-in options or a plugin?
- Is `MaxDepth = 8` the right default, and should it be configurable?
- Keep `useSlice`, or is `useField` plus `useForm` enough?
- React floor: 18, or 19 only (`use`, `useOptimistic`, actions)?
