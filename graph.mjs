// The map as graphs of plain data. The tools in kit/ work on these graphs. How to use both: .agents/skills/circus-architecture/SKILL.md
import {existsSync, readFileSync, statSync} from 'node:fs';
import {join} from 'node:path';
import {build} from './build.mjs';
import {findNodes, matchIds, onlyOne} from './find.mjs';
import {findPlaces, readState} from './read.mjs';
import {fileOf, Index} from './tree.mjs';

/**
 * Returns the map: {model, find, graph}. Reads the code only if it changed after the last time.
 * old: true takes the last map also after a change, so that all scripts of one discussion see the same numbers.
 */
export async function load({old = false} = {}) {
  const {app, map, state} = findPlaces(), file = join(map, 'architecture.json'), isThere = existsSync(file) && existsSync(state);
  if (isThere && (old || readFileSync(state, 'utf8') === readState())) {
    if (old) console.error(`The map of ${app} is from ${statSync(file).mtime.toISOString()}. The code can be newer.`);
    return createMap(JSON.parse(readFileSync(file, 'utf8')));
  }
  console.error(`Reads the code of ${app} again. This takes about 15 seconds.`);
  return createMap(await build());
}

export function createMap(model) {
  const index = new Index(model), ids = () => model.nodes.map(({id}) => id);
  const find = address => index.node(onlyOne(findNodes(index, address).map(({id}) => id), address, ids()));
  return {
    model,
    /** The tree of the nodes, see tree.mjs. */
    index,
    /** The node at a path, an ID or the end of either. An error lists the possible addresses. */
    find,
    /**
     * What is directly inside a part, a folder or a file, and which of it uses which. Without an address: the parts.
     * by: 'file' shows all files at any depth. kinds: the kinds of links, see model.kinds. tests: true adds the tests.
     */
    graph: (address, options) => createGraph(index, address && find(address), options)
  };
}

function createGraph(index, owner, {by = 'child', kinds, tests = false} = {}) {
  const {model} = index, isFile = owner?.kind === 'file', known = Object.keys(model.kinds);
  if (!['child', 'file'].includes(by)) throw new Error(`by is 'child' or 'file', not '${by}'`);
  const wrong = kinds?.find(kind => !known.includes(kind));
  if (wrong) throw new Error(`There is no kind of link "${wrong}". The kinds are ${known.join(', ')}.`);
  const wanted = new Set(kinds ?? known.filter(kind => model.kinds[kind].isCode || (isFile && kind === 'inside')));

  const depth = owner ? index.path(owner.id).length : 0;
  const inside = isFile ? index.children(owner.id) : (owner ? [owner] : index.children()).flatMap(({id}) => index.filesIn(id)).filter(({isTest}) => tests || !isTest);
  const members = Object.fromEntries(inside.map(({id}) => [id, by === 'file' ? id : index.path(id)[depth].id]));
  const memberOf = id => isFile ? index.path(id)[depth]?.id : fileOf(id);
  const uses = model.links.flatMap(({from, to, kind, names, changes, count, line}) => {
    const user = memberOf(from), used = memberOf(to);
    if (!wanted.has(kind) || user === used || !(user in members) || !(used in members)) return [];
    return [{user, used, from, to, kind, names, ...changes && {changes}, count, at: fileOf(from) + (line ? ':' + line : '')}];
  });
  return joinUses(members, uses);
}

/** Makes a graph. members: {the smallest thing that can move: its node}, uses: the single uses between the members. */
export function joinUses(members, uses) {
  const links = new Map();
  for (const use of uses) {
    const from = members[use.user], to = members[use.used], key = from + '|' + to;
    if (from === to) continue;
    if (!links.has(key)) links.set(key, {from, to, count: 0, uses: []});
    links.get(key).count += use.count;
    links.get(key).uses.push(use);
  }
  return {nodes: [...new Set(Object.values(members))].sort(), links: [...links.values()].sort((a, b) => b.count - a.count), members, uses};
}

/** The node of a graph with this address: its ID or the end of it. */
export const nodeIn = (graph, address) => onlyOne(matchIds(graph.nodes, address), address, graph.nodes);

/** The members that an address means: all of a node, or the one with this address. */
export function membersIn(graph, address) {
  const all = Object.keys(graph.members), [node, ...others] = matchIds(graph.nodes, address);
  if (node && !others.length) return all.filter(id => graph.members[id] === node);
  return [onlyOne(node ? [node, ...others] : matchIds(all, address), address, [...graph.nodes, ...all])];
}

/** {node: {neighbour: link}}: what each node uses, or with isBack what uses it. */
export function neighbours({links}, isBack = false) {
  const next = new Map();
  for (const link of links) {
    const [at, other] = isBack ? [link.to, link.from] : [link.from, link.to];
    if (!next.has(at)) next.set(at, new Map());
    next.get(at).set(other, link);
  }
  return next;
}

export {matchIds, onlyOne};
