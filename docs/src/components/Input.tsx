import React from 'react';

interface InputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> {
  value: unknown;
  onChange: (value: string) => void;
  error?: string | null;
  /** Errors below the field's path; not used by a plain text input. */
  errorsBelow?: unknown;
}

/** Adapts fieldwise input props (`i(path)`, `field.input()`) to a native input. */
export function Input({ onChange, error, errorsBelow: _errorsBelow, value, ...props }: InputProps) {
  return (
    <>
      <input
        {...props}
        value={String(value ?? '')}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={!!error}
      />
      {error && <span className="error">{error}</span>}
    </>
  );
}
