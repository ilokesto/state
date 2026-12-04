import { Store } from '@ilokesto/store';
import { createPersistRuntime } from '../middleware/persist/createPersistRuntime.js';
import { createResource } from './createResource.js';
import type { ResourceResult } from './createResource.js';
import type { Outbox, OutboxOptions, OutboxRecord, OutboxResponse, OutboxState, Records, Batch } from './outbox/types.js';
import { OutboxError, assertOutboxResponse, parseOutboxRecord, resolveOutboxConflict } from './outboxProtocol.js';
import { dispose } from './storeCleanup.js';

export { OutboxError } from './outboxProtocol.js';
export type { Outbox, OutboxOptions, OutboxRecord, OutboxResponse, OutboxState, OutboxContext, OutboxEntry, OutboxResolution } from './outbox/types.js';

function validateDelay(delay: number): number {
  if (!Number.isFinite(delay) || delay < 0 || delay > 2_147_483_647) {
    throw new RangeError('Outbox retry delay must be between 0 and 2147483647');
  }
  return delay;
}

/**
 * @description Own a durable, opt-in, at-least-once outbox. Server-side idempotency is required.
 * One active owner per storage key is required; no cross-tab locking is installed.
 * Rehydrate before enqueueing or flushing. Enqueues validate and clone operations,
 * then save them without sending. Flush processes a finite snapshot sequentially;
 * concurrent flushes share a run, and later enqueues or conflict replacements wait
 * for another flush. Acknowledged or discarded records are removed only after
 * durable storage succeeds. A failure stops the current run.
 * Cancellation retains unacknowledged operations; disposal is terminal and does
 * not delete durable records. Neither going online nor enqueueing starts delivery.
 * @param {OutboxOptions<Operation, Conflict>} options - Persistence, delivery, and explicit conflict policy.
 * @param {string} options.key - Non-empty, outbox-only storage key fixed for this instance; use a distinct key per account.
 * @param {PersistStorageFactory} options.storage - Factory providing durable storage for the queue.
 * @param {(value: unknown) => Operation | null} options.decode - Validates cloned operations during enqueue and restoration; returns null to reject them.
 * @param {(record: OutboxRecord<Operation>, context: OutboxContext) => OutboxResponse<Conflict> | PromiseLike<OutboxResponse<Conflict>>} options.transport - Sends a cloned operation with its idempotency ID and cancellation context; must validate the backend response and return a matching ID.
 * @param {(record: OutboxRecord<Operation>, conflict: Conflict, context: OutboxContext) => OutboxResolution<Operation> | PromiseLike<OutboxResolution<Operation>>} [options.resolve] - Explicitly keeps, discards, or replaces a conflicted operation. Omission behaves as keep, stopping the flush with a CONFLICT error.
 * @param {boolean} [options.online] - Initial delivery permission, defaulting to true; no network listeners are installed.
 * @param {OutboxOptions<Operation, Conflict>['retry']} [options.retry] - Bounded retry policy for transport throws and rejections only; omission allows one attempt per record per flush.
 * @param {number} [options.retry.maxAttempts] - Required when retry is supplied: positive safe-integer attempt limit including the initial attempt.
 * @param {number | ((attempt: number, error: unknown) => number)} [options.retry.delayMs] - Delay before retrying, defaulting to zero; the callback receives the one-based failed attempt and its error. Delays must be finite and between zero and 2147483647 milliseconds.
 * @returns {Outbox<Operation>} Queue controls and observable state for this storage key.
 * - store `ReadableStore<OutboxState<Operation>>` - Read-only observable hydration, online, disposal, queue, and failure state.
 * - rehydrate `() => Promise<void>` - Restores and validates saved records; concurrent calls share restoration, ready calls do nothing, and failed restoration can be retried.
 * - enqueue `(record: OutboxRecord<Operation>) => Promise<void>` - Requires readiness, validates a fresh ID and cloneable operation, and resolves after durable saving without sending.
 * - flush `() => Promise<ResourceResult<void>>` - Delivers a finite snapshot and resolves with success, error, or cancellation; offline or disposed calls are cancelled and unhydrated calls report an error.
 * - cancel `(reason?: unknown) => void` - Aborts active delivery and backoff with the supplied reason, defaulting to an AbortError, while retaining unacknowledged records.
 * - setOnline `(online: boolean) => void` - Updates delivery permission; false cancels delivery, true requires an explicit flush, and calls after disposal throw.
 * - dispose `() => void` - Idempotently stops delivery and releases owned resources without deleting durable operations.
 * @example
 * ```ts
 * // storage, decode, and transport are the application's configured adapters.
 * const outbox = createOutbox({ key: 'account:42:outbox', storage, decode, transport });
 * await outbox.rehydrate();
 * await outbox.enqueue({ id: crypto.randomUUID(), operation });
 * const result = await outbox.flush();
 * if (result.status === 'error') {
 *   console.error('Delivery stopped; retained operations can be retried', result.error);
 * }
 * outbox.dispose();
 * ```
 */
