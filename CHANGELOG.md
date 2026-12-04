# @ilokesto/state

## 2.2.1

### Patch Changes

- 97af9f9: Release outbox delivery metadata on disposal without changing the final observable snapshot or deleting durable operations.
- def6363: Release owned middleware and persistence status subscription resources when installation fails, preserving the original error if cleanup also fails.

## 2.2.0

### Minor Changes

- 9796b7e: Migrate to the registry `@ilokesto/store` v3 API while retaining framework adapter writers, reducer dispatch, middleware ordering, persistence restore behavior, and store composition identity. Raw stores now use `new Store`, `set`/`update`, selector-first `subscribe`, and `addMiddleware`. Import composition utilities `derived`, `withLifecycle`, and `createStoreFamily` from State as before; use `derived` in place of `focus` and `trackedDerived`. The removed standalone `memoizeSelector` and obsolete store v2 types are no longer reexported. See the Store v3 migration notes in the README.

## 2.1.2

### Patch Changes

- 0324cdc: Restore callable initial state on DevTools RESET without invoking it as an updater.
- e1ba570: Allow direct updates to `undefined` on reducer-backed stores without invoking the reducer.
- fdf9575: Reduce intermediate collection allocations for entity adapters without a sort comparer while preserving snapshot identity and insertion order.
- e1ba570: Close the logger's console group even when a state update throws.

  Report individual changed object keys even when one of them is named `value`.

- 6785d34: Observe rejected async schema results while retaining synchronous validation rejection and the original error-handler exception.
- e1ba570: Allow primitive initial states in compatible pipe builder chains, matching the runtime behavior.
- ec45383: Release Svelte root and selected subscriptions when initial delivery throws, while preserving synchronous updates made during initial delivery.

## 2.1.1

### Patch Changes

- a55e97a: Document runtime APIs, owned options and return controls in emitted TypeScript declarations.

## 2.1.0

### Minor Changes

- cef8937: Add typed `bindResource` helpers to all five framework adapters, preserving native readonly state and lifecycle cleanup without cancelling borrowed resources. React additionally provides an opt-in `useSuspense` path with stable per-run promises, explicit retry and error-boundary behavior, and idle recovery after cancellation or disposal.
- f805477: Add framework-neutral `createResource`, `createEffect`, and `listenActions` APIs.
  Resources expose read-only discriminated state and latest-wins async execution
  with explicit cancellation outcomes, AbortSignal support, and disposal. Effects
  and explicit action sources support cleanup, async error delivery, and safe
  reentrant lifecycle handling without changing synchronous reducer dispatch.
- 65b23db: Add DevTools options for explicit enablement, detached state/action sanitizers, serialization, and custom replay decoding while preserving `devtools(name)` and its production default.

  Support validated `JUMP_TO_STATE` and `JUMP_TO_ACTION` snapshots without feedback sends, reset the local history baseline, and preserve persistence of accepted jumps. Observe reducer payloads and nested committed snapshots, reject malformed commands, and stop all observation and command handling after disposal.

- 9fb094a: Add an opt-in, framework-neutral durable outbox with explicit account storage keys,
  validated operations, persist-before-send and durable ACK removal, restart recovery,
  observable delivery state, bounded retry/backoff, cancellation, and explicit conflict
  resolution. Delivery is at least once and requires server-side idempotency; no backend
  dependency, automatic key migration, or exactly-once guarantee is introduced.
- 82572ae: Add an opt-in immutable entity adapter with typed IDs, sorted CRUD operations,
  stable no-op snapshots, and selectors on the existing utils entrypoint.
- 412992d: Add opt-in query observer, actor snapshot/event, and typed URL parameter bridges
  to the root and utils exports. Bridges reuse registry store primitives, preserve
  borrowed runtime ownership and snapshot identity, and provide explicit disposal.
  URL state supports injected SSR/browser environments, codecs, defaults,
  push/replace history, and native back/forward synchronization.
