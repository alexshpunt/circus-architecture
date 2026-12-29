// Links between the files in Rust. It follows the paths of names through modules and `pub use`, as the compiler does.
// It does not know the types of values, so a call of a method such as value.send() makes no link.
import {finderOf} from './script.mjs';
import {openGrammar, visitNodes} from './grammar.mjs';

const ITEMS = {function_item: 'function', struct_item: 'struct', enum_item: 'enum', trait_item: 'trait', type_item: 'type', const_item: 'value',
  static_item: 'value', macro_definition: 'macro', union_item: 'struct'};
const PATHS = new Set(['scoped_identifier', 'scoped_type_identifier']);
const NAMES = new Set(['identifier', 'type_identifier']);
/** A module that brings back itself through `pub use` must end somewhere. */
const LONGEST_WAY = 12;

const wordsOf = text => text.replace(/<[^]*>/g, '').split('::').map(word => word.trim()).filter(Boolean);
export const isRustTest = path => /(^|\/)(tests|benches)(\/|\.rs$)|_tests?\.rs$/.test(path);

/** {crate, words} of a file, such as {crate: 'agent_host', words: ['server', 'files']}. A test and a program are crates of their own. */
function moduleOf(path) {
  const [, folder, rest] = path.match(/^crates\/([^/]+)\/(.*)\.rs$/) ?? [];
  if (!folder) return;
  const crate = folder.replaceAll('-', '_'), inside = rest.match(/^src\/(.*)$/)?.[1];
  if (inside === undefined || inside === 'main') return {crate: crate + ':' + rest, words: [], library: crate};
  return {crate, words: inside === 'lib' ? [] : inside.replace(/\/mod$/, '').split('/'), library: crate};
}

/** The leaves of a use tree: [{name, words}]. name '*': all names of the module. */
function leavesOf(node, before = []) {
  switch (node.type) {
    case 'use_as_clause': return [{name: node.childForFieldName('alias').text, words: [...before, ...wordsOf(node.childForFieldName('path').text)]}];
    case 'use_wildcard': return [{name: '*', words: [...before, ...wordsOf(node.namedChildren[0]?.text ?? '')]}];
    case 'use_list': return node.namedChildren.flatMap(child => leavesOf(child, before));
    case 'scoped_use_list': return leavesOf(node.childForFieldName('list'), [...before, ...wordsOf(node.childForFieldName('path')?.text ?? '')]);
    case 'line_comment': case 'block_comment': return [];
    default: {
      const words = [...before, ...wordsOf(node.text)];
      if (words.at(-1) === 'self') words.pop();
      return [{name: words.at(-1), words}];
    }
  }
}

const attributesOf = node => {
  const found = [];
  for (let near = node.previousNamedSibling; near && ['attribute_item', 'line_comment'].includes(near.type); near = near.previousNamedSibling) found.push(near.text);
  return found.join(' ');
};
const isOnlyTest = node => /#\[(cfg\(test\)|(tokio::)?test\b)/.test(attributesOf(node));

export class Rust {
  #graph; #repository; #modules = new Map(); #read;

  constructor(graph, repository) {
    this.#graph = graph;
    this.#repository = repository;
  }

  async declare() {
    const parse = await openGrammar('rust');
    for (const path of this.#repository.files.filter(name => name.endsWith('.rs'))) {
      const place = moduleOf(path), file = this.#graph.files.get(this.#repository.id + '/' + path);
      if (!place) continue;
      const module = {...place, file, uses: [], items: new Map(), paths: [], declarations: [], testModules: []};
      this.#modules.set([place.crate, ...place.words].join('::'), module);
      this.#readFile(parse(this.#repository.read(path)), module);
    }
    this.#markTests();
  }

