// The panel on the right: the selected node or line, and the results of the checks.
import {fileOf} from '../tree.mjs';

const LONG = 60;
const plural = (count, word) => `${count.toLocaleString('en')} ${word}${count === 1 ? '' : 's'}`;

/** Makes an element. A property that begins with "on" is a listener, and the others are attributes. */
export function h(name, properties = {}, ...children) {
  const element = document.createElement(name);
  for (const [key, value] of Object.entries(properties)) {
    if (key.startsWith('on')) element.addEventListener(key.slice(2), value); else if (value !== undefined && value !== false) element.setAttribute(key, value === true ? '' : value);
  }
  element.append(...children.flat(2).filter(child => child !== undefined && child !== false));
  return element;
}

const KIND_NAMES = {part: 'Part', folder: 'Module', file: 'File'};
const kindName = ({kind}) => KIND_NAMES[kind] ?? kind[0].toUpperCase() + kind.slice(1);

export function placeOf(view, id) { return view.index.path(id).map(({name}) => name).join(' / '); }
/** What a person writes to name the node: the path in its repository, or the names from the part on. */
export function addressOf(view, id) {
  const node = view.index.node(id), file = view.index.node(fileOf(id));
  return file?.path ? file.path + (node.line ? ':' + node.line : '') : placeOf(view, id);
}

/** A list that shows its first rows, and the others after a press. */
function longList(rows) {
  const list = h('ul', {}, rows.slice(0, LONG).map(make => make()));
  if (rows.length > LONG) {
    const more = h('li', {}, h('button', {class: 'more', onclick: () => more.replaceWith(...rows.slice(LONG).map(make => make()))}, `Show ${rows.length - LONG} more`));
    list.append(more);
  }
  return list;
}

const section = (title, count, content, mark) => h('section', {}, h('h3', {}, mark && h('i', {class: 'swatch ' + mark}), title, h('span', {class: 'count'}, count.toLocaleString('en'))), content);

export class Panel {
  #element; #view; #go;

  /** go(id): shows a node. */
  constructor(element, view, go) {
    this.#element = element;
    this.#view = view;
    this.#go = go;
  }

