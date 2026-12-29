// The rules of the architecture. Each one follows from a document of Circus or from a class of bugs, and none has an invented limit.
import {Index, KINDS, fileOf} from './model.mjs';

/** level: 'error' is broken or forbidden, 'warning' makes changes harder, 'note' is only good to know. */
export const RULES = {
  unread: {level: 'error', title: 'A file that this tool cannot read', why: 'Its links are not in the map.'},
  missing: {level: 'error', title: 'An import of a file that is not there', why: 'It fails when the code runs.'},
  undeclared: {level: 'error', title: 'A name that nothing declares', why: 'The page stops with a ReferenceError when it comes to this line.'},
  otherPage: {level: 'warning', title: 'A name that only the other page has', why: 'The app and the prototype share this file. The name must stay behind a condition, or the page stops with a ReferenceError.'},
  twice: {level: 'error', title: 'Two files declare one name in the shared script', why: 'The last one wins without a word, also for the code of the first one.'},
  unheard: {level: 'error', title: 'A message that nobody receives', why: 'The other program does not know its name, so nothing happens.'},
  unknownCall: {level: 'error', title: 'An extension calls what circus does not have', why: 'The call fails, and the extension goes off.'},
  border: {level: 'error', title: 'An extension and the rest of Circus reach into each other', why: 'An extension gets only the object circus. See docs/extensions.md of the app, Built-in extensions.'},
  direction: {level: 'error', title: 'A part uses the code of a part that it must not know', why: 'The parts are separate programs that only send messages. See docs/architecture.md of the app.'},
  cycle: {level: 'warning', title: 'Modules that need each other in a circle', why: 'None of them can change, move or be tested alone.'},
  unused: {level: 'warning', title: 'A file that nothing uses', why: 'It is dead code, or something starts it in a way that this tool does not see.'},
  system: {level: 'warning', title: 'A condition for one system outside of platform/', why: 'Code for one system belongs behind platform/. See CONTRIBUTING.md of Circus Core.'},
  hidden: {level: 'note', title: 'Files that use names of others without an import', why: 'The page joins them into one script. Only the order in src/assemble.mjs holds them together, and no file shows what it needs.'}
};

/** The parts whose code a part can use. Tools and checks can use all. */
const CAN_USE = {
  interface: [], extensions: ['interface'], watcher: ['build'], build: ['interface', 'watcher', 'extensions', 'kit'], windows: [], kit: ['interface', 'build'],
  'herdr-core': ['agent-host', 'ghostty-vt'], 'agent-host': [], 'ghostty-vt': []
};
/** These parts have entries that a person or a system starts. */
const STARTED = new Set(['checks', 'app-tools', 'core-tools']);
const isPackage = part => !(part in CAN_USE);
const CIRCUS = ['app/src/extensions/api.js', 'app/src/extensions/window.js', 'app/src/extensions/core-kit.js'];

/** The groups of names that reach each other in a circle. edges: {from: Set of to}. */
export function findCircles(edges) {
  const number = new Map(), low = new Map(), stack = [], circles = [];
  const visit = at => {
    number.set(at, number.size);
    low.set(at, number.get(at));
    stack.push(at);
    for (const next of edges.get(at) ?? []) {
      if (!number.has(next)) visit(next);
      if (stack.includes(next)) low.set(at, Math.min(low.get(at), low.get(next)));
    }
    if (low.get(at) !== number.get(at)) return;
    const circle = stack.splice(stack.indexOf(at));
    if (circle.length > 1) circles.push(circle.sort());
  };
  for (const at of [...edges.keys()].sort()) if (!number.has(at)) visit(at);
  return circles;
}

function cyclesOf(index) {
  const {model} = index, isWanted = ({kind, from, to}) => KINDS[kind].isCode && !index.node(fileOf(from)).isTest && !index.node(fileOf(to)).isTest;
  const containers = [undefined, ...model.nodes.filter(({kind}) => kind === 'part' || kind === 'folder').map(({id}) => id)];
  return containers.flatMap(id => {
    // In Rust the file of a module and the files inside it use each other by design.
    const isRoot = child => /\.rs$/.test(child) && (/\/(mod|lib|main)\.rs$/.test(child) || id?.endsWith('/' + child.split('/').at(-1).replace(/\.rs$/, '') + '/'));
    const pairs = index.between(id, isWanted).filter(({from, to}) => !isRoot(from) && !isRoot(to));
    const edges = new Map();
    for (const {from, to} of pairs) edges.set(from, (edges.get(from) ?? new Set()).add(to));
    return findCircles(edges).map(circle => {
      const names = circle.map(child => index.node(child).name), place = id ? index.path(id).map(({name}) => name).join(' / ') : 'the parts';
      const back = pairs.filter(({from, to}) => circle.includes(from) && circle.includes(to)).sort((a, b) => a.links.length - b.links.length).slice(0, 5)
        .map(({from, to, links}) => `${index.node(from).name} → ${index.node(to).name} (${links.length})`).join(', ');
      return {rule: 'cycle', nodes: circle, text: `${circle.length} in ${place}: ${names.slice(0, 12).join(', ')}${names.length > 12 ? ' …' : ''}. Weakest links: ${back}`};
    });
  });
}

