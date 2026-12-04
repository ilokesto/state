import type { ReadableStore } from '../../types/StoreApi.js';
import type { PersistStorageFactory } from '../../middleware/persist/storage/PersistStorage.js';
import type { ResourceResult } from '../createResource.js';

/** An application-assigned, globally unique idempotency key and its immutable operation. */
export type OutboxRecord<Operation> = {
  /** Non-empty operation ID; must not be reused, even after acknowledgement. */
  readonly id: string;
  /** Structured-cloneable payload accepted by the configured decoder. */
  readonly operation: Operation;
};

/** The transport must validate its backend response before returning this protocol. */
export type OutboxResponse<Conflict = unknown> =
  | {
    /** Confirms successful processing of the exact operation ID. */
    readonly status: 'ack';
    /** ID of the operation acknowledged by the backend. */
    readonly id: string
  }
  | {
    /** Reports a conflict requiring explicit resolution. */
    readonly status: 'conflict';
    /** ID of the operation that encountered the conflict. */
    readonly id: string;
    /** Backend conflict details supplied to the resolver. */
    readonly conflict: Conflict
  };

export type OutboxContext = {
  /** Delivery cancellation signal; transport and resolver should honor it. */
  readonly signal: AbortSignal;
  /** Fixed for this instance, including after an account change elsewhere. */
  readonly key: string;
};

/** No implicit last-write-wins: replacement is a new operation with a fresh ID. */
export type OutboxResolution<Operation> =
  | {
    /** Retains the operation and stops the flush with a CONFLICT error. */
    readonly action: 'keep'
  }
  | {
    /** Durably removes the conflicted operation without replacing it. */
    readonly action: 'discard'
  }
  | {
    /** Durably substitutes a new operation, delivered by a later flush. */
    readonly action: 'replace';
    /** Valid replacement with a fresh, previously unused ID. */
    readonly record: OutboxRecord<Operation>
  };

export type OutboxOptions<Operation, Conflict = unknown> = {
  /** Required, outbox-only storage key; use a separate key for each account. */
  readonly key: string;
  /** Storage factory used to restore and durably save the queue. */
  readonly storage: PersistStorageFactory;
  /** Validate a structured-cloneable operation at enqueue and restoration. */
  readonly decode: (value: unknown) => Operation | null;
  /** Sends a cloned record and returns a validated response matching its ID. */
  readonly transport: (
    record: OutboxRecord<Operation>, context: OutboxContext,
  ) => OutboxResponse<Conflict> | PromiseLike<OutboxResponse<Conflict>>;
  /** Explicit conflict policy; omission retains the record and stops delivery. */
  readonly resolve?: (
    record: OutboxRecord<Operation>, conflict: Conflict, context: OutboxContext,
  ) => OutboxResolution<Operation> | PromiseLike<OutboxResolution<Operation>>;
  /** Defaults to true. No browser events or network listeners are installed. */
  readonly online?: boolean;
  /** Only transport throws/rejections retry; omitted means one attempt per flush. */
  readonly retry?: {
    /** Positive safe-integer attempt limit per record in each flush, including the initial attempt. */
    readonly maxAttempts: number;
    /** Failed attempt is one-based. Defaults to zero; never an unbounded policy. */
    readonly delayMs?: number | ((attempt: number, error: unknown) => number);
  };
};

export type OutboxEntry<Operation> = OutboxRecord<Operation> & {
  /** Whether the retained record is awaiting delivery, being sent, or has failed. */
  readonly status: 'pending' | 'inflight' | 'error';
  /** Attempts in this instance, reset on restart. */
  readonly attempts: number;
  /** Most recent delivery failure for this record, or null when none is recorded. */
  readonly error: unknown | null;
};

export type OutboxState<Operation> = {
  /** Restoration lifecycle; mutations and delivery require the ready state. */
  readonly hydration: 'idle' | 'hydrating' | 'ready' | 'error';
  /** Explicit delivery permission, independent of browser network detection. */
  readonly online: boolean;
  /** Whether terminal cleanup has begun. */
  readonly disposed: boolean;
  /** Retained records in delivery order, with in-memory delivery metadata. */
  readonly entries: ReadonlyArray<OutboxEntry<Operation>>;
  /** Most recently published queue or delivery failure, or null when cleared. */
  readonly error: unknown | null;
};

export type Outbox<Operation> = {
  /** Read-only observable queue state, including restoration and delivery status. */
  readonly store: ReadableStore<OutboxState<Operation>>;
  /** Restores durable records; concurrent calls share restoration and failures may be retried. */
  readonly rehydrate: () => Promise<void>;
  /** Resolves only after the validated record has been durably saved. Does not send. */
  readonly enqueue: (record: OutboxRecord<Operation>) => Promise<void>;
  /** Sends a finite snapshot after earlier enqueues settle. Concurrent calls share a run. */
  readonly flush: () => Promise<ResourceResult<void>>;
  /** Stops delivery/backoff, retaining unacknowledged operations for a later flush. */
  readonly cancel: (reason?: unknown) => void;
  /** Going offline cancels delivery; going online requires an explicit flush. */
  readonly setOnline: (online: boolean) => void;
  /** Terminal, scoped cleanup. Does not delete durable operations. */
  readonly dispose: () => void;
};

export type Records<Operation> = ReadonlyArray<OutboxRecord<Operation>>;
export type Batch = { readonly controller: AbortController; readonly promise: Promise<ResourceResult<void>> };
