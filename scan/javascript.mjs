// Links between the files in JavaScript and TypeScript: imports, the shared script of the page and the interface of extensions.
import {posix} from 'node:path';
import globals from 'globals';
import {readModuleList, readPages} from './page.mjs';
import {finderOf, keyOf, literalOf, parseScript, readChanges, readDeclarations, readNames, walk} from './script.mjs';

const SCRIPT = /\.(js|mjs|cjs|ts)$/;
/** The files that make the object circus. */
const API = ['src/extensions/api.js', 'src/extensions/window.js'];
const EXTENSION = /^src\/built-in\/[^/]+\//;
/** Names of modules that the assembly makes, and the file that makes them. */
const MADE = {'extensions/built-in': 'src/extensions/bundle.mjs', './circus.cjs': 'src/extensions/core-kit.js'};
const LOADER = new Set(['module', 'exports', 'require']);
const OF_PAGE = new Set([...Object.keys(globals.browser), ...Object.keys(globals.builtin), ...Object.keys(globals.worker), ...Object.keys(globals.audioWorklet),
  ...LOADER, 'undefined', 'arguments', 'chrome']);

export const isScript = path => SCRIPT.test(path) && !path.includes('/vendor/');
const isModule = (path, text) => /\.(mjs|ts)$/.test(path) || /^(import|export)\s/m.test(text);

/** The names that a pattern takes: {local variable: name in the module}. */
function namesOf(pattern) {
  if (pattern?.type !== 'ObjectPattern') return {};
  return Object.fromEntries(pattern.properties.filter(({type}) => type === 'Property').map(property => {
    const local = property.value.type === 'AssignmentPattern' ? property.value.left : property.value;
    return [local.name, keyOf(property)];
  }));
}

/** Each import of the file: {asked, position, whole, names}. whole: the variable with the whole module. */
function readImports(tree) {
  const imports = [];
  walk(tree, (node, parents) => {
    const parent = parents.at(-1);
    if (/^(Import|ExportNamed|ExportAll)Declaration$/.test(node.type) && node.source) {
      const names = {}, entry = {asked: node.source.value, position: node.start, names};
      for (const {type, local, imported} of node.specifiers ?? []) {
        if (type === 'ImportSpecifier') names[local.name] = imported.name;
        else if (type.startsWith('Import')) entry.whole = local.name;
      }
      imports.push(entry);
      return;
    }
    const isRequire = node.type === 'CallExpression' && node.callee.name === 'require';
    const isSource = node.type === 'CallExpression' && node.callee.object?.name === 'require' && node.callee.property.name === 'source';
    const isLate = node.type === 'ImportExpression';
    const isAddress = node.type === 'NewExpression' && node.callee.name === 'URL' && node.arguments[1]?.type === 'MemberExpression';
    if (!isRequire && !isSource && !isLate && !isAddress) return;
    const asked = literalOf(isLate ? node.source : node.arguments[0]);
    if (asked === undefined) return;
    const holder = parent.type === 'AwaitExpression' ? parents.at(-2) : parent;
    imports.push({asked, position: node.start, isAddress, names: namesOf(holder.type === 'VariableDeclarator' ? holder.id : undefined),
      whole: holder.type === 'VariableDeclarator' && holder.id.type === 'Identifier' ? holder.id.name : undefined,
      member: holder.type === 'MemberExpression' && !holder.computed ? holder.property.name : undefined});
  });
  return imports;
}

/** What an extension uses of the object `circus`: [{name, position}]. */
function readCalls(tree) {
  const calls = [];
  walk(tree, (node, parents) => {
    if (node.type === 'MemberExpression' && !node.computed && node.object.name === 'circus') {
      const parent = parents.at(-1), isPart = ['chat', 'kit', 'message', 'chats'].includes(node.property.name);
      const inner = isPart && parent.type === 'MemberExpression' && parent.object === node && !parent.computed ? '.' + parent.property.name : '';
      calls.push({name: node.property.name + inner, position: node.start});
    }
    if (node.type === 'VariableDeclarator' && node.init?.name === 'circus') {
      for (const name of Object.values(namesOf(node.id))) calls.push({name, position: node.start});
    }
  });
  return calls;
}

/** All names of properties in a file, and those of the object that an extension gets are among them. */
function readKeys(tree) {
  const keys = new Set();
  walk(tree, node => {
    if (node.type === 'Property') keys.add(keyOf(node));
  });
  return keys;
}