- 2e4579a: Add `bindPersistStatus` to React, Vue, Angular, Solid, and Svelte adapters with readonly selectors, custom equality, and subscription-scoped cleanup that never disposes borrowed persistence.
- bf4c00d: Add structured-clone memory persistence and a framework-neutral store test harness with notification-driven waits and explicit cleanup. Correct the bilingual package export reference and document reproducible repository behavior and bundle measurements.
- 75119a8: Add synchronous nested history groups, commit filters, explicit selected-state restoration, pause/resume controls, and reactive history metadata. Support application-defined typed forward/inverse diff strategies alongside default snapshots. Preserve rejected replays, record reentrant user commits independently, and reset history at persistence restoration boundaries.
- 8f5438a: Require registry `@ilokesto/store` 2.1.0 and reexport derived stores, batching,
  writable focus, keyed families, memoized selectors, tracked derivation, and
  subscription lifecycles with their public types. Connect these stores through
  the existing readonly framework bindings without duplicating store primitives.
- 3ff8b78: Add explicit owned and borrowed state scopes and validated, script-safe initial-state transfer factories. Preserve React initial snapshots and separate SSR initialization from persistence rehydration. Document request isolation and framework lifecycle boundaries with real server-to-browser hydration tests.
- 095b285: Add per-selector custom equality and writer-free bindReadonly bindings for React, Vue, Angular, Svelte, and Solid while preserving shallow defaults and writable APIs.
- 5764ddd: Add opt-in external storage synchronization with explicit local-edit conflict policies, injected AsyncStorage and MMKV adapters, and an explicit TTL storage wrapper. Preserve default persistence envelopes and document account-switch cleanup.
- 61ce3d3: Add namespaced debounce/throttle flush, cancel, and pending controls, opt-in quiet-window debounce, and configurable leading/trailing edges while preserving legacy defaults. History now records actual timer commits and cancels pending timer work before synchronous, validated undo/redo. Timer disposal prevents in-flight updater batches from committing afterward; persistence flush remains separate from timer flush.
- edf2e6c: Add opt-in typed persistence projections with explicit restoration, envelope codecs for JSON and cookie storage, and pause/resume/retry controls with save-only debounce. Preserve existing full-state formats, hydration conflicts, call-time flush targets, and ordered clear barriers.

### Patch Changes

- a46ad11: Require Node.js 24.22.1 or newer and use the security-patched 24.22.1 release for development and CI.
- e9ba8d7: Restore the React README quick start to create() and its tuple setter in both languages.
  Keep the quick start focused on React usage without changing APIs.

## 2.0.1

### Patch Changes

- e3b4d79: Rebuild persist around configured storage factories, explicit asynchronous
  rehydration, commit-aware saving, conflict resolution, flush and cleanup. Add JSON,
  cookie and native IndexedDB adapters that preserve structured values and await
  transaction completion.

  This intentionally replaces the previous local/session/cookie options and
  hydration controls. Follow the English or Korean persist migration guide.
  The patch release for this breaking v2 correction is explicitly authorized in
  issue #102. Store gains generic commit observation and immediate replacement;
  state's workspace dependency resolves to the matching Store release at publication.

- f7012d6: Simplify initial-state selection in framework adapters without changing state or reducer creation behavior.
- Updated dependencies [e3b4d79]
  - @ilokesto/store@2.0.1

## 2.0.0

### Major Changes

- dc598b5: Rebuild the shared state foundation with synchronous FIFO commit-snapshot
  notifications, immediate subscription disposal, independent callback registrations,
  and aggregated delivery errors. These are intentional observable changes from
  recursive, fail-fast notification delivery.

  Expose structural ReadableStore and StoreApi contracts, createStore, and explicit
  set/update operations. State now exports framework-neutral construction and
  composition from its root, createReducer handles, and bind/bindReducer entrypoints
  for React, Vue, Solid, Svelte, and Angular. Existing convenience creators share the
  same foundation, and Svelte set now stores callable values without invoking them.
  Reducer results also preserve callable value identity, and handles retain the
  capability types of an explicitly supplied Store.

  Migrate Form, Overlay, and Toast to the new Store construction surface; Modal
  inherits Overlay's updated notification foundation. Preserve framework support,
  middleware ordering, reducer metadata, SSR snapshots, and package capabilities.
  Packed Form verification inherits the root pnpm version so its local Store
  tarball override is honored in isolated consumer projects.

  See the bilingual State advanced migration guide and Store notification semantics.
  Version application and publishing are intentionally left to a later Changesets run.

