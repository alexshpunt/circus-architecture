// Links between programs. No import joins them: one side sends a name, and the other side compares it.
import {literalOf, keyOf, walk} from './script.mjs';

const WINDOWS = /^windows\/.*\.cs$/, BRIDGE = 'src/windows.js', WATCHER = /^src\/(real\/.*|windows-preview|app-pipe|live)\.mjs$/;
const PAGE_LINK = ['src/real/link.js', 'src/updates/link.js', BRIDGE];
/** It answers the page and asks nobody. */
const ROUTES = 'src/real/routes.mjs';
const METHOD = /^(?!audio|image|text|video|application)_?[a-z][\w.]*(\/[a-z_]+)+$/;
const HC_FILE = 'crates/herdr-core/src/cli.rs';
const HC_CALL = new Set(['run', 'spawn', 'execFile', 'command', 'hc']);

/** The names that a script sends as this field, and all names that it knows as a text or as a property. */
function readWords(tree, field) {
  const sent = [], known = new Map();
  walk(tree, (node, parents) => {
    const word = node.type === 'Literal' && typeof node.value === 'string' ? node.value : node.type === 'Property' ? keyOf(node) : undefined;
    if (word === undefined) return;
    const parent = parents.at(-1), isSent = parent.type === 'Property' && parent.value === node && keyOf(parent) === field;
    if (isSent) sent.push({name: word, position: node.start}); else if (!known.has(word)) known.set(word, node.start);
  });
  return {sent, known};
}

export class Messages {
  #graph; #app; #script; #core; #declarations;

  /** script: the reader of the app. core: the repository of Circus Core, or undefined. */
  constructor(graph, app, script, core) {
    this.#graph = graph;
    this.#app = app;
    this.#script = script;
    this.#core = core;
  }

