import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  classSource, componentsSource, inspect, optionsSource, overloadSource, tupleSource,
} from './jsdoc-virtual-project.mjs';

const repository = path.resolve(import.meta.dirname, '../..');

test('checkJsdoc: owned nested objects and optional ancestors -> accepts complete docs without expanding external surfaces', () => {
  const diagnostics = inspect(optionsSource);

  assert.deepEqual(diagnostics, []);
});

for (const [scenario, before, after, code] of [
  ['a missing nested field', ' * @param {number} [options.retry.limit] - Retry limit.\n', '', 'PARAM_MISSING'],
  ['a renamed public parameter', 'createRequest(options: RequestOptions = {})', 'createRequest(settings: RequestOptions = {})', 'PARAM_MISSING'],
  ['an optional ancestor without brackets', '[options.retry.limit]', 'options.retry.limit', 'PARAM_OPTIONAL'],
  ['an invented field', '[options.retry.limit]', '[options.retry.maximum]', 'PARAM_UNKNOWN'],
  ['a missing parameter type', '{number} [options.retry.limit]', '[options.retry.limit]', 'PARAM_TYPE'],
  ['a missing description tag', '@description', '@summary', 'DESCRIPTION'],
  ['a missing example tag', '@example', '@usage', 'EXAMPLE'],
  ['a single-dash parameter sublist', '-- Retry settings', '- Retry settings', 'PARAM_SUBLIST'],
  ['a missing return type', '@returns {{ state: { active: boolean } }}', '@returns', 'RETURN_TYPE'],
  ['a missing nested return member', ' * : state.active `boolean` - Whether work is active.\n', '', 'RETURN_MEMBER_MISSING'],
  ['a wrong nested return marker', ': state.active', '- state.active', 'RETURN_MEMBER_FORMAT'],
  ['an invented return member', ': state.active', ': state.finished', 'RETURN_MEMBER_UNKNOWN'],
]) {
  test(`checkJsdoc: ${scenario} -> rejects the changed contract`, () => {
    let source = optionsSource.replace(before, after);
    if (scenario === 'a renamed public parameter') {
      source = source.replace('Boolean(options.target)', 'Boolean(settings.target)');
    }

    const diagnostics = inspect(source);

    assert.ok(diagnostics.some(diagnostic => diagnostic.code === code), JSON.stringify(diagnostics));
  });
}

test('checkJsdoc: newly added nested signature field -> requires documentation without a manifest update', () => {
  const source = optionsSource.replace('limit: number; strategy?', 'limit: number; delay?: number; strategy?');

  const diagnostics = inspect(source);

  assert.ok(diagnostics.some(diagnostic => diagnostic.code === 'PARAM_MISSING' && diagnostic.message.includes('options.retry.delay')));
});

test('checkJsdoc: proxy and forwardRef values -> uses public props and owned inherited fields', () => {
  const diagnostics = inspect(componentsSource);

  assert.deepEqual(diagnostics, []);
});

test('checkJsdoc: a hidden forwardRef callback argument in docs -> rejects it as a public parameter', () => {
  const source = componentsSource.replace('[props.ref]', '[forwardedRef]');

  const diagnostics = inspect(source);

  assert.ok(diagnostics.some(diagnostic => diagnostic.code === 'PARAM_UNKNOWN' && diagnostic.message.includes('forwardedRef')));
});

test('checkJsdoc: callable aliases of external functions -> checks aliased public signature', () => {
  const source = `
import { useEffect, useLayoutEffect } from 'react';
/**
 * @description Selects an effect suitable for the current rendering environment.
 * @param {React.EffectCallback} effect - Effect setup callback.
 * @param {React.DependencyList} [deps] - Effect dependencies.
 * @example
 * useSafeEffect(() => subscribe(), []);
 */
export const useSafeEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
`;

  const diagnostics = inspect(source);

  assert.deepEqual(diagnostics, []);
  assert.ok(inspect(source.replace(' * @param {React.DependencyList} [deps] - Effect dependencies.\n', ''))
    .some(diagnostic => diagnostic.code === 'PARAM_MISSING' && diagnostic.message.includes('deps')));
});

test('checkJsdoc: a public class with own methods and a constructor -> covers public members and skips private helpers', () => {
  const diagnostics = inspect(classSource);

  assert.deepEqual(diagnostics, []);
});

