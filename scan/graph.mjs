// What the readers of the languages find: files, their declarations and the links between them.

import {fileOf} from '../tree.mjs';

/** A place in a text as a line number. */
export function lineCounter(text) {
  const breaks = [];
  for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) breaks.push(at);
  return position => {
    let low = 0, high = breaks.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (breaks[middle] < position) low = middle + 1; else high = middle;
    }
    return low + 1;
  };
}

/** Characters per line. A tool wrote a file with longer lines, and its names say nothing about the architecture. */
const BUNDLED = 500;

export class Graph {
  files = new Map();
  declarations = new Map();
  #links = new Map();
  /** Facts that the rules need, such as names that nothing declares: {type, file, ...}. */
  facts = [];

  /** The ID of a file is '<repository>/<path>'. */
  addFile(repository, path) {
    const id = repository.id + '/' + path, text = repository.read(path);
    const file = {id, repository: repository.id, path, lines: lineCounter(text)(text.length) - (text.endsWith('\n') ? 1 : 0), lineAt: lineCounter(text), tags: []};
    if (text.length / file.lines > BUNDLED) file.tags.push('bundled');
    this.files.set(id, file);
    return file;
  }

  /** The ID of a declaration is '<file>#<names of its owners and its own>'. The first one of a name counts. */
  addDeclaration(file, {path, name, kind, start, end}) {
    const id = file.id + '#' + path;
    if (this.declarations.has(id) || file.tags.includes('bundled')) return;
    this.declarations.set(id, {id, file: file.id, name, path, kind, line: file.lineAt(start), end: file.lineAt(end)});
  }

  /** Writes down that the own file of a declaration changes its value after the declaration. */
  change(id) {
    const declaration = this.declarations.get(id);
    if (declaration) declaration.isChanged = true;
  }

  /** The declaration with this name in the file, or the file. */
  target(file, name) {
    return name !== undefined && this.declarations.has(file + '#' + name) ? file + '#' + name : file;
  }

  /**
   * Links to files without code, such as JSON, are left out. from, to: IDs of files or declarations. kind: see KINDS in model.mjs.
   * name: what the place uses. isChange: it changes the value of this name. call: [line of the use, first line, last line of the used function].
   */
  link(from, to, kind, name, line, {isChange, call} = {}) {
    if (from === to || !this.files.has(fileOf(to))) return;
    const key = from + '|' + to + '|' + kind;
    const link = this.#links.get(key) ?? {from, to, kind, names: new Set(), count: 0, line};
    if (name) link.names.add(name);
    if (isChange) (link.changes ??= new Set()).add(name);
    if (call) (link.calls ??= new Map()).set(call.join(), call);
    link.count++;
    this.#links.set(key, link);
  }

  get links() {
    return [...this.#links.values()].map(link => ({...link, names: [...link.names].sort(), ...link.changes && {changes: [...link.changes].sort()}, ...link.calls && {calls: [...link.calls.values()]}}))
      .sort((a, b) => a.from < b.from ? -1 : a.from > b.from ? 1 : a.to < b.to ? -1 : a.to > b.to ? 1 : a.kind < b.kind ? -1 : 1);
  }
}
