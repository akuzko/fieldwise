import ValidationExampleComponent from './forms/ValidationExample';

export default function ValidationExample() {
  return (
    <div className="page">
      <h1>Form Validation</h1>
      <p>
        Form with schema validation and error display. Any{' '}
        <a href="https://standardschema.dev">Standard Schema</a> library works;
        this example uses zod.
      </p>

      <ValidationExampleComponent />

      <section className="example-notes">
        <h3>Validation Flow</h3>
        <ol>
          <li>Define a schema describing your form's values and rules</li>
          <li>
            Add it with <code>.schema(schema)</code>
          </li>
          <li>
            Wrap your submit callback with <code>submit()</code>: it validates
            first, shows errors on the fields, and calls the callback with the
            schema output only when the form is valid
          </li>
          <li>
            Or run validation yourself with <code>await validate()</code>
          </li>
        </ol>

        <h3>Key Features</h3>
        <ul>
          <li>
            <strong>Type Safety:</strong> Validation schema and form values are
            type-checked
          </li>
          <li>
            <strong>Rich Validation:</strong> Use your schema library's full
            validation capabilities
          </li>
          <li>
            <strong>Error Mapping:</strong> Validation errors are automatically
            mapped to fields
          </li>
          <li>
            <strong>Custom Messages:</strong> Define custom error messages for
            each validation rule
          </li>
        </ul>
      </section>
    </div>
  );
}
