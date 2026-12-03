import type { SetStateAction, WritableStore } from '@ilokesto/store';

/**
 * @description Creates the adapter's value-or-updater writer using the store's
 * explicit write methods. Function arguments are interpreted as updaters.
 * @param {WritableStore<T>} store - Store to update.
 * @returns {(action: SetStateAction<T>) => void} State writer.
 * @example
 * import { Store } from '@ilokesto/store';
 * const write = createStateWriter(new Store(0));
 * write(1);
 * write(previous => previous + 1);
 */
export function createStateWriter<T>(store: WritableStore<T>): (action: SetStateAction<T>) => void {
  return action => {
    if (typeof action === 'function') store.update(action as (previous: T) => T);
    else store.set(action);
  };
}
