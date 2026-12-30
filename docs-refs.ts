// Build/dev-time documentation references generated from source JSDoc and
// types. Docs contain single-line markers:
//
//   <!-- gen:options PointerSensorOptions -->
//
// The Vite plugin replaces each marker with the rendered markdown before
// mdsvex compiles the page or extracts its `?text` for the llms.txt feeds.

import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

import ts from 'typescript';

async function walk(dir, predicate) {
  const result = [];
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      result.push(...(await walk(full, predicate)));
    } else if (predicate(full)) {
      result.push(full);
    }
  }
  return result;
}

function isSourceFile(file) {
  return (
    file.endsWith('.ts') &&
    !file.endsWith('.d.ts') &&
    !file.endsWith('.test.ts') &&
    !file.endsWith('.test-d.ts') &&
    !file.endsWith('.spec.ts')
  );
}

export function isDocFile(file) {
  return file.endsWith('.svx') || file.endsWith('.md');
}

function parseSource(text, file) {
  return ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS
  );
}

function hasModifier(node, kind) {
  return (
    ts.canHaveModifiers(node) &&
    ts.getModifiers(node)?.some((modifier) => modifier.kind === kind) === true
  );
}

function jsDocsOf(node) {
  return Array.isArray(node.jsDoc) ? node.jsDoc : [];
}

function docText(node) {
  const docs = jsDocsOf(node);
  for (let i = docs.length - 1; i >= 0; i--) {
    const text = ts.getTextOfJSDocComment(docs[i].comment);
    if (text && text.trim()) {
      return text;
    }
  }
  return undefined;
}

function tagValue(node, name) {
  for (const doc of jsDocsOf(node)) {
    for (const tag of doc.tags ?? []) {
      if (tag.tagName.text === name) {
        return ts.getTextOfJSDocComment(tag.comment)?.trim() ?? '';
      }
    }
  }
  return undefined;
}

function hasTag(node, name) {
  return tagValue(node, name) !== undefined;
}

function normalizeDoc(text) {
  if (!text) {
    return '';
  }
  return (
    text
      // Descriptions are rendered inside Markdown table cells, where fenced
      // code blocks cannot work. Keep examples in the docs pages instead.
      .replace(
        /^[ \t]*```[^\n]*\r?\n[\s\S]*?^[ \t]*```[ \t]*(?:\r?\n|$)/gm,
        ' '
      )
      .replace(/^[ \t]*```[^\n]*(?:\r?\n|$)/gm, '')
      .replace(
        /\{@linkcode\s+([^}]+)\}/g,
        (_, target) => `\`${target.trim()}\``
      )
      .replace(/\{@link\s+([^}|]+?)(?:\|([^}]+))?\}/g, (_, target, label) => {
        const value = (label ?? target).trim();
        return `\`${value}\``;
      })
      .replace(/\s+/g, ' ')
      .trim()
  );
}

function escapeCell(text) {
  return text.replace(/\|/g, '\\|');
}

async function loadState(root) {
  const libDir = path.join(root, 'src', 'lib');
  const files = (await walk(libDir, isSourceFile)).sort();
  const sources = [];
  const types = new Map();
  const values = new Map();

  for (const file of files) {
    const text = await readFile(file, 'utf8');
    const sf = parseSource(text, file);
    const source = { file, text, sf };
    sources.push(source);

    for (const statement of sf.statements) {
      if (ts.isInterfaceDeclaration(statement)) {
        types.set(statement.name.text, {
          kind: 'interface',
          node: statement,
          file,
          sf,
        });
      } else if (ts.isTypeAliasDeclaration(statement)) {
        types.set(statement.name.text, {
          kind: 'type',
          node: statement,
          file,
          sf,
        });
      } else if (ts.isFunctionDeclaration(statement) && statement.name) {
        const name = statement.name.text;
        const list = values.get(name) ?? [];
        list.push({ kind: 'function', node: statement, file, sf });
        values.set(name, list);
      } else if (ts.isVariableStatement(statement)) {
        for (const declaration of statement.declarationList.declarations) {
          if (!ts.isIdentifier(declaration.name)) {
            continue;
          }
          const name = declaration.name.text;
          const list = values.get(name) ?? [];
          list.push({
            kind: 'variable',
            node: declaration,
            docNode: statement,
            file,
            sf,
          });
          values.set(name, list);
        }
      }
    }
  }

  const pkg = JSON.parse(
    await readFile(path.join(root, 'package.json'), 'utf8')
  );
  return {
    root,
    libDir,
    files,
    sources,
    sourceByFile: new Map(sources.map((source) => [source.file, source])),
    types,
    values,
    pkg,
    exportEntries: await exportSourceEntries(pkg.exports ?? {}, libDir),
  };
}

