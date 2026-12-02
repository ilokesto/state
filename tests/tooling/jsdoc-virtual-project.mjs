import assert from 'node:assert/strict';
import path from 'node:path';
import ts from 'typescript';
import { checkJsdoc } from '../../scripts/check-jsdoc.mjs';

const repository = path.resolve(import.meta.dirname, '../..');
const sourceRoot = path.join(repository, 'tests/fixtures/jsdoc-virtual/src');
const options = {
  strict: true,
  noEmit: true,
  skipLibCheck: true,
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  jsx: ts.JsxEmit.ReactJSX,
  types: ['react'],
};
const baseHost = ts.createCompilerHost(options);
const libraries = new Map();

export function inspect(source, additionalFiles = {}) {
  const files = new Map(Object.entries({ 'api.tsx': source, ...additionalFiles })
    .map(([name, contents]) => [path.join(sourceRoot, name), contents]));
  const host = {
    ...baseHost,
    fileExists: file => files.has(file) || baseHost.fileExists(file),
    readFile: file => files.get(file) ?? baseHost.readFile(file),
    directoryExists: directory => directory.startsWith(sourceRoot) || baseHost.directoryExists(directory),
    getSourceFile(file, languageVersion, onError) {
      if (files.has(file)) {
        return ts.createSourceFile(file, files.get(file), languageVersion, true);
      }
      if (!libraries.has(file)) {
        libraries.set(file, baseHost.getSourceFile(file, languageVersion, onError));
      }
      return libraries.get(file);
    },
  };
  const program = ts.createProgram([...files.keys()], options, host);
  const errors = ts.getPreEmitDiagnostics(program);
  assert.equal(errors.length, 0, errors.map(error => ts.flattenDiagnosticMessageText(error.messageText, '\n')).join('\n'));
  return checkJsdoc(program, { sourceRoot });
}

export const optionsSource = `
interface RequestOptions {
  retry?: { limit: number; strategy?: { fast: boolean } };
  onComplete?: () => void;
  items?: Array<{ id: string }>;
  target?: HTMLElement;
}
/**
 * @description Builds a request with bounded retry behavior.
 * @param {RequestOptions} [options] - Request settings.
 * -- Retry settings apply to temporary failures.
 * @param {{ limit: number; strategy?: { fast: boolean } }} [options.retry] - Retry policy.
 * @param {number} [options.retry.limit] - Retry limit.
 * @param {{ fast: boolean }} [options.retry.strategy] - Retry strategy.
 * @param {boolean} [options.retry.strategy.fast] - Whether immediate retries are allowed.
 * @param {() => void} [options.onComplete] - Completion callback.
 * @param {Array<{ id: string }>} [options.items] - Request items.
 * @param {HTMLElement} [options.target] - Request target.
 * @returns {{ state: { active: boolean } }} Current lifecycle state.
 * - state \`{ active: boolean }\` - Lifecycle flags.
 * : state.active \`boolean\` - Whether work is active.
 * @example
 * const request = createRequest({ retry: { limit: 2 } });
 */
export function createRequest(options: RequestOptions = {}) {
  return { state: { active: Boolean(options.target) } };
}
`;

export const componentsSource = `
import { forwardRef, type HTMLAttributes, type ReactNode } from 'react';
interface SharedProps { active?: boolean }
interface ViewProps extends HTMLAttributes<HTMLDivElement>, SharedProps {
  settings: { label: string };
  children?: ReactNode;
}
function createProxy<T>(base: T): T { return base; }
function BaseView(props: ViewProps) { return <div>{props.settings.label}</div>; }
/**
 * @description Renders a named view with optional activity state.
 * @param {ViewProps} props - Public view properties.
 * @param {boolean} [props.active] - Whether the view is active.
 * @param {{ label: string }} props.settings - Display settings.
 * @param {string} props.settings.label - Display label.
 * @param {ReactNode} [props.children] - Nested content.
 * @returns {ReactNode} The view element.
 * @example
 * <ProxyView settings={{ label: 'Summary' }} />
 */
export const ProxyView = createProxy(BaseView);
/**
 * @description Forwards its element reference while rendering a named view.
 * @param {ViewProps} props - Public view properties.
 * @param {boolean} [props.active] - Whether the view is active.
 * @param {{ label: string }} props.settings - Display settings.
 * @param {string} props.settings.label - Display label.
 * @param {ReactNode} [props.children] - Nested content.
 * @param {React.Ref<HTMLDivElement>} [props.ref] - Forwarded element reference.
 * @returns {ReactNode} The view element.
 * @example
 * <ForwardView settings={{ label: 'Summary' }} />
 */
export const ForwardView = forwardRef<HTMLDivElement, ViewProps>((props, forwardedRef) =>
  <div ref={forwardedRef}>{props.settings.label}</div>);
`;

export const classSource = `
/**
 * @description Tracks a mutable numeric counter.
 * @example
 * const counter = new Counter(1);
 */
export class Counter {
  /**
   * @description Creates a counter with an initial value.
   * @param {number} [initial] - Initial counter value.
   * @example
   * const counter = new Counter();
   */
  constructor(private initial = 0) {}
  private internal() { return 0; }
  protected inheritedHelper() { return 0; }
  #hidden() { return 0; }
  /**
   * @description Adds a value and returns the new counter.
   * @param {number} amount - Increment size.
   * @returns {number} Updated counter.
   * @example
   * new Counter().add(2);
   */
  add(amount: number) { return this.initial += amount; }
  /**
   * @description Resets the counter to its initial state.
   * @example
   * new Counter().reset();
   */
  reset = (): void => { this.initial = 0; };
  /**
   * @description Reports whether a value can be counted.
   * @param {number} candidate - Value to inspect.
   * @returns {boolean} Whether the value is finite.
   * @example
   * Counter.accepts(1);
   */
  static accepts(candidate: number) { return Number.isFinite(candidate); }
}
`;

export const overloadSource = `
/**
 * @description Formats a scalar value with an optional prefix.
 * @param {number | string} value - Value to format.
 * @param {string} [prefix] - Optional text prefix.
 * @returns {string} Formatted text.
 * @example
 * format(1, 'Count: ');
 */
export function format(value: number): string;
export function format(value: string, prefix?: string): string;
export function format(value: number | string, prefix = ''): string { return prefix + value; }
`;

export const tupleSource = `
/**
 * @description Returns the current label and a reset action.
 * @returns {[label: string, actions: { reset: () => void }]} Current label controls.
 * - label \`string\` - Current label.
 * - actions \`{ reset: () => void }\` - Available actions.
 * : 1.reset \`() => void\` - Restores the initial label.
 * @example
 * const [label, actions] = readLabel();
 */
export function readLabel(): [label: string, actions: { reset: () => void }] {
  return ['Ready', { reset() {} }];
}
`;
