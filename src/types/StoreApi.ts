import type { ReadableStore as SnapshotStore, SubscribableStore, WritableStore } from '@ilokesto/store';

/** A store exposing both snapshots and subscriptions. */
export type ReadableStore<T> = SnapshotStore<T> & SubscribableStore<T>;

/** A store exposing snapshots, subscriptions and writes. */
export type StoreApi<T> = ReadableStore<T> & WritableStore<T>;