function typeNameOf(node) {
  if (!node) {
    return undefined;
  }
  if (ts.isTypeReferenceNode(node)) {
    return node.typeName.getText(node.getSourceFile());
  }
  return undefined;
}

function resolveFunctionType(typeNode, seen, state) {
  if (!typeNode) {
    return undefined;
  }
  if (ts.isParenthesizedTypeNode(typeNode)) {
    return resolveFunctionType(typeNode.type, seen, state);
  }
  if (ts.isFunctionTypeNode(typeNode)) {
    return typeNode;
  }
  if (ts.isTypeReferenceNode(typeNode)) {
    const name = typeNode.typeName.getText(typeNode.getSourceFile());
    if (seen.has(name)) {
      return undefined;
    }
    seen.add(name);
    const info = state.types.get(name);
    if (info && info.kind === 'type') {
      return resolveFunctionType(info.node.type, seen, state);
    }
  }
  return undefined;
}

function propInfoFromMember(member, sf) {
  if (!ts.isPropertySignature(member) && !ts.isMethodSignature(member)) {
    return undefined;
  }
  if (!member.name || hasTag(member, 'internal')) {
    return undefined;
  }
  const name = member.name.getText(sf);
  const description = normalizeDoc(docText(member));
  const defaultValue = tagValue(member, 'default');
  return {
    name,
    required: !member.questionToken,
    description,
    defaultValue,
    typeNode: member.type,
    member,
    sf,
  };
}

function mergeProps(list) {
  const result = [];
  const byName = new Map();
  for (const prop of list) {
    const existing = byName.get(prop.name);
    if (!existing) {
      byName.set(prop.name, prop);
      result.push(prop);
      continue;
    }
    if (!existing.description && prop.description) {
      existing.description = prop.description;
    }
    if (
      existing.defaultValue === undefined &&
      prop.defaultValue !== undefined
    ) {
      existing.defaultValue = prop.defaultValue;
    }
    existing.required = existing.required || prop.required;
  }
  return result;
}

function propsOfTypeNode(typeNode, seen, state) {
  if (!typeNode) {
    return [];
  }
  if (ts.isParenthesizedTypeNode(typeNode)) {
    return propsOfTypeNode(typeNode.type, seen, state);
  }
  if (ts.isTypeLiteralNode(typeNode)) {
    return typeNode.members
      .map((member) => propInfoFromMember(member, typeNode.getSourceFile()))
      .filter(Boolean);
  }
  if (ts.isTypeReferenceNode(typeNode)) {
    const name = typeNode.typeName.getText(typeNode.getSourceFile());
    return propsOfTypeName(name, seen, state);
  }
  if (ts.isExpressionWithTypeArguments(typeNode)) {
    const name = typeNode.expression.getText(typeNode.getSourceFile());
    return propsOfTypeName(name, seen, state);
  }
  if (ts.isIntersectionTypeNode(typeNode) || ts.isUnionTypeNode(typeNode)) {
    return mergeProps(
      typeNode.types.flatMap((part) =>
        propsOfTypeNode(part, new Set(seen), state)
      )
    );
  }
  if (ts.isConditionalTypeNode(typeNode)) {
    return mergeProps([
      ...propsOfTypeNode(typeNode.trueType, new Set(seen), state),
      ...propsOfTypeNode(typeNode.falseType, new Set(seen), state),
    ]);
  }
  return [];
}

