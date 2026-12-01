import { fieldwise } from 'fieldwise';
import { z } from 'zod';
import { Input } from '~/components/Input';
import { CodeBlock } from '~/components/CodeBlock';

const schema = z
  .object({
    username: z.string().min(3, 'Username must be at least 3 characters'),
    email: z.email('Invalid email address'),
    password: z.string().min(8, 'Password must be at least 8 characters'),
    confirmPassword: z.string()
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords must match',
    path: ['confirmPassword']
  });

const signup = fieldwise({
  username: '',
  email: '',
  password: '',
  confirmPassword: ''
}).schema(schema);

export default function ValidationExample() {
  const { i, submit, isSubmitting } = signup.useForm();

  return (
    <div className="example">
      <form
        onSubmit={submit((output) => {
          alert(`Form valid! Username: ${output.username}`);
        })}
      >
        <div className="form-group">
          <label htmlFor="validation-username">Username</label>
          <Input {...i('username')} id="validation-username" placeholder="Username" />
        </div>

        <div className="form-group">
          <label htmlFor="validation-email">Email</label>
          <Input {...i('email')} id="validation-email" type="email" placeholder="Email" />
        </div>

        <div className="form-group">
          <label htmlFor="validation-password">Password</label>
          <Input
            {...i('password')}
            id="validation-password"
            type="password"
            placeholder="Password"
          />
        </div>

        <div className="form-group">
          <label htmlFor="validation-confirmPassword">Confirm Password</label>
          <Input
            {...i('confirmPassword')}
            id="validation-confirmPassword"
            type="password"
            placeholder="Confirm Password"
          />
        </div>

        <button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Validating...' : 'Submit'}
        </button>
      </form>

      <CodeBlock
        title="Schema Validation"
        code={`import { fieldwise } from 'fieldwise';
import { z } from 'zod'; // or any Standard Schema library

const schema = z.object({
  username: z.string().min(3, 'Username must be at least 3 characters'),
  email: z.email('Invalid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  confirmPassword: z.string()
}).refine(
  (data) => data.password === data.confirmPassword,
  { message: 'Passwords must match', path: ['confirmPassword'] }
);

const signup = fieldwise({
  username: '',
  email: '',
  password: '',
  confirmPassword: ''
}).schema(schema);

function ValidationExample() {
  const { i, submit, isSubmitting } = signup.useForm();

  // submit() validates first. On success it calls the callback with the
  // schema output; on failure it shows the errors on the fields.
  return (
    <form onSubmit={submit((output) => console.log('Submitting:', output))}>
      <Input {...i('username')} placeholder="Username" />
      <Input {...i('email')} placeholder="Email" />
      <Input {...i('password')} type="password" placeholder="Password" />
      <Input {...i('confirmPassword')} type="password" placeholder="Confirm Password" />

      <button type="submit" disabled={isSubmitting}>Submit</button>
    </form>
  );
}`}
      />
    </div>
  );
}
