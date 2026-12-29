// A small app with one planted fault of each kind, and one without a fault. Run: node --test test/*.test.mjs
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {after, test} from 'node:test';
import {describeMap, describeNode} from '../agents.mjs';
import {createModel} from '../model.mjs';
import {findCircles, findFaults, findNew} from '../rules.mjs';
import {scan} from '../scan/index.mjs';
import {openRepository} from '../scan/sources.mjs';
import {Index, toMermaid} from '../tree.mjs';
import {arcsOf, pointAt} from '../view/arcs.mjs';
import {pack, unpack} from '../view/pack.mjs';
import {spread} from '../view/spread.mjs';

const SOUND = {
  'src/assemble.mjs': `const page = (read, take) => take(read('frame.html').replace('FILES', () => ['chat.js', 'list/rows.js', 'list/styles.js', 'extensions/api.js'].map(read).join('\\n')), read('desktop.html'));
export const assembleApp = page;
export const assemble = (read, example, mode, take) => page(read, take);
`,
  'src/example.json': '{}', 'src/desktop.html': '<script>const shell = 1;</script>', 'src/frame.html': '<script>FILES\nstart();</script>',
  'src/editor/vendor/modules.json': '{"list/styles": ["../../list/styles.js"], "chat": ["../../chat.js"]}',
  'src/chat.js': "const {css} = require('list/styles');\nfunction start() { return drawRows(css); }\n",
  'src/list/rows.js': 'function drawRows(css) { return css; }\n', 'src/list/styles.js': "exports.css = 'a{}';\n",
  'src/extensions/api.js': 'function createApi() { return {addTabs() {}}; }\n',
  'src/built-in/lamp/index.js': "const {glow} = require('./glow.js');\nmodule.exports = circus => circus.addTabs(glow);\n", 'src/built-in/lamp/glow.js': 'exports.glow = 1;\n',
  '.github/workflows/build.yml': 'run: node src/assemble.mjs src/built-in/lamp/index.js\n', 'windows/watcher-files.txt': ''
};
const folders = [];
after(() => folders.forEach(folder => rmSync(folder, {recursive: true, force: true})));

