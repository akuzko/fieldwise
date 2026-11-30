// Type-level tests for requirements raised by consumers in discussion #19.
// Checked by `tsc -p prototype/v2`, never executed.
import { expectTypeOf } from 'vitest';
import { z } from 'zod';
import {
  fieldwise,
  logEvents,
  validateOn,
  useFieldwise,
  ROOT,
  type FormHooks,
  type FormInstance,
  type Issue,
  type StandardSchemaV1
} from './v2.js';

type Settings = {
  name: string;
  tags: string[];
  headers: Record<string, string>;
  /** Raw JSON edited as one string. */
  config: string;
  kind: 'basic' | 'advanced';
  advancedOnly?: string;
};

const settings = fieldwise<Settings>({
  name: '',
  tags: [],
  headers: {},
  config: '{}',
  kind: 'basic'
});

/* Gap 1: errors below a path, for single controlled list / key-value editors */

function TagsEditor() {
  const tags = settings.useField('tags');
  expectTypeOf(tags.errorsBelow).toEqualTypeOf<{
    readonly [relativePath: string]: string;
  }>();
  const rowError = (index: number) => tags.errorsBelow[String(index)];
  expectTypeOf(rowError(2)).toEqualTypeOf<string>();
  // Also part of input(), so `<ListEditor {...tags.input()} />` gets it.
  expectTypeOf(tags.input().errorsBelow).toEqualTypeOf(tags.errorsBelow);
}

/* Gap 2: errors inside a single value (a JSON string) */

function ServerErrors() {
  const { setErrors, errors } = settings.useForm();
  // Issue paths are runtime data: they may point inside a string value.
  setErrors([{ path: ['config', 'retries'], message: 'must be a whole number' }]);
  // Reading them back: `errors` allows any path...
  expectTypeOf(errors['config.retries']).toEqualTypeOf<string | undefined>();
  // ...while writing an object literal stays checked: a string has no sub-paths.
  // @ts-expect-error config is a single value
  setErrors({ 'config.retries': 'x' });
}

const configSchema = z.object({ retries: z.number().int() });

settings.check((values, { addIssues }) => {
  // Validate the JSON with its own schema and report relative to the field.
  const result = configSchema.safeParse(JSON.parse(values.config));
  if (!result.success) {
    addIssues(
      result.error.issues.map((issue) => ({
        path: issue.path as PropertyKey[],
        message: issue.message
      })),
      'config'
    );
  }
  // zod issues fit as they are.
  const parsed = configSchema.safeParse(JSON.parse(values.config));
  if (!parsed.success) addIssues(parsed.error.issues, 'config');
  // Standard Schema issues fit as they are.
  const issues: readonly Issue[] = [];
  addIssues(issues, 'config');
  // @ts-expect-error unknown prefix path
  addIssues(issues, 'confg');
});

/* Gap 3: generic code over forms that share fields */

type Common = { title: string; enabled: boolean };

function CommonFields({ form }: { form: FormHooks<Common> }) {
  form.useField('title').setValue('x');
}

function useEntityForm<T extends { common: Common }>(
  initial: T,
  schema: StandardSchemaV1<T>
) {
  const form = useFieldwise(() => fieldwise(initial).schema(schema), []);

  // Whole-form operations type-check for a generic T.
  form.reset();
  form.reset(initial);
  form.setErrors([{ path: [], message: 'Could not save' }]);
  form.setError('', 'Could not save');
  form.setError(ROOT, null);
  expectTypeOf(form.isDirty).toEqualTypeOf<boolean>();
  const onSubmit = form.submit(async (output, values) => {
    // (expectTypeOf can't compare unresolved generics: assign instead)
    const typedValues: T = values;
    const typedOutput: T = output;
    const common: Common = values.common;
    return void [typedValues, typedOutput, common];
  });

  // @ts-expect-error not a key of T
  form.useField('nope');
  // Top-level keys through `keyof T`.
  const common = form.scope('common');
  const title = form.useField('common');
  const titleValue: T['common'] = title.value;
  const asCommon: Common = title.value;
  void [titleValue, asCommon];

  return { form, common, onSubmit };
}

