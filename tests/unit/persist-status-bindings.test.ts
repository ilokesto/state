import { expect, test } from 'bun:test';
import { createPersistStatusStore } from '../../src/core/shared/createPersistStatusStore';
import { dispose, persist } from '../../src/middleware';
import { pipe } from '../../src/utils/pipe';
import { AsyncMemoryStorage, decodeCounter } from '../fixtures/helpers/persistStorage';
import type { PersistStatus } from '../../src/middleware/persist/Persist';

test.each(['subscribe', 'reconcile', 'unsubscribe', 'reconcile and unsubscribe'] as const)(
  'status bridge: %s failure -> disconnects the acquired local subscription',
  failureStage => {
    const initial: PersistStatus = {
      hydration: 'idle', saving: 'idle', pending: false, paused: false,
      disposed: false, error: null,
    };
    let current = initial;
    let readCount = 0;
    let sourceListener: ((status: PersistStatus) => void) | undefined;
    let cleanupCount = 0;
    let notifications = 0;
    const failure = new Error(failureStage);
    const status = createPersistStatusStore({
      getStatus: () => {
        if (++readCount === 3 && failureStage.startsWith('reconcile')) throw failure;
        return current;
      },
      subscribe: listener => {
        sourceListener = listener;
        if (failureStage === 'subscribe') throw failure;
        return () => {
          cleanupCount++;
          if (failureStage.endsWith('unsubscribe')) throw new Error('unsubscribe failed');
        };
      },
    });

    const subscribe = () => status.subscribe(() => { notifications++; });
    if (failureStage === 'unsubscribe') {
      const stop = subscribe();
      expect(stop).toThrow('unsubscribe failed');
    } else if (failureStage === 'reconcile and unsubscribe') {
      try {
        subscribe();
        throw new Error('Expected subscription to fail');
      } catch (error) {
        expect(error).toBeInstanceOf(AggregateError);
        expect((error as AggregateError).cause).toBe(failure);
      }
    } else {
      expect(subscribe).toThrow(failure);
    }

    // Even a faulty source that keeps its callback can no longer notify the view.
    current = { ...initial, pending: true };
    sourceListener?.(current);
    expect(cleanupCount).toBe(failureStage === 'subscribe' ? 0 : 1);
    expect(notifications).toBe(0);
  },
);

test('status bridge: hydration listener commits reentrantly -> full and selected views retain current pending state', async () => {
  const storage = new AsyncMemoryStorage();
  const store = pipe.use(persist({ key: 'counter', storage: () => storage, decode: decodeCounter }))
    .create({ count: 0 });
  store.persist.pause();
  let edited = false;
  const stopWriter = store.persist.subscribe(snapshot => {
    if (snapshot.hydration === 'hydrated' && !edited) {
      edited = true;
      store.set({ count: 1 });
    }
  });
  const status = createPersistStatusStore(store.persist);
  let full = status.getState();
  let pending = full.pending;
  const stopFull = status.subscribe(value => value, value => { full = value; });
  const stopPending = status.subscribe(value => value.pending, value => { pending = value; });

  await store.persist.rehydrate();

  expect(store.getState()).toEqual({ count: 1 });
  expect(store.persist.getStatus().pending).toBe(true);
  expect(full).toBe(store.persist.getStatus());
  expect(pending).toBe(true);
  stopFull();
  stopPending();
  stopWriter();
  dispose(store);
});

test('status bridge: independent subscriptions -> reconnects at current status without owning persistence', async () => {
  const storage = new AsyncMemoryStorage();
  const store = pipe.use(persist({ key: 'counter', storage: () => storage, decode: decodeCounter }))
    .create({ count: 0 });
  const status = createPersistStatusStore(store.persist);
  const initial = status.getInitialState();
  let notifications = 0;
  const stop = status.subscribe(() => { notifications++; });
  const pending: boolean[] = [];
  const stopSelection = status.subscribe(state => state.pending, next => pending.push(next));

  await store.persist.rehydrate();
  store.persist.pause();
  store.set({ count: 1 });
  stop();
  const stoppedNotifications = notifications;
  await store.persist.flush();
  stopSelection();
  store.set({ count: 2 });
  const reconnected: boolean[] = [];
  const stopReconnected = status.subscribe(state => state.pending, next => reconnected.push(next));
  await store.persist.flush();
  stopReconnected();

  expect(notifications).toBe(stoppedNotifications);
  expect(pending).toEqual([true, false]);
  expect(reconnected).toEqual([false]);
  expect(status.getInitialState()).toBe(initial);
  expect(status.getState()).toBe(store.persist.getStatus());
  expect(status.getState().disposed).toBe(false);
  dispose(store);
});