test('checkJsdoc: a new own class method -> discovers missing docs', () => {
  const source = classSource.replace('private internal()', 'public internal()');

  const diagnostics = inspect(source);

  assert.ok(diagnostics.some(diagnostic => diagnostic.code === 'JSDOC_MISSING' && diagnostic.message.includes('Counter.internal')));
});

test('checkJsdoc: public accessors -> checks getter returns and setter parameters', () => {
  const source = classSource.replace(
    '  private internal() { return 0; }',
    `  /**
   * @description Reads the current counter value.
   * @returns {number} Current count.
   * @example
   * const count = new Counter().value;
   */
  get value() { return this.initial; }
  /**
   * @description Replaces the current counter value.
   * @param {number} value - New counter value.
   * @example
   * const counter = new Counter(); counter.value = 3;
   */
  set value(value: number) { this.initial = value; }`,
  );

  assert.deepEqual(inspect(source), []);
  assert.ok(inspect(source.replace('   * @returns {number} Current count.\n', ''))
    .some(diagnostic => diagnostic.code === 'RETURN_MISSING'));
  assert.ok(inspect(source.replace('   * @param {number} value - New counter value.\n', ''))
    .some(diagnostic => diagnostic.code === 'PARAM_MISSING'));
});

test('checkJsdoc: overloaded functions -> checks all public signatures using one shared block', () => {
  const diagnostics = inspect(overloadSource);

  assert.deepEqual(diagnostics, []);
});

test('checkJsdoc: a new parameter on a public overload -> detects signature drift', () => {
  const source = overloadSource
    .replace('value: string, prefix?: string', 'value: string, prefix?: string, suffix?: string')
    .replace("value: number | string, prefix = ''", "value: number | string, prefix = '', suffix = ''");

  const diagnostics = inspect(source);

  assert.ok(diagnostics.some(diagnostic => diagnostic.code === 'PARAM_MISSING' && diagnostic.message.includes('suffix')));
});

test('checkJsdoc: labeled tuple returns -> requires each slot and nested owned member', () => {
  const diagnostics = inspect(tupleSource);

  assert.deepEqual(diagnostics, []);
  assert.ok(inspect(tupleSource.replace(' * - label `string` - Current label.\n', ''))
    .some(diagnostic => diagnostic.code === 'RETURN_MEMBER_MISSING'));
});

test('checkJsdoc: a new export in a non-barrel source file -> discovers it while skipping type-only symbols and constants', () => {
  const diagnostics = inspect(`
export type Callback = () => void;
export interface Callable { (): void }
export const VERSION = '1.3.0';
const privateHelper = () => 1;
`, { 'new-api.ts': 'export const undocumented = () => 1;' });

  assert.deepEqual(diagnostics.map(diagnostic => diagnostic.code), ['JSDOC_MISSING']);
  assert.ok(diagnostics[0].file.endsWith('new-api.ts'));
});

test('checkJsdoc: re-exported and locally aliased implementations -> checks the implementation once', () => {
  const source = optionsSource.replace('export function createRequest', 'function createRequest')
    + '\nexport { createRequest as request };';

  const diagnostics = inspect(source, { 'index.ts': "export { request } from './api';" });

  assert.deepEqual(diagnostics, []);
  assert.equal(inspect(source.replace('@description', '@summary'), { 'index.ts': "export { request } from './api';" })
    .filter(diagnostic => diagnostic.code === 'DESCRIPTION').length, 1);
});

test('checkJsdoc: cyclic owned fields and generic values -> checks finite fields without infinite expansion', () => {
  const source = `
interface Options<T> { value: T; next?: Options<T> }
/**
 * @description Reads a value from a linked configuration.
 * @param {Options<T>} options - Linked configuration.
 * @param {T} options.value - Stored value.
 * @param {Options<T>} [options.next] - Next configuration.
 * @returns {T} Stored value.
 * @example
 * readValue({ value: 1 });
 */
export function readValue<T>(options: Options<T>): T { return options.value; }
`;

  const diagnostics = inspect(source);

  assert.deepEqual(diagnostics, []);
});

