import { Store, type Listener, type Selector, type SelectorListener, type SubscribeOptions } from '@ilokesto/store';

export type CounterState = Readonly<{
  count: number;
  label: string;
}>;

export type CounterAction =
  | Readonly<{ type: 'increment' }>
  | Readonly<{ type: 'rename'; label: string }>;

export class TrackingStore<State> extends Store<State> {
  activeSelectorSubscriptions = 0;
  selectorNotifications = 0;

  override subscribe(listener: Listener): () => void;
  override subscribe<Selection>(selector: Selector<State, Selection>, listener: SelectorListener<Selection>, options?: SubscribeOptions<Selection>): () => void;
  override subscribe<Selection>(...args: [Listener] | [Selector<State, Selection>, SelectorListener<Selection>, SubscribeOptions<Selection>?]): () => void {
    if (args.length === 1) return super.subscribe(args[0]);
    const [selector, listener, options] = args;
    const unsubscribe = super.subscribe(
      selector,
      (nextSelection, previousSelection) => {
        this.selectorNotifications += 1;
        listener(nextSelection, previousSelection);
      },
      options,
    );

    this.activeSelectorSubscriptions += 1;
    return () => {
      this.activeSelectorSubscriptions -= 1;
      unsubscribe();
    };
  }
}

export const initialState: CounterState = {
  count: 1,
  label: 'initial',
};

export const counterReducer = (
  state: CounterState,
  action: CounterAction,
): CounterState => {
  switch (action.type) {
    case 'increment':
      return { ...state, count: state.count + 1 };
    case 'rename':
      return { ...state, label: action.label };
  }
};
