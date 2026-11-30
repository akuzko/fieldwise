import { CodeBlock } from '~/components/CodeBlock';

export default function GettingStarted() {
  return (
    <div className="page">
      <h1>Getting Started</h1>

      <section>
        <h2>Installation</h2>
        <pre>
          <code>npm install fieldwise zod</code>
        </pre>
        <p>
          zod is optional: any{' '}
          <a href="https://standardschema.dev">Standard Schema</a> library
          works, and forms work without one.
        </p>
      </section>

      <section>
        <h2>Quick Start</h2>
        <p>
          Define the form once with the <code>fieldwise</code> builder:
        </p>
        <CodeBlock
          defaultExpanded
          title="forms/user.ts"
          code={`import { fieldwise } from 'fieldwise';
import { z } from 'zod';

// Define your schema
const userSchema = z.object({
  name: z.string().min(1, 'Name is required'),
  email: z.email('Invalid email address'),
  address: z.object({ city: z.string().min(1, 'City is required') })
});

type UserFormValues = z.input<typeof userSchema>;

const emptyUser: UserFormValues = { name: '', email: '', address: { city: '' } };

// Create the form
export const userForm = fieldwise(emptyUser).schema(userSchema);`}
        />
      </section>

      <section>
        <h2>Use in Components</h2>
        <CodeBlock
          defaultExpanded
          title="components/UserForm.tsx"
          code={`import { userForm } from './forms/user';

// Re-renders only when 'address.city' changes
function CityField() {
  const city = userForm.useField('address.city');
  return <Input {...city.input()} placeholder="City" />;
}

function UserForm() {
  const { i, submit, isSubmitting } = userForm.useForm();

  return (
    <form onSubmit={submit((output) => console.log('Form submitted:', output))}>
      <Input {...i('name')} placeholder="Name" />
      <Input {...i('email')} placeholder="Email" />
      <CityField />

      <button type="submit" disabled={isSubmitting}>
        {isSubmitting ? 'Saving...' : 'Submit'}
      </button>
    </form>
  );
}`}
        />
      </section>

      <section>
        <h2>Next Steps</h2>
        <p>
          Check out the <a href="/examples">Examples</a> page to see more
          advanced usage patterns.
        </p>
      </section>
    </div>
  );
}
