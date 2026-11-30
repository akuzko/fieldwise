// Generates synthetic forms to measure the type-checking cost of path types.
// Usage: node scripts/perf/generate.mjs <sections> <fieldsPerSection> <usages> > scripts/perf/generated/current.ts
//        npx tsc -p scripts/perf --extendedDiagnostics
const [sections = 10, fields = 10, usages = 100] = process.argv.slice(2).map(Number);
const only = process.env.KIND === undefined ? null : Number(process.env.KIND);

const lines = [`import { fieldwise } from '../../../src/test/types/v2.js';`, ``, `type Values = {`];
for (let s = 0; s < sections; s++) {
  lines.push(`  section${s}: {`);
  for (let f = 0; f < fields; f++) lines.push(`    field${f}: ${f % 3 ? 'string' : 'number'};`);
  lines.push(`    nested: { a: string; b: { c: string; d: Date } };`);
  lines.push(`    rows: { id: number; label: string; tags: string[]; meta: Record<string, string> }[];`);
  lines.push(`    optional?: { x: string; y: number } | null;`);
  lines.push(`  };`);
}
lines.push(`};`, ``, `declare const initial: Values;`, `const form = fieldwise(initial);`, ``);
lines.push(`export function usages(i: number) {`);
for (let u = 0; u < usages; u++) {
  const s = u % sections;
  const kind = only ?? u % 5;
  if (kind === 0) lines.push(`  form.useField('section${s}.field${u % fields}').value;`);
  if (kind === 1) lines.push(`  form.useField(\`section${s}.rows.\${i}.tags.0\`).setValue('t');`);
  if (kind === 2) lines.push(`  form.useArray('section${s}.rows').append({ id: 1, label: '', tags: [], meta: {} });`);
  if (kind === 3) lines.push(`  form.useSlice(['section${s}.nested.b.c', 'section${s}.optional.x']).fields['section${s}.optional.x'].value;`);
  if (kind === 4) lines.push(`  form.useForm().setErrors({ 'section${s}.rows.${u}.label': 'x', '': 'y' });`);
}
lines.push(`}`);
console.log(lines.join('\n'));
