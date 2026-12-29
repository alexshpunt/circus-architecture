// Joins the parts of the page: the toolbar, the graph and the panel.
import {describeNode, describeView} from '../agents.mjs';
import {Canvas} from './draw.mjs';
import {Layout} from './layout.mjs';
import {unpack} from './pack.mjs';
import {copy, h, Panel, placeOf} from './panel.mjs';
import {spread} from './spread.mjs';
import {View} from './state.mjs';

const RESULTS = 50, SLOW_MS = 400, ZOOM_STEP = 1.3, STEP = 60;
const $ = id => document.getElementById(id);

const view = new View(unpack(JSON.parse($('model').textContent)));
const worker = URL.createObjectURL(new Blob([$('elk-worker').textContent], {type: 'text/javascript'}));
const layouts = new Layout(new ELK({workerFactory: () => new Worker(worker)}));
const canvas = new Canvas($('graph'), {
  select: id => { showTab('details'); view.select({node: id}); }, toggle: id => view.toggle(id), clear: () => view.select(),
  selectPair: (from, to) => { showTab('details'); view.select({pair: [from, to]}); }
});
const panel = new Panel($('panel'), view, (id, fault) => {
  if (fault) view.reveal(undefined, {fault: fault.key}, fault.nodes); else view.reveal(id);
});
let tab = 'details', drawing = 0, layout, radius = 0;

// The graph

async function redraw({hold, goTo, isNewView, isInstant} = {}) {
  const mine = ++drawing, slow = setTimeout(() => { $('status').textContent = 'Placing the blocks…'; }, SLOW_MS);
  try {
    const next = await layouts.of(view);
    if (mine !== drawing) return;
    layout = next;
    if (hold) canvas.hold(hold, draw); else draw();
    $('empty').hidden = layout.places.length > 0;
    if (goTo?.length === 1) canvas.bring(goTo[0]); else if (goTo) canvas.fit(goTo);
    if (view.isFocused || isNewView) canvas.fit(undefined, {isInstant});
    $('status').textContent = '';
  } catch (error) {
    if (mine === drawing) $('status').textContent = 'The graph could not be placed: ' + error.message;
  } finally {
    clearTimeout(slow);
  }
}

function draw() {
  canvas.draw(view, spread(layout, radius));
  mark();
}

/** The whole graph stays whole on the screen. Otherwise the selected block, or the one in the middle, stays in its place. */
function drawWithRadius() {
  const {node} = view.selection;
  if (!layout) return;
  if (canvas.isWhole) { draw(); canvas.fit(undefined, {isInstant: true}); } else canvas.hold(canvas.boxes.has(node) ? node : canvas.middle(), draw);
}

const inside = id => [...canvas.boxes.keys()].filter(other => view.index.isInside(other, id));

/** Marks the graph and names the lines that it draws for the selection. */
function show(marks) {
  canvas.mark(marks);
  const ways = new Set(marks.arrows?.map(({way}) => way));
  $('legend').hidden = !ways.size;
  for (const item of $('legend').children) item.hidden = !ways.has(item.dataset.way);
}

function mark() {
  const {node, pair, fault: key} = view.selection, {index} = view;
  const arrows = new Map(), add = (from, to, way = 'out') => { if (from !== to) arrows.set(from + '|' + to, {from, to, way}); };
  if (node && canvas.boxes.has(node)) {
    for (const {from, to} of view.linksOf(node)) {
      const isOut = index.isInside(from, node), other = isOut ? to : from;
      if (!view.isShown(other)) continue;
      const seen = view.standsFor(other);
      // An owner of the selected node cannot be the end of an arrow.
      if (!index.isInside(node, seen)) isOut ? add(node, seen, 'out') : add(seen, node, 'in');
    }
    return show({chosen: node, arrows: [...arrows.values()], lit: litWith([node, ...[...arrows.values()].flatMap(({from, to}) => [from, to])], [node])});
  }
  if (pair) {
    for (const {from, to} of linksOfPair(pair)) add(view.standsFor(from), view.standsFor(to));
    return show({arrows: [...arrows.values()], lit: litWith([...pair, ...[...arrows.values()].flatMap(({from, to}) => [from, to])])});
  }
  const fault = index.model.faults.find(other => other.key === key);
  if (!fault) return show({});
  if (fault.rule === 'cycle') {
    const owner = index.node(fault.nodes[0]).parent, circle = new Set(fault.nodes);
    for (const {from, to} of index.between(owner, link => view.isWanted(link) && index.model.kinds[link.kind].isCode)) if (circle.has(from) && circle.has(to)) add(from, to);
    return show({arrows: [...arrows.values()], lit: litWith(fault.nodes, fault.nodes)});
  }
  for (const other of fault.nodes.slice(1)) add(fault.nodes[0], other);
  show({chosen: fault.nodes[0], arrows: [...arrows.values()], lit: litWith(fault.nodes)});
}

/** These nodes with all their owners, and the content of the whole ones. */
function litWith(ids, whole = []) { return new Set([...ids.flatMap(id => view.index.path(id).map(node => node.id)), ...whole.flatMap(inside)]); }