- 7b19c4d: Preserve `@ilokesto/store`'s `Readonly<T>` contract across the React, Vue, Angular, Svelte, and Solid adapters. Selector inputs, full-state reactive reads, lifecycle-free `readOnly()` results, and Svelte subscriptions expose `Readonly<T>` for object state. Callable state remains exact `T`, preserving arbitrary generic and overloaded signatures; its own-property modifiers remain as declared.

  ### Migration

  Code that mutates object adapter state in a selector, subscription, reactive result, or `readOnly()` result must move that update to the correct writer. Callable state preserves the mutability of its declared own properties.

  For plain state, use an immutable updater through `writeOnly()`, `setState`, or Svelte's `update`:

  ```ts
  counter.writeOnly()((current) => ({ ...current, count: current.count + 1 }));
  ```

  For reducer state, dispatch a typed action. The reducer computes the next state:

  ```ts
  type CounterAction = { readonly type: 'increment' };

  const counter = create(
    (state: { readonly count: number }, action: CounterAction) => {
      switch (action.type) {
        case 'increment':
          return { count: state.count + 1 };
      }
    },
    { count: 0 },
  );

  counter.writeOnly()({ type: 'increment' });
  ```

- c9c06c8: ### Breaking change: React adapter selector comparison switched from deep to shallow

  The React adapter's `useStoreState` now compares selector results with a 1-level shallow comparison (`shallow`, zustand-style) instead of recursive deep comparison (`deepCompare`).

  #### What changed

  - Added `src/core/shared/shallow.ts`: zustand-style shallow comparison covering `Object.is`, `Map` (entries), `Set` (iterator), arrays, plain objects, and `Date` (`getTime()`). Circular-reference safe by design (1-level only).
  - `src/core/React/createUseState.ts`: `deepCompare` removed; `shallow` is now baked into `useStoreState` and always applied. `getSnapshot` and `getServerSnapshot` use separate `createShallowSelector` instances so the cached `prev` snapshot is correctly invalidated when the store or selector identity changes (fixes stale-closure issues during SSR hydration).
  - Removed `src/core/shared/deepCompare.ts`.

  #### Why

  - Deep comparison ran on every render and recursively traversed the whole state; shallow checks one level only.
  - The previous `deepCompare` mishandled `Map`, `Set`, and `Date`, and could stack-overflow on circular references.
  - Aligns with zustand v5's standard shallow-compare pattern.

  #### Migration

  - `useStore(s => s.count)` and `useStore(s => ({ a: s.a, b: s.b }))` keep working — the latter now compares first-level values instead of recursing.
  - Selectors that return **nested objects** are now compared by reference (`Object.is`). If you need stable equality for a derived nested object, memoize the selector result with `useMemo`, or return a primitive (e.g. `useStore(s => s.date.getTime())`).
  - Inline selectors re-create identity every render, which resets `createShallowSelector`'s cache and defeats the optimization. Define selectors at module scope or wrap them in `useCallback`.

  Test coverage: `test/shallow.test.ts` (21 cases) covers primitives, objects, arrays, `Map`, `Set`, `Date`, prototype guards, and circular-reference safety.

- 6bf9a77: ### Breaking change: `adaptor` moved from `@ilokesto/state/utils` to `@ilokesto/state/adaptor`

  `@ilokesto/state/utils` eagerly re-exported `adaptor`, which statically imports `immer`. Because ESM module graphs evaluate eagerly, importing anything from `@ilokesto/state/utils` failed with `ERR_MODULE_NOT_FOUND` for consumers that had not installed the optional `immer` peer. Keeping `adaptor` on `utils` without eager `immer` resolution is impossible in plain ESM without making `adaptor` asynchronous, so `adaptor` now lives on its own subpath.

  #### What changed

  - `@ilokesto/state/utils` no longer exports `adaptor`; it exports only `pipe`, `definePipeableMiddleware`, and pipe types, none of which touch `immer`.
  - New public subpath `@ilokesto/state/adaptor` exports `adaptor` and is the only entry point that resolves `immer`.
  - Added a packed-consumer regression test (`test/utils-import-without-immer.test.ts`) that installs the tarball without `immer` and proves `utils` imports cleanly while `adaptor` fails on `immer` only.

  #### Migration

  ```ts
  // Before
  import { adaptor } from '@ilokesto/state/utils';

  // After
  import { adaptor } from '@ilokesto/state/adaptor';
  ```

  `immer` remains an optional peer dependency: install it only when you use `@ilokesto/state/adaptor`. Consumers of `@ilokesto/state/utils` who never used `adaptor` need no changes; their imports now work without `immer` installed.

