import { fieldwise } from 'fieldwise';
import { z } from 'zod';
import { Input } from '~/components/Input';
import { CodeBlock } from '~/components/CodeBlock';

const schema = z.object({
  username: z.string().min(3, 'Username must be at least 3 characters'),
  email: z.email('Invalid email address')
});

// Simulates a server request; "admin" and "test" are taken.
const isUsernameTaken = async (username: string, signal: AbortSignal) => {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, 1000);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });
  return username === 'admin' || username === 'test';
};

const signup = fieldwise({ username: '', email: '' })
  .schema(schema)
  // Runs after the schema, and only if it accepted the username.
  .check('username', async (username, { addError, signal }) => {
    if (await isUsernameTaken(username, signal)) {
      addError('Username is already taken');
    }
  });

export default function MultiValidatorExample() {
  const { i, submit, isValidating } = signup.useForm();

  return (
    <div className="example">
      <p>
        Try usernames "admin" or "test" to see the async check. A username that
        is too short fails the schema, so the server is never asked.
      </p>

      <form
        onSubmit={submit((output) => {
          alert(`Form valid! Username: ${output.username}, Email: ${output.email}`);
        })}
      >
        <div className="form-group">
          <label htmlFor="multi-username">Username</label>
          <Input
            {...i('username')}
            id="multi-username"
            placeholder="Username (try 'admin' or 'test')"
          />
        </div>

        <div className="form-group">
          <label htmlFor="multi-email">Email</label>
          <Input {...i('email')} id="multi-email" type="email" placeholder="Email" />
        </div>

        <button type="submit" disabled={isValidating}>
          {isValidating ? 'Validating...' : 'Submit'}
        </button>
      </form>

      {isValidating && (
        <div style={{ marginTop: '1rem', color: '#666' }}>
          ⏳ Checking username availability...
        </div>
      )}

      <CodeBlock
        title="Schema + Async Field Check"
        code={`import { fieldwise } from 'fieldwise';
import { z } from 'zod';

const schema = z.object({
  username: z.string().min(3, 'Username must be at least 3 characters'),
  email: z.email('Invalid email address')
});

const signup = fieldwise({ username: '', email: '' })
  .schema(schema)
  // A field check runs after everything added before it, and is skipped
  // if 'username' already has an error, so the request is only made for
  // a username the schema accepted.
  .check('username', async (username, { addError, signal }) => {
    if (await isUsernameTaken(username, signal)) {
      addError('Username is already taken');
    }
  });

function SignupForm() {
  const { i, submit, isValidating } = signup.useForm();

  return (
    <form onSubmit={submit((output) => console.log('All checks passed:', output))}>
      <Input {...i('username')} placeholder="Username" />
      <Input {...i('email')} placeholder="Email" />
      <button type="submit" disabled={isValidating}>Submit</button>
    </form>
  );
}`}
      />
    </div>
  );
}
