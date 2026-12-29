// Changed copies of a graph: what would the architecture be if. The code stays as it is.
import {joinUses, matchIds, membersIn, nodeIn, onlyOne} from '../graph.mjs';

/** A copy of the graph without some things: each one is the address of a node or of a member, or a link {from, to}. */
export function without(graph, ...things) {
  const gone = new Set(things.filter(thing => typeof thing === 'string').flatMap(address => membersIn(graph, address)));
  const cut = new Set(things.filter(thing => typeof thing !== 'string').map(({from, to}) => nodeIn(graph, from) + '|' + nodeIn(graph, to)));
  const members = Object.fromEntries(Object.entries(graph.members).filter(([id]) => !gone.has(id)));
  return joinUses(members, graph.uses.filter(({user, used}) => user in members && used in members && !cut.has(members[user] + '|' + members[used])));
}

/** A copy of the graph in which a member, or all members of a node, are in another node. A name that no node has makes a new node. */
export function move(graph, address, to) {
  const found = matchIds(graph.nodes, to), target = found.length ? onlyOne(found, to, graph.nodes) : to;
  return joinUses({...graph.members, ...Object.fromEntries(membersIn(graph, address).map(id => [id, target]))}, graph.uses);
}

/** A copy of the graph in which each member of a node is a node of its own. */
export function split(graph, address) {
  return joinUses({...graph.members, ...Object.fromEntries(membersIn(graph, address).map(id => [id, id]))}, graph.uses);
}