function propsOfTypeName(name, seen = new Set(), state) {
  if (seen.has(name)) {
    return [];
  }
  const info = state.types.get(name);
  if (!info) {
    throw new Error(`Unknown type "${name}"`);
  }
  const nextSeen = new Set(seen);
  nextSeen.add(name);

  if (info.kind === 'interface') {
    const own = info.node.members
      .map((member) => propInfoFromMember(member, info.sf))
      .filter(Boolean);
    const inherited = [];
    for (const clause of info.node.heritageClauses ?? []) {
      for (const type of clause.types) {
        inherited.push(...propsOfTypeNode(type, new Set(nextSeen), state));
      }
    }
    return mergeProps([...own, ...inherited]);
  }
  if (info.kind === 'type') {
    return propsOfTypeNode(info.node.type, nextSeen, state);
  }
  return [];
}

function requireDescription(prop, context) {
  if (!prop.description) {
    throw new Error(
      `Missing JSDoc description for "${context}.${prop.name}" (add a /** ... */ comment in source)`
    );
  }
  return prop.description;
}

function formatDefault(prop) {
  if (prop.defaultValue !== undefined) {
    if (prop.defaultValue === '' || prop.defaultValue === 'none') {
      return 'none';
    }
    return `\`${prop.defaultValue}\``;
  }
  return prop.required ? 'required' : 'none';
}

function renderOptions(spec, state) {
  const typeNames = spec
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  const rows = [];
  for (const typeName of typeNames) {
    for (const prop of propsOfTypeName(typeName, new Set(), state)) {
      const description = requireDescription(prop, typeName);
      rows.push(
        `| \`${prop.name}\` | ${formatDefault(prop)} | ${escapeCell(description)} |`
      );
    }
  }
  return [
    '| Option | Default | Description |',
    '| --- | --- | --- |',
    ...rows,
  ].join('\n');
}

function formatParams(parameters, sf) {
  return parameters
    .map((parameter) => {
      const name = parameter.name.getText(sf);
      const optional =
        parameter.questionToken || parameter.initializer ? '?' : '';
      return `${name}${optional}`;
    })
    .join(', ');
}

function declarationSignature(info, name, state) {
  const { node, sf } = info;
  if (ts.isFunctionDeclaration(node) || ts.isMethodSignature(node)) {
    return `${name}(${formatParams(node.parameters, sf)})`;
  }
  if (ts.isVariableDeclaration(node)) {
    if (
      node.initializer &&
      (ts.isArrowFunction(node.initializer) ||
        ts.isFunctionExpression(node.initializer))
    ) {
      return `${name}(${formatParams(node.initializer.parameters, sf)})`;
    }
    const fn = resolveFunctionType(node.type, new Set(), state);
    if (fn) {
      return `${name}(${formatParams(fn.parameters, fn.getSourceFile())})`;
    }
    return name;
  }
  if (ts.isTypeAliasDeclaration(node)) {
    const fn = resolveFunctionType(node.type, new Set(), state);
    if (fn) {
      return `${name}(${formatParams(fn.parameters, fn.getSourceFile())})`;
    }
  }
  return name;
}

function declarationForFunction(name, state) {
  const list = state.values.get(name);
  if (list?.length) {
    return (
      list.find((info) => docText(info.docNode ?? info.node)) ??
      list[list.length - 1]
    );
  }
  const typeInfo = state.types.get(name);
  if (typeInfo?.kind === 'type') {
    return typeInfo;
  }
  throw new Error(`Unknown function or value "${name}"`);
}

function renderFunctions(spec, state) {
  const names = spec
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  const rows = [];
  for (const name of names) {
    const info = declarationForFunction(name, state);
    const description = normalizeDoc(docText(info.docNode ?? info.node));
    if (!description) {
      throw new Error(
        `Missing JSDoc description for function "${name}" (add a /** ... */ comment in source)`
      );
    }
    rows.push(
      `| \`${declarationSignature(info, name, state)}\` | ${escapeCell(description)} |`
    );
  }
  return ['| Function | Description |', '| --- | --- |', ...rows].join('\n');
}

function renderDetectors(spec, state) {
  const names = spec
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  const rows = [];
  for (const name of names) {
    const info = declarationForFunction(name, state);
    const docNode = info.docNode ?? info.node;
    const when = normalizeDoc(docText(docNode));
    const score = tagValue(docNode, 'score');
    if (!when) {
      throw new Error(
        `Missing JSDoc description for detector "${name}" (add a /** ... */ comment in source)`
      );
    }
    if (!score) {
      throw new Error(
        `Missing @score JSDoc tag for detector "${name}" (add it to the /** ... */ comment in source)`
      );
    }
    rows.push(
      `| \`${name}\` | ${escapeCell(normalizeDoc(score))} | ${escapeCell(when)} |`
    );
  }
  return [
    '| Detector | Score | When to use |',
    '| --- | --- | --- |',
    ...rows,
  ].join('\n');
}