test('checkJsdoc: destructured ordinary and component parameters -> accepts meaningful roots and canonical props', () => {
  const source = `
interface Options { count: number }
/**
 * @description Reads a configured count.
 * @param {Options} options - Count configuration.
 * @param {number} options.count - Configured count.
 * @returns {number} Current count.
 * @example
 * readCount({ count: 2 });
 */
export function readCount({ count }: Options) { return count; }
/**
 * @description Renders a configured count.
 * @param {Options} props - Counter properties.
 * @param {number} props.count - Rendered count.
 * @returns {React.ReactNode} Counter element.
 * @example
 * <Counter count={2} />
 */
export function Counter({ count }: Options) { return <div>{count}</div>; }
`;

  const diagnostics = inspect(source);

  assert.deepEqual(diagnostics, []);
});

test('checkJsdoc: callable return controls -> validates owned properties without expanding native functions', () => {
  const source = `
interface Controlled {
  (): void;
  cancel(): void;
  flush(): number | undefined;
}
/**
 * @description Creates a callback with explicit cancellation and flushing.
 * @example
 * const callback = createControlled(); callback.cancel();
 * @returns {Controlled} A controlled callback containing:
 * - cancel \`() => void\` - Cancels pending work.
 * - flush \`() => number | undefined\` - Flushes pending work.
 */
export function createControlled(): Controlled {
  return Object.assign(() => {}, { cancel() {}, flush() { return 1; } });
}`;

  assert.deepEqual(inspect(source), []);
  assert.ok(inspect(source.replace(' * - cancel \`() => void\` - Cancels pending work.\n', ''))
    .some(diagnostic => diagnostic.code === 'RETURN_MEMBER_MISSING'));
  assert.ok(inspect(source.replace(' * - cancel \`() => void\`', ' * - reset \`() => void\`'))
    .some(diagnostic => diagnostic.code === 'RETURN_MEMBER_UNKNOWN'));
});

test('checkJsdoc: unique-symbol callable metadata -> uses stable names and requires nested owned fields', () => {
  const source = `
declare const metadata: unique symbol;
interface Middleware {
  (): void;
  readonly [metadata]: { readonly controls: readonly [{ cancel(): void }] };
}
/**
 * @description Creates middleware carrying explicit cancellation metadata.
 * @returns {Middleware} Callable middleware and its composition metadata.
 * - metadata \`Middleware[typeof metadata]\` - Composition metadata.
 * : metadata.controls \`readonly [{ cancel(): void }]\` - Supplied control descriptors.
 * : metadata.controls.0 \`{ cancel(): void }\` - Cancellation descriptor.
 * : metadata.controls.0.cancel \`() => void\` - Cancels pending work.
 * @example
 * const middleware = createMiddleware(); middleware();
 */
export function createMiddleware(): Middleware {
  return Object.assign(() => {}, { [metadata]: { controls: [{ cancel() {} }] as const } });
}
`;

  assert.deepEqual(inspect(source), []);
  const missing = inspect(source.replace(' * : metadata.controls.0.cancel \`() => void\` - Cancels pending work.\n', ''));
  assert.ok(missing.some(diagnostic => diagnostic.code === 'RETURN_MEMBER_MISSING'
    && diagnostic.message.includes('metadata.controls.0.cancel')));
  const invented = inspect(source.replace(': metadata.controls.0.cancel', ': metadata.controls.0.flush'));
  assert.ok(invented.some(diagnostic => diagnostic.code === 'RETURN_MEMBER_UNKNOWN'));
});

test('checkJsdoc CLI: a selected worktree and current directory -> checks that source root and returns failing status', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'utilinent-jsdoc-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'src'));
  await writeFile(path.join(root, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { strict: true, noEmit: true, types: [] },
    include: ['src'],
  }));
  await writeFile(path.join(root, 'src/api.ts'), 'export const missingDocs = () => 1;');
  const script = path.join(repository, 'scripts/check-jsdoc.mjs');

  const selected = spawnSync(process.execPath, [script, root], { encoding: 'utf8' });
  const current = spawnSync(process.execPath, [script], { cwd: root, encoding: 'utf8' });
  const project = spawnSync(process.execPath, [script, '--project', path.join(root, 'tsconfig.json')], { encoding: 'utf8' });

  for (const result of [selected, current, project]) {
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /\[JSDOC_MISSING\]/);
    assert.match(result.stderr, /missingDocs/);
  }
});
