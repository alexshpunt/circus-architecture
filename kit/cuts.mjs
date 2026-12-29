// Where a circle is cheapest to open.
import {circles} from './ways.mjs';
import {without} from './variants.mjs';

/** How many different names a link needs: each one is a place in a file that must get it in another way. */
export const namesIn = ({uses}) => new Set(uses.map(({user, to}) => user + '|' + to)).size;

/**
 * The cheapest ways to make the largest circle smaller, the best first: [{links, cost, left}]. links: the links that must go
 * together. left: the size of the largest circle after it. The best one takes the most nodes out for its cost.
 * cost(link): the price of a link, the number of its names if you give none. Infinity keeps a link, such as one from a parent to its parts.
 */
export function cuts(graph, {cost = namesIn} = {}) {
  const [circle] = circles(graph);
  if (!circle) return [];
  const inner = graph.links.filter(({from, to}) => circle.includes(from) && circle.includes(to)).map(link => ({link, price: cost(link)})), found = new Map();
  for (const start of circle) for (const end of circle) {
    const cut = start !== end && cheapestCut(inner, start, end);
    if (cut) found.set(cut.links.map(({from, to}) => from + '|' + to).sort().join(), cut);
  }
  return [...found.values()].map(cut => ({...cut, left: circles(without(graph, ...cut.links.map(({from, to}) => ({from, to}))))[0]?.length ?? 0}))
    .sort((a, b) => (circle.length - b.left) / b.cost - (circle.length - a.left) / a.cost || a.left - b.left);
}

/** The cheapest links without which start does not reach end: the maximum flow between them fills these links. */
function cheapestCut(inner, start, end) {
  const room = new Map(), change = (from, to, by) => room.set(from, (room.get(from) ?? new Map()).set(to, (room.get(from)?.get(to) ?? 0) + by));
  for (const {link, price} of inner) change(link.from, link.to, price);
  for (;;) {
    const before = new Map([[start, undefined]]);
    for (const [at] of before) for (const [next, free] of room.get(at) ?? []) if (free > 0 && !before.has(next)) before.set(next, at);
    if (!before.has(end)) {
      const cut = inner.filter(({link}) => before.has(link.from) && !before.has(link.to));
      return {links: cut.map(({link}) => link), cost: cut.reduce((sum, {price}) => sum + price, 0)};
    }
    const way = [];
    for (let at = end; at !== start; at = before.get(at)) way.push([before.get(at), at]);
    const flow = Math.min(...way.map(([from, to]) => room.get(from).get(to)));
    if (flow === Infinity) return;
    for (const [from, to] of way) {
      change(from, to, -flow);
      change(to, from, flow);
    }
  }
}
