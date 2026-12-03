import type { ReadableStore } from '../../../src/index';
import { initialState, TrackingStore } from './helpers';

export function readableSource() {
  const backing = new TrackingStore(initialState);
  const source: ReadableStore<typeof initialState> = {
    getState() { return backing.getState(); },
    getInitialState() { return backing.getInitialState(); },
    subscribe: backing.subscribe.bind(backing),
  };
  return { source, backing };
}

export const selectNestedCount = (state: Readonly<{ count: number }>) => ({ nested: { count: state.count } });
export const equalNestedCount = (previous: ReturnType<typeof selectNestedCount>, next: ReturnType<typeof selectNestedCount>) => previous.nested.count === next.nested.count;
