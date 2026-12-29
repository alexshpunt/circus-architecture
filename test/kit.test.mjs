// The tools for scripts about the architecture, on a small map. Run: node --test test/*.test.mjs
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {createMap, joinUses} from '../graph.mjs';
import * as kit from '../kit/index.mjs';
import {KINDS} from '../model.mjs';

const {circles, contacts, cuts, inside, move, path, reach, split, state, without} = kit;

const folder = (id, parent) => ({id, kind: 'folder', name: id.split('/').at(-2), parent});
const file = (path, parent, more) => ({id: 'app/' + path, kind: 'file', name: path.split('/').at(-1), parent, path, lines: 1, ...more});
const link = (from, to, kind = 'import', line = 3) => ({from: 'app/src/' + from, to: 'app/src/' + to, kind, names: ['x'], count: 1, line});

/** list → (files) → list is a circle through main.js, and shop uses list. The files of a test and a message are extra. */
const map = createMap({
  kinds: KINDS,
  nodes: [
    {id: 'interface', kind: 'part', name: 'Interface'}, {id: 'watcher', kind: 'part', name: 'Watcher'},
    folder('interface/(files)/', 'interface'), folder('interface/list/', 'interface'), folder('interface/shop/', 'interface'),
    file('src/main.js', 'interface/(files)/'), file('src/icons.js', 'interface/(files)/'),
    file('src/list/rows.js', 'interface/list/'), file('src/list/index.js', 'interface/list/'), file('src/shop/index.js', 'interface/shop/'),
    file('src/shop/shop.test.js', 'interface/shop/', {isTest: true}), file('src/watch.mjs', 'watcher'),
    {id: 'app/src/main.js#start', kind: 'function', name: 'start', parent: 'app/src/main.js', line: 1}, {id: 'app/src/main.js#stop', kind: 'function', name: 'stop', parent: 'app/src/main.js', line: 5}
  ],
  links: [
    link('main.js#start', 'list/index.js'), link('list/rows.js', 'icons.js'), link('icons.js', 'main.js'), link('list/index.js', 'list/rows.js'), link('shop/index.js', 'list/rows.js', 'shared', 7),
    link('shop/shop.test.js', 'main.js'), link('main.js#stop', 'main.js#start', 'inside'), link('main.js', 'watch.mjs', 'message')
  ]
});
const [FILES, LIST, SHOP] = ['interface/(files)/', 'interface/list/', 'interface/shop/'];
const pairsOf = ({links}) => links.map(({from, to}) => `${from} ${to}`).sort();

test('find takes a path on the disk, an ID and the end of it, and tells what else is possible', () => {
  for (const address of ['src/list', 'src/list/', './src/list', 'app/src/list', 'interface/list/', 'list']) assert.equal(map.find(address).id, LIST, address);
  assert.equal(map.find('src/main.js').id, 'app/src/main.js');
  assert.equal(map.find('main.js#start').id, 'app/src/main.js#start');
  assert.throws(() => map.find('index.js'), /2 places.*list\/index\.js.*shop\/index\.js/);
  assert.throws(() => map.find('src'), /2 places.*interface, watcher/);
  assert.throws(() => map.find('src/icon.js'), /Similar: app\/src\/icons\.js/);
});

test('a graph has the links of the code between the modules, with the place of each use', () => {
  const g = map.graph('interface');
  assert.deepEqual(g.nodes, [FILES, LIST, SHOP]);
  assert.deepEqual(pairsOf(g), [`${FILES} ${LIST}`, `${LIST} ${FILES}`, `${SHOP} ${LIST}`]);
  assert.equal(g.links.find(({from}) => from === SHOP).uses[0].at, 'app/src/shop/index.js:7');
  assert.ok(pairsOf(map.graph('interface', {tests: true})).includes(`${SHOP} ${FILES}`));
  assert.deepEqual(pairsOf(map.graph()), []);
  assert.deepEqual(pairsOf(map.graph('', {kinds: ['message']})), ['interface watcher']);
  assert.deepEqual(pairsOf(map.graph('src/main.js')), ['app/src/main.js#stop app/src/main.js#start']);
  assert.equal(map.graph('interface', {by: 'file'}).nodes.length, 5);
  assert.throws(() => map.graph('interface', {kinds: ['imports']}), /The kinds are import, shared/);
});

test('circles, reach and path follow the links', () => {
  const g = map.graph('interface');
  assert.deepEqual(circles(g), [[FILES, LIST]]);
  assert.deepEqual(reach(g, 'shop'), [LIST, FILES]);
  assert.deepEqual(reach(g, 'shop', {back: true}), []);
  assert.deepEqual(reach(g, 'list', {back: true}).sort(), [FILES, SHOP]);
  assert.deepEqual(path(g, 'shop', '(files)').map(({to}) => to), [LIST, FILES]);
  assert.deepEqual(path(g, 'list', 'list').map(({to}) => to), [FILES, LIST]);
  assert.deepEqual(path(g, 'list', 'shop'), []);
});

test('inside shows which file of a module joins it with others', () => {
  assert.deepEqual(inside(map.graph('interface'), '(files)').find(({id}) => id.endsWith('main.js')), {id: 'app/src/main.js', uses: [LIST], usedBy: []});
});

