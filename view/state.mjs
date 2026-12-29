// What the user chose in the map, and what the map shows because of it.
import {fileOf, Index} from '../tree.mjs';

const KEY = 'circus-architecture';

function readSaved() {
  try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; }
}

export class View {
  #shown = new Map(); #listeners = []; #focused;
  /** Changes with each filter, so that a layout of an earlier filter is not used again. */
  version = 0;

  constructor(model) {
    this.index = new Index(model);
    this.model = model;
    const saved = readSaved(), known = ids => new Set((ids ?? []).filter(id => this.index.node(id)));
    this.open = known(saved.open);
    // A kind that is new since the last visit starts as the model wants it.
    const isNew = kind => !(saved.kinds ?? []).includes(kind);
    this.hiddenKinds = new Set([...saved.hiddenKinds ?? [], ...Object.keys(model.kinds).filter(kind => model.kinds[kind].isExtra && isNew(kind))]);
    this.hiddenParts = known(saved.hiddenParts);
    this.hasTests = saved.hasTests ?? false;
    this.isFocused = false;
    /** One of {node}, {pair: [from, to]} and {fault}. */
    this.selection = this.#fromAddress() ?? {};
  }

  onChange(listener) { this.#listeners.push(listener); }

  /** what: 'selection', 'layout' or 'filter'. */
  #announce(what, more) {
    if (what === 'filter') {
      this.version++;
      this.#shown.clear();
    }
    this.#save();
    for (const listener of this.#listeners) listener(what, more);
  }

  #save() {
    const {open, hiddenKinds, hiddenParts, hasTests} = this;
    try { localStorage.setItem(KEY, JSON.stringify({kinds: Object.keys(this.model.kinds), open: [...open], hiddenKinds: [...hiddenKinds], hiddenParts: [...hiddenParts], hasTests})); } catch { /* A sandbox has no storage. */ }
  }