function linksOfPair([from, to]) {
  return view.linksOf(from).filter(link => view.index.isInside(link.from, from) && view.index.isInside(link.to, to));
}

// The panel

function showTab(name) {
  tab = name;
  for (const button of document.querySelectorAll('[role=tab]')) button.setAttribute('aria-selected', String(button.dataset.tab === name));
  if (name !== 'faults') panel.leave();
  showPanel();
}

function showPanel() {
  const {node, pair, fault} = view.selection;
  if (tab === 'faults') return panel.showFaults(fault);
  if (node) panel.showNode(node); else if (pair) panel.showPair(pair, linksOfPair(pair)); else panel.showNothing('Select a block or a line to see what it uses and what uses it.');
}

// The toolbar

const setCount = (element, text) => { element.querySelector('.value').textContent = text; };

function updateToolbar() {
  const {level, selection, isFocused, model, index} = view;
  $('level').value = level;
  $('level').querySelector('[value=mixed]').hidden = level !== 'mixed';
  $('focus').setAttribute('aria-pressed', String(isFocused));
  $('focus').disabled = !selection.node;
  $('focus').title = !selection.node ? 'Select a block first' : isFocused ? 'Show the whole graph again (N)' : 'Show only the selected block and its neighbours (N)';
  const kinds = shownKinds(), shown = kinds.filter(kind => !view.hiddenKinds.has(kind)).length, parts = index.children();
  setCount($('kinds-button'), shown === kinds.length ? 'all' : `${shown} of ${kinds.length}`);
  setCount($('parts-button'), (view.hiddenParts.size ? `${parts.length - view.hiddenParts.size} of ${parts.length}` : 'all') + (view.hasTests ? '' : ', no tests'));
  setCount($('faults-tab'), String(model.faults.filter(fault => fault.level !== 'note').length));
}

const shownKinds = () => Object.keys(view.model.kinds);

function checkbox(title, about, isChecked, onChange) {
  const input = h('input', {type: 'checkbox', checked: isChecked, onchange: () => onChange(input.checked)});
  return h('label', {}, input, h('span', {}, title, about && h('small', {}, about)));
}

function fillMenus() {
  $('kinds').replaceChildren(...shownKinds().map(kind => checkbox(view.model.kinds[kind].title, view.model.kinds[kind].about, !view.hiddenKinds.has(kind), isOn => view.setKind(kind, isOn))));
  $('parts').replaceChildren(checkbox('Tests', 'Files that only check others', view.hasTests, isOn => view.setTests(isOn)), h('hr'),
    ...view.index.children().map(({id, name, about}) => checkbox(name, about, !view.hiddenParts.has(id), isOn => view.setPart(id, isOn))));
}

for (const menu of document.querySelectorAll('[popover]')) {
  menu.addEventListener('beforetoggle', event => {
    if (event.newState !== 'open') return;
    fillMenus();
    const {left, bottom} = document.querySelector(`[popovertarget=${menu.id}]`).getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(left, innerWidth - 328)) + 'px';
    menu.style.top = bottom + 4 + 'px';
  });
}

$('level').addEventListener('change', event => view.openTo(event.target.value));
$('focus').addEventListener('click', () => view.setFocused(!view.isFocused));
$('fit').addEventListener('click', () => canvas.fit());
$('nearer').addEventListener('click', () => canvas.zoom(ZOOM_STEP));
$('farther').addEventListener('click', () => canvas.zoom(1 / ZOOM_STEP));
$('copy').addEventListener('click', event => {
  const {node} = view.selection;
  copy(event.currentTarget, describeView(view) + (node ? '\n' + describeNode(view.index, node) : ''));
});
for (const button of document.querySelectorAll('[role=tab]')) button.addEventListener('click', () => showTab(button.dataset.tab));

const remember = (key, value) => { try { localStorage.setItem('circus-architecture-' + key, value); } catch { /* A sandbox has no storage. */ } };
const recall = key => { try { return localStorage.getItem('circus-architecture-' + key); } catch { return null; } };

let frame;
$('radius').value = recall('radius') ?? 0;
radius = $('radius').valueAsNumber;
$('radius').addEventListener('input', event => {
  radius = event.target.valueAsNumber;
  remember('radius', radius);
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(drawWithRadius);
});

const THEMES = ['light dark', 'light', 'dark'];
$('theme').addEventListener('change', event => setTheme(event.target.value));
function setTheme(theme) {
  document.documentElement.style.colorScheme = theme;
  $('theme').value = theme;
  remember('theme', theme);
}
// In Circus the page has the theme of Circus.
const given = new URLSearchParams(location.search).get('theme');
if (THEMES.includes(given)) {
  document.documentElement.style.colorScheme = given;
  $('theme').parentElement.hidden = true;
} else setTheme(THEMES.find(theme => theme === recall('theme')) ?? THEMES[0]);

// Search

const search = $('search'), results = $('results');
let found = [], active = 0;

