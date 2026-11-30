import NestedExampleComponent from './forms/NestedExample';

export default function NestedExample() {
  return (
    <div className="page">
      <h1>Nested Forms & Arrays</h1>
      <p>
        Nested objects and arrays addressed by typed paths, a reusable component
        for a nested address, list rows with stable keys, and errors from a
        server applied to nested fields.
      </p>

      <NestedExampleComponent />

      <section className="example-notes">
        <h3>Try it</h3>
        <ul>
          <li>Submit the empty form to see errors on nested fields and on the list.</li>
          <li>
            Type in one row: only that row re-renders. Remove a row: the others
            keep their state.
          </li>
          <li>
            Use the customer name "taken" or a SKU "X": validation passes, and the
            simulated server rejects the save with errors on those fields.
          </li>
          <li>Edit a field with an error: its error and the form-level message clear.</li>
        </ul>
      </section>
    </div>
  );
}
