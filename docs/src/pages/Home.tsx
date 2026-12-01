export default function Home() {
  return (
    <div className="page">
      <h1>Fieldwise</h1>
      <p className="lead">
        Type-safe, reactive form management for React, with nested paths and
        fine-grained field subscriptions.
      </p>

      <div className="features">
        <div className="feature">
          <h3>🌳 Nested forms</h3>
          <p>Objects and arrays at any depth, addressed by typed paths</p>
        </div>
        <div className="feature">
          <h3>✨ Fine-grained reactivity</h3>
          <p>Subscribe to specific fields, not entire form state</p>
        </div>
        <div className="feature">
          <h3>🎯 Type-safe</h3>
          <p>Full TypeScript support with type inference</p>
        </div>
        <div className="feature">
          <h3>🪶 Lightweight</h3>
          <p>No dependencies besides React; form state lives outside components</p>
        </div>
        <div className="feature">
          <h3>🔌 Validation pipeline</h3>
          <p>Schemas and async checks that run in order and see earlier errors</p>
        </div>
        <div className="feature">
          <h3>⚡ Performance</h3>
          <p>Fine-grained subscriptions prevent unnecessary re-renders</p>
        </div>
        <div className="feature">
          <h3>🛡️ Any schema library</h3>
          <p>zod, Valibot, ArkType and more through Standard Schema</p>
        </div>
      </div>

      <div className="cta">
        <pre>
          <code>npm install fieldwise</code>
        </pre>
      </div>
    </div>
  );
}