/** Reads the small app with these files on top of it. */
async function read(changes = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'architecture-test-'));
  folders.push(folder);
  for (const [path, text] of Object.entries({...SOUND, ...changes})) {
    mkdirSync(dirname(join(folder, path)), {recursive: true});
    writeFileSync(join(folder, path), text);
  }
  const git = (...args) => execFileSync('git', ['-C', folder, '-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args], {stdio: 'ignore'});
  git('init');
  git('add', '.');
  git('commit', '-m', 'Test');
  const app = openRepository('app', folder), graph = await scan({app}), model = createModel(graph, [app]);
  return {...model, faults: findFaults(model, graph.facts)};
}

const faultsOf = ({faults}) => faults.filter(({level}) => level !== 'note').map(({rule, nodes}) => [rule, ...nodes].join(' '));

test('a sound app has no fault, and the model has its imports, its shared names and its calls of circus', async () => {
  const model = await read(), links = model.links.filter(({kind}) => !['build', 'file', 'inside'].includes(kind)).map(({from, to, kind}) => `${from} ${kind} ${to}`);
  assert.deepEqual(faultsOf(model), []);
  for (const link of ['app/src/chat.js#start shared app/src/list/rows.js#drawRows', 'app/src/built-in/lamp/index.js#module.exports call app/src/extensions/api.js#createApi.addTabs']) assert.ok(links.includes(link), `${link}\nis not in\n${links.join('\n')}`);
  assert.ok(links.some(link => /^app\/src\/chat\.js\S* import app\/src\/list\/styles\.js/.test(link)));
});

test('the page knows the bundled packages from a list of their own', async () => {
  const changes = {'src/chat.js': "const {css} = require('list/styles');\nconst parse = require('parser');\nfunction start() { return drawRows(parse(css)); }\n", 'src/editor/vendor/parser.js': 'module.exports = String;\n'};
  assert.notDeepEqual(faultsOf(await read(changes)), []);
  assert.deepEqual(faultsOf(await read({...changes, 'src/editor/vendor/packages.json': '{"parser": ["parser.js"]}'})), []);
});

test('a stand-in of the app keeps the names of the file that it replaces', async () => {
  const model = await read({
    'src/app/stand-ins.mjs': "export const standIns = {'list/rows.js': 'function drawRows() {}'};\n",
    'src/assemble.mjs': "import {standIns} from './app/stand-ins.mjs';\n" + SOUND['src/assemble.mjs'].replace('assembleApp = page', 'assembleApp = (read, take) => page(file => standIns[file] ?? read(file), take)')
  });
  assert.deepEqual(model.links.filter(({from, names}) => from === 'app/src/chat.js#start' && names.includes('drawRows')).map(({to}) => to), ['app/src/list/rows.js#drawRows']);
});

test('the model has what a file gets as a parameter, and follows it through lists, guards and the object circus', async () => {
  const model = await read({
    'src/assemble.mjs': SOUND['src/assemble.mjs'].replace("'chat.js', 'list/rows.js', 'list/styles.js', 'extensions/api.js']", "'view.js', 'extensions/api.js', 'page.js']"),
    'src/frame.html': '<script>FILES</script>',
    'src/view.js': 'function createView({rows}) {\n  const kinds = [];\n  return {\n    addKind(kind) { kinds.push(kind); },\n    draw() { for (const {show} of kinds) show(); return [...rows].map(row => row()); }\n  };\n}\n',
    'src/extensions/api.js': 'function createApi({view, rows}) {\n  const guard = run => (...values) => { try { return run(...values); } catch {} };\n  return {\n    addKind({show}) { view.addKind({show: guard(show)}); },\n    addRow(row) { rows.add(row); }\n  };\n}\nmodule.exports = createApi;\n',
    'src/page.js': 'const rows = new Set(), view = createView({rows});\nlet count = 0;\ncount++;\ncreateApi({view, rows});\n',
    'src/built-in/lamp/index.js': 'module.exports = circus => {\n  circus.addKind({show() {}});\n  circus.addRow(() => 1);\n};\n'
  });
  const passed = model.links.filter(({kind}) => kind === 'passed').map(({from, to, names, line}) => `${from.slice(8)}:${line} ${to.slice(8)} ${names}`).sort();
  assert.deepEqual(passed, [
    'extensions/api.js#createApi.addKind:4 view.js#createView.addKind view.addKind',
    'extensions/api.js#createApi.addRow:5 page.js#rows rows.add',
    'view.js#createView.draw:5 built-in/lamp/index.js#module.exports row,show',
    'view.js#createView.draw:5 page.js#rows rows'
  ]);
  assert.equal(model.nodes.find(({id}) => id === 'app/src/page.js#count').isChanged, true);
  assert.equal(model.nodes.find(({id}) => id === 'app/src/page.js#view').isChanged, undefined);
});

test('a link of a shared name tells which file changes the value', async () => {
  const model = await read({'src/list/rows.js': 'const drawn = [];\nlet last;\nfunction drawRows(css) { return css; }\n', 'src/chat.js': 'function start() { drawn.push(1); last = drawRows(); }\n'});
  const {names, changes} = model.links.filter(({from, kind}) => from === 'app/src/chat.js#start' && kind === 'shared').reduce((all, link) => ({names: [...all.names, ...link.names], changes: [...all.changes, ...link.changes ?? []]}), {names: [], changes: []});
  assert.deepEqual([names.sort(), changes.sort()], [['drawRows', 'drawn', 'last'], ['drawn', 'last']]);
});

const PLANTED = {
  'a name that nothing declares': [{'src/list/rows.js': 'function drawRows() { return forgotten(); }\n'}, 'undeclared app/src/list/rows.js'],
  'an import of a file that is not there': [{'src/list/styles.js': "require('list/nothing');\n"}, 'missing app/src/list/styles.js'],
  'a file that only the assembly names': [{'src/assemble.mjs': SOUND['src/assemble.mjs'].replace("'chat.js',", "'chat.js', 'gone.js',")}, 'missing app/src/assemble.mjs'],
  'two files with one name': [{'src/list/rows.js': 'function drawRows() {}\nfunction start() {}\n'}, /^twice .*app\/src\/(chat|list\/rows)\.js/],
  'an extension that calls what circus does not have': [{'src/built-in/lamp/index.js': "require('./glow.js');\nmodule.exports = circus => circus.addSun();\n"}, 'unknownCall app/src/built-in/lamp/index.js'],
  'an extension that takes a file of the app': [{'src/built-in/lamp/glow.js': "exports.glow = require('list/styles');\n"}, 'border app/src/built-in/lamp/glow.js app/src/list/styles.js'],
  'a circle': [{'src/list/styles.js': "exports.css = () => require('chat');\n"}, 'cycle interface/(files)/ interface/list/'],
  'a file that nothing uses': [{'src/alone.js': 'exports.alone = 1;\n'}, 'unused app/src/alone.js']
};
for (const [name, [changes, expected]] of Object.entries(PLANTED)) {
  test('finds ' + name, async () => {
    const found = faultsOf(await read(changes));
    assert.ok(found.some(fault => expected instanceof RegExp ? expected.test(fault) : fault === expected), `${expected}\nis not in\n${found.join('\n')}`);
  });
}

test('the same code gives the same model', async () => {
  const [first, second] = [await read(), await read()];
  assert.deepEqual(first.nodes, second.nodes);
  assert.deepEqual(first.links, second.links);
});

test('the page gets the whole model back', async () => {
  const model = await read(), whole = JSON.parse(JSON.stringify(model)), back = JSON.parse(JSON.stringify(unpack(JSON.parse(JSON.stringify(pack({...model, rules: {}}))))));
  const byId = (a, b) => a.id < b.id ? -1 : 1;
  assert.deepEqual(back.nodes.sort(byId), whole.nodes.sort(byId));
  // Only scripts need the rest.
  assert.deepEqual(back.links, whole.links.map(({calls, changes, ...link}) => link));
});

test('an agent can read what uses a file', async () => {
  const index = new Index(await read()), text = describeNode(index, 'app/src/list/rows.js');
  assert.match(text, /## Used by\n\n.*app\/src\/chat\.js:2 \(shared\): drawRows/s);
  assert.match(describeMap(index), /```mermaid\nflowchart LR\n/);
});

test('circles do not depend on the order of the links', () => {
  const edges = pairs => new Map(pairs.map(([from, ...to]) => [from, new Set(to)]));
  assert.deepEqual(findCircles(edges([['a', 'b'], ['b', 'c'], ['c', 'a', 'd'], ['e', 'a']])), [['a', 'b', 'c']]);
  assert.deepEqual(findCircles(edges([['e', 'a'], ['c', 'd', 'a'], ['b', 'c'], ['a', 'b']])), [['a', 'b', 'c']]);
});

test('only a circle that grew or appeared is new', () => {
  const circle = (...nodes) => ({rule: 'cycle', nodes, key: nodes.join('|')}), old = [circle('a', 'b', 'c')];
  assert.deepEqual(findNew([circle('a', 'b')], old), []);
  assert.equal(findNew([circle('a', 'b', 'c', 'd')], old).length, 1);
});

test('Mermaid gets nested blocks and no signs that break it', () => {
  assert.equal(toMermaid([{id: 'a', title: 'One "x"', blocks: [{id: 'b', title: 'b'}]}, {id: 'c', title: 'c'}], [{from: 'b', to: 'c', count: 3}, {from: 'b', to: 'hidden', count: 1}]),
    'flowchart LR\n  subgraph n0["One  x "]\n    n1["b"]\n  end\n  n2["c"]\n  n1 -->|3| n2\n');
});

test('the arches of a selection never share a path', () => {
  const box = (x, y) => ({x, y, width: 160, height: 46, isOpen: false}), boxes = new Map([['a', box(0, 0)], ['b', box(0, 100)], ['c', box(0, 200)], ['d', box(400, 100)], ['e', box(400, 0)]]);
  const arcs = arcsOf([{from: 'c', to: 'a'}, {from: 'a', to: 'c'}, {from: 'b', to: 'c'}, {from: 'c', to: 'b'}, {from: 'd', to: 'c'}, {from: 'c', to: 'e'}, {from: 'c', to: 'hidden'}], boxes);
  assert.equal(arcs.length, 6);
  for (const {from, to, start, end} of arcs) {
    for (const [id, {x, y}] of [[from, start], [to, end]]) {
      const {x: left, y: top, width, height} = boxes.get(id);
      assert.ok(x >= left && x <= left + width && y >= top && y <= top + height && (x === left || x === left + width || y === top || y === top + height), `${from} → ${to} starts and ends on the border of ${id}`);
    }
  }
  const middles = arcs.map(arc => pointAt(arc, .5));
  for (const [i, one] of middles.entries()) for (const other of middles.slice(i + 1)) assert.ok(Math.hypot(one.x - other.x, one.y - other.y) > 8);
  const ends = arcs.flatMap(({start, end}) => [start, end]);
  for (const [i, one] of ends.entries()) for (const other of ends.slice(i + 1)) assert.ok(Math.hypot(one.x - other.x, one.y - other.y) > 5);
});

test('the force field parts all blocks and keeps their order', () => {
  const place = (id, x, y, width = 100, height = 40, inner) => ({node: {id}, x, y, width, height, inner});
  const inner = {width: 248, height: 100, direction: 'DOWN', routes: [], places: [place('d1', 16, 44), place('d2', 132, 44)]};
  const base = {width: 420, height: 292, direction: 'DOWN', routes: [], places: [place('a', 100, 44), place('b', 40, 120), place('c', 156, 120), place('d', 16, 176, 248, 100, inner), place('e', 280, 176)]};
  assert.equal(spread(base, 0), base);
  const check = ({places, width, height}, radius) => {
    for (const [i, one] of places.entries()) {
      assert.ok(one.x >= 0 && one.y >= 0 && one.x + one.width <= width && one.y + one.height <= height, one.node.id + ' is in its owner');
      for (const other of places.slice(i + 1)) {
        const across = Math.max(one.x, other.x) - Math.min(one.x + one.width, other.x + other.width), down = Math.max(one.y, other.y) - Math.min(one.y + one.height, other.y + other.height);
        assert.ok(Math.max(across, down) >= radius * 2, `${one.node.id} and ${other.node.id} are ${radius * 2} apart`);
      }
    }
  };
  for (const radius of [10, 80, 160]) {
    const wide = spread(base, radius), [a, b, c, d, e] = wide.places;
    check(wide, radius);
    check(d.inner, radius);
    assert.ok(d.width >= d.inner.width && d.height >= d.inner.height);
    assert.ok(a.y < b.y && b.y === c.y && b.x < c.x && c.y < d.y && d.x < e.x);
  }
});
