import { expect, test } from 'bun:test';

import { restoreBrowserGlobal } from '../fixtures/helpers/browserFakes';
import { devtools, dispose } from '../../src/middleware';
import { pipe } from '../../src/utils/pipe';
import { definePipeableMiddleware } from '../../src/utils/pipe/metadata';
import { Store } from '@ilokesto/store';
import { registerStoreCleanup } from '../../src/lib/storeCleanup';
import { runWithStoreActionMetadata } from '../../src/lib/actionMetadata';

type CounterState = {
  readonly count: number;
};

const failureMetadata = {
  id: 'test/failure', adds: [], requires: [], before: [], after: [],
  conflicts: [], duplicate: 'reject',
} as const;

test('DevTools: synchronous extension setup and disposal -> initializes before observation, observes messages before middleware, and stops observing before unsubscribe', () => {
  const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const store = new Store(0);
  const events: string[] = [];
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { __REDUX_DEVTOOLS_EXTENSION__: {
      connect: () => ({
        init: (state: number) => {
          events.push(`init:${state}`);
          if (events.length === 1) store.set(1);
        },
        send: (action: string, state: number) => events.push(`send:${action}:${state}`),
        subscribe: (listener: (message: unknown) => void) => {
          events.push('subscribe');
          runWithStoreActionMetadata(store, { type: 'setup' }, () => {
            listener({ type: 'DISPATCH', payload: { type: 'RESET' } });
          });
          return () => {
            events.push('unsubscribe');
            listener({ type: 'DISPATCH', payload: { type: 'RESET' } });
            store.set(3);
          };
        },
      }),
    } },
  });

  try {
    devtools('ordered')(store);
    runWithStoreActionMetadata(store, { type: 'edit' }, () => store.set(2));
    dispose(store);

    expect(events).toEqual([
      'init:0',
      'subscribe',
      'send:ordered:anonymous action:0',
      'init:0',
      'send:ordered:edit:2',
      'unsubscribe',
    ]);
    expect(store.getState()).toBe(3);
  } finally {
    restoreBrowserGlobal('window', windowDescriptor);
  }
});

test('pipe.create: failed middleware installation -> disposes only its original store', () => {
  const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const calls: string[] = [];
  const external = new Store(0);
  registerStoreCleanup(external, () => calls.push('external'));
  const failure = new Error('installation failed');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { __REDUX_DEVTOOLS_EXTENSION__: {
      connect: ({ name }: { name: string }) => ({
        init: () => undefined,
        send: () => undefined,
        subscribe: () => () => {
          calls.push(name);
          if (name === 'cleanup-failure') throw new Error('unsubscribe failed');
        },
      }),
    } },
  });
  const throwing = definePipeableMiddleware(<T>(_store: Store<T>): Store<T> => { throw failure; }, failureMetadata);
  const throwingWithCleanup = definePipeableMiddleware(<T>(store: Store<T>): Store<T> => {
    registerStoreCleanup(store, () => calls.push('last cleanup'));
    throw failure;
  }, failureMetadata);
  const invalid = definePipeableMiddleware(<T>(_store: Store<T>): Store<T> => undefined as unknown as Store<T>, failureMetadata);
  const replace = definePipeableMiddleware(<T>(_store: Store<T>): Store<T> => external as unknown as Store<T>, {
    ...failureMetadata, id: 'test/replace',
  } as const);
  const independent = pipe.use(devtools('independent')).create(0);

  try {
    expect(() => pipe.use(devtools('throw')).use(throwing).create(0)).toThrow(failure);
    expect(() => pipe.use(devtools('invalid')).use(invalid).create(0)).toThrow('Pipe middleware must return a Store');
    expect(() => pipe.use(devtools('replacement')).use(replace).use(throwing).create(0)).toThrow(failure);
    try {
      pipe.use(devtools('cleanup-failure')).use(throwingWithCleanup).create(0);
      throw new Error('Expected creation to fail');
    } catch (error) {
      expect(error).toBeInstanceOf(AggregateError);
      expect((error as AggregateError).cause).toBe(failure);
    }
    expect(calls).toEqual(['throw', 'invalid', 'replacement', 'cleanup-failure', 'last cleanup']);
    dispose(independent);
    dispose(external);
    expect(calls).toEqual(['throw', 'invalid', 'replacement', 'cleanup-failure', 'last cleanup', 'independent', 'external']);
  } finally {
    restoreBrowserGlobal('window', windowDescriptor);
  }
});

test('DevTools: extension subscribe throws on a borrowed store -> releases only acquired subscriptions', () => {
  const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const store = new Store(0);
  let stopped = 0;
  let externalCleanup = 0;
  let sent = 0;
  const failure = new Error('subscribe failed');
  registerStoreCleanup(store, () => { externalCleanup++; });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { __REDUX_DEVTOOLS_EXTENSION__: {
      connect: () => ({
        init: () => undefined,
        send: () => { sent++; },
        subscribe: () => { throw failure; },
        unsubscribe: () => { stopped++; },
      }),
    } },
  });

  try {
    expect(() => devtools('borrowed')(store)).toThrow(failure);
    store.set(1);
    expect(stopped).toBe(1);
    expect(sent).toBe(0);
    expect(externalCleanup).toBe(0);
    dispose(store);
    expect(stopped).toBe(1);
    expect(externalCleanup).toBe(1);
  } finally {
    restoreBrowserGlobal('window', windowDescriptor);
  }
});

test('Given multiple DevTools listeners on separate Stores, when Stores are disposed, then each listener unsubscribes once and failures do not skip later cleanup', () => {
  // Given
  const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const unsubscribeCalls: string[] = [];
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      __REDUX_DEVTOOLS_EXTENSION__: {
        connect: ({ name }: { readonly name: string }) => ({
          init: () => undefined,
          send: () => undefined,
          subscribe: () => () => {
            unsubscribeCalls.push(name);
            if (name === 'first') {
              throw new Error('first unsubscribe failed');
            }
          },
        }),
      },
    },
  });
  const firstStore = pipe.use(devtools('first')).create<CounterState>({ count: 0 });
  const independentStore = pipe.use(devtools('independent')).create<CounterState>({ count: 0 });

  try {
    // When
    expect(() => dispose(firstStore)).toThrow(AggregateError);
    dispose(independentStore);

    // Then
    expect(unsubscribeCalls).toEqual(['first', 'independent']);
  } finally {
    restoreBrowserGlobal('window', windowDescriptor);
  }
});

test('Given pipe-created DevTools stores, when one Store is disposed, then its cleanup is isolated and idempotent', () => {
  // Given
  const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const unsubscribeCalls: string[] = [];
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      __REDUX_DEVTOOLS_EXTENSION__: {
        connect: ({ name }: { readonly name: string }) => ({
          init: () => undefined,
          send: () => undefined,
          subscribe: () => () => unsubscribeCalls.push(name),
        }),
      },
    },
  });

  try {
    const first = pipe.use(devtools('pipe-first')).create<CounterState>({ count: 0 });
    const second = pipe.use(devtools('pipe-second')).create<CounterState>({ count: 0 });

    // When
    dispose(first);
    dispose(first);

    // Then
    expect(unsubscribeCalls).toEqual(['pipe-first']);

    // When
    dispose(second);

    // Then
    expect(unsubscribeCalls).toEqual(['pipe-first', 'pipe-second']);
  } finally {
    restoreBrowserGlobal('window', windowDescriptor);
  }
});
