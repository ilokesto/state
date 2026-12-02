import type { Store } from '@ilokesto/store';

/**
 * @description Associates synchronous dispatch contexts with commit sequence
 * numbers, including notifications deferred by reentrant writes. Nested dispatch
 * contexts claim their own commits before an enclosing dispatch finishes.
 * @param {Pick<Store<unknown>, 'getCommitSequence'>} store - Source of committed sequence numbers.
 * @param {() => boolean} isActive - Whether new deferred associations may be recorded.
 * @param {(context: Context) => void} [onAssociate] - Notification when a deferred sequence is first associated with a context.
 * @returns {ReturnType<typeof createCommitContextTracker<Context>>} Context tracking controls.
 * - observedSequence `number` - Latest observed commit sequence.
 * - begin `(context: Context, before?: number) => () => void` - Enter a dispatch context and return its completion callback, which associates deferred commits and restores the previous context.
 * - observe `(sequence: number) => Context | undefined` - Consume the context for a notified commit.
 * - clear `() => void` - Drop deferred associations without changing the observed sequence.
 * @example
 * ```ts
 * const tracker = createCommitContextTracker<number>(store, () => true);
 * const stop = tracker.begin(1);
 * try {
 *   store.setState(1);
 * } finally {
 *   stop();
 * }
 * ```
 */
export function createCommitContextTracker<Context>(
  store: Pick<Store<unknown>, 'getCommitSequence'>,
  isActive: () => boolean,
  onAssociate?: (context: Context) => void,
) {
  const pending = new Map<number, Context>();
  let active: Context | undefined;
  let observedSequence = store.getCommitSequence();

  return {
    get observedSequence() {
      return observedSequence;
    },
    begin(context: Context, before = store.getCommitSequence()): () => void {
      const parent = active;
      active = context;
      return () => {
        active = parent;
        for (let sequence = Math.max(before, observedSequence) + 1;
          isActive() && sequence <= store.getCommitSequence(); sequence += 1) {
          if (!pending.has(sequence)) {
            pending.set(sequence, context);
            onAssociate?.(context);
          }
        }
      };
    },
    observe(sequence: number): Context | undefined {
      const context = pending.get(sequence) ?? active;
      observedSequence = sequence;
      pending.delete(sequence);
      return context;
    },
    clear(): void {
      pending.clear();
    },
  };
}
