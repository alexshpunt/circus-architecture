// Draws the graph and moves the camera over it.
import {arcsOf} from './arcs.mjs';
import {noteOf, sizeOf, widthOf} from './layout.mjs';

const SVG = 'http://www.w3.org/2000/svg';
const NEAREST = 3, FARTHEST = .01, FIT_NEAREST = 1.1, DRAG_FROM = 4, GLIDE_MS = 180, MARGIN = 32;
/** Below this many pixels nobody can read a name in its node. */
const READABLE = 7.5, FAR_FONT = 12;
/** The name of a closed node can be so much wider than the node on the screen. A wider one must not cover another node. */
const WIDER = 2.6;

function make(name, attributes = {}, ...children) {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) if (value !== undefined) element.setAttribute(key, value);
  element.append(...children);
  return element;
}

function cut(text, font, weight, width) {
  if (widthOf(text, font, weight) <= width) return text;
  let length = text.length;
  while (length > 1 && widthOf(text.slice(0, length) + '…', font, weight) > width) length--;
  return text.slice(0, length) + '…';
}

const round = ({x, y}) => x.toFixed(1) + ' ' + y.toFixed(1);
const pathOf = ({start, control, end}) => `M${round(start)}Q${round(control)} ${round(end)}`;

function lineOf(kind, arc, title) {
  const d = pathOf(arc);
  return make('g', {class: kind, 'data-from': arc.from, 'data-to': arc.to}, make('path', {class: 'touch', d}), make('path', {class: 'line', d}), make('title', {}, title));
}

export class Canvas {
  /** The nodes on the screen: {node, x, y, width, height, isOpen, element}. */
  boxes = new Map();
  camera = {x: 0, y: 0, k: 1};
  /** The camera shows the whole graph, and the user did not move it since. */
  isWhole = false;
  #svg; #world; #links; #far; #glide; #actions;