test('a variant is a new graph, and the old one stays', () => {
  const g = map.graph('interface'), before = structuredClone(g);
  assert.deepEqual(circles(without(g, 'main.js')), []);
  assert.deepEqual(without(g, 'list', 'shop').nodes, [FILES]);
  assert.deepEqual(pairsOf(without(g, {from: 'shop', to: 'list'})), [`${FILES} ${LIST}`, `${LIST} ${FILES}`]);
  assert.deepEqual(circles(move(g, 'icons.js', 'list')), [[FILES, LIST]]);
  assert.deepEqual(move(g, 'list', 'shop').nodes, [FILES, SHOP]);
  assert.ok(move(g, 'rows.js', 'rows').nodes.includes('rows'));
  assert.deepEqual(split(g, '(files)').nodes, ['app/src/icons.js', 'app/src/main.js', LIST, SHOP]);
  assert.throws(() => without(g, 'lists'), /Nothing has the address "lists"/);
  assert.deepEqual(g, before);
});

test('without takes single uses out of a link', () => {
  const g = map.graph('interface');
  assert.deepEqual(pairsOf(without(g, {from: 'main.js#start', to: 'list'})), [`${LIST} ${FILES}`, `${SHOP} ${LIST}`]);
  assert.deepEqual(pairsOf(without(g, {from: 'rows.js', to: 'icons.js'})), [`${FILES} ${LIST}`, `${SHOP} ${LIST}`]);
  assert.equal(without(g, {from: 'rows.js', to: 'main.js'}).links.length, 3);
  assert.throws(() => without(g, {from: 'main.js#begin', to: 'list'}), /Nothing has the address "main.js#begin"/);
});

test('cuts finds the cheapest links that open the largest circle, and keeps those without a price', () => {
  const use = (user, used, to = used) => ({user, used, from: user, to, count: 1});
  // a → b → c → a, and b → a. The link a → b needs three names. Without both links of b, which need two, there is no circle.
  const g = joinUses({a: 'a', b: 'b', c: 'c', d: 'd'}, [use('a', 'b', 'b#1'), use('a', 'b', 'b#2'), use('a', 'b', 'b#3'), use('b', 'c'), use('c', 'a'), use('b', 'a'), use('c', 'd')]);
  const pairs = found => found.links.map(({from, to}) => from + to).sort();
  const [best, ...others] = cuts(g);
  assert.deepEqual([pairs(best), best.cost, best.left], [['ba', 'bc'], 2, 0]);
  assert.ok(others.some(cut => pairs(cut).join() === 'ab' && cut.cost === 3 && cut.left === 0));
  assert.deepEqual(cuts(g, {cost: ({from}) => from === 'b' ? Infinity : 1}).map(pairs), [['ab'], ['ca']]);
  assert.deepEqual(cuts(without(g, 'a')), []);
});

test('contacts finds a direct way and one through the function between two places, in both directions', () => {
  const method = (path, name, line, end) => ({id: `app/src/${path}#${name}`, kind: 'function', name, parent: 'app/src/' + path, line, end});
  const small = createMap({kinds: KINDS, nodes: [
    {id: 'interface', kind: 'part', name: 'Interface'}, ...['lamp', 'api', 'view'].map(name => folder(`interface/${name}/`, 'interface')),
    file('src/lamp/index.js', 'interface/lamp/'), file('src/api/index.js', 'interface/api/'), file('src/view/index.js', 'interface/view/'),
    method('api/index.js', 'addKind', 10, 12), method('api/index.js', 'addPage', 20, 22)
  ], links: [
    link('lamp/index.js', 'api/index.js#addKind', 'call', 1), link('lamp/index.js', 'api/index.js#addPage', 'call', 2),
    link('api/index.js#addKind', 'view/index.js', 'passed', 11), {...link('view/index.js', 'lamp/index.js', 'passed', 5), calls: [[5, 1, 3]]}, link('view/index.js', 'api/index.js', 'message')
  ]});
  const ways = contacts(small, 'lamp', 'view').map(way => way.map(({from, to}) => `${from.slice(8)} ${to.slice(8)}`));
  assert.deepEqual(ways, [['view/index.js lamp/index.js'], ['lamp/index.js api/index.js#addKind', 'api/index.js#addKind view/index.js']]);
  assert.deepEqual(contacts(small, 'view', 'lamp').length, 2);
});

test('state finds the shared values that change, and who changes them', () => {
  const shared = (from, changes) => ({...link(from, 'main.js', 'shared'), names: ['count', 'fixed'], ...changes && {changes}});
  const small = createMap({...map.model, links: [shared('list/rows.js', ['count']), shared('shop/index.js'), link('shop/index.js', 'main.js')]});
  assert.deepEqual(state(small, small.graph('interface')), [{name: 'count', owner: FILES, file: 'app/src/main.js', isOwn: false, changedBy: [LIST], readBy: [SHOP]}]);
});

test('the skill has a row for each tool, and no row for a tool that is gone', () => {
  const skill = readFileSync(new URL('../.agents/skills/circus-architecture/SKILL.md', import.meta.url), 'utf8');
  const rows = [...skill.matchAll(/^\| `(\w+)\([^`]*`(?! of the map)/gm)].map(([, name]) => name);
  assert.deepEqual(rows.sort(), Object.keys(kit).sort());
});
