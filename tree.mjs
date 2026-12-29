// Quick answers about a model: its tree, and which links join which nodes. The page of the map uses this file too.

export const fileOf = id => id.split('#', 1)[0];

export class Index {
  #nodes; #children; #paths = new Map(); #joined;

  constructor(model) {
    this.model = model;
    this.#nodes = new Map(model.nodes.map(node => [node.id, node]));
    this.#children = Map.groupBy(model.nodes, ({parent}) => parent);
  }

  node(id) { return this.#nodes.get(id); }
  /** Without an id: the parts. */
  children(id) { return this.#children.get(id) ?? []; }

  /** From the part to the node itself. */
  path(id) {
    if (!this.#paths.has(id)) {
      const node = this.node(id);
      this.#paths.set(id, node ? [...node.parent ? this.path(node.parent) : [], node] : []);
    }
    return this.#paths.get(id);
  }

  partOf(id) { return this.path(id)[0]; }
  filesIn(id) { return this.node(id).kind === 'file' ? [this.node(id)] : this.children(id).flatMap(({id: child}) => this.filesIn(child)); }
  isInside(id, owner) { return this.path(id).includes(this.node(owner)); }

  /** The links that cross the border of a node. */
  linksOf(id) { return this.model.links.filter(({from, to}) => this.isInside(from, id) !== this.isInside(to, id)); }

  /** The links between the children of a node, or between the parts: [{from, to, links}]. isWanted: which links count. */
  between(id, isWanted = () => true) {
    this.#joined ??= this.#join();
    return [...this.#joined.get(id)?.values() ?? []].flatMap(({from, to, links}) => {
      const wanted = links.filter(isWanted);
      return wanted.length ? [{from, to, links: wanted}] : [];
    });
  }

  /** Puts each link under the innermost node that holds both of its ends. A link of a node with its own content belongs nowhere. */
  #join() {
    const joined = new Map();
    for (const link of this.model.links) {
      const from = this.path(link.from), to = this.path(link.to);
      const depth = from.findIndex((node, i) => node !== to[i]);
      if (depth < 0 || !to[depth]) continue;
      const owner = from[depth - 1]?.id, key = from[depth].id + '|' + to[depth].id;
      if (!joined.has(owner)) joined.set(owner, new Map());
      const pairs = joined.get(owner);
      if (!pairs.has(key)) pairs.set(key, {from: from[depth].id, to: to[depth].id, links: []});
      pairs.get(key).links.push(link);
    }
    return joined;
  }
}

/** A text for Mermaid. blocks: [{id, title, blocks?}], links: [{from, to, count}]. The numbers of the blocks do not depend on their order in memory. */
export function toMermaid(blocks, links) {
  const lines = ['flowchart LR'], names = new Map();
  const safe = text => text.replace(/["<>#&]/g, ' ');
  const add = (list, space) => {
    for (const {id, title, blocks: inner} of list) {
      names.set(id, 'n' + names.size);
      if (!inner?.length) {
        lines.push(`${space}${names.get(id)}["${safe(title)}"]`);
        continue;
      }
      lines.push(`${space}subgraph ${names.get(id)}["${safe(title)}"]`);
      add(inner, space + '  ');
      lines.push(space + 'end');
    }
  };
  add(blocks, '  ');
  for (const {from, to, count} of links) if (names.has(from) && names.has(to)) lines.push(`  ${names.get(from)} -->${count > 1 ? `|${count}|` : ''} ${names.get(to)}`);
  return lines.join('\n') + '\n';
}