export function createOutbox<Operation, Conflict = unknown>(
  options: OutboxOptions<Operation, Conflict>,
): Outbox<Operation> {
  return new OutboxRuntime(options).api();
}

class OutboxRuntime<Operation, Conflict> {
  private records: Records<Operation> = [];
  private hydration: OutboxState<Operation>['hydration'] = 'idle';
  private online: boolean;
  private disposed = false;
  private error: unknown | null = null;
  private inflight: string | undefined;
  private restoring: Promise<void> | undefined;
  private mutations = Promise.resolve();
  private readonly usedIds = new Set<string>();
  private readonly attempts = new Map<string, number>();
  private readonly failures = new Map<string, unknown>();
  private active: Batch | undefined;
  private readonly persisted = new Store<Records<Operation>>([]);
  private readonly persistence;
  private readonly state: Store<OutboxState<Operation>>;
  private readonly worker;
  private readonly maxAttempts: number;
  private readonly delayMs: number | ((attempt: number, error: unknown) => number);

  private readonly key: string;
  private readonly transport: OutboxOptions<Operation, Conflict>['transport'];
  private readonly resolve: OutboxOptions<Operation, Conflict>['resolve'];
  private readonly decode: OutboxOptions<Operation, Conflict>['decode'];

  constructor(options: OutboxOptions<Operation, Conflict>) {
    const { key, storage, decode, transport, resolve } = options;
    if (typeof key !== 'string' || key.trim().length === 0) {
      throw new TypeError('Outbox requires an explicit non-empty storage key');
    }
    const maxAttempts = options.retry?.maxAttempts ?? 1;
    const delayMs = options.retry?.delayMs ?? 0;
    if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1) {
      throw new RangeError('Outbox maxAttempts must be a positive safe integer');
    }
    if (typeof delayMs === 'number') validateDelay(delayMs);

