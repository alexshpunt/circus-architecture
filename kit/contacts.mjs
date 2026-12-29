// How two places work together, also when no file of the one names a file of the other.
import {fileOf} from '../tree.mjs';

/**
 * The ways between two places of the map, such as an extension and a module, the direct ones first. A way is a list of one or two
 * links of the model. The second link starts inside the function that the first one calls, such as circus.addFileKind(), which calls
 * the viewer. A way can start at both places: the module can also call a function that the extension gave. map: what load() returns.
 */
export function contacts(map, one, other) {
  const [first, second] = [map.find(one).id, map.find(other).id], {index, model} = map;
  const isIn = (id, owner) => index.isInside(id, owner), isOutside = id => !isIn(id, first) && !isIn(id, second);
  const isTest = id => index.node(fileOf(id)).isTest;
  const links = model.links.filter(({kind, from, to}) => (model.kinds[kind].isCode || kind === 'passed') && !isTest(from) && !isTest(to));
  /** The lines of the functions that a link uses. */
  const usedLines = ({to, calls}) => calls?.map(([, start, end]) => [start, end]) ?? (to.includes('#') ? [[index.node(to).line, index.node(to).end]] : []);
  const isAfter = (link, next) => {
    const lines = next.calls?.map(([line]) => line) ?? [next.line];
    return usedLines(link).some(([start, end]) => lines.some(line => line >= start && line <= end));
  };
  const ways = (start, end) => {
    const out = links.filter(({from}) => isIn(from, start)), into = Map.groupBy(links.filter(({to}) => isIn(to, end)), ({from}) => fileOf(from));
    const through = out.filter(({to}) => isOutside(to)).flatMap(link => (into.get(fileOf(link.to)) ?? []).filter(next => isAfter(link, next)).map(next => [link, next]));
    return [...out.filter(({to}) => isIn(to, end)).map(link => [link]), ...through];
  };
  return [...ways(first, second), ...ways(second, first)].sort((a, b) => a.length - b.length);
}
