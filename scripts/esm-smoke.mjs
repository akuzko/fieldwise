// Imports the built package from plain Node, without a bundler, through the
// package's own `exports` map (self-reference by name).
const pkg = await import('fieldwise');

const functions = ['fieldwise', 'useFieldwise', 'logEvents', 'validateOn'];
const missing = functions.filter((name) => typeof pkg[name] !== 'function');
if (missing.length || pkg.ROOT !== '') {
  console.error(`Missing exports: ${[...missing, 'ROOT'].join(', ')}`);
  process.exit(1);
}

// A form can be created and used without React rendering anything.
const form = pkg.fieldwise({ items: [{ name: 'a' }] });
form.view.setValue('items.0.name', 'b');
if (form.view.getValue('items.0.name') !== 'b') {
  console.error('Setting a nested value failed');
  process.exit(1);
}
console.log(`ok: ${Object.keys(pkg).length} exports`);
