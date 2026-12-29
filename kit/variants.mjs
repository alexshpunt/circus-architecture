// Changed copies of a graph: what would the architecture be if. The code stays as it is.
import {joinUses, matchIds, membersIn, onlyOne} from '../graph.mjs';

/** Tells whether a use begins or ends at this address: a node, a member, or a declaration such as chat.js#elapsed. side: 'from' or 'to'. */
function isAt(graph, address, side) {
  if (!matchIds(graph.nodes, address).length && !matchIds(Object.keys(graph.members), address).length) {
    const names = [...new Set(graph.uses.map(use => use[side]))], name = onlyOne(matchIds(names, address), address, names);
    return use => use[side] === name;
  }
  const members = new Set(membersIn(graph, address));
  return use => members.has(side === 'from' ? use.user : use.used);
}

/**
 * A copy of the graph without some things: each one is the address of a node or of a member, or a link {from, to}. The ends of
 * a link can be nodes, members or declarations, so {from: 'steps', to: 'chat.js#elapsed'} takes only the uses of this name.
 */
export function without(graph, ...things) {
  const gone = new Set(things.filter(thing => typeof thing === 'string').flatMap(address => membersIn(graph, address)));
  const cut = things.filter(thing => typeof thing !== 'string').map(({from, to}) => [isAt(graph, from, 'from'), isAt(graph, to, 'to')]);
  const members = Object.fromEntries(Object.entries(graph.members).filter(([id]) => !gone.has(id)));
  return joinUses(members, graph.uses.filter(use => use.user in members && use.used in members && !cut.some(([begins, ends]) => begins(use) && ends(use))));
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
