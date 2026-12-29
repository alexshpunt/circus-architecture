// What a node is made of.
import {membersIn} from '../graph.mjs';

/** The members of a node with the other nodes that each one uses and that use it, the most connected first: [{id, uses, usedBy}]. */
export function inside(graph, address) {
  const rows = new Map(membersIn(graph, address).map(id => [id, {id, uses: new Set(), usedBy: new Set()}]));
  for (const {user, used} of graph.uses) {
    if (graph.members[user] === graph.members[used]) continue;
    rows.get(user)?.uses.add(graph.members[used]);
    rows.get(used)?.usedBy.add(graph.members[user]);
  }
  return [...rows.values()].map(({id, uses, usedBy}) => ({id, uses: [...uses], usedBy: [...usedBy]}))
    .sort((a, b) => b.uses.length + b.usedBy.length - a.uses.length - a.usedBy.length);
}
