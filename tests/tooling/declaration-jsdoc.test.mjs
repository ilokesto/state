import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import ts from 'typescript';

const repository = path.resolve(import.meta.dirname, '../..');
const publicDeclarations = [
  { exportName: 'create', relativePath: 'core/React/index.d.ts' },
  { exportName: 'create', relativePath: 'core/Vue/index.d.ts' },
  { exportName: 'create', relativePath: 'core/Angular/index.d.ts' },
  { exportName: 'create', relativePath: 'core/Svelte/index.d.ts' },
  { exportName: 'create', relativePath: 'core/Solid/index.d.ts' },
  { exportName: 'persist', relativePath: 'middleware/persist/index.d.ts' },
  { exportName: 'definePipeableMiddleware', relativePath: 'utils/pipe/metadata.d.ts' },
  { exportName: 'throttle', relativePath: 'middleware/throttle.d.ts' },
  { exportName: 'adaptor', relativePath: 'utils/adaptor.d.ts' },
];

async function checkDeclarationDocs(root) {
  const files = (await readdir(root, { recursive: true }))
    .filter(file => file.endsWith('.d.ts')).sort();
  const discovered = new Set();
  for (const file of files) {
    const source = ts.createSourceFile(file, await readFile(path.join(root, file), 'utf8'),
      ts.ScriptTarget.Latest, true);
    assert.equal(source.parseDiagnostics.length, 0, `${file}: invalid declaration syntax`);
    const symbols = new Map();
    for (const declaration of source.statements) {
      if (!(ts.isFunctionDeclaration(declaration) || ts.isClassDeclaration(declaration)) ||
        !declaration.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword)) {
        continue;
      }
      const name = declaration.name?.text ?? 'default';
      const signatures = symbols.get(name) ?? [];
      signatures.push(declaration);
      symbols.set(name, signatures);
    }
    for (const [name, signatures] of symbols) {
      discovered.add(name);
      const documented = signatures.map(signature => ts.getJSDocTags(signature))
        .filter(tags => tags.length > 0);
      const required = ['description', 'example'];
      assert.ok(documented.some(tags => required.every(requiredTag =>
        tags.some(tag => tag.tagName.text === requiredTag))),
      `${file}: ${name} must retain @description and @example on a documented declaration`);
    }
  }
  return discovered;
}

test('declaration build: exported runtime API docs -> retains machine-consumed JSDoc tags', async () => {
  const discovered = await checkDeclarationDocs(path.join(repository, 'dist'));

  for (const name of ['createReducer', 'createResource', 'createOutbox', 'createScope', 'createStateFactory', 'createEntityAdapter', 'createUseState', 'createUseSignal', 'createUseAccessor', 'createUseComposable', 'createStore']) {
    assert.ok(discovered.has(name), `Missing runtime declaration: ${name}`);
  }
});

test('declaration build: framework and middleware public overloads -> retains JSDoc on every signature', async () => {
  const root = path.join(repository, 'dist');
  for (const { exportName, relativePath } of publicDeclarations) {
    const source = ts.createSourceFile(relativePath, await readFile(path.join(root, relativePath), 'utf8'),
      ts.ScriptTarget.Latest, true);
    const declarations = source.statements.filter(statement => ts.isFunctionDeclaration(statement)
      && statement.name?.text === exportName
      && statement.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword));
    assert.ok(declarations.length > 0, `Missing exported declaration: ${relativePath}#${exportName}`);
    for (const declaration of declarations) {
      assert.ok(ts.getJSDocCommentsAndTags(declaration).length > 0,
        `${relativePath}#${exportName}: missing JSDoc on public signature`);
    }
  }
});

test('declaration build: a nested export missing only its example -> identifies the declaration', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'state-declaration-docs-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'nested'));
  await writeFile(path.join(root, 'index.d.ts'), "export { complete, missing } from './nested/api.js';");
  await writeFile(path.join(root, 'nested/types.d.ts'), 'export type Callback = () => void;');
  const file = path.join(root, 'nested/api.d.ts');
  const source = `
/**
 * @description Returns a value.
 * @example complete(1)
 */
export declare function complete(value: number): number;
export declare function complete(value: string): string;
/**
 * @description Returns a second value.
 * @example missing()
 */
export declare function missing(): number;
`;
  await writeFile(file, source);
  assert.deepEqual(await checkDeclarationDocs(root), new Set(['complete', 'missing']));
  await writeFile(file, source.replace(' * @example missing()\n', ''));

  await assert.rejects(checkDeclarationDocs(root), /nested[/\\]api\.d\.ts: missing must retain @description and @example/);
});