function memberNames(tree) {
  const members = new Map();
  walk(tree, node => {
    if (node.type === 'MemberExpression' && !node.computed && node.object.type === 'Identifier') members.set(node.object.start, node.property.name);
  });
  return members;
}

export class JavaScript {
  #graph; #repository; #parsed = new Map(); #modules = new Map(); #whole = new Map();

  constructor(graph, repository) {
    this.#graph = graph;
    this.#repository = repository;
    if (repository.has('src/editor/vendor/modules.json')) this.#modules = readModuleList(repository);
  }

  get trees() { return this.#parsed; }
  /** The script of the window, as the app runs it. There after linkPage(). */
  window;

  /** The ID of the file that an import names, or nothing. from: the path of the file with the import. */
  resolve(from, asked) { return this.#resolve(from, asked)?.id; }

  #id(path) { return this.#repository.id + '/' + path; }

  declare() {
    const {files, read} = this.#repository;
    for (const path of files.filter(isScript)) {
      const text = read(path), file = this.#graph.files.get(this.#id(path)), module = isModule(path, text);
      let tree;
      try {
        tree = parseScript(text, {isModule: module, isTyped: path.endsWith('.ts')});
      } catch (error) {
        this.#graph.facts.push({type: 'unread', file: file.id, text: error.message});
        continue;
      }
      const declarations = readDeclarations(tree, () => path);
      for (const entry of declarations) this.#graph.addDeclaration(file, entry);
      const whole = declarations.find(({start, depth, kind, name}) => depth === 0 && kind !== 'value' && (name === 'module.exports' || text.startsWith('module.exports', start)));
      if (whole) this.#whole.set(file.id, whole.path);
      this.#parsed.set(path, {tree, isModule: module, declarations, find: finderOf(declarations)});
    }
  }

  /** Finds the file that an import names: {id}, {isPackage} or nothing. */
  #resolve(from, asked) {
    if (MADE[asked] && this.#repository.has(MADE[asked])) return {id: this.#id(MADE[asked])};
    if (/^\.\.?(\/|$)/.test(asked)) {
      const base = posix.normalize(posix.join(posix.dirname(from), asked.replace(/[?#].*$/, '')));
      const path = [base, base + '.js', base + '.cjs', base + '.mjs', base + '/index.js'].find(this.#repository.has);
      return path && {id: this.#id(path)};
    }
    const module = this.#modules.get(asked);
    if (module && !/\.(mjs|cjs|ts)$/.test(from)) return module.isPackage ? {isPackage: true} : {id: this.#id(module.path)};
    // In the source of the page only the list of modules counts. Everything else runs in Node.js, which has packages.
    return /^src\/.*\.js$/.test(from) ? undefined : {isPackage: true};
  }

  #placeOf(path, position, entry) {
    const found = entry.find(position, path);
    return this.#id(path) + (found ? '#' + found.path : '');
  }

  link() {
    for (const [path, entry] of this.#parsed) {
      const file = this.#graph.files.get(this.#id(path)), names = readNames(entry.tree, entry), members = memberNames(entry.tree);
      const line = position => file.lineAt(position), bound = new Map();
      const wholeOf = id => this.#graph.target(id, this.#whole.get(id));
      for (const {asked, position, whole, names: taken, member, isAddress} of readImports(entry.tree)) {
        const found = this.#resolve(path, asked);
        if (!found) {
          if (!isAddress && !/^https?:|\{\}/.test(asked)) this.#graph.facts.push({type: 'missing', file: file.id, name: asked, line: line(position)});
          continue;
        }
        if (found.isPackage) continue;
        if (!this.#graph.files.has(found.id)) continue;
        this.#graph.link(file.id, member ? this.#graph.target(found.id, member) : found.id, isAddress || MADE[asked]?.endsWith('.mjs') ? 'file' : 'import', member, line(position));
        if (whole && !MADE[asked]?.endsWith('.mjs')) bound.set(whole, {id: found.id});
        for (const [local, name] of Object.entries(taken)) bound.set(local, {id: found.id, name});
      }
      for (const {name, position, variable} of names.known) {
        const imported = bound.get(name), from = this.#placeOf(path, position, entry);
        // Only the variable of the import itself, and not another one with its name inside a function.
        if (imported && ['global', 'module', 'function'].includes(variable.scope.type) && !variable.scope.block.id && variable.defs[0].type !== 'Parameter') {
          const used = imported.name ?? members.get(position);
          const to = this.#graph.target(imported.id, used);
          if (from !== file.id) this.#graph.link(from, to === imported.id && imported.name === undefined ? wholeOf(imported.id) : to, 'import', used ?? name, line(position));
        } else {
          const own = this.#ownDeclaration(entry, file.id, variable);
          if (own && !from.startsWith(own)) this.#graph.link(from, own, 'inside', name, line(position));
        }
      }
      if (EXTENSION.test(path) && path.endsWith('.js')) this.#linkCalls(path, entry, line);
    }
  }

  #ownDeclaration({declarations}, file, variable) {
    const at = variable.defs[0].name.start;
    const own = declarations.find(declaration => declaration.at === at);
    return own && this.#graph.target(file, own.path);
  }

  #linkCalls(path, entry, line) {
    const calls = readCalls(entry.tree);
    for (const {name, position} of calls) {
      const first = name.split('.')[0], provider = API.find(api => this.#parsed.has(api) && this.#keysOf(api).has(first));
      if (!provider) {
        this.#graph.facts.push({type: 'unknownCall', file: this.#id(path), name, line: line(position)});
        continue;
      }
      const method = this.#parsed.get(provider).declarations.find(declaration => declaration.name === first && declaration.kind === 'method');
      this.#graph.link(this.#placeOf(path, position, entry), this.#graph.target(this.#id(provider), method?.path), 'call', 'circus.' + name, line(position));
    }
  }

  #keys = new Map();
  #keysOf(path) {
    if (!this.#keys.has(path)) this.#keys.set(path, readKeys(this.#parsed.get(path).tree));
    return this.#keys.get(path);
  }

  /** The links that only the joined page has, and the tags app and prototype of its files. */
  async linkPage() {
    const pages = await readPages(this.#repository), assembly = this.#id('src/assemble.mjs');
    this.window = pages.app.documents[0];
    for (const [page, {used, absent, documents}] of Object.entries(pages)) {
      for (const path of used) {
        this.#graph.files.get(this.#id(path))?.tags.push(page);
        this.#graph.link(assembly, this.#id(path), 'build', path);
      }
      for (const path of absent) this.#graph.facts.push({type: 'missing', file: assembly, name: path});
      for (const document of documents) this.#linkDocument(page, document);
    }
  }

  #linkDocument(page, {tree, fileAt, declarations, names}) {
    const onWindow = new Set();
    walk(tree, ({type, left}) => {
      if (type === 'AssignmentExpression' && left.type === 'MemberExpression' && left.object.name === 'window') onWindow.add(left.property.name);
    });
    const find = finderOf(declarations), taken = new Map(), undeclared = new Set(), changes = readChanges(tree);
    const lineOf = id => this.#graph.declarations.get(id)?.line;
    for (const {name, position, variable} of names.known) {
      const from = fileAt(position), at = variable.defs[0].name.start, to = fileAt(at);
      // The page has a small module loader. Its names are not a use of the file that holds it.
      if (LOADER.has(name)) continue;
      const declared = declarations.find(declaration => declaration.at === at), isChange = changes.has(position);
      const target = this.#graph.target(this.#id(to), declared?.path ?? find(at, to)?.path), inside = find(position, from);
      if (from === to) {
        if (isChange && declared) this.#graph.change(target);
        continue;
      }
      const source = this.#graph.target(this.#id(from), inside?.path);
      this.#graph.link(source, target, 'shared', name, lineOf(source), {isChange});
    }
    for (const {name, position} of names.unknown) {
      const file = this.#id(fileAt(position));
      if (OF_PAGE.has(name) || onWindow.has(name) || undeclared.has(file + name)) continue;
      undeclared.add(file + name);
      this.#graph.facts.push({type: 'undeclared', page, file, name});
    }
    for (const scope of names.scopes.scopes) for (const variable of scope.variables) {
      const places = variable.defs.filter(({type}) => type !== 'Parameter').map(({name}) => fileAt(name.start));
      if (new Set(places).size < 2 || taken.has(variable.name)) continue;
      taken.set(variable.name, true);
      this.#graph.facts.push({type: 'twice', page, file: this.#id(places.at(-1)), other: this.#id(places[0]), name: variable.name});
    }
  }
}
