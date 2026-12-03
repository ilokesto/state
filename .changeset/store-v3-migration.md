---
"@ilokesto/state": minor
---

Migrate to the registry `@ilokesto/store` v3 API while retaining framework adapter writers, reducer dispatch, middleware ordering, persistence restore behavior, and store composition identity. Raw stores now use `new Store`, `set`/`update`, selector-first `subscribe`, and `addMiddleware`. Import composition utilities `derived`, `withLifecycle`, and `createStoreFamily` from State as before; use `derived` in place of `focus` and `trackedDerived`. The removed standalone `memoizeSelector` and obsolete store v2 types are no longer reexported. See the Store v3 migration notes in the README.