### Minor Changes

- 80494ba: ### persist: SSR safety and manual hydration API

  #### What changed

  - `persist` no longer crashes on the server. `readStorageValue` and `getCookie` now return `null` when `window` or `document` is unavailable, so store evaluation is safe in SSR environments (Next.js App Router, Nuxt, etc.).
  - Added `skipHydration` option to all persist config variants (`local`, `cookie`, `session`). When `true`, the store keeps its initial state at creation time instead of eagerly applying the persisted value.
  - Added `store.persist.rehydrate()` to manually trigger hydration from storage. Safe to call once; subsequent calls are no-ops.
  - Added `store.persist.hasHydrated()` to check whether hydration has completed.
  - Added `onRehydrateStorage` option: a factory that receives the current state and returns a callback invoked with the rehydrated state and any error.
  - Eager and manual hydration now share one callback lifecycle. Empty or failed reads preserve the latest live state, hydration errors retain their original identity, and the post callback runs exactly once after `hasHydrated()` becomes `true`.
  - New exported types: `PersistControls`, `PersistStore`, `OnRehydrateStorage`, `OnRehydrateStorageCallback`.
  - `persist` now adds a `@ilokesto/state/persist-controls` capability to the pipe chain.

  #### Why

  - `persist` stores crashed on the server because `localStorage`/`sessionStorage`/`document.cookie` were accessed without an SSR guard.
  - Eager hydration caused React hydration mismatch in SSR frameworks: the server rendered the initial state while the client rendered the persisted value.
  - There was no escape hatch to defer hydration to a client effect, unlike zustand's `skipHydration` + `rehydrate()` pattern.

  #### Migration

  - Existing persist usage (eager hydration) is unchanged — `skipHydration` defaults to `false`.
  - For SSR frameworks like Next.js App Router, pass `skipHydration: true` and call `store.persist.rehydrate()` in a `useEffect`:

    ```ts
    const store = pipe
      .use(persist({ local: 'counter', decode: decodeCounter, skipHydration: true }))
      .create({ count: 0 });

    useEffect(() => {
      store.persist.rehydrate();
    }, []);
    ```

  - The returned store type is now `PersistStore<T>` (extends `Store<T>` with a `persist` property). Existing `Store<T>` annotations still work because `PersistStore<T>` is assignable to `Store<T>`.

- 5d6502f: Export the React adapter's `UseState` and `UseReducer` types from `@ilokesto/state/react`.

  > Migration: No runtime migration is required because this adds type-only exports and leaves JavaScript exports unchanged.

### Patch Changes