  #readFile(root, module) {
    const {file} = module;
    const declare = (name, kind, node, owner) => {
      const entry = {name, path: owner ? owner + '.' + name : name, kind, file: file.path, start: node.startIndex, end: node.endIndex, depth: owner ? 1 : 0};
      module.declarations.push(entry);
      this.#graph.addDeclaration(file, entry);
      return entry;
    };
    visitNodes(root, node => {
      const {type} = node;
      if (type === 'attribute_item') return this.#readCondition(node, file);
      if (['line_comment', 'block_comment', 'string_literal'].includes(type)) return false;
      if ((type === 'mod_item' || type === 'function_item') && isOnlyTest(node)) {
        if (type === 'mod_item' && !node.childForFieldName('body')) module.testModules.push(node.childForFieldName('name').text);
        return false;
      }
      if (type === 'use_declaration') {
        const isPublic = node.namedChildren[0]?.type === 'visibility_modifier';
        const start = node.startIndex;
        module.uses.push(...leavesOf(node.childForFieldName('argument')).map(leaf => ({...leaf, isPublic, start})));
        return false;
      }
      if (ITEMS[type]) {
        const name = node.childForFieldName('name').text, holder = node.parent?.parent;
        const owner = ['impl_item', 'trait_item'].includes(holder?.type) ? wordsOf((holder.childForFieldName('type') ?? holder.childForFieldName('name')).text).at(-1) : undefined;
        // A function inside a function is a detail.
        if (owner || node.parent.type === 'source_file' || holder?.type === 'mod_item') {
          const entry = declare(name, owner ? 'method' : ITEMS[type], node, owner);
          if (!owner) module.items.set(name, entry.path);
        }
      }
      if (PATHS.has(type)) {
        module.paths.push({words: wordsOf(node.text), position: node.startIndex});
        return node.text.includes('<');
      }
      // The parser does not read the inside of a macro call.
      if (type === 'token_tree') {
        for (const {0: text, index} of node.text.replace(/"(?:[^"\\]|\\.)*"/g, words => ' '.repeat(words.length)).matchAll(/\b[A-Za-z_]\w*(?:\s*::\s*[A-Za-z_]\w*)*/g)) {
          module.paths.push({words: wordsOf(text), position: node.startIndex + index});
        }
        return false;
      }
      if (NAMES.has(type)) module.paths.push({words: [node.text], position: node.startIndex});
    });
  }

  #readCondition(node, file) {
    if (/cfg(_attr)?\(.*\b(windows|unix|target_os)\b/.test(node.text)) this.#graph.facts.push({type: 'system', file: file.id, name: node.text, line: node.startPosition.row + 1});
    return false;
  }

  /** The modules after #[cfg(test)], with all modules inside them. */
  #markTests() {
    for (const [name, {testModules, file}] of this.#modules) {
      if (isRustTest(file.path)) file.tags.push('test');
      for (const test of testModules) for (const [inner, {file: own}] of this.#modules) {
        if ((inner + '::').startsWith(name + '::' + test + '::')) own.tags.push('test');
      }
    }
  }

  /** Finds what a path names, seen from a module: {file, name}. name is undefined for the module itself. */
  #find(module, words, way = 0) {
    if (way > LONGEST_WAY || !words.length) return;
    const [first, ...rest] = words, here = [module.crate, ...module.words];
    if (first === 'crate') return this.#enter([module.crate], rest, way);
    if (first === 'self') return this.#enter(here, rest, way);
    if (first === 'super') return this.#enter(here.slice(0, -1), rest, way);
    if (this.#modules.has([...here, first].join('::')) || module.items.has(first)) return this.#enter(here, words, way);
    const used = module.uses.find(({name}) => name === first);
    if (used && !(used.words.length === 1 && used.words[0] === first)) return this.#find(module, [...used.words, ...rest], way + 1);
    if (first !== module.crate && this.#modules.has(first)) return this.#enter([first], rest, way);
    for (const {words: from} of module.uses.filter(({name}) => name === '*')) {
      const found = from[0] !== first && this.#find(module, [...from, ...words], way + 1);
      if (found?.name) return found;
    }
  }

  #enter(place, words, way) {
    let at = place, rest = words;
    while (rest.length && this.#modules.has([...at, rest[0]].join('::'))) [at, rest] = [[...at, rest[0]], rest.slice(1)];
    const module = this.#modules.get(at.join('::'));
    if (!module) return;
    if (!rest.length) return {file: module.file.id};
    if (module.items.has(rest[0])) return {file: module.file.id, name: rest.slice(0, 2).join('.'), item: rest[0]};
    const passed = module.uses.find(({name}) => name === rest[0]);
    if (passed && passed.words[0] !== rest[0]) return this.#find(module, [...passed.words, ...rest.slice(1)], way + 1);
    for (const {words: from} of module.uses.filter(({name, isPublic}) => name === '*' && isPublic)) {
      const found = this.#find(module, [...from, ...rest], way + 1);
      if (found?.name) return found;
    }
    return {file: module.file.id};
  }

  link() {
    for (const module of this.#modules.values()) {
      const {file, uses, paths, declarations} = module, find = finderOf(declarations);
      const add = (words, position, kind) => {
        const found = this.#find(module, words);
        if (!found) return;
        const inside = kind && find(position, file.path), from = this.#graph.target(file.id, inside?.path);
        const exact = this.#graph.target(found.file, found.name), to = exact === found.file ? this.#graph.target(found.file, found.item) : exact;
        if (found.file === file.id) {
          if (to !== file.id && !from.startsWith(to)) this.#graph.link(from, to, 'inside', found.name, file.lineAt(position));
        } else this.#graph.link(from, to, 'import', found.item ?? words.at(-1), file.lineAt(position));
      };
      for (const {words, start} of uses) if (words.length) add(words, start);
      const names = new Set([...uses.map(({name}) => name), ...module.items.keys()]);
      for (const {words, position} of paths) if (words.length > 1 || names.has(words[0])) add(words, position, 'use');
    }
  }
}