function bordersOf(index) {
  return index.model.links.flatMap(link => {
    const from = fileOf(link.from), to = fileOf(link.to), [fromPart, toPart] = [index.partOf(from).id, index.partOf(to).id];
    if (!KINDS[link.kind].isCode || index.node(from).isTest) return [];
    const at = {nodes: [from, to], name: link.names.join(', '), line: link.line};
    const extension = id => index.path(id)[1].id;
    if (fromPart === 'extensions' && (toPart === 'extensions' ? extension(from) !== extension(to) : !CIRCUS.includes(to))) return [{rule: 'border', ...at}];
    const allowed = CAN_USE[fromPart];
    return fromPart !== toPart && allowed && !allowed.includes(toPart) ? [{rule: 'direction', ...at}] : [];
  });
}

function unusedOf(index) {
  const used = new Set(index.model.links.filter(({kind}) => kind !== 'inside').map(({to}) => fileOf(to)));
  // A package can start its files by names that it puts together. The compiler of Rust and that of C# tell about dead code themselves.
  return index.model.nodes.filter(({id, kind, isTest, path, tags}) => kind === 'file' && !isTest && !used.has(id) && !tags.includes('documented') && !STARTED.has(index.partOf(id).id) && !isPackage(index.partOf(id).id) && !/\.(rs|cs)$/.test(path))
    .map(({id}) => ({rule: 'unused', nodes: [id]}));
}

function hiddenOf(index) {
  const shared = Map.groupBy(index.model.links.filter(({kind}) => kind === 'shared'), ({from}) => fileOf(from));
  return [...shared].map(([file, links]) => {
    const names = new Set(links.flatMap(link => link.names)), others = [...new Set(links.map(({to}) => fileOf(to)))].sort();
    return {rule: 'hidden', nodes: [file, ...others], text: `${names.size} names from ${others.length} files`, weight: names.size};
  }).sort((a, b) => b.weight - a.weight);
}

/** A name can be missing in only one of the two pages that share the file. */
const isInOther = (fact, facts) => fact.type === 'undeclared' && !facts.some(other => other.type === fact.type && other.file === fact.file && other.name === fact.name && other.page !== fact.page);

/** facts: those of the graph. Returns [{rule, level, nodes, text, line, key}]. key stays the same while the fault is the same. */
export function findFaults(model, facts) {
  const index = new Index(model), isInPlatform = ({file}) => !file.includes('/herdr-core/src/') || /\/platform(\/|\.rs)/.test(file) || index.node(file).isTest;
  const systems = Map.groupBy(facts.filter(fact => fact.type === 'system' && !isInPlatform(fact)), ({file}) => file);
  const found = [
    ...facts.filter(({type}) => type !== 'system').map(({type, file, other, name, text, line, channel, page}) =>
      ({rule: isInOther({type, file, name, page}, facts) ? 'otherPage' : type, nodes: [file, other].filter(Boolean), text: text ?? [name, channel, page && `in the page ${page}`].filter(Boolean).join(', '), line})),
    ...bordersOf(index).map(({name, ...fault}) => ({...fault, text: name})),
    ...cyclesOf(index), ...unusedOf(index),
    ...[...systems].map(([file, all]) => ({rule: 'system', nodes: [file], text: `${all.length} conditions`, line: all[0].line})),
    ...hiddenOf(index)
  ];
  const order = Object.keys(RULES);
  const faults = found.map(({weight, ...fault}) => ({...fault, level: RULES[fault.rule].level, key: [fault.rule, ...fault.nodes, ...['cycle', 'system', 'hidden'].includes(fault.rule) ? [] : [fault.text ?? '']].join('|')}));
  return [...new Map(faults.map(fault => [fault.key, fault])).values()].sort((a, b) => order.indexOf(a.rule) - order.indexOf(b.rule));
}

/** The faults that the older state did not have. A circle that became smaller is not a new one, and neither is a file that now uses fewer files. */
export function findNew(faults, before) {
  const keys = new Set(before.map(({key}) => key));
  const isPartOf = (fault, old) => old.rule === fault.rule && (fault.rule === 'cycle' || old.nodes[0] === fault.nodes[0]) && fault.nodes.every(id => old.nodes.includes(id));
  return faults.filter(fault => !keys.has(fault.key) && !(['cycle', 'hidden'].includes(fault.rule) && before.some(old => isPartOf(fault, old))));
}
