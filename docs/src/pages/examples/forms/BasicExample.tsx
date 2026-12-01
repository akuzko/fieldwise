import { fieldwise } from 'fieldwise';
import { Input } from '~/components/Input';
import { CodeBlock } from '~/components/CodeBlock';

const contact = fieldwise({ name: '', email: '' });

export default function BasicExample() {
  const { values, i, reset, submit } = contact.useForm();

  return (
    <div className="example">
      <form
        onSubmit={submit((output) => {
          alert(`Submitted:\nName: ${output.name}\nEmail: ${output.email}`);
        })}
      >
        <div className="form-group">
          <label htmlFor="basic-name">Name</label>
          <Input {...i('name')} id="basic-name" placeholder="Enter your name" />
        </div>

        <div className="form-group">
          <label htmlFor="basic-email">Email</label>
          <Input {...i('email')} id="basic-email" placeholder="Enter your email" />
        </div>

        <div className="button-group">
          <button type="submit">Submit</button>
          <button type="button" onClick={() => reset()}>
            Reset
          </button>
        </div>
      </form>

      <div className="preview">
        <h4>Current Values:</h4>
        <pre>{JSON.stringify(values, null, 2)}</pre>
      </div>

      <CodeBlock
        title="Form Setup & Usage"
        code={`import { fieldwise } from 'fieldwise';

// Define the form once, at module level
const contact = fieldwise({ name: '', email: '' });

function BasicExample() {
  // Whole-form state, the input helper and commands
  const { i, reset, submit } = contact.useForm();

  return (
    <form onSubmit={submit((output) => alert(\`Submitted: \${output.name}\`))}>
      <Input {...i('name')} placeholder="Enter your name" />
      <Input {...i('email')} placeholder="Enter your email" />
      <button type="submit">Submit</button>
      <button type="button" onClick={() => reset()}>Reset</button>
    </form>
  );
}`}
      />
    </div>
  );
}
