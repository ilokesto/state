---
"@ilokesto/state": major
---

Replace the public `createStoreFamily(factory, options)` reexport with the `StoreFamily` class. Import `StoreFamily` from State and construct families with `new StoreFamily(factory, options)` (the options argument remains optional). The old factory export is removed; `StoreFamily<Key, Instance>` is now the class instance type, and `StoreFamilyOptions` remains a type export.

This breaking change requires a coordinated release of `@ilokesto/store` that exports the class from `@ilokesto/store/utils` and a corresponding State dependency update.
