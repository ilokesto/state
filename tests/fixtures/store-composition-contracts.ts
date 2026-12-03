import {
  batch, Store, derived, createStoreFamily, withLifecycle,
} from '@ilokesto/state';
import type {
  DerivedOptions, SourceValues, StoreFamily, StoreFamilyOptions,
  ReadableStore, WritableStore, DisposableStore, LifecycleScope, LifecycleStart,
} from '@ilokesto/state';
import * as react from '@ilokesto/state/react';
import * as vue from '@ilokesto/state/vue';
import * as angular from '@ilokesto/state/angular';
import * as solid from '@ilokesto/state/solid';
import * as svelte from '@ilokesto/state/svelte';

const source = new Store({ count: 1, label: 'unchanged' });
const selected: ReadableStore<number> & WritableStore<number> & DisposableStore = derived(source, value => value.count,
  (value, count) => ({ ...value, count }));
const options: DerivedOptions<number> = { equalityFn: Object.is };
const doubled: ReadableStore<number> & DisposableStore = derived(selected, value => value * 2, options);
const tracked = derived(source, value => value.count, { tracking: "shallow", equalityFn: Object.is });
const values: SourceValues<readonly [typeof doubled, typeof tracked]> = [2, 1];
const combined = derived([doubled, tracked] as const, ([twice, count]) => ({ twice, count }));
const start: LifecycleStart = (scope: LifecycleScope) => {
  scope.onCleanup(() => undefined);
};
const familyOptions: StoreFamilyOptions<string, (ReadableStore<{ twice: number; count: number }> & DisposableStore)> = {
  onRemove: (_store, key) => { key.toUpperCase(); },
};
const family: StoreFamily<string, (ReadableStore<{ twice: number; count: number }> & DisposableStore)> =
  createStoreFamily((_key: string) => withLifecycle(combined, start), familyOptions);
const view = family.get('counter');

const useReact = react.bindReadonly(view);
const useVue = vue.bindReadonly(view);
const useAngular = angular.bindReadonly(view);
const useSolid = solid.bindReadonly(view);
const useSvelte = svelte.bindReadonly(view);
useReact().twice.toFixed();
useVue().state.value.twice.toFixed();
useAngular().state().twice.toFixed();
useSolid().state().twice.toFixed();
useSvelte.select(value => value.twice).subscribe(value => value.toFixed());
type Assert<T extends true> = T;
export type ReadonlyBinding = Assert<
  Extract<'set' | 'update' | 'setState' | 'writeOnly', keyof typeof useReact> extends never ? true : false
>;
batch(() => selected.set(3));
void values;
family.dispose();
combined.dispose();
tracked.dispose();
doubled.dispose();
selected.dispose();
