import type { Values, Form } from './Form.js';

export default function changeHandlers<T extends Values, O>(
  form: Form<T, O>
) {
  form.on('change', (name, value) => {
    form.setValue(name, value);
  });

  form.on('changeMany', (newValues) => {
    form.setValues(newValues);
  });

  form.on('touch', (name) => {
    form.touch(name);
  });

  form.on('touchMany', (names) => {
    names.forEach((name) => {
      form.touch(name);
    });
  });

  form.on('reset', (values?) => {
    form.reset(values || form.initialValues);
  });
}