    this.key = key;
    this.transport = transport;
    this.resolve = resolve;
    this.decode = decode;
    this.maxAttempts = maxAttempts;
    this.delayMs = delayMs;
    this.online = options.online ?? true;
    this.persistence = createPersistRuntime(this.persisted, {
      key, storage,
      decode: (value: unknown): Records<Operation> | null => {
        if (!Array.isArray(value)) return null;
        const decoded = Array.from(value, this.parseRecord);
        if (new Set(decoded.map(record => record.id)).size !== decoded.length) return null;
        return decoded;
      },
      project: (value: Records<Operation>) => value,
      restore: (value: Records<Operation>) => value,
    });
    // An ACK is not published as removed until its explicit storage flush succeeds.
    this.persistence.pause();
    this.state = new Store<OutboxState<Operation>>({
      hydration: this.hydration, online: this.online, disposed: this.disposed, entries: [], error: this.error,
    });
    this.worker = createResource((target: Promise<Records<Operation>>, { signal }) => this.runBatch(target, signal));
  }

  private parseRecord = (value: unknown): OutboxRecord<Operation> =>
    parseOutboxRecord(value, this.decode);

  private publish(): void {
    this.state.set({
      hydration: this.hydration, online: this.online, disposed: this.disposed, error: this.error,
      entries: this.records.map(record => ({
        ...structuredClone(record),
        status: this.inflight === record.id ? 'inflight' : this.failures.has(record.id) ? 'error' : 'pending',
        attempts: this.attempts.get(record.id) ?? 0,
        error: this.failures.get(record.id) ?? null,
      })),
    });
  }
  private assertReady(): void {
    if (this.disposed) throw new OutboxError('DISPOSED', 'Outbox has been disposed');
    if (this.hydration !== 'ready') throw new OutboxError('NOT_READY', 'Rehydrate the outbox first');
  }
  private assertSending(signal: AbortSignal): void {
    signal.throwIfAborted();
    this.assertReady();
    if (!this.online) throw new OutboxError('OFFLINE', 'Outbox is offline');
  }

  private acceptRecords(next: Records<Operation>): void {
    this.records = next;
    for (const record of next) this.usedIds.add(record.id);
    this.error = null;
  }

  private failDelivery(id: string, cause: unknown): void {
    this.inflight = undefined;
    this.failures.set(id, cause);
    this.error = cause;
    this.publish();
  }

  // Serialize read-modify-write transactions, not network calls. ACKs always
  // remove from the newest queue, so concurrent enqueues cannot be overwritten.
  private mutate(update: (current: Records<Operation>) => Records<Operation>): Promise<void> {
    const result = this.mutations.then(async () => {
      this.assertReady();
      const next = update(this.records);
      this.persisted.set(structuredClone(next));
      await this.persistence.flush();
      this.assertReady();
      this.acceptRecords(next);
      this.publish();
    }).catch((cause: unknown) => {
      if (!this.disposed) {
        this.error = cause;
        this.publish();
      }
      throw cause;
    });
    this.mutations = result.then(() => undefined, () => undefined);
    return result;
  }

  private backoff(delay: number, signal: AbortSignal): Promise<void> {
    signal.throwIfAborted();
    return new Promise((complete, reject) => {
      const onAbort = (): void => {
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
        reject(signal.reason);
      };
      const timer = setTimeout(() => {
        signal.removeEventListener('abort', onAbort);
        complete();
      }, delay);
      signal.addEventListener('abort', onAbort, { once: true });
    });
  }

  private async runBatch(target: Promise<Records<Operation>>, signal: AbortSignal): Promise<void> {
    for (const record of await target) {
      this.assertSending(signal);
      // A previous ACK may finish saving after its delivery run was cancelled.
      await this.mutations;
      this.assertSending(signal);
      if (!this.records.some(current => current.id === record.id)) continue;
      try {
        const response = await this.sendWithRetry(record, signal);
        const replacement = await this.validateResponse(record, response, signal);
        await this.applyDelivery(record.id, replacement, signal);
      } catch (cause) {
        if (!signal.aborted && !this.disposed) {
          this.failDelivery(record.id, cause);
        }
        throw cause;
      }
    }
  }

  private async sendWithRetry(record: OutboxRecord<Operation>, signal: AbortSignal): Promise<OutboxResponse<Conflict> | undefined> {
    const { transport, key, delayMs } = this;
    for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
      this.assertSending(signal);
      this.inflight = record.id;
      this.attempts.set(record.id, (this.attempts.get(record.id) ?? 0) + 1);
      this.failures.delete(record.id);
      this.error = null;
      this.publish();
      this.assertSending(signal);
      try {
        return await transport(structuredClone(record), { signal, key });
      } catch (cause) {
        this.assertSending(signal);
        if (attempt === this.maxAttempts) throw cause;
        const delay = validateDelay(typeof delayMs === 'function' ? delayMs(attempt, cause) : delayMs);
        // The policy callback is user code and can cancel or dispose.
        this.assertSending(signal);
        this.failDelivery(record.id, cause);
        this.assertSending(signal);
        await this.backoff(delay, signal);
      }
    }
    return undefined;
  }

  private async validateResponse(
    record: OutboxRecord<Operation>, response: OutboxResponse<Conflict> | undefined, signal: AbortSignal,
  ): Promise<OutboxRecord<Operation> | undefined> {
    this.assertSending(signal);
    assertOutboxResponse(response, record.id);
    if (response.status === 'ack') return undefined;
    const { resolve, key } = this;
    const resolution = resolve
      ? await resolve(structuredClone(record), response.conflict, { signal, key })
      : { action: 'keep' as const };
    this.assertSending(signal);
    return resolveOutboxConflict(resolution, response, this.parseRecord);
  }

  private async applyDelivery(id: string, replacement: OutboxRecord<Operation> | undefined, signal: AbortSignal): Promise<void> {
    this.assertSending(signal);
    await this.mutate(current => {
      this.assertSending(signal);
      if (replacement && this.usedIds.has(replacement.id)) {
        throw new OutboxError('DUPLICATE_ID', 'A replacement requires a fresh operation ID');
      }
      return current.flatMap(item => item.id !== id ? [item] : replacement ? [replacement] : []);
    });
    this.assertSending(signal);
    this.inflight = undefined;
    this.failures.delete(id);
    this.attempts.delete(id);
    this.publish();
  }

  private cancel(reason: unknown = new DOMException('Outbox cancelled', 'AbortError')): void {
    const previous = this.active;
    this.active = undefined;
    this.inflight = undefined;
    previous?.controller.abort(reason);
    // Abort listeners may have started a newer flush; publish its current state.
    if (!this.disposed) this.publish();
  }

  api(): Outbox<Operation> {
    return {
      store: {
        getState: () => this.state.getState(),
        getInitialState: () => this.state.getInitialState(),
        subscribe: this.state.subscribe.bind(this.state),
      },
      rehydrate: () => this.rehydrate(),
      enqueue: input => this.enqueue(input),
      flush: () => this.flush(),
      cancel: reason => this.cancel(reason),
      setOnline: value => this.setOnline(value),
      dispose: () => this.dispose(),
    };
  }

  private rehydrate(): Promise<void> {
    if (this.disposed) return Promise.reject(new OutboxError('DISPOSED', 'Outbox has been disposed'));
    if (this.restoring) return this.restoring;
    if (this.hydration === 'ready') return Promise.resolve();
    this.hydration = 'hydrating';
    this.error = null;
    this.restoring = Promise.resolve().then(async () => {
      if (this.disposed) throw new OutboxError('DISPOSED', 'Outbox has been disposed');
      this.publish();
      if (this.disposed) throw new OutboxError('DISPOSED', 'Outbox has been disposed');
      await this.persistence.rehydrate();
      if (this.disposed) throw new OutboxError('DISPOSED', 'Outbox has been disposed');
      this.acceptRecords(structuredClone(this.persisted.getState()));
      this.hydration = 'ready';
      this.publish();
    }).catch((cause: unknown) => {
      if (!this.disposed) {
        this.hydration = 'error';
        this.error = cause;
        this.publish();
      }
      throw cause;
    }).finally(() => { this.restoring = undefined; });
    return this.restoring;
  }
  private async enqueue(input: OutboxRecord<Operation>): Promise<void> {
    this.assertReady();
    const record = this.parseRecord(input);
    this.assertReady();
    await this.mutate(current => {
      if (this.usedIds.has(record.id)) {
        throw new OutboxError('DUPLICATE_ID', 'Operation IDs must not be reused');
      }
      return [...current, record];
    });
  }
  private flush(): Promise<ResourceResult<void>> {
    if (this.disposed || !this.online) {
      return Promise.resolve({
        status: 'cancelled',
        reason: new OutboxError(this.disposed ? 'DISPOSED' : 'OFFLINE', 'Outbox delivery is disabled'),
      });
    }
    if (this.active) return this.active.promise;
    if (this.hydration !== 'ready') {
      return Promise.resolve({
        status: 'error', error: new OutboxError('NOT_READY', 'Rehydrate the outbox first'),
      });
    }
    const controller = new AbortController();
    // Queue mutations replace the array; retaining its reference is a finite snapshot.
    const target = this.mutations.then(() => this.records);
    const batch: Batch = {
      controller,
      // Publish ownership before invoking user transport/subscribers.
      promise: Promise.resolve().then(() => this.worker.run(target, { signal: controller.signal }))
        .then(result => {
          if (this.active === batch) {
            this.active = undefined;
            this.inflight = undefined;
            if (result.status === 'error') this.error = result.error;
            try {
              this.publish();
            } catch (cause) {
              return { status: 'error' as const, error: cause };
            }
          }
          return result;
        }),
    };
    this.active = batch;
    return batch.promise;
  }
  private setOnline(value: boolean): void {
    if (this.disposed) throw new OutboxError('DISPOSED', 'Outbox has been disposed');
    this.online = value;
    if (!this.online) this.cancel(new OutboxError('OFFLINE', 'Outbox is offline'));
    else this.publish();
  }
  private dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    try {
      this.cancel(new OutboxError('DISPOSED', 'Outbox has been disposed'));
      this.worker.dispose();
    } finally {
      try {
        dispose(this.persisted);
      } finally {
        try {
          this.publish();
        } finally {
          this.usedIds.clear();
          this.attempts.clear();
          this.failures.clear();
          this.records = [];
          this.restoring = undefined;
          this.mutations = Promise.resolve();
        }
      }
    }
  }
}
