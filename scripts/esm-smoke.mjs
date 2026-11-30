// Imports the built package from plain Node, without a bundler, through the
// package's own `exports` map (self-reference by name).
const pkg = await import('fieldwise');

const missing = ['fieldwise'].filter((name) => typeof pkg[name] !== 'function');
if (missing.length) {
  console.error(`Missing exports: ${missing.join(', ')}`);
  process.exit(1);
}
console.log(`ok: ${Object.keys(pkg).length} exports`);
