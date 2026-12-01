import MultiValidatorExampleComponent from './forms/MultiValidatorExample';

export default function MultiValidatorExample() {
  return (
    <div className="page">
      <h1>Validation Pipeline</h1>
      <p>
        A schema followed by an async check. Validation runs as an ordered
        pipeline: each check runs after the steps added before it and sees
        their errors.
      </p>

      <MultiValidatorExampleComponent />

      <section className="example-notes">
        <h3>Use Cases</h3>
        <ul>
          <li>
            <strong>Schema + Async:</strong> Combine schema validation with
            async checks (e.g., username availability)
          </li>
          <li>
            <strong>Business Rules:</strong> Add custom validation logic beyond
            schema constraints
          </li>
          <li>
            <strong>Cross-field Validation:</strong> Validate relationships
            between multiple fields
          </li>
          <li>
            <strong>Conditional Validation:</strong> Apply different rules based
            on form state
          </li>
        </ul>

        <h3>How It Works</h3>
        <p>
          Schemas (<code>.schema()</code>) and checks (<code>.check()</code>) run
          one after another, in the order they were added. A check can:
        </p>
        <ul>
          <li>Read the current form values</li>
          <li>
            Report errors with <code>addError</code>
          </li>
          <li>Be synchronous or asynchronous, and cancel requests with <code>signal</code></li>
          <li>
            See the errors reported before it (<code>errors</code>). A field check
            (<code>.check('username', fn)</code>) is skipped when its field
            already has an error.
          </li>
        </ul>
      </section>
    </div>
  );
}