  #row(id, note, title) {
    const node = this.#view.index.node(id), owner = placeOf(this.#view, id).split(' / ').slice(0, -1).join(' / ');
    return h('li', {}, h('button', {class: 'row', title: title ?? addressOf(this.#view, id), onclick: () => this.#go(id)}, h('b', {}, node.name), h('span', {class: 'where'}, owner), note && h('span', {class: 'names'}, note)));
  }

  /** Links of a node by the file or the node at their other end. */
  #others(links, end) {
    const {index} = this.#view, groups = Map.groupBy(links, link => fileOf(link[end]));
    return [...groups].map(([id, own]) => ({id, names: [...new Set(own.flatMap(({names}) => names))], count: own.reduce((sum, {count}) => sum + count, 0), kinds: [...new Set(own.map(({kind}) => index.model.kinds[kind].title))]}))
      .sort((a, b) => b.count - a.count || (a.id < b.id ? -1 : 1));
  }

  #linkRows(links, end) {
    return this.#others(links, end).map(({id, names, kinds, count}) => () => this.#row(id, kinds.join(', ') + (names.length ? ': ' + names.join(', ') : ''), `${addressOf(this.#view, id)}, ${plural(count, 'use')}`));
  }

  showNode(id) {
    const view = this.#view, {index} = view, node = index.node(id), links = view.linksOf(id);
    const out = links.filter(({from}) => index.isInside(from, id)), into = links.filter(({to}) => index.isInside(to, id)), children = view.childrenOf(id);
    const facts = [kindName(node), node.lines && plural(node.lines, 'line'), node.line && (node.end > node.line ? `lines ${node.line} to ${node.end}` : `line ${node.line}`), node.isTest && 'test', node.tags?.includes('bundled') && 'bundled code of others',
      node.kind === 'part' || node.kind === 'folder' ? plural(index.filesIn(id).length, 'file') : undefined].filter(Boolean);
    const [uses, usedBy] = [this.#linkRows(out, 'to'), this.#linkRows(into, 'from')];
    const faults = index.model.faults.filter(fault => fault.nodes.some(other => other === id || (fault.level !== 'note' && index.isInside(other, id))));
    this.#element.replaceChildren(
      h('nav', {'aria-label': 'Owners'}, index.path(id).slice(0, -1).flatMap(owner => [h('button', {onclick: () => this.#go(owner.id)}, owner.name), ' / '])),
      h('h2', {}, node.name), h('p', {class: 'facts'}, facts.join(' · ')), ...node.about ? [h('p', {}, node.about)] : [],
      ...index.node(fileOf(id))?.path ? [h('p', {class: 'path'}, addressOf(view, id), copyButton('Copy the path', () => addressOf(view, id)))] : [],
      ...faults.length ? [section('Faults', faults.length, h('ul', {}, faults.slice(0, LONG).map(fault => this.#fault(fault))))] : [],
      section('Uses', uses.length, uses.length ? longList(uses) : h('p', {class: 'none'}, 'Nothing outside of itself.'), 'out'),
      section('Used by', usedBy.length, usedBy.length ? longList(usedBy) : h('p', {class: 'none'}, 'Nothing that this map can see.'), 'in'),
      ...children.length ? [section('Contains', children.length, longList(children.map(child => () => this.#row(child.id, child.about ?? (child.lines ? plural(child.lines, 'line') : child.line ? kindName(child) : '')))))] : []);
    this.#element.scrollTop = 0;
  }

  showPair([from, to], links) {
    const {index} = this.#view, name = id => index.node(id).name, sorted = links.toSorted((a, b) => b.count - a.count);
    const rows = sorted.map(link => () => {
      const at = index.node(fileOf(link.from)).path + (link.line ? ':' + link.line : '');
      return h('li', {}, h('button', {class: 'row', title: at, onclick: () => this.#go(link.from)}, h('b', {}, `${name(link.from)} → ${name(link.to)}`), h('span', {class: 'where'}, at), h('span', {class: 'names'}, index.model.kinds[link.kind].title + (link.names.length ? ': ' + link.names.join(', ') : ''))));
    });
    this.#element.replaceChildren(h('h2', {}, `${name(from)} → ${name(to)}`), h('p', {class: 'facts'}, 'Everything that the first one uses of the second one'), section('Links', links.length, longList(rows)));
    this.#element.scrollTop = 0;
  }

  showNothing(message) { this.#element.replaceChildren(h('p', {class: 'none'}, message)); }

  #fault(fault) {
    const {index} = this.#view, first = index.node(fault.nodes[0]), isAlone = fault.nodes.length < 3 && fault.rule !== 'cycle';
    const title = isAlone ? fault.nodes.map(id => addressOf(this.#view, id)).join(' → ') + (fault.line ? ':' + fault.line : '') : fault.rule === 'cycle' ? fault.text.split('. Weakest links: ')[0] : addressOf(this.#view, first.id);
    const note = fault.rule === 'cycle' ? 'Weakest links: ' + fault.text.split('. Weakest links: ')[1] : fault.text;
    return h('li', {}, h('button', {class: 'row fault', 'data-key': fault.key, onclick: () => this.#go(undefined, fault)}, h('b', {}, title), note && h('span', {class: 'names'}, note)));
  }

  showFaults(chosen) {
    const {faults, rules} = this.#view.model, scroll = this.#element.dataset.is === 'faults' ? this.#element.scrollTop : 0;
    this.#element.dataset.is = 'faults';
    const groups = Object.entries(rules).map(([rule, about]) => ({...about, own: faults.filter(fault => fault.rule === rule)}));
    this.#element.replaceChildren(...groups.filter(({own}) => own.length).map(({level, title, why, own}) => h('details', {open: level !== 'note' || own.some(({key}) => key === chosen)},
      h('summary', {}, h('span', {class: 'level ' + level}, level[0].toUpperCase() + level.slice(1)), h('b', {}, title), h('span', {class: 'count'}, own.length)), h('p', {class: 'facts'}, why), longList(own.map(fault => () => this.#fault(fault))))),
      h('details', {}, h('summary', {}, h('b', {}, 'Checks without a fault'), h('span', {class: 'count'}, groups.filter(({own}) => !own.length).length)),
        h('ul', {}, groups.filter(({own}) => !own.length).map(({title}) => h('li', {class: 'passed'}, title)))));
    for (const row of this.#element.querySelectorAll('.fault')) row.classList.toggle('chosen', row.dataset.key === chosen);
    this.#element.scrollTop = scroll;
  }

  leave() { delete this.#element.dataset.is; }
}

const icon = path => {
  const span = document.createElement('span');
  span.className = 'icon';
  span.innerHTML = `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="${path}"/></svg>`;
  return span;
};
const COPY = 'M5.5 5.5v-3h8v8h-3M2.5 5.5h8v8h-8z', DONE = 'm3 8.5 3.2 3.2L13 4.8';

/** The icon turns into a check for a moment. */
export async function copy(button, text) {
  try { await navigator.clipboard.writeText(text); } catch {
    // A page in a sandbox has no clipboard.
    const field = h('textarea', {class: 'clipboard'});
    field.value = text;
    document.body.append(field);
    field.select();
    document.execCommand('copy');
    field.remove();
  }
  button.querySelector('.icon').replaceWith(icon(DONE));
  clearTimeout(button.timer);
  button.timer = setTimeout(() => button.querySelector('.icon').replaceWith(icon(COPY)), 1500);
}

export const copyButton = (title, text) => h('button', {class: 'copy', title, 'aria-label': title, onclick: event => copy(event.currentTarget, text())}, icon(COPY));