  /** actions: {select(id), toggle(id), selectPair(from, to), clear()}. */
  constructor(svg, actions) {
    this.#svg = svg;
    this.#actions = actions;
    this.#world = make('g');
    this.#links = make('g');
    this.#far = make('g', {class: 'far-names'});
    svg.append(make('defs', {}, ...['line', 'out', 'in'].map(name => make('marker', {id: 'arrow-' + name, class: 'arrow ' + name, viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 8, markerHeight: 8, markerUnits: 'userSpaceOnUse', orient: 'auto'}, make('path', {d: 'M0 .8 7.5 4 0 7.2z'})))),
      this.#world, this.#far);
    this.#listen();
    new ResizeObserver(() => this.#paint()).observe(svg);
  }

  /** layout: what Layout.of() returns for the parts. */
  draw(view, layout) {
    this.boxes.clear();
    this.#world.replaceChildren(...this.#content(view, layout, 0, 0), this.#links);
    this.size = {width: layout.width, height: layout.height};
    this.#paint();
  }

  #content(view, {places, routes, width, height}, left, top) {
    const blocks = new Map(places.map(place => [place.node.id, place]));
    const lines = arcsOf(routes, blocks, {width, height}).map(arc => {
      const {from, to, links} = arc;
      const count = links.reduce((sum, link) => sum + link.count, 0);
      return lineOf('link', arc, `${view.index.node(from).name} → ${view.index.node(to).name}: ${count} ${count === 1 ? 'use' : 'uses'}`);
    });
    return [...lines, ...places.map(place => {
      const {node, x, y, width, height, inner} = place, element = this.#node(view, place);
      this.boxes.set(node.id, {node, x: left + x, y: top + y, width, height, isOpen: Boolean(inner), element});
      if (inner) element.append(...this.#content(view, inner, left + x, top + y));
      return element;
    })];
  }

  #node(view, {node, x, y, width, height, inner}) {
    const {font} = sizeOf(node), size = inner ? 13 : font, canToggle = view.canToggle(node.id), note = inner ? '' : noteOf(view, node), textWidth = width - 24 - (canToggle ? 24 : 0);
    const name = cut(node.name, size, 600, textWidth), nameY = inner ? 23 : note ? height / 2 - 3 : height / 2 + size * .36;
    const isLight = !inner && !['part', 'folder'].includes(node.kind);
    const element = make('g', {class: `node ${node.kind}${inner ? ' open' : ''}${'line' in node ? ' declaration' : ''}`, 'data-id': node.id, transform: `translate(${x} ${y})`},
      make('rect', {class: 'box', width, height, rx: inner ? 10 : isLight ? 6 : 8}), make('text', {class: 'name', x: 12, y: nameY, 'font-size': size}, name));
    if (note) element.append(make('text', {class: 'note', x: 12, y: nameY + 16, 'font-size': 11}, cut(note, 11, 400, width - 24)));
    if (name !== node.name || node.path) element.append(make('title', {}, node.path ?? node.name));
    if (canToggle) {
      // The chevron stands directly after the name.
      const at = 12 + widthOf(name, size, 600), middle = nameY - size * .36;
      element.append(make('g', {class: 'chevron', transform: `translate(${at} ${middle - 12})`},
        make('rect', {width: 24, height: 24, rx: 5}), make('path', {d: inner ? 'M8.5 10.5 12 14l3.5-3.5' : 'M10.5 8.5 14 12l-3.5 3.5'}), make('title', {}, inner ? 'Close (Enter)' : 'Open (Enter)')));
    }
    return element;
  }

  /** Marks nodes and draws the links of the selection as arches over the quiet lines. lit: Set of IDs, or undefined for no marks. chosen: ID. arrows: [{from, to, way}] with way 'out' or 'in'. */
  mark({lit, chosen, arrows = []}) {
    this.#svg.classList.toggle('dimmed', Boolean(lit));
    for (const [id, {element}] of this.boxes) {
      element.classList.toggle('lit', Boolean(lit?.has(id)));
      element.classList.toggle('chosen', id === chosen);
    }
    const drawn = new Set(arrows.map(({from, to}) => from + '|' + to));
    for (const line of this.#world.querySelectorAll('.link')) line.classList.toggle('replaced', drawn.has(line.dataset.from + '|' + line.dataset.to));
    const arcs = arcsOf(arrows, this.boxes), crossed = new Set(arcs.flatMap(({crosses}) => crosses));
    this.#links.replaceChildren(...arcs.map(arc => lineOf('arc ' + arc.way, arc, [arc.from, arc.to].map(id => this.boxes.get(id).node.name).join(' → '))), ...[...crossed].map(id => {
      // A line cannot go around each block. The names of the others then stand over it.
      const {x, y, element} = this.boxes.get(id), texts = [...element.querySelectorAll(':scope > :is(.name, .note)')].map(text => text.cloneNode(true));
      return make('g', {class: 'over ' + element.getAttribute('class'), transform: `translate(${x} ${y})`}, ...texts);
    }));
  }

  // Camera

  /** Shows these nodes, or everything. */
  fit(ids, {nearest = FIT_NEAREST, isInstant = false} = {}) {
    const boxes = ids?.map(id => this.boxes.get(id)).filter(Boolean) ?? [];
    const all = boxes.length ? boxes : [{x: 0, y: 0, ...this.size}], {clientWidth, clientHeight} = this.#svg;
    if (!clientWidth || !this.size) return;
    const left = Math.min(...all.map(box => box.x)), top = Math.min(...all.map(box => box.y));
    const width = Math.max(...all.map(box => box.x + box.width)) - left, height = Math.max(...all.map(box => box.y + box.height)) - top;
    const k = Math.max(FARTHEST, Math.min(nearest, (clientWidth - MARGIN * 2) / width, (clientHeight - MARGIN * 2) / height));
    this.isWhole = !boxes.length;
    this.#moveTo({k, x: (clientWidth - width * k) / 2 - left * k, y: (clientHeight - height * k) / 2 - top * k}, isInstant);
  }

  /** Moves only if the node is not on the screen or too small to read. */
  bring(id) {
    const box = this.boxes.get(id);
    if (!box) return;
    const {x, y, k} = this.camera, {clientWidth, clientHeight} = this.#svg, isInside = box.x * k + x >= 0 && box.y * k + y >= 0 && (box.x + box.width) * k + x <= clientWidth && (box.y + box.height) * k + y <= clientHeight;
    if (!isInside || 12 * k < READABLE) this.fit([id], {nearest: Math.max(1, Math.min(k, 1.5))});
  }

  /** Keeps the left top corner of a node in its place while change() draws again. */
  hold(id, change) {
    const before = this.boxes.get(id), {k} = this.camera;
    change();
    const after = this.boxes.get(id);
    if (before && after) this.#hold({k, x: this.camera.x + (before.x - after.x) * k, y: this.camera.y + (before.y - after.y) * k});
  }

  zoom(factor, x = this.#svg.clientWidth / 2, y = this.#svg.clientHeight / 2) {
    const {camera} = this, k = Math.min(NEAREST, Math.max(FARTHEST, camera.k * factor)), ratio = k / camera.k;
    this.#hold({k, x: x - (x - camera.x) * ratio, y: y - (y - camera.y) * ratio});
  }

  move(x, y) { this.#hold({...this.camera, x: this.camera.x + x, y: this.camera.y + y}); }

  /** The closed node nearest to the middle of the screen. */
  middle() {
    const {x, y, k} = this.camera, left = (this.#svg.clientWidth / 2 - x) / k, top = (this.#svg.clientHeight / 2 - y) / k;
    const far = ({x, y, width, height}) => Math.hypot(x + width / 2 - left, y + height / 2 - top);
    return [...this.boxes.values()].filter(({isOpen}) => !isOpen).reduce((best, box) => !best || far(box) < far(best) ? box : best, undefined)?.node.id;
  }

  #hold(camera) {
    this.isWhole = false;
    this.#set(camera);
  }

  #set(camera) {
    cancelAnimationFrame(this.#glide);
    this.camera = camera;
    this.#paint();
  }

  #moveTo(target, isInstant) {
    if (isInstant || matchMedia('(prefers-reduced-motion: reduce)').matches) return this.#set(target);
    cancelAnimationFrame(this.#glide);
    const start = this.camera, begun = performance.now();
    const step = now => {
      const part = Math.min(1, (now - begun) / GLIDE_MS), eased = 1 - (1 - part) ** 3;
      this.camera = {k: start.k + (target.k - start.k) * eased, x: start.x + (target.x - start.x) * eased, y: start.y + (target.y - start.y) * eased};
      this.#paint();
      if (part < 1) this.#glide = requestAnimationFrame(step);
    };
    this.#glide = requestAnimationFrame(step);
  }

  #paint() {
    const {x, y, k} = this.camera;
    this.#world.setAttribute('transform', `translate(${x} ${y}) scale(${k})`);
    this.#svg.classList.toggle('far', 12 * k < READABLE);
    this.#paintFarNames();
  }

  /**
   * From far away the names of the nodes are too small. The parts and what is directly in them, and the modules, then get a name of constant size where
   * there is room: first the open ones in their corner, from the outside to the inside, then the closed ones over their middle.
   */
  #paintFarNames() {
    const {x, y, k} = this.camera, {clientWidth, clientHeight} = this.#svg, taken = [], names = [];
    const all = 12 * k < READABLE ? [...this.boxes.values()].filter(({node: {kind, parent}}) => kind === 'part' || kind === 'folder' || !parent.includes('/')) : [];
    const seen = all.filter(({isOpen}) => !isOpen).map(box => ({id: box.node.id, left: box.x * k + x, top: box.y * k + y, width: box.width * k, height: box.height * k}));
    const meets = ({left, top, width, height}, other) => left < other.left + other.width && other.left < left + width && top < other.top + other.height && other.top < top + height;
    for (const {node, isOpen, ...box} of [...all.filter(({isOpen}) => isOpen), ...all.filter(({isOpen}) => !isOpen)]) {
      const font = isOpen ? FAR_FONT : FAR_FONT - 2, width = widthOf(node.name, font, 600) + 8, height = font + 5, seenWidth = box.width * k, seenHeight = box.height * k;
      if (isOpen && (width > seenWidth || height > seenHeight)) continue;
      const left = box.x * k + x + (isOpen ? 3 : (seenWidth - width) / 2), top = box.y * k + y + (isOpen ? 3 : (seenHeight - height) / 2);
      if (left > clientWidth || top > clientHeight || left + width < 0 || top + height < 0) continue;
      const place = {left, top, width, height};
      if (taken.some(other => meets(place, other)) || (!isOpen && width > seenWidth * WIDER && seen.some(other => other.id !== node.id && meets(place, other)))) continue;
      taken.push(place);
      names.push(make('g', {class: isOpen ? node.kind : 'closed', transform: `translate(${left} ${top})`}, make('rect', {width, height, rx: 4}), make('text', {x: 4, y: font + .5, 'font-size': font}, node.name)));
    }
    this.#far.replaceChildren(...names);
  }

  // Pointer

  #listen() {
    const svg = this.#svg;
    let drag;
    svg.addEventListener('wheel', event => {
      event.preventDefault();
      const {left, top} = svg.getBoundingClientRect(), steps = event.deltaY * (event.deltaMode ? 16 : 1) * (event.ctrlKey ? 4 : 1);
      this.zoom(Math.exp(-Math.max(-240, Math.min(240, steps)) * .0018), event.clientX - left, event.clientY - top);
    }, {passive: false});
    svg.addEventListener('pointerdown', event => {
      if (event.button > 1) return;
      drag = {x: event.clientX, y: event.clientY, target: event.target, isMoved: false};
    });
    svg.addEventListener('pointermove', event => {
      if (!drag) return;
      if (!drag.isMoved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_FROM) return;
      if (!drag.isMoved) {
        drag.isMoved = true;
        svg.setPointerCapture(event.pointerId);
        svg.classList.add('moving');
      }
      this.move(event.clientX - drag.x, event.clientY - drag.y);
      Object.assign(drag, {x: event.clientX, y: event.clientY});
    });
    const end = event => {
      const {target, isMoved} = drag ?? {isMoved: true};
      drag = undefined;
      svg.classList.remove('moving');
      if (!isMoved && event.type === 'pointerup' && event.button === 0) this.#press(target);
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    svg.addEventListener('dblclick', event => {
      const node = event.target.closest('.node');
      if (node && !event.target.closest('.chevron')) this.#actions.toggle(node.dataset.id);
    });
  }

  #press(target) {
    const node = target.closest('.node'), line = target.closest('.link, .arc');
    if (target.closest('.chevron')) return this.#actions.toggle(node.dataset.id);
    // A line lies in the element of the node that holds it.
    if (line) return this.#actions.selectPair(line.dataset.from, line.dataset.to);
    if (node) this.#actions.select(node.dataset.id); else this.#actions.clear();
  }

  /** The nearest node in a direction, for the arrow keys. */
  nextTo(id, key) {
    const box = this.boxes.get(id);
    if (!box) return this.boxes.keys().next().value;
    const [dx, dy] = {ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1]}[key];
    const middle = ({x, y, width, height}) => [x + width / 2, y + height / 2], [startX, startY] = middle(box);
    let best, least = Infinity;
    for (const [other, place] of this.boxes) {
      if (other === id || place.node.parent !== box.node.parent) continue;
      const [x, y] = middle(place), along = (x - startX) * dx + (y - startY) * dy, across = Math.abs((x - startX) * dy) + Math.abs((y - startY) * dx);
      if (along > 1 && along + across * 2 < least) [best, least] = [other, along + across * 2];
    }
    return best;
  }
}
