// Reads JavaScript and TypeScript: the functions and classes of a file, and what each name in it means.
import {parse} from 'acorn';
import {analyze} from 'eslint-scope';
import {stripTypeScriptTypes} from 'node:module';

const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const OWNERS = new Set([...FUNCTIONS, 'ClassDeclaration', 'ClassExpression']);
/** A function inside a function inside a function is a detail of its owner. */
const DEEPEST = 2;

/** isModule: with import and export. Types of TypeScript become spaces, so all places stay the same. */
export function parseScript(text, {isModule, isTyped} = {}) {
  // The assembly fills a slot such as /*FIXTURE*/ with a value or with more code.
  const plain = isTyped ? stripTypeScriptTypes(text) : text.replace(/=\s*\/\*[A-Z_]+\*\//g, slot => '=0'.padEnd(slot.length));
  return parse(plain, {ecmaVersion: 'latest', sourceType: isModule ? 'module' : 'script', allowHashBang: true,
    ranges: true, allowReturnOutsideFunction: true, allowAwaitOutsideFunction: true});
}

export function childrenOf(node) {
  const children = [];
  for (const [key, value] of Object.entries(node)) {
    if (key === 'parent') continue;
    if (Array.isArray(value)) children.push(...value.filter(item => typeof item?.type === 'string'));
    else if (typeof value?.type === 'string') children.push(value);
  }
  return children;
}

/** Calls visit(node, parents) for each node, from the outside to the inside. */
export function walk(root, visit) {
  const parents = [];
  (function step(node) {
    visit(node, parents);
    parents.push(node);
    childrenOf(node).forEach(step);
    parents.pop();
  })(root);
}

/** The text of a literal, or the fixed start of a joined one, such as './kit.mjs' + search. */
export function literalOf(node) {
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node?.type === 'TemplateLiteral') return node.quasis.map(({value}) => value.cooked).join('{}');
  if (node?.type === 'BinaryExpression' && node.operator === '+') return literalOf(node.left);
}

export const keyOf = property => property.computed ? undefined : property.key.name ?? String(property.key.value);

const isExports = node => node.type === 'MemberExpression' && (node.object.name === 'exports' ||
  (node.object.type === 'MemberExpression' && node.object.object.name === 'module' && node.object.property.name === 'exports'));
const isWholeExport = node => node.type === 'MemberExpression' && node.object.name === 'module' && node.property.name === 'exports';

/** The name and the kind that this node declares, or nothing. Values count only outside of functions. */
function declared(node, parents) {
  const parent = parents.at(-1);
  if (node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') {
    return {name: node.id?.name ?? 'default', kind: node.type === 'ClassDeclaration' ? 'class' : 'function', at: node.id ?? node};
  }
  if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier') {
    const kind = OWNERS.has(node.init?.type) ? node.init.type.startsWith('Class') ? 'class' : 'function' : 'value';
    return {name: node.id.name, kind, at: node.id};
  }
  if (node.type === 'AssignmentExpression' && isExports(node.left)) {
    return {name: node.left.property.name, kind: OWNERS.has(node.right.type) ? 'function' : 'value', at: node.left};
  }
  if (node.type === 'AssignmentExpression' && isWholeExport(node.left) && OWNERS.has(node.right.type)) {
    return {name: node.right.id?.name ?? 'module.exports', kind: node.right.type.startsWith('Class') ? 'class' : 'function', at: node.left};
  }
  if (node.type === 'MethodDefinition' && !node.computed) return {name: node.key.name, kind: 'method', at: node.key};
  // The methods of the object that a function returns are its interface.
  if (node.type === 'Property' && FUNCTIONS.has(node.value.type) && !node.computed) {
    const owner = parents.at(-2);
    if (parent.type === 'ObjectExpression' && (owner.type === 'ReturnStatement' || FUNCTIONS.has(owner.type) || isWholeExportOf(owner))) {
      return {name: keyOf(node), kind: 'method', at: node.key};
    }
  }
}
const isWholeExportOf = node => node.type === 'AssignmentExpression' && isWholeExport(node.left);

