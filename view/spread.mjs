// The force field: each block pushes the others away from itself. The order and the rows of the blocks stay, so a wider field shows the same picture with more room for the lines.

/** A gap that is wider than this one before may become smaller in relation to the others. */
const KEPT_GAP = 40;

/**
 * New middles along one axis. blocks: [{middle, before, size}], with the size before and now. mustPart(i, j): these two keep a distance on this axis.
 * One pass pushes only forward and one only backward. Both keep all distances, so their mean does too, and the graph grows to both sides.
 */
function push(blocks, distance, mustPart) {
  const order = blocks.map((_, i) => i).sort((a, b) => blocks[a].middle - blocks[b].middle || a - b), forward = blocks.map(({middle}) => middle), backward = [...forward];
  const pairs = [];
  for (const [at, i] of order.entries()) for (const j of order.slice(at + 1)) if (mustPart(i, j)) {
    const one = blocks[i], other = blocks[j], gap = other.middle - one.middle - (one.before + other.before) / 2;
    pairs.push([i, j, (one.size + other.size) / 2 + Math.min(gap, KEPT_GAP) + distance]);
  }
  for (const [i, j, least] of pairs) forward[j] = Math.max(forward[j], forward[i] + least);
  for (const [i, j, least] of pairs.toReversed()) backward[i] = Math.min(backward[i], backward[j] - least);
  return forward.map((middle, i) => (middle + backward[i]) / 2);
}

/** layout: what Layout.of() returns. radius: of the field around each block. Returns such a layout with other places and sizes. */
export function spread(layout, radius) {
  if (!radius || !layout.places.length) return layout;
  const {places, direction} = layout, grown = places.map(place => {
    if (!place.inner) return place;
    const inner = spread(place.inner, radius);
    return {...place, inner, width: Math.max(place.width, inner.width), height: Math.max(place.height, inner.height)};
  });
  const axis = (start, size) => places.map((place, i) => ({middle: place[start] + place[size] / 2, before: place[size], size: grown[i][size]}));
  const across = axis('x', 'width'), down = axis('y', 'height'), [rows, columns] = direction === 'DOWN' ? [down, across] : [across, down];
  // Blocks of different rows part between the rows, and blocks of one row part along the row.
  const areInRows = (i, j) => Math.abs(rows[i].middle - rows[j].middle) >= (rows[i].before + rows[j].before) / 2 - .5;
  const alongRows = push(rows, radius * 2, areInRows), alongColumns = push(columns, radius * 2, (i, j) => !areInRows(i, j));
  const [x, y] = direction === 'DOWN' ? [alongColumns, alongRows] : [alongRows, alongColumns];
  const fit = (middles, start, size) => {
    const first = Math.min(...middles.map((middle, i) => middle - grown[i][size] / 2)), shift = Math.min(...places.map(place => place[start])) - first;
    const end = Math.max(...places.map(place => place[start] + place[size])), last = Math.max(...middles.map((middle, i) => middle + grown[i][size] / 2)) + shift;
    return {shift, total: Math.max(layout[size], last + layout[size] - end)};
  };
  const wide = fit(x, 'x', 'width'), high = fit(y, 'y', 'height');
  return {...layout, width: wide.total, height: high.total, places: grown.map((place, i) => ({...place, x: x[i] - place.width / 2 + wide.shift, y: y[i] - place.height / 2 + high.shift}))};
}
