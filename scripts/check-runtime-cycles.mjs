import fs from 'node:fs';
import path from 'node:path';

import ts from 'typescript';

const root = path.resolve('src/lib');
const files = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(entryPath);
    } else if (
      entry.name.endsWith('.ts') &&
      !entry.name.endsWith('.test.ts') &&
      !entry.name.endsWith('.test-d.ts')
    ) {
      files.push(entryPath);
    }
  }
}

walk(root);
files.sort();
const fileSet = new Set(files);

function resolveImport(from, specifier) {
  let base;
  if (specifier.startsWith('.')) {
    base = path.resolve(path.dirname(from), specifier);
  } else if (specifier.startsWith('#lib/')) {
    base = path.resolve(root, specifier.slice('#lib/'.length));
  } else {
    return null;
  }

  const withoutJs = base.replace(/\.js$/, '');
  const candidates = [
    base,
    `${withoutJs}.ts`,
    `${withoutJs}.svelte.ts`,
    path.join(withoutJs, 'index.ts'),
  ];
  return candidates.find((candidate) => fileSet.has(candidate)) ?? null;
}

function isTypeOnlyImport(node) {
  const clause = node.importClause;
  if (!clause) {
    return false;
  }
  if (clause.isTypeOnly) {
    return true;
  }
  if (
    clause.name ||
    clause.namedBindings?.kind === ts.SyntaxKind.NamespaceImport
  ) {
    return false;
  }
  const elements = clause.namedBindings?.elements ?? [];
  return elements.length > 0 && elements.every((element) => element.isTypeOnly);
}

function isTypeOnlyExport(node) {
  if (node.isTypeOnly) {
    return true;
  }
  const elements = node.exportClause?.elements ?? [];
  return elements.length > 0 && elements.every((element) => element.isTypeOnly);
}

const graph = new Map(files.map((file) => [file, new Set()]));

for (const file of files) {
  const source = fs.readFileSync(file, 'utf8');
  const sourceFile = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true
  );

  for (const statement of sourceFile.statements) {
    if (
      ts.isImportDeclaration(statement) &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      !isTypeOnlyImport(statement)
    ) {
      const target = resolveImport(file, statement.moduleSpecifier.text);
      if (target) {
        graph.get(file).add(target);
      }
    } else if (
      ts.isExportDeclaration(statement) &&
      statement.moduleSpecifier &&
      ts.isStringLiteral(statement.moduleSpecifier) &&
      !isTypeOnlyExport(statement)
    ) {
      const target = resolveImport(file, statement.moduleSpecifier.text);
      if (target) {
        graph.get(file).add(target);
      }
    }
  }
}

let nextIndex = 0;
const indices = new Map();
const lowLinks = new Map();
const onStack = new Set();
const stack = [];
const components = [];

function strongConnect(file) {
  indices.set(file, nextIndex);
  lowLinks.set(file, nextIndex);
  nextIndex += 1;
  stack.push(file);
  onStack.add(file);

  for (const dependency of graph.get(file)) {
    if (!indices.has(dependency)) {
      strongConnect(dependency);
      lowLinks.set(
        file,
        Math.min(lowLinks.get(file), lowLinks.get(dependency))
      );
    } else if (onStack.has(dependency)) {
      lowLinks.set(file, Math.min(lowLinks.get(file), indices.get(dependency)));
    }
  }

  if (lowLinks.get(file) === indices.get(file)) {
    const component = [];
    let member;
    do {
      member = stack.pop();
      onStack.delete(member);
      component.push(member);
    } while (member !== file);
    components.push(component);
  }
}

for (const file of files) {
  if (!indices.has(file)) {
    strongConnect(file);
  }
}

const cyclicComponents = components.filter((component) => {
  if (component.length > 1) {
    return true;
  }
  const [file] = component;
  return graph.get(file).has(file);
});

if (cyclicComponents.length > 0) {
  console.error('Runtime import cycles detected in src/lib:\n');
  for (const component of cyclicComponents) {
    const members = new Set(component);
    const state = new Map();
    const pathStack = [];

    function findCycle(file) {
      state.set(file, 1);
      pathStack.push(file);
      for (const dependency of graph.get(file)) {
        if (!members.has(dependency)) {
          continue;
        }
        if (state.get(dependency) === 1) {
          const start = pathStack.indexOf(dependency);
          return [...pathStack.slice(start), dependency];
        }
        if (!state.get(dependency)) {
          const cycle = findCycle(dependency);
          if (cycle) {
            return cycle;
          }
        }
      }
      pathStack.pop();
      state.set(file, 2);
      return null;
    }

    const cycle = component.map((file) => findCycle(file)).find(Boolean);
    if (cycle) {
      console.error(
        `  ${cycle.map((file) => path.relative(root, file)).join(' -> ')}`
      );
    } else {
      console.error(
        `  ${component.map((file) => path.relative(root, file)).join(', ')}`
      );
    }
  }
  process.exitCode = 1;
} else {
  console.log(`No runtime import cycles in src/lib (${files.length} modules).`);
}
