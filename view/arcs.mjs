// Curves for the links. Each one is an arch that bows to the left of its own direction, so the two directions between
// two blocks never share a path. All ends on one side of a block keep a distance from each other.
const SPACE = 12, CORNER = 10, INSET = 40, STEPS = 16, NEAR = 4, OUTSIDE = 5;
/** How far an arch bows, as a part of its length. It takes a flatter or a wider one only to go around other blocks. */
const BOWS = [1, .6, .3, 1.4, 1.9, 2.6], BOW = .2, MORE_BOW = .12, MORE_AT = 1500;

const clamp = (value, least, most) => Math.max(least, Math.min(most, value));

/** The point of a box from which an arch starts: its middle, or in a large box the point next to the other end. */
function anchorOf({x, y, width, height}, near) {
  const left = Math.min(INSET, width / 2), top = Math.min(INSET, height / 2);
  return {x: clamp(near.x, x + left, x + width - left), y: clamp(near.y, y + top, y + height - top)};
}

const middleOf = ({x, y, width, height}) => ({x: x + width / 2, y: y + height / 2});

/** Where the ray from a point in a box leaves the box: {side, at}, with the distance along this side. */
function exitOf(box, from, to) {
  const dx = to.x - from.x, dy = to.y - from.y;
  const across = dx ? ((dx > 0 ? box.x + box.width : box.x) - from.x) / dx : Infinity, down = dy ? ((dy > 0 ? box.y + box.height : box.y) - from.y) / dy : Infinity;
  if (across < down) return {side: dx > 0 ? 'right' : 'left', at: from.y + dy * across - box.y};
  return {side: dy >= 0 ? 'bottom' : 'top', at: Number.isFinite(down) ? from.x + dx * down - box.x : from.x - box.x};
}

function pointOf(box, {side, at}) {
  if (side === 'left' || side === 'right') return {x: side === 'left' ? box.x : box.x + box.width, y: box.y + at};
  return {x: box.x + at, y: side === 'top' ? box.y : box.y + box.height};
}

/** A point of the curve, with t from 0 to 1. */
export const pointAt = ({start, control, end}, t) => ({
  x: (1 - t) ** 2 * start.x + 2 * t * (1 - t) * control.x + t ** 2 * end.x, y: (1 - t) ** 2 * start.y + 2 * t * (1 - t) * control.y + t ** 2 * end.y
});

function bend(from, to, bow) {
  // Both directions use the same two points, or their arches could cross.
  const isFirst = from.id < to.id, one = isFirst ? from : to, other = isFirst ? to : from;
  const near = anchorOf(one, middleOf(other)), far = anchorOf(other, near), [first, last] = isFirst ? [near, far] : [far, near];
  const dx = last.x - first.x, dy = last.y - first.y, length = Math.hypot(dx, dy) || 1, out = pointOf(from, exitOf(from, first, last)), into = pointOf(to, exitOf(to, last, first));
  const height = 2 * bow * (BOW + MORE_BOW * Math.min(1, length / MORE_AT));
  const control = {x: (out.x + into.x) / 2 + dy * height, y: (out.y + into.y) / 2 - dx * height};
  const exits = {from: exitOf(from, first, control), to: exitOf(to, last, control)};
  return {control, exits, start: pointOf(from, exits.from), end: pointOf(to, exits.to)};
}

/** The blocks that a curve crosses on its way. */
function crossed(curve, blocks, ends) {
  const hit = new Set();
  for (let i = 1; i < STEPS; i++) {
    const {x, y} = pointAt(curve, i / STEPS);
    for (const box of blocks) if (x > box.x - NEAR && x < box.x + box.width + NEAR && y > box.y - NEAR && y < box.y + box.height + NEAR) hit.add(box.id);
  }
  return [...hit].filter(id => !ends.includes(id));
}

function leaves(curve, {width, height}) {
  for (let i = 1; i < STEPS; i++) {
    const {x, y} = pointAt(curve, i / STEPS);
    if (x < NEAR || y < NEAR || x > width - NEAR || y > height - NEAR) return true;
  }
  return false;
}

/** Moves the ends on one side of a box apart, and keeps their order. */
function spread(exits, length) {
  if (exits.length < 2) return;
  const room = Math.max(0, length - CORNER * 2), space = Math.min(SPACE, room / (exits.length - 1)), wanted = exits.toSorted((a, b) => a.at - b.at);
  const placed = [];
  for (const {at} of wanted) placed.push(Math.max(at, (placed.at(-1) ?? -Infinity) + space));
  const shift = wanted.reduce((sum, {at}, i) => sum + at - placed[i], 0) / wanted.length;
  let least = CORNER;
  for (const [i, exit] of wanted.entries()) {
    exit.at = clamp(placed[i] + shift, least, length - CORNER - space * (wanted.length - 1 - i));
    least = exit.at + space;
  }
}

/**
 * arrows: [{from, to}] with IDs. boxes: Map of ID to {x, y, width, height, isOpen}.
 * area: {width, height} of the block that holds them all, if the curves must stay in it.
 * Returns the arrows that have both boxes, with {start, control, end} of a quadratic curve and the IDs of the closed boxes that it crosses.
 */
export function arcsOf(arrows, boxes, area) {
  const all = new Map([...boxes].map(([id, {x, y, width, height, isOpen}]) => [id, {id, x, y, width, height, isOpen}])), blocks = [...all.values()].filter(({isOpen}) => !isOpen);
  const shown = arrows.filter(({from, to}) => all.has(from) && all.has(to)), keys = new Set(shown.map(({from, to}) => from + '|' + to));
  const arcs = shown.map(arrow => {
    const from = all.get(arrow.from), to = all.get(arrow.to), ends = [arrow.from, arrow.to], isAlone = !keys.has(arrow.to + '|' + arrow.from);
    let best, least = Infinity;
    for (const bow of BOWS.flatMap(size => isAlone ? [size, -size] : [size])) {
      const curve = bend(from, to, bow), cost = crossed(curve, blocks, ends).length + Math.abs(Math.abs(bow) - 1) / 4 + (bow < 0 ? .1 : 0) + (area && leaves(curve, area) ? OUTSIDE : 0);
      if (cost < least) [best, least] = [curve, cost];
    }
    return {...arrow, ...best};
  });
  const sides = Map.groupBy(arcs.flatMap(({from, to, exits}) => [{id: from, exit: exits.from}, {id: to, exit: exits.to}]), ({id, exit: {side}}) => side + '|' + id);
  for (const ends of sides.values()) {
    const {width, height} = all.get(ends[0].id), {side} = ends[0].exit;
    spread(ends.map(({exit}) => exit), side === 'left' || side === 'right' ? height : width);
  }
  return arcs.map(({control, exits, ...arrow}) => {
    const curve = {control, start: pointOf(all.get(arrow.from), exits.from), end: pointOf(all.get(arrow.to), exits.to)};
    return {...arrow, ...curve, crosses: crossed(curve, blocks, [arrow.from, arrow.to])};
  });
}
