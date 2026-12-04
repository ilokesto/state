import type { Store } from '@ilokesto/store';
import { resetRestoreBaseline, restoreSource } from '../../lib/restoreSource.js';
import { validateState } from '../../lib/stateValidation.js';
import { registerStoreCleanup } from '../../lib/storeCleanup.js';
import { PersistError } from './Persist.js';
import type {
  MigrationFn, PersistControls, PersistRehydrateOptions, PersistStatus, ProjectedPersistConfig,
} from './Persist.js';
import { PersistWriter } from './PersistWriter.js';
import { decodePersisted } from './persistUtils.js';
import type { PersistStorage } from './storage/PersistStorage.js';

/**
 * @description Attaches persistence to a store and returns controls for explicit
 * hydration, saving and external synchronization. Local commits are queued for
 * saving; writes are enabled after successful hydration. Restores are decoded,
 * migrated and validated before application, and restore commits do not echo
 * back to storage. Storage is created lazily. Store cleanup releases subscriptions,
 * cancels outstanding hydration and synchronization, and disposes the writer
 * and storage adapter.
 * @param {Store<State>} store - Store whose commits are persisted and whose state
 * receives validated restores.
 * @param {ProjectedPersistConfig<State, Persisted, readonly MigrationFn[]>} options -
 * Storage, serialization and restoration configuration.
 * @param {string} options.key - Storage key used for reads, writes and removal.
 * @param {import("./storage/PersistStorage.js").PersistStorageFactory} options.storage -
 * Factory that lazily creates the storage adapter. Automatic synchronization
 * requires the adapter to implement subscribe.
 * @param {import("./Persist.js").PersistDecoder<Persisted>} options.decode -
 * Decoder used to validate the persisted state after any required migrations.
 * @param {readonly MigrationFn[]} [options.migrate] - Ordered migrations for older
 * persisted versions. The array length determines the current persisted version.
 * @param {number} [options.saveDebounceMs] - Save debounce delay in milliseconds;
 * defaults to zero.
 * @param {PersistRehydrateOptions} [options.sync] - Enables storage-change
 * subscriptions during hydration and supplies conflict resolution for automatic
 * synchronization. Omitting this leaves synchronization manual.
 * @param {PersistRehydrateOptions["conflict"]} [options.sync.conflict] - Policy for
 * resolving local edits against external state during automatic synchronization.
 * Without an explicit policy, conflicting edits cause synchronization to reject.
 * @param {(state: State) => Persisted} options.project - Selects the persisted
 * representation of a local state snapshot.
 * @param {(persisted: Persisted, current: State) => State} options.restore -
 * Combines decoded persisted data with the current state; the result is validated
 * before replacing store state.
 * @returns {PersistControls} Controls for this store's persistence lifecycle.
 * - rehydrate `PersistControls["rehydrate"]` - Starts hydration, sharing an
 * ongoing attempt and doing nothing once hydrated. Rejects on read, decoding,
 * validation or unresolved edit conflicts; an optional resolution selects the
 * conflict policy. Successful hydration enables saving.
 * - sync `PersistControls["sync"]` - Reads external state after hydration,
 * applying an optional conflict policy. A newer synchronization supersedes the
 * previous attempt. External deletion retains in-memory state, and applied
 * external restores are not written back.
 * - flush `PersistControls["flush"]` - Flushes queued saves; rejects before
 * hydration or after disposal.
 * - pause `PersistControls["pause"]` - Pauses the writer without detaching commit
 * tracking; throws after disposal.
 * - resume `PersistControls["resume"]` - Resumes the writer; throws after disposal.
 * - retry `PersistControls["retry"]` - Alias of flush for retrying pending saves.
 * - clearStorage `PersistControls["clearStorage"]` - Clears persisted storage
 * through the writer and invalidates outstanding hydration and synchronization
 * without replacing in-memory state.
 * - getStatus `PersistControls["getStatus"]` - Returns the current frozen
 * persistence status snapshot.
 * - subscribe `PersistControls["subscribe"]` - Registers a status listener and
 * returns its unsubscribe function. Does not immediately emit a snapshot;
 * subscribing after disposal returns a no-op unsubscribe function.
 * @example
 * ```ts
 * // Given an application store and its projected persistence configuration:
 * const persistence = createPersistRuntime(store, options);
 * const unsubscribe = persistence.subscribe((status) => {
 *   if (status.error) console.error(status.error);
 * });
 *
 * await persistence.rehydrate();
 * // After local edits, wait for queued writes before leaving the page.
 * await persistence.flush();
 * // Explicitly refresh from storage when automatic sync is not configured.
 * await persistence.sync();
 * unsubscribe();
 * ```
 */
