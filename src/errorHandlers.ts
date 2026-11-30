import type { Values, Form } from './Form.js';

export default function errorHandlers<T extends Values, O>(form: Form<T, O>) {
  form.on('errors', (newErrors) => {
    form.setErrors(newErrors);
  });
}
