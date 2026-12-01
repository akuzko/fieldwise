import { useEffect, useMemo, useRef, type DependencyList } from 'react';
import type { Builder } from '../builder.js';
import type {
  FormBuilder,
  UseFieldwiseResult
} from '../types/api.js';

const depsChanged = (prev: DependencyList, next: DependencyList): boolean =>
  prev.length !== next.length ||
  prev.some((dep, index) => !Object.is(dep, next[index]));

/**
 * Creates and owns a form for the calling component.
 *
 * `factory` runs on mount and again whenever `deps` change (compared with
 * `Object.is`, like `useMemo`). Without `deps`, the form lives as long as the
 * component. Plugin cleanups run when the form is replaced or unmounts.
 *
 * Returns the whole-form state and commands (like `useForm()`) together with
 * the form's hooks, to pass down to child components.
 */
export function useFieldwise<T, O>(
  factory: () => FormBuilder<T, O>,
  deps: DependencyList = []
): UseFieldwiseResult<T, O> {
  // A ref rather than `useMemo`: React may discard memoized values, which
  // would silently reset the form.
  const ref = useRef<{ builder: Builder; deps: DependencyList } | null>(null);
  if (ref.current === null || depsChanged(ref.current.deps, deps)) {
    ref.current = { builder: factory() as unknown as Builder, deps };
  }
  const { builder } = ref.current;

  useEffect(() => {
    builder.core.activate();
    return () => builder.core.dispose();
  }, [builder]);

  const form = builder.useForm();
  return useMemo(
    () => ({ ...builder.hooks(), ...form }),
    [builder, form]
  ) as unknown as UseFieldwiseResult<T, O>;
}