/**
 * The declarations of the files in a tree: [{file, name, path, kind, start, end, at, depth}]. path: with the names of the
 * owners, such as 'createChat.send'. fileAt(position): the file of a place, because a page joins many files.
 */
export function readDeclarations(tree, fileAt) {
  const found = [];
  (function step(node, parents, owners) {
    const own = declared(node, parents), file = own && fileAt(node.start);
    let inside = owners;
    if (own?.name) {
      const near = owners.filter(owner => owner.file === file);
      const isDetail = own.kind === 'value' && near.some(({kind}) => kind !== 'class');
      if (!isDetail && near.length < DEEPEST) {
        const entry = {...own, at: own.at.start, file, path: [...near.map(({name}) => name), own.name].join('.'), start: node.start, end: node.end, depth: near.length};
        found.push(entry);
        inside = [...owners, entry];
      }
    }
    const next = [...parents, node];
    for (const child of childrenOf(node)) step(child, next, inside);
  })(tree, [], []);
  return found;
}

/** Finds the innermost declaration around a place. */
export function finderOf(declarations) {
  const sorted = [...declarations].sort((a, b) => a.start - b.start || b.end - a.end);
  return (position, file) => {
    let low = 0, high = sorted.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (sorted[middle].start <= position) low = middle + 1; else high = middle;
    }
    for (let i = low - 1; i >= 0; i--) {
      if (sorted[i].file === file && sorted[i].end >= position) return sorted[i];
      if (sorted[i].depth === 0 && sorted[i].file === file) return;
    }
  };
}

/** Methods that change what they belong to. */
const CHANGING = new Set(['push', 'pop', 'shift', 'unshift', 'splice', 'sort', 'reverse', 'fill', 'add', 'set', 'delete', 'clear']);

/**
 * The places of the names whose value the code changes after its declaration, also inside: x = 1, x.y = 1, x.y.push(1). A change of
 * an element of the page by classList, style or dataset does not count.
 */
export function readChanges(tree) {
  const places = new Set();
  const change = target => {
    if (!target) return;
    if (target.type === 'ObjectPattern') return target.properties.forEach(property => change(property.value ?? property.argument));
    if (target.type === 'ArrayPattern') return target.elements.forEach(change);
    if (target.type === 'AssignmentPattern') return change(target.left);
    for (; target.type === 'MemberExpression'; target = target.object) if (/^(classList|style|dataset)$/.test(target.property.name)) return;
    if (target.type === 'Identifier') places.add(target.start);
  };
  walk(tree, node => {
    if (node.type === 'AssignmentExpression') change(node.left);
    else if (node.type === 'UpdateExpression' || (node.type === 'UnaryExpression' && node.operator === 'delete')) change(node.argument);
    else if (/^For(In|Of)Statement$/.test(node.type) && node.left.type !== 'VariableDeclaration') change(node.left);
    else if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && CHANGING.has(node.callee.property.name)) change(node.callee.object);
  });
  return places;
}

/**
 * What the names mean: {known: [{name, position, write, variable}], unknown: [{name, position, isTypeof}], variables}.
 * unknown: nothing in this script declares the name.
 */
export function readNames(tree, {isModule} = {}) {
  // 'commonjs' gives the outer names of a script a scope of their own. Without it eslint-scope does not say what they mean.
  const scopes = analyze(tree, {ecmaVersion: 2024, sourceType: isModule ? 'module' : 'commonjs', ignoreEval: true});
  const known = [], unknown = [];
  for (const scope of scopes.scopes) for (const reference of scope.references) {
    const {identifier, resolved} = reference;
    if (identifier.type !== 'Identifier') continue;
    if (resolved?.defs.length) known.push({name: identifier.name, position: identifier.start, isWrite: reference.isWrite(), variable: resolved});
    else if (!(identifier.name === 'arguments')) unknown.push({name: identifier.name, position: identifier.start});
  }
  return {known, unknown, scopes};
}