- 53d16e2: Correct documentation frontmatter, MDX comments, and table syntax so package-owned content builds in the official monorepo documentation application.
- bb26d48: Point package repository links to the ilokesto organization monorepo and update the fetcher homepage before retiring the legacy repositories.
- 6809a20: Correct the English and Korean middleware documentation to use the builder-only `pipe` API and safe `persist` configuration.
- c9c06c8: Introduce Changesets for automated versioning and changelog management
- a73f7c8: Encode cookie persistence payloads so JSON values containing equals signs and cookie delimiters rehydrate without truncation, while continuing to read legacy raw payloads.
- dc25121: Restore debounce scheduling after a function updater throws during flush.
- 4e0a9b8: Reject invalid `debounce()` wait values before Store or timer setup. Delays must now be finite non-negative milliseconds; `0` remains valid.
- 7729f7c: Preserve public JSDoc in emitted declarations for editor IntelliSense.
- 7797e22: Restore DevTools update reporting after a RESET or ROLLBACK state write fails.
- cdebbb5: Safely reuse an existing Store across reducer adapters by installing one reducer middleware for the same reducer identity and rejecting conflicting reducer registrations before mutation.
- bf20504: Preserve function-valued plain initial state across the React, Vue, Angular, Svelte, and Solid adapters while retaining reducer creation for two-argument calls, including an explicit `undefined` initial state.
- d41199f: Fix logger defaults when options are partial.
- d89d926: Reject `persist` before `debounce` pipe chains so deferred commits are persisted reliably.
- 09ceb7a: Unify plain and reducer selector subscriptions across the React, Vue, Angular, Solid, and Svelte adapters. All adapters now use `Store.subscribeSelector` with shared shallow equality, skip unrelated updates, preserve framework lifecycle cleanup, and retain React's initial-state server snapshot behavior.
- 2a0c717: ### Bug fixes and cleanup

  #### `shallow()` false-positive for RegExp, Error, Promise, and other built-ins

  `shallow()` compared objects with no enumerable own properties (RegExp, Error, Promise, class instances without data fields) via `Object.entries()`, which returns `[]` for these types. Two different references would incorrectly compare as shallow-equal, causing selector subscriptions to skip notifications for states containing these value types.

  - **Fix**: Added a `RegExp` special case (compares `source` and `flags`, matching the existing `Date` pattern). Objects with zero enumerable own properties now fall back to reference equality unless they are plain objects (`Object.prototype` or `null` prototype), preserving the `shallow({}, {}) === true` behavior.
  - **Tests**: 8 new cases in `test/shallow.test.ts`.

  #### `validate` middleware `onError` option

  Validation failures and async schema detection were silently swallowed with only a `console.error`. The `validate` middleware now accepts an optional `onError` callback (defaults to `console.error`). Throw inside `onError` to propagate the error to the caller of `setState`.

  - **Tests**: 3 new cases in `test/pipe-validate.test.ts`.

  #### Other fixes

  - **`debounce` middleware**: replaced `NodeJS.Timeout` with `ReturnType<typeof setTimeout>` for cross-environment type safety.
  - **`persist` cookie writes**: added `path=/` so persisted cookies are visible across all routes.
  - **`persist` error log**: replaced the leftover `Caro-Kann` placeholder with `[@ilokesto/state/persist]`.
  - **`persist` write cache**: removed the unbounded module-level `storageWriteCache` Map. Write deduplication is now per-store-instance via `lastEncodedValue`, eliminating the memory leak for apps with many persisted stores.

  #### Cleanup

  - **`storeCleanup.ts`**: removed the redundant `cleanupEntriesByStore` alias.
  - **`devtools` middleware**: replaced duck-typed `hasInitialState` with `instanceof Store`.
  - **`adaptor.ts`**: translated the Korean inline comment to English.
  - **Adapter dedup**: extracted shared `identity` and `createDispatch` helpers to `core/shared/`, removing duplication across all 5 framework adapters.
  - **`getStore.ts`**: improved `reducerByStore` WeakMap typing from `object` to a function type.
  - **JSDoc**: added JSDoc with `@param`, `@returns`, and `@example` to all public API exports — `create` (5 frameworks), `pipe`, `definePipeableMiddleware`, `adaptor`, `debounce`, `throttle`, `logger`, `validate`, `devtools`, `history`, `persist`, `dispose`, and key types (`UseState`, `UseReducer`, `ReducerAction`, `ReduceFn`, `HistoryControls`, `HistoryOptions`, `PersistControls`).

  #### Docs

  - **selector-semantics**: replaced outdated `deepCompare` references with the current `shallow` comparison table, including RegExp and built-in reference-equality behavior. Updated both EN and KO.
  - **persist**: updated cookie write description to reflect `path=/`. Updated both EN and KO.
  - **validate**: documented the new `onError` option and custom error handling. Updated both EN and KO.
  - **troubleshooting**: verified existing content remains accurate.

  #### Test helper

  - **`MemoryCookieDocument`**: updated the cookie setter to parse cookie attributes (`path`, `max-age`, etc.) and store only the name=value pair, matching real browser behavior.

- Updated dependencies [bb26d48]
- Updated dependencies [dc598b5]
- Updated dependencies [c850635]
- Updated dependencies [f3be972]
  - @ilokesto/store@2.0.0