function renderProperties(spec, state) {
  const typeName = spec.trim();
  const rows = [];
  for (const prop of propsOfTypeName(typeName, new Set(), state)) {
    const description = requireDescription(prop, typeName);
    const fn = resolveFunctionType(prop.typeNode, new Set(), state);
    const label = fn
      ? `${prop.name}(${formatParams(fn.parameters, fn.getSourceFile())})`
      : prop.name;
    rows.push(`| \`${label}\` | ${escapeCell(description)} |`);
  }
  return ['| Function | Description |', '| --- | --- |', ...rows].join('\n');
}

function renderEvents(spec, state) {
  const typeName = spec.trim();
  const rows = [];
  for (const prop of propsOfTypeName(typeName, new Set(), state)) {
    const description = requireDescription(prop, typeName);
    rows.push(`| \`${prop.name}\` | ${escapeCell(description)} |`);
  }
  return [
    '| Event | Payload and when it fires |',
    '| --- | --- |',
    ...rows,
  ].join('\n');
}

function contextShape(contextTypeName, state) {
  if (!contextTypeName) {
    return '';
  }
  const info = state.types.get(contextTypeName);
  if (!info) {
    return `\`${contextTypeName}\``;
  }
  const props = propsOfTypeName(contextTypeName, new Set(), state);
  const fields = props.map((prop) => `${prop.name}${prop.required ? '' : '?'}`);
  return `\`{ ${fields.join(', ')} }\``;
}

function renderHooks(spec, state) {
  const typeNames = spec
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  const rows = [];
  for (const typeName of typeNames) {
    const entity = typeName.startsWith('Draggable')
      ? 'Draggable'
      : typeName.startsWith('Droppable')
        ? 'Droppable'
        : typeName;
    for (const prop of propsOfTypeName(typeName, new Set(), state)) {
      if (
        !prop.member ||
        !ts.isMethodSignature(prop.member) ||
        !prop.name.startsWith('on')
      ) {
        continue;
      }
      const parameter = prop.member.parameters[0];
      const contextTypeName = typeNameOf(parameter?.type);
      const shape = contextShape(contextTypeName, state);
      rows.push(`| ${entity} | \`${prop.name}\` | ${shape} |`);
    }
  }
  return ['| Entity | Hook | Context |', '| --- | --- | --- |', ...rows].join(
    '\n'
  );
}

function exportedValueNames(file, state, seen = new Set()) {
  if (seen.has(file)) {
    return [];
  }
  seen.add(file);
  const source = state.sourceByFile.get(file);
  if (!source) {
    throw new Error(
      `No parsed source for "${path.relative(state.root, file)}"`
    );
  }
  const names = [];
  const add = (name) => {
    if (!names.includes(name)) {
      names.push(name);
    }
  };
  for (const statement of source.sf.statements) {
    if (
      (ts.isFunctionDeclaration(statement) ||
        ts.isClassDeclaration(statement)) &&
      statement.name &&
      hasModifier(statement, ts.SyntaxKind.ExportKeyword)
    ) {
      add(statement.name.text);
    } else if (ts.isVariableStatement(statement)) {
      if (!hasModifier(statement, ts.SyntaxKind.ExportKeyword)) {
        continue;
      }
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) {
          add(declaration.name.text);
        }
      }
    } else if (ts.isExportDeclaration(statement)) {
      if (statement.isTypeOnly) {
        continue;
      }
      if (statement.exportClause && ts.isNamedExports(statement.exportClause)) {
        for (const element of statement.exportClause.elements) {
          if (!element.isTypeOnly) {
            add(element.name.text);
          }
        }
      } else if (
        !statement.exportClause &&
        statement.moduleSpecifier &&
        ts.isStringLiteral(statement.moduleSpecifier) &&
        statement.moduleSpecifier.text.startsWith('.')
      ) {
        const target = path.resolve(
          path.dirname(file),
          statement.moduleSpecifier.text
        );
        for (const name of exportedValueNames(target, state, seen)) {
          add(name);
        }
      }
    }
  }
  return names;
}