export function createPersistRuntime<State, Persisted>(
  store: Store<State>,
  options: ProjectedPersistConfig<State, Persisted, readonly MigrationFn[]>,
): PersistControls {
  let status: PersistStatus = Object.freeze({
    hydration: 'idle', saving: 'idle', pending: false, paused: false, disposed: false, error: null,
  });
  let adapter: PersistStorage | undefined;
  let ongoing: Promise<void> | undefined;
  let cancelHydration: ((error: PersistError) => void) | undefined;
  let generation = 0;
  let syncSequence = 0;
  let stopStorageEvents: (() => void) | undefined;
  let syncRequested = false;
  let clearing = 0;
  const syncCancellations = new Set<(error?: PersistError) => void>();
  const createdAt = store.getCommitSequence();
  const listeners = new Set<(status: PersistStatus) => void>();
  const version = options.migrate?.length ?? 0;

  const publish = (patch: Partial<PersistStatus>): void => {
    if (status.disposed) return;
    status = Object.freeze({ ...status, ...patch });
    const snapshot = status;
    for (const listener of [...listeners]) {
      if (!listeners.has(listener)) continue;
      try {
        listener(snapshot);
      } catch (cause) {
        status = Object.freeze({
          ...status,
          error: new PersistError('notify', 'NOTIFICATION', 'Persistence status listener failed', cause),
        });
      }
    }
  };
  const assertActive = (): void => {
    if (status.disposed) {
      throw new PersistError('dispose', 'DISPOSED', 'Persistence has been disposed');
    }
  };
  const storage = (): PersistStorage => {
    assertActive();
    adapter ??= options.storage();
    return adapter;
  };
  const writer = new PersistWriter(storage, options.key, publish, options.saveDebounceMs ?? 0);
  const enqueue = (state: State): void => {
    writer.enqueue(() => ({ state: options.project(state), version }));
  };
  const unsubscribe = store.subscribeCommit((commit) => {
    if (commit.source === restoreSource) return;
    enqueue(commit.state);
  });

  const prepareRestore = (payload: unknown, operation: 'hydrate' | 'sync') => {
    let decoded: ReturnType<typeof decodePersisted<Persisted>>;
    try {
      decoded = decodePersisted(payload, options.decode, options.migrate ?? []);
    } catch (cause) {
      if (operation === 'hydrate' && cause instanceof PersistError) throw cause;
      throw new PersistError(operation, 'INVALID_DATA', 'Persist migration or decoder failed', cause);
    }
    if (decoded === null) return null;
    try {
      const validated = validateState(store, options.restore(decoded.state, store.getState()));
      if ('issues' in validated) {
        throw new PersistError(operation, 'VALIDATION', 'Restored state failed validation', validated.issues);
      }
      return { state: validated.value, migrated: decoded.migrated };
    } catch (cause) {
      throw cause instanceof PersistError ? cause :
        new PersistError(operation, 'VALIDATION', 'Restored state validation failed', cause);
    }
  };

  const invalidateSync = (createError?: () => PersistError): number => {
    const sequence = ++syncSequence;
    for (const cancel of syncCancellations) cancel(createError?.());
    return sequence;
  };

  const beginSync = () => {
    const attempt = generation;
    const sequence = invalidateSync();
    const committedAt = store.getCommitSequence();
    const wasPending = writer.hasPending();
    const hold = writer.hold();
    const cancellation = Promise.withResolvers<void>();
    const cancel = (error?: PersistError): void => {
      if (error) cancellation.reject(error);
      else cancellation.resolve();
    };
    syncCancellations.add(cancel);
    const isCurrent = (): boolean =>
      !status.disposed && attempt === generation && sequence === syncSequence;
    const finish = (): void => {
      syncCancellations.delete(cancel);
      hold.release();
    };
    return {
      ready: hold.ready,
      cancelled: cancellation.promise,
      isCurrent,
      hasLocalEdits: () => wasPending || writer.hasPending() || store.getCommitSequence() !== committedAt,
      finish,
    };
  };

  const restoreFromSync = (
    restored: ReturnType<typeof prepareRestore>,
    execution: ReturnType<typeof beginSync>,
    resolution?: PersistRehydrateOptions,
  ): void => {
    const edited = execution.hasLocalEdits();
    if (edited && resolution?.conflict === undefined) {
      throw new PersistError('sync', 'CONFLICT', 'External state conflicts with local edits');
    }
    if (edited && resolution?.conflict === 'keep-current') {
      // An explicit choice also authorizes retrying a previously failed local save.
      enqueue(store.getState());
      publish({ error: null });
      return;
    }
    writer.discardForSync();
    let notificationError: PersistError | null = null;
    if (restored !== null) {
      resetRestoreBaseline(store);
      try {
        store.set(restored.state, { bypassMiddleware: true, source: restoreSource });
      } catch (cause) {
        notificationError = new PersistError('notify', 'NOTIFICATION', 'Sync notification failed', cause);
      }
    }
    // External deletes retain memory; external restores never echo or rewrite migrations.
    if (execution.isCurrent()) publish({ pending: writer.hasPending(), error: notificationError });
  };

  const runSync = async (
    execution: ReturnType<typeof beginSync>,
    resolution?: PersistRehydrateOptions,
  ): Promise<void> => {
    await execution.ready;
    if (!execution.isCurrent()) return;
    let payload: unknown;
    try {
      payload = await storage().getItem(options.key);
    } catch (cause) {
      throw new PersistError('sync', 'STORAGE', 'Could not read external state', cause);
    }
    if (!execution.isCurrent()) return;
    const restored = prepareRestore(payload, 'sync');
    if (!execution.isCurrent()) return;
    restoreFromSync(restored, execution, resolution);
  };

  const sync = (resolution?: PersistRehydrateOptions): Promise<void> => {
    if (status.disposed) {
      return Promise.reject(new PersistError('dispose', 'DISPOSED', 'Persistence has been disposed'));
    }
    if (status.hydration !== 'hydrated') {
      return Promise.reject(new PersistError('sync', 'NOT_HYDRATED', 'Complete hydration before syncing'));
    }
    if (clearing > 0) {
      return Promise.reject(new PersistError('clear', 'CLEARED', 'Storage is being cleared'));
    }
    const execution = beginSync();
    return Promise.race([runSync(execution, resolution), execution.cancelled]).catch((cause: unknown) => {
      const error = cause instanceof PersistError ? cause :
        new PersistError('sync', 'STORAGE', 'External synchronization failed', cause);
      if (execution.isCurrent()) publish({ error });
      throw error;
    }).finally(execution.finish);
  };

  const onStorageChange = (): void => {
    if (status.disposed || clearing > 0) return;
    if (status.hydration !== 'hydrated') {
      syncRequested = true;
      return;
    }
    // Errors are observable through status; event sources cannot consume a promise.
    void sync(options.sync).catch(() => undefined);
  };

  const readForHydration = (): Promise<unknown> => {
    const activeStorage = storage();
    if (options.sync !== undefined && !stopStorageEvents) {
      if (!activeStorage.subscribe) throw new TypeError('Automatic sync requires storage.subscribe');
      stopStorageEvents = activeStorage.subscribe(options.key, onStorageChange);
    }
    return activeStorage.getItem(options.key);
  };

  const assertHydrationCurrent = (attempt: number): void => {
    assertActive();
    if (attempt !== generation) {
      throw new PersistError('clear', 'CLEARED', 'Hydration was invalidated by clearStorage');
    }
  };

  const restoreFromHydration = (
    restored: ReturnType<typeof prepareRestore>,
    attempt: number,
    resolution?: PersistRehydrateOptions,
  ): PersistError | null => {
    const edited = store.getCommitSequence() !== createdAt;
    if (edited && resolution?.conflict === undefined) {
      throw new PersistError('hydrate', 'CONFLICT', 'State changed before hydration completed');
    }
    const keepCurrent = edited && resolution?.conflict === 'keep-current';
    // From this boundary, cancellation must not turn an applied restore into
    // a retry. A clear triggered by its notifications still invalidates writes.
    cancelHydration = undefined;
    let notificationError: PersistError | null = null;
    if (!keepCurrent && restored !== null) {
      writer.discard();
      resetRestoreBaseline(store);
      try {
        store.set(restored.state, { bypassMiddleware: true, source: restoreSource });
      } catch (cause) {
        // Direct set only throws after committing and draining notifications.
        notificationError = new PersistError('notify', 'NOTIFICATION', 'Restoration notification failed', cause);
      }
      // Reentrant user commits take priority over a migration rewrite.
      if (restored.migrated && !syncRequested && attempt === generation && !writer.hasPending()) {
        enqueue(store.getState());
      }
    } else if (keepCurrent) {
      enqueue(store.getState());
    }
    return notificationError;
  };

  const completeHydration = (notificationError: PersistError | null): void => {
    assertActive();
    publish({ hydration: 'hydrated', pending: writer.hasPending(), error: notificationError });
    if (syncRequested) {
      syncRequested = false;
      onStorageChange();
    }
    writer.enable();
  };

  const hydrate = async (attempt: number, resolution?: PersistRehydrateOptions): Promise<void> => {
    assertHydrationCurrent(attempt);
    let payload: unknown;
    try {
      payload = await readForHydration();
    } catch (cause) {
      throw new PersistError('hydrate', 'STORAGE', 'Could not read persisted state', cause);
    }
    assertHydrationCurrent(attempt);
    const restored = prepareRestore(payload, 'hydrate');
    assertHydrationCurrent(attempt);
    const notificationError = restoreFromHydration(restored, attempt, resolution);
    completeHydration(notificationError);
  };

  const rehydrate = (resolution?: PersistRehydrateOptions): Promise<void> => {
    if (status.disposed) {
      return Promise.reject(new PersistError('dispose', 'DISPOSED', 'Persistence has been disposed'));
    }
    if (ongoing) return ongoing;
    if (status.hydration === 'hydrated') return Promise.resolve();
    const cancelled = new Promise<never>((_, reject) => { cancelHydration = reject; });
    const attempt = generation;
    // Assign ongoing before status callbacks can reenter rehydrate.
    ongoing = Promise.race([Promise.resolve().then(() => hydrate(attempt, resolution)), cancelled])
      .catch((cause: unknown) => {
        const error = cause instanceof PersistError ? cause :
          new PersistError('hydrate', 'STORAGE', 'Hydration failed', cause);
        publish({ hydration: error.code === 'CONFLICT' ? 'conflict' : 'error', error });
        throw error;
      })
      .finally(() => {
        ongoing = undefined;
        cancelHydration = undefined;
      });
    publish({ hydration: 'hydrating', error: null });
    return ongoing;
  };

  registerStoreCleanup(store, () => {
    if (status.disposed) return;
    const errors: unknown[] = [];
    unsubscribe();
    try {
      stopStorageEvents?.();
    } catch (error) {
      errors.push(error);
    }
    invalidateSync(() => new PersistError('dispose', 'DISPOSED', 'Persistence has been disposed'));
    writer.dispose();
    cancelHydration?.(new PersistError('dispose', 'DISPOSED', 'Persistence has been disposed'));
    publish({ disposed: true, pending: false, saving: 'idle' });
    listeners.clear();
    try {
      adapter?.dispose?.();
    } catch (error) {
      errors.push(error);
    }
    if (errors.length === 1) throw errors[0];
    if (errors.length > 1) throw new AggregateError(errors, 'Persistence cleanup failed');
  });

  const flush = (): Promise<void> => {
    if (status.disposed) return Promise.reject(new PersistError('dispose', 'DISPOSED', 'Persistence has been disposed'));
    if (status.hydration !== 'hydrated') {
      return Promise.reject(new PersistError('write', 'NOT_HYDRATED', 'Complete hydration before flushing'));
    }
    return writer.flush();
  };

  return {
    rehydrate,
    sync,
    flush,
    retry: flush,
    pause: () => { assertActive(); writer.pause(); },
    resume: () => { assertActive(); writer.resume(); },
    clearStorage: () => {
      generation += 1;
      syncRequested = false;
      invalidateSync(() => new PersistError('clear', 'CLEARED', 'Synchronization was invalidated by clearStorage'));
      cancelHydration?.(new PersistError('clear', 'CLEARED', 'Hydration was invalidated by clearStorage'));
      clearing += 1;
      return writer.clear().finally(() => { clearing -= 1; });
    },
    getStatus: () => status,
    subscribe: (listener) => {
      if (status.disposed) return () => undefined;
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
