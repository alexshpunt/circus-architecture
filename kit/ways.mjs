// Who reaches whom.
import {neighbours, nodeIn} from '../graph.mjs';
import {findCircles} from '../rules.mjs';

/** The groups of nodes in which each one reaches each other one, the largest first. */
export function circles(graph) {
  const edges = new Map([...neighbours(graph)].map(([at, others]) => [at, others.keys()]));
  return findCircles(edges).sort((a, b) => b.length - a.length);
}

/** All that a node uses, directly or through others, the nearest first. back: true gives all that uses the node. */
export function reach(graph, address, {back = false} = {}) {
  const start = nodeIn(graph, address), next = neighbours(graph, back), seen = new Set([start]);
  for (const at of seen) for (const other of next.get(at)?.keys() ?? []) seen.add(other);
  seen.delete(start);
  return [...seen];
}

/** The shortest way from one node to another, as links. It is empty if there is no way. From a node to itself: the smallest circle through it. */
export function path(graph, from, to) {
  const start = nodeIn(graph, from), end = nodeIn(graph, to), next = neighbours(graph), ways = new Map([[start, []]]);
  for (const [at, way] of ways) {
    for (const [other, link] of next.get(at) ?? []) {
      if (other === end) return [...way, link];
      if (!ways.has(other)) ways.set(other, [...way, link]);
    }
  }
  return [];
}
