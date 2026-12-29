// Places the nodes. Each open node gets a layout of its own, so a change inside one part does not move the inside of the others.
const PAD = 16, HEAD = 36;
export const SIZES = {
  part: {height: 58, min: 180, font: 14}, folder: {height: 46, min: 120, font: 13}, file: {height: 32, min: 80, font: 12}, declaration: {height: 26, min: 60, font: 12}
};
export const sizeOf = ({kind}) => SIZES[kind] ?? SIZES.declaration;
const SIDE = 12, CHEVRON = 24, WIDEST = 300;

/** Of the area for the graph in a usual window. */
const ASPECT = 1.3;

const OPTIONS = {
  'elk.algorithm': 'layered', 'elk.edgeRouting': 'ORTHOGONAL', 'elk.aspectRatio': String(ASPECT),
  'elk.layered.mergeEdges': 'true', 'elk.spacing.nodeNode': '16', 'elk.spacing.edgeNode': '10', 'elk.spacing.edgeEdge': '5', 'elk.spacing.componentComponent': '24',
  'elk.layered.spacing.nodeNodeBetweenLayers': '36', 'elk.layered.spacing.edgeNodeBetweenLayers': '12', 'elk.layered.spacing.edgeEdgeBetweenLayers': '5',
  'elk.padding': `[top=${HEAD + 8},left=${PAD},bottom=${PAD},right=${PAD}]`, 'elk.randomSeed': '1'
};

const pen = document.createElement('canvas').getContext('2d');
export function widthOf(text, font, weight = 400) {
  pen.font = `${weight} ${font}px "Segoe UI", system-ui, sans-serif`;
  return pen.measureText(text).width;
}

/** The second line of a node. */
export function noteOf(view, node) {
  if (node.about) return node.about;
  if (node.kind !== 'folder') return '';
  const count = view.index.filesIn(node.id).length;
  return count === 1 ? '1 file' : count + ' files';
}

function closedSize(view, node) {
  const {height, min, font} = sizeOf(node), names = widthOf(node.name, font, 600), note = widthOf(noteOf(view, node), 11);
  return {width: Math.ceil(Math.min(WIDEST, Math.max(min, Math.max(names + (view.canOpen(node.id) ? CHEVRON : 0), note) + SIDE * 2))), height};
}

export class Layout {
  #engine; #known = new Map();

  constructor(engine) { this.#engine = engine; }

  /** Returns {width, height, places: [{node, x, y, width, height, inner?}], routes: [{from, to, links, points}]}. */
  async of(view, id) {
    const placed = await Promise.all(view.childrenOf(id).map(async node => {
      const inner = view.isOpen(node.id) ? await this.of(view, node.id) : undefined;
      const least = inner ? widthOf(node.name, 13, 600) + CHEVRON + SIDE * 2 : 0;
      return {node, inner, ...inner ? {width: Math.max(inner.width, least), height: inner.height} : closedSize(view, node)};
    }));
    const key = [id, view.version, ...placed.map(({node, width, height}) => `${node.id}:${width}:${height}`)].join('|');
    if (!this.#known.has(key)) this.#known.set(key, await this.#place(placed, view.index.between(id, view.isWanted)));
    const {width, height, positions, routes} = this.#known.get(key);
    return {width, height, routes, places: placed.map(place => ({...place, ...positions.get(place.node.id)}))};
  }

  /** Tries both directions and takes the one that shows larger on the screen. */
  async #place(placed, pairs) {
    const [right, down] = await Promise.all(['RIGHT', 'DOWN'].map(direction => this.#placeTo(direction, placed, pairs)));
    const scale = ({width, height}) => Math.min(ASPECT / width, 1 / height);
    return scale(down) > scale(right) ? down : right;
  }

  async #placeTo(direction, placed, pairs) {
    const result = await this.#engine.layout({
      id: 'root', layoutOptions: {...OPTIONS, 'elk.direction': direction, ...pairs.length > 250 && {'elk.layered.thoroughness': '2'}},
      children: placed.map(({node, width, height}) => ({id: node.id, width, height})),
      edges: pairs.map(({from, to}, i) => ({id: 'e' + i, sources: [from], targets: [to]}))
    });
    return {
      width: result.width, height: result.height, positions: new Map(result.children.map(({id, x, y}) => [id, {x, y}])),
      routes: result.edges.map(({sections}, i) => ({...pairs[i], points: sections.flatMap(({startPoint, bendPoints = [], endPoint}) => [startPoint, ...bendPoints, endPoint])}))
    };
  }

  /** Forgets the layouts of earlier filters. */
  forget() { this.#known.clear(); }
}