async function exportSourceEntries(exportsField, libDir) {
  const explicitFiles = new Set();
  const explicitEntries = [];
  const wildcardEntries = [];
  for (const [key, value] of Object.entries(exportsField)) {
    if (key === './package.json') {
      continue;
    }
    const typesPath =
      typeof value === 'string' ? value : (value?.types ?? value?.default);
    if (!typesPath || !typesPath.startsWith('./dist/types/')) {
      continue;
    }
    const relative = typesPath
      .slice('./dist/types/'.length)
      .replace(/\.d\.ts$/, '.ts');
    const sourcePattern = path.join(libDir, relative);
    if (key.includes('*')) {
      const dir = path.dirname(sourcePattern);
      const base = path.basename(sourcePattern);
      const wildcard = base.includes('*') ? base : undefined;
      if (!wildcard) {
        continue;
      }
      wildcardEntries.push({ key, dir, wildcard });
    } else {
      explicitFiles.add(sourcePattern);
      explicitEntries.push({ key, file: sourcePattern });
    }
  }
  const entries = [...explicitEntries];
  for (const { key, dir, wildcard } of wildcardEntries) {
    const prefix = wildcard.slice(0, wildcard.indexOf('*'));
    const suffix = wildcard.slice(wildcard.indexOf('*') + 1);
    const files = (await readdir(dir, { withFileTypes: true }))
      .filter(
        (entry) =>
          entry.isFile() &&
          entry.name.startsWith(prefix) &&
          entry.name.endsWith(suffix) &&
          !entry.name.includes('.test.') &&
          !entry.name.includes('.test-d.') &&
          !entry.name.includes('.spec.')
      )
      .map((entry) => entry.name)
      .sort();
    for (const file of files) {
      const sourceFile = path.join(dir, file);
      if (explicitFiles.has(sourceFile)) {
        continue;
      }
      const match = file.slice(prefix.length, file.length - suffix.length);
      const publicKey = key.replace('*', match);
      entries.push({
        key: publicKey,
        file: sourceFile,
      });
    }
  }
  return entries;
}

function renderExports(_spec, state) {
  const rows = [];
  for (const entry of state.exportEntries) {
    const names = exportedValueNames(entry.file, state);
    if (names.length === 0) {
      throw new Error(
        `No value exports found for "${entry.key}" in ${path.relative(state.root, entry.file)}`
      );
    }
    const specifier =
      entry.key === '.'
        ? state.pkg.name
        : `${state.pkg.name}/${entry.key.replace(/^\.\//, '')}`;
    rows.push(
      `| \`${specifier}\` | ${names.map((name) => `\`${name}\``).join(', ')} |`
    );
  }
  return ['| Import | Exports |', '| --- | --- |', ...rows].join('\n');
}

const renderers = {
  options: renderOptions,
  functions: renderFunctions,
  properties: renderProperties,
  events: renderEvents,
  hooks: renderHooks,
  detectors: renderDetectors,
  exports: renderExports,
};

function renderBlock(kind, spec, state) {
  const renderer = renderers[kind];
  if (!renderer) {
    throw new Error(`Unknown docs ref kind "${kind}"`);
  }
  return renderer(spec, state);
}

const MARKER_RE = /^([ \t]*)<!-- gen:([a-z]+)(?: ([^\n]*?))? -->[ \t]*\r?$/gm;

function transformMarkdown(source, state) {
  return source.replace(MARKER_RE, (_, indent, kind, spec) => {
    const rendered = renderBlock(kind, spec ?? '', state);
    return indent
      ? rendered
          .split('\n')
          .map((line) => `${indent}${line}`)
          .join('\n')
      : rendered;
  });
}

export function createDocsRefs(root) {
  let statePromise = null;
  const load = () => {
    if (!statePromise) {
      statePromise = loadState(root).catch((error) => {
        statePromise = null;
        throw error;
      });
    }
    return statePromise;
  };
  return {
    invalidate() {
      statePromise = null;
    },
    async dependencies() {
      const state = await load();
      return [...state.files, path.join(root, 'package.json')];
    },
    async transform(markdown) {
      const state = await load();
      return transformMarkdown(markdown, state);
    },
  };
}