  #fromAddress() {
    const id = decodeURIComponent(location.hash.slice(1));
    return this.index.node(id) && {node: id};
  }

  followAddress() {
    const selection = this.#fromAddress();
    if (selection && selection.node !== this.selection.node) this.reveal(selection.node);
  }

  // Selection

  select(selection = {}) {
    this.selection = selection;
    history.replaceState(null, '', selection.node ? '#' + encodeURI(selection.node) : location.pathname + location.search);
    if (this.isFocused && !selection.node) this.isFocused = false;
    if (this.#focused !== (this.isFocused ? selection.node : undefined)) return this.#refocus();
    this.#announce('selection');
  }

  setFocused(isFocused) {
    this.isFocused = isFocused && Boolean(this.selection.node);
    this.#refocus();
  }

  #refocus() {
    this.#focused = this.isFocused ? this.selection.node : undefined;
    this.kept = this.isFocused ? this.#neighboursOf(this.#focused) : undefined;
    this.#announce('filter', {isNewView: true});
  }

  /** The nodes that the selected one uses or that use it, on its own level: {ids, owners}. */
  #neighboursOf(id) {
    const depth = this.index.path(id).length, {kind} = this.index.node(id), ids = new Set([id]), owners = new Set();
    for (const {from, to} of this.linksOf(id)) {
      const other = this.index.isInside(from, id) ? to : from, path = this.index.path(other);
      if (kind === 'part' || kind === 'folder') ids.add((path.slice(0, depth).findLast(node => !('line' in node)) ?? path[0]).id);
      else ids.add(kind === 'file' ? fileOf(other) : other);
    }
    for (const kept of ids) for (const owner of this.index.path(kept).slice(0, -1)) owners.add(owner.id);
    // A neighbour that holds another one is an owner: it is open and shows the other one.
    for (const owner of owners) ids.delete(owner);
    return {ids, owners};
  }

  /** Opens all owners of these nodes, takes away the filters that hide them, and selects. */
  reveal(node, selection = {node}, more = [node]) {
    let isHidden = false;
    for (const id of more) {
      for (const owner of this.index.path(id).slice(0, -1)) this.open.add(owner.id);
      const part = this.index.partOf(id).id;
      isHidden ||= !this.isShown(id) || this.hiddenParts.has(part);
      this.hiddenParts.delete(part);
      if (this.#isTestOnly(id)) this.hasTests = true;
    }
    if (isHidden && this.isFocused && selection.node === undefined) this.isFocused = false;
    this.selection = selection;
    history.replaceState(null, '', selection.node ? '#' + encodeURI(selection.node) : location.pathname + location.search);
    this.#focused = this.isFocused ? selection.node : undefined;
    this.kept = this.isFocused ? this.#neighboursOf(this.#focused) : undefined;
    this.#announce('filter', {goTo: more});
  }

  // What is open

  isOpen(id) { return this.canOpen(id) && (this.kept?.owners.has(id) || (this.open.has(id) && (!this.kept || this.kept.ids.has(id) || this.#isBelowKept(id)))); }
  canOpen(id) { return this.childrenOf(id).length > 0; }
  canToggle(id) { return this.canOpen(id) && !this.kept?.owners.has(id); }
  #isBelowKept(id) { return this.index.path(id).some(node => this.kept.ids.has(node.id)); }

  toggle(id) {
    if (!this.canToggle(id)) return;
    if (this.open.has(id)) this.open.delete(id); else this.open.add(id);
    this.#announce('layout', {hold: id});
  }

  /** level: 'parts', 'modules' or 'files'. */
  openTo(level) {
    const isOpened = {parts: () => false, modules: ({kind}) => kind === 'part', files: ({kind}) => kind === 'part' || kind === 'folder'}[level];
    this.open = new Set(this.model.nodes.filter(isOpened).map(({id}) => id));
    this.#announce('layout', {isNewView: true});
  }

  get level() {
    const isAllOpen = kind => this.model.nodes.every(node => node.kind !== kind || !this.isShown(node.id) || this.open.has(node.id));
    const kinds = new Set([...this.open].map(id => this.index.node(id).kind));
    if (!kinds.size) return 'parts';
    if (!isAllOpen('part') || [...kinds].some(kind => kind !== 'part' && kind !== 'folder')) return 'mixed';
    return !kinds.has('folder') ? 'modules' : isAllOpen('folder') ? 'files' : 'mixed';
  }

  // Filters

  setKind(kind, isShown) { this.#change(this.hiddenKinds, kind, isShown); }
  setPart(id, isShown) { this.#change(this.hiddenParts, id, isShown); }
  setTests(isShown) {
    this.hasTests = isShown;
    this.#announce('filter', {});
  }
  #change(hidden, name, isShown) {
    if (isShown) hidden.delete(name); else hidden.add(name);
    this.#announce('filter', {});
  }

  #isTestOnly(id) {
    const node = this.index.node(id);
    if ('line' in node) return this.#isTestOnly(fileOf(id));
    return node.kind === 'file' ? Boolean(node.isTest) : this.index.children(id).every(child => this.#isTestOnly(child.id));
  }

  isShown(id) {
    if (!this.#shown.has(id)) this.#shown.set(id, this.#findShown(id));
    return this.#shown.get(id);
  }

  #findShown(id) {
    const {parent} = this.index.node(id);
    if (parent ? !this.isShown(parent) : this.hiddenParts.has(id)) return false;
    if (!this.hasTests && this.#isTestOnly(id)) return false;
    return !this.kept || this.kept.ids.has(id) || this.kept.owners.has(id) || this.#isBelowKept(id);
  }

  childrenOf(id) { return this.index.children(id).filter(child => this.isShown(child.id)); }

  // Links

  isWanted = ({kind, from, to}) => !this.hiddenKinds.has(kind) && this.isShown(from) && this.isShown(to);

  /** All links that cross the border of a node, also to nodes that a filter hides. */
  linksOf(id) {
    return this.index.linksOf(id).filter(({from, to, kind}) => !this.hiddenKinds.has(kind) && (this.hasTests || (!this.#isTestOnly(from) && !this.#isTestOnly(to))));
  }

  /** The node on the screen that stands for this one: itself or its innermost closed owner. */
  standsFor(id) {
    const path = this.index.path(id);
    return (path.find(node => !this.isOpen(node.id)) ?? path.at(-1)).id;
  }
}
