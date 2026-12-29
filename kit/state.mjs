// Values that several files share and that change while Circus runs. No import tells who changes them.
import {fileOf} from '../tree.mjs';

/**
 * The shared names whose value changes, those with the most users first: [{name, owner, file, isOwn, changedBy, readBy}]. owner: the
 * node that declares the name, file: its file. isOwn: the file changes it itself after the declaration. changedBy, readBy: the other
 * nodes that change it, and those that only read it. The changes of an object count too, such as `name.part = 1`.
 * map: what load() returns. graph: one of its graphs, which tells what a node is.
 */
export function state(map, graph) {
  const names = new Map();
  for (const {user, to, kind, names: used, changes = []} of graph.uses) {
    if (kind !== 'shared') continue;
    for (const name of used) {
      const key = fileOf(to) + '#' + name, owner = graph.members[fileOf(to)];
      if (!names.has(key)) names.set(key, {name, owner, file: fileOf(to), isOwn: Boolean(map.index.node(key)?.isChanged), changedBy: new Set(), all: new Set()});
      const entry = names.get(key), node = graph.members[user];
      if (node === owner && changes.includes(name)) entry.isOwn = true;
      if (node === owner) continue;
      entry.all.add(node);
      if (changes.includes(name)) entry.changedBy.add(node);
    }
  }
  return [...names.values()].filter(({isOwn, changedBy, all}) => all.size && (isOwn || changedBy.size))
    .map(({changedBy, all, ...entry}) => ({...entry, changedBy: [...changedBy].sort(), readBy: [...all].filter(node => !changedBy.has(node)).sort()}))
    .sort((a, b) => b.changedBy.length + b.readBy.length - a.changedBy.length - a.readBy.length || (a.name < b.name ? -1 : 1));
}