function EntityForm<T extends { common: Common }>(props: {
  initial: T;
  schema: StandardSchemaV1<T>;
}) {
  const { common } = useEntityForm(props.initial, props.schema);
  // `T['common']` is only known to extend Common, so a component typed for
  // `FormHooks<Common>` needs a cast here. See README findings.
  CommonFields({ form: common });
}

/* Gap 4: interfaces as the values type */

interface Profile {
  name: string;
  address: { city: string };
}
declare const profile: Profile;
expectTypeOf(fieldwise(profile).useField('address.city').value).toEqualTypeOf<string>();

/* Open question 4: i() on whole-form and slice hooks */

function ConditionalFields() {
  const { values, i } = settings.useForm();
  // A field shown for one option of a select: no conditional hook call needed.
  const advanced = values.kind === 'advanced' ? i('advancedOnly') : null;
  expectTypeOf(i('name').value).toEqualTypeOf<string>();
  expectTypeOf(i('headers.X-Token').onChange).toEqualTypeOf<(value: string) => void>();
  return advanced;
}

function SliceInputs() {
  const { i } = settings.useSlice(['name', 'kind']);
  i('name');
  // @ts-expect-error not subscribed by this slice
  i('config');
}

/* Comment 2: a global switch for debug logging */

fieldwise.defaults({ plugins: [logEvents({ only: ['reset', 'validate', 'validated'] })] });
// @ts-expect-error unknown event
logEvents({ only: ['submitted'] });

const persist = (form: FormInstance<Settings>) =>
  form.on('change', ({ path }) => expectTypeOf(path).toBeString());
fieldwise.defaults({ isEqual: Object.is });
settings.use(persist);

/* Open question 3: validating while editing, as a plugin */

settings.use(validateOn('change', { afterSubmit: true }));
// @ts-expect-error unknown trigger
validateOn('input');

export {
  TagsEditor,
  ServerErrors,
  EntityForm,
  ConditionalFields,
  SliceInputs
};

/* Dependent checks: an async check that runs only if earlier validation passed */

type User = { name: string; email: string; nickname?: string };
declare function isTaken(
  name: string,
  options: { signal: AbortSignal }
): Promise<boolean>;

const userSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  email: z.email(),
  nickname: z.string().optional()
});

const user = fieldwise<User>({ name: '', email: '' })
  .schema(userSchema)
  // Field check: skipped if the schema already reported an error at 'name'.
  .check('name', async (name, { addError, signal, values, errors }) => {
    expectTypeOf(name).toEqualTypeOf<string>();
    expectTypeOf(values).toEqualTypeOf<User>();
    expectTypeOf(errors['email']).toEqualTypeOf<string | undefined>();
    if (await isTaken(name, { signal })) addError('Already taken');
    // @ts-expect-error a field check reports at its own path
    addError('email', 'x');
  })
  // Whole-form check that depends on errors reported before it.
  .check(async (values, { errors, addError }) => {
    if (errors.email || errors.name) return;
    if (values.email.endsWith('@example.com')) addError('email', 'Use a real address');
  })
  // Optional fields: the value may be missing.
  .check('nickname', (nickname) => {
    expectTypeOf(nickname).toEqualTypeOf<string | undefined>();
  });

// @ts-expect-error unknown path
user.check('nmae', () => {});
// @ts-expect-error the value type follows the path
user.check('name', (name: number) => void name);

// Validating one path (what validateOn does).
async function validateName() {
  const result = await user.useForm().validate('name');
  return result.valid;
}

// Field checks on a generic T through `keyof T`.
function withTitleCheck<T extends { common: Common }>(initial: T) {
  return fieldwise(initial).check('common', (common, { addError }) => {
    const typed: Common = common;
    if (!typed.title) addError('Title is required');
  });
}

export { validateName, withTitleCheck };