  #placeOf(path, position) {
    const inside = this.#script.trees.get(path).find(position, path);
    return this.#graph.target(this.#app.id + '/' + path, inside?.path);
  }

  #lineOf(path, position) { return this.#graph.files.get(this.#app.id + '/' + path).lineAt(position); }

  /** The innermost declaration of a file around a line, or the file. */
  #declarationAt(id, line) {
    this.#declarations ??= Map.groupBy(this.#graph.declarations.values(), ({file}) => file);
    return this.#declarations.get(id)?.findLast(declaration => declaration.line <= line && declaration.end >= line)?.id ?? id;
  }

  /** sent, received: [{name, id, line}]. Each name that nobody receives is a fact for the rules. own: names that the side of the sender takes itself. */
  #join(channel, sent, received, own = []) {
    for (const {name, id, line} of sent) {
      const takers = received.filter(taker => taker.name === name);
      if (!takers.length && !own.some(taker => taker.name === name)) this.#graph.facts.push({type: 'unheard', file: id.split('#')[0], name, channel, line});
      for (const taker of takers) this.#graph.link(id, taker.id, 'message', name, line);
    }
  }

  #wordsIn(paths, field) {
    const sent = [], known = [];
    for (const path of paths.filter(name => this.#script.trees.has(name))) {
      const words = readWords(this.#script.trees.get(path).tree, field);
      const at = (name, position) => ({name, id: this.#placeOf(path, position), line: this.#lineOf(path, position)});
      sent.push(...words.sent.map(({name, position}) => at(name, position)));
      known.push(...[...words.known].map(([name, position]) => at(name, position)));
    }
    return {sent, known};
  }

  /** Finds all places of a pattern in the texts of a repository. The first group is the name. */
  #matches(repository, isWanted, pattern) {
    return repository.files.filter(isWanted).flatMap(path => {
      const id = repository.id + '/' + path, file = this.#graph.files.get(id);
      if (!file || file.tags.includes('test')) return [];
      return [...repository.read(path).matchAll(pattern)].map(match => {
        const line = file.lineAt(match.index);
        return {name: match[1], rest: match[2], id: this.#declarationAt(id, line), line};
      });
    });
  }

  link() {
    this.#linkWindows();
    this.#linkWatcher();
    if (!this.#core) return;
    this.#linkMethods();
    this.#linkRoutes();
    this.#linkCommands();
  }

  #linkWindows() {
    const isWindows = path => WINDOWS.test(path), {known} = this.#wordsIn([BRIDGE], 'type');
    const posts = this.#matches(this.#app, path => path === BRIDGE, /\bpost\('(\w+)'/g);
    this.#join('page to the Windows app', posts, this.#matches(this.#app, isWindows, /\bcase "(\w+)"/g));
    this.#join('Windows app to the page', this.#matches(this.#app, isWindows, /\btype = "(\w+)"/g), known);
  }

  #linkWatcher() {
    const page = this.#wordsIn(PAGE_LINK, 'op'), watcher = this.#wordsIn(this.#app.files.filter(path => WATCHER.test(path)), 'op');
    this.#join('page to the watcher', page.sent, watcher.known, page.known);
    this.#join('watcher to the page', watcher.sent, page.known, watcher.known);
  }

  /** The methods of the Agent Client Protocol and our additions. The host passes the ones that it does not name to the agent. */
  #linkMethods() {
    const isHost = path => /^crates\/agent-host\/src\/.*\.rs$/.test(path);
    const host = Map.groupBy(this.#matches(this.#core, isHost, /"([^"\n]+\/[^"\n]+)"/g).filter(({name}) => METHOD.test(name)), ({name}) => name);
    for (const [path, {tree}] of this.#script.trees) {
      if (!/^src\/.*\.js$/.test(path)) continue;
      walk(tree, node => {
        const name = node.type === 'Literal' && literalOf(node);
        for (const {id} of name && host.get(name) || []) this.#graph.link(this.#placeOf(path, node.start), id, 'message', name, this.#lineOf(path, node.start));
      });
    }
  }

  #linkRoutes() {
    const isHost = path => path.startsWith('crates/agent-host/src/');
    const shape = route => route.replace(/\?.*$/, '').replace(/\{[^}]*\}/g, '{}');
    const routes = this.#matches(this.#core, isHost, /\.route\(\s*"([^"]+)",\s*([^\n]*)/g).map(route => ({...route, name: shape(route.name)}));
    const starts = new Set(routes.map(({name}) => name.split('/')[1]));
    const asked = [];
    for (const path of this.#app.files.filter(name => name !== ROUTES && /^src\/real\/.*\.mjs$/.test(name))) {
      walk(this.#script.trees.get(path).tree, (node, parents) => {
        if (parents.at(-1)?.type === 'BinaryExpression' && parents.at(-1).right === node) return;
        const text = ['Literal', 'TemplateLiteral', 'BinaryExpression'].includes(node.type) ? literalOf(node) : undefined;
        const name = text?.startsWith('/') && shape(text);
        if (name && starts.has(name.split('/')[1])) asked.push({name, id: this.#placeOf(path, node.start), line: this.#lineOf(path, node.start)});
      });
    }
    this.#join('watcher to the agent host', asked, routes);
  }

  /** The commands of circus that the app runs, such as ['agents', 'connect']. */
  #linkCommands() {
    const cli = this.#core.id + '/' + HC_FILE;
    if (!this.#graph.files.has(cli)) return;
    for (const [path, {tree}] of this.#script.trees) {
      if (!path.startsWith('src/')) continue;
      walk(tree, (node, parents) => {
        const call = parents.at(-1);
        if (node.type !== 'ArrayExpression' || call?.type !== 'CallExpression' || !HC_CALL.has(call.callee.name ?? call.callee.property?.name)) return;
        const [first, second] = node.elements.map(element => element && literalOf(element));
        if (!/^[a-z]+$/.test(first ?? '')) return;
        const own = `${this.#core.id}/crates/herdr-core/src/cli/${first}.rs`, extension = `${this.#app.id}/src/built-in/${first}/core.ts`;
        const to = [extension, own].find(id => this.#graph.files.has(id)) ?? (new RegExp(`^\\s+${first[0].toUpperCase()}${first.slice(1)}\\b`, 'm').test(this.#core.read(HC_FILE)) ? cli : undefined);
        const name = ['circus', first, /^[a-z-]+$/.test(second ?? '') ? second : ''].join(' ').trim();
        if (to) this.#graph.link(this.#placeOf(path, node.start), to, 'command', name, this.#lineOf(path, node.start));
      });
    }
  }
}
