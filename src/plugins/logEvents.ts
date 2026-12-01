import type { FormCore } from '../core/form.js';
import type { StoreEvents } from '../core/store.js';
import type { LogEventsOptions, Plugin } from '../types/api.js';

const allEvents = [
  'change',
  'touch',
  'reset',
  'validate',
  'validated',
  'submit'
] as const satisfies readonly (keyof StoreEvents<unknown>)[];

/**
 * Logs form events to the console as `[fieldwise] <event>: <payload>`.
 * `only` limits the events logged.
 */
export function logEvents(options: LogEventsOptions = {}): Plugin<any, any> {
  const events = options.only ?? allEvents;
  const plugin = (form: FormCore<unknown, unknown>) => {
    const unsubscribes = events.map((event) =>
      form.on(event, (payload) => console.log(`[fieldwise] ${event}:`, payload))
    );
    return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
  };
  return plugin as unknown as Plugin<any, any>;
}