function find(text) {
  const wanted = text.trim().toLowerCase();
  if (!wanted) return [];
  const rank = ({id, name, line}) => {
    const own = name.toLowerCase(), order = own === wanted ? 0 : own.startsWith(wanted) ? 1 : own.includes(wanted) ? 2 : line === undefined && id.toLowerCase().includes(wanted) ? 3 : undefined;
    return order === undefined ? undefined : order * 2 + (line === undefined ? 0 : 1);
  };
  return view.model.nodes.map(node => ({node, rank: rank(node)})).filter(({rank: order}) => order !== undefined)
    .sort((a, b) => a.rank - b.rank || a.node.name.length - b.node.name.length || (a.node.id < b.node.id ? -1 : 1)).slice(0, RESULTS).map(({node}) => node);
}

function showResults() {
  const isOpen = Boolean(search.value.trim());
  results.hidden = !isOpen;
  search.setAttribute('aria-expanded', String(isOpen));
  results.replaceChildren(...found.map((node, i) => h('li', {id: 'result-' + i, role: 'option', 'aria-selected': String(i === active), onpointerdown: event => { event.preventDefault(); choose(i); }}, h('b', {}, node.name), h('span', {class: 'where'}, placeOf(view, node.id)))),
    ...found.length ? [] : [h('li', {class: 'none'}, 'Nothing has this name.')]);
  if (found.length) search.setAttribute('aria-activedescendant', 'result-' + active); else search.removeAttribute('aria-activedescendant');
  results.children[active]?.scrollIntoView({block: 'nearest'});
}

function choose(i) {
  if (!found[i]) return;
  closeSearch();
  showTab('details');
  view.reveal(found[i].id);
  $('graph').focus();
}

function closeSearch() {
  search.value = '';
  showResults();
}

search.addEventListener('input', () => { found = find(search.value); active = 0; showResults(); });
search.addEventListener('blur', () => { results.hidden = true; });
search.addEventListener('focus', () => { if (search.value) showResults(); });
search.addEventListener('keydown', event => {
  const move = {ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10}[event.key];
  if (move) active = Math.max(0, Math.min(found.length - 1, active + move));
  else if (event.key === 'Enter') return choose(active);
  else if (event.key === 'Escape') { closeSearch(); return $('graph').focus(); }
  else return;
  event.preventDefault();
  showResults();
});

// Keys

document.addEventListener('keydown', event => {
  const isTyping = event.target.matches('input, select, textarea'), isFind = (event.ctrlKey || event.metaKey) && event.key === 'f';
  if (isFind || (event.key === '/' && !isTyping)) {
    event.preventDefault();
    search.focus();
    return search.select();
  }
  if (isTyping || event.ctrlKey || event.metaKey || event.altKey) return;
  const acts = {'+': () => canvas.zoom(ZOOM_STEP), '=': () => canvas.zoom(ZOOM_STEP), '-': () => canvas.zoom(1 / ZOOM_STEP), 0: () => canvas.fit(), n: () => view.setFocused(!view.isFocused)};
  acts[event.key]?.();
});

$('graph').addEventListener('keydown', event => {
  const {node} = view.selection, isArrow = event.key.startsWith('Arrow');
  if (isArrow && event.shiftKey) canvas.move(...{ArrowLeft: [STEP, 0], ArrowRight: [-STEP, 0], ArrowUp: [0, STEP], ArrowDown: [0, -STEP]}[event.key]);
  else if (isArrow) {
    const next = canvas.nextTo(node, event.key);
    if (next) { showTab('details'); view.select({node: next}); canvas.bring(next); }
  }
  else if (event.key === 'Enter' && node) view.toggle(node);
  else if (event.key === 'Escape') view.isFocused ? view.setFocused(false) : view.select();
  else return;
  event.preventDefault();
});

// Changes

view.onChange((what, more) => {
  if (what === 'filter') layouts.forget();
  updateToolbar();
  showPanel();
  if (what === 'selection') mark(); else redraw(more);
});
addEventListener('hashchange', () => view.followAddress());

$('commits').textContent = view.model.repositories.map(({id, short, date, behind, edited}) => `${id} ${short}, ${date.slice(0, 16).replace('T', ' ')}` + (edited ? `, ${edited} edited` : '') + (behind ? `, ${behind} behind` : '')).join(' · ');
$('commits').title = view.model.repositories.map(({id, short, subject}) => `${id} ${short}: ${subject}`).join('\n');

// The server tells when the code changed. The page does not change by itself while the user reads it.
if (document.documentElement.dataset.served) {
  const again = $('again');
  new EventSource('/events').addEventListener('changed', () => { again.hidden = false; });
  again.addEventListener('click', async () => {
    again.disabled = true;
    again.querySelector('span').textContent = 'Reading the code…';
    const answer = await fetch('/read', {method: 'POST'}).catch(error => ({ok: false, text: () => error.message}));
    if (answer.ok) return location.reload();
    again.disabled = false;
    again.querySelector('span').textContent = 'Read the code again';
    $('status').textContent = 'The code could not be read: ' + await answer.text();
  });
}

updateToolbar();
showTab('details');
if (view.selection.node) view.reveal(view.selection.node); else redraw({isNewView: true, isInstant: true});
