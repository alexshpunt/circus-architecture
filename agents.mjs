// Writes parts of the model as Markdown for agents. Each text stands alone: what it shows, from which commit, and how to get more.
import {fileOf, toMermaid} from './tree.mjs';

const MOST = 40, MOST_NAMES = 8, MOST_USED = 25;
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
const isTest = (index, id) => Boolean(index.node(fileOf(id))?.isTest);
const countOf = links => links.reduce((sum, {count}) => sum + count, 0);
const commitsOf = ({repositories}) => 'Read from ' + repositories.map(({id, short, date, edited}) => `${id} ${short} (${date}${edited ? `, ${plural(edited, 'edited file')}` : ''})`).join(', ') + '.';
const titleOf = (index, id) => index.path(id).map(({name}) => name).join(' / ');

function addressOf(index, id) {
  const node = index.node(id);
  return node.path ? id : node.line ? `${fileOf(id)}:${node.line} ${id.split('#')[1]}` : `${id} (${titleOf(index, id)})`;
}

function rows(all, write) {
  return [...all.slice(0, MOST).map(write), ...all.length > MOST ? [`- and ${all.length - MOST} more`] : []];
}

/** The links by the file at their other end, the most used first. */
function others(index, links, end) {
  const groups = Map.groupBy(links, link => fileOf(link[end]));
  return rows([...groups].sort(([a, x], [b, y]) => isTest(index, a) - isTest(index, b) || countOf(y) - countOf(x) || (a < b ? -1 : 1)), ([id, own]) => {
    const names = [...new Set(own.flatMap(link => link.names))], more = names.length > MOST_NAMES ? `, and ${names.length - MOST_NAMES} more` : '';
    const lines = end === 'from' ? own.slice(0, 3).map(({line}) => line).filter(Boolean) : [];
    return `- ${id}${lines.length ? ':' + lines.join(',') : ''} (${[...new Set(own.map(({kind}) => kind))].join(', ')})${names.length ? ': ' + names.slice(0, MOST_NAMES).join(', ') + more : ''}`;
  });
}

const faultRow = (nameOf, {rule, level, nodes, text, line}) => `- ${level} ${rule}: ${rule === 'cycle' ? '' : nodes.slice(0, 2).map(nameOf).join(' -> ') + (line ? ':' + line : '')}${text ? (rule === 'cycle' ? '' : ' ') + text : ''}`;

/** Faults without the rest of the model, such as only the new ones. */
export const describeFaults = faults => faults.map(fault => faultRow(id => id, fault)).join('\n') + '\n';

/** One node: what it uses, what uses it, what it holds and its faults. */
export function describeNode(index, id) {
  const node = index.node(id), links = index.linksOf(id), out = links.filter(({from}) => index.isInside(from, id)), into = links.filter(({to}) => index.isInside(to, id)), children = index.children(id);
  const faults = index.model.faults.filter(fault => fault.nodes.some(other => other === id || (fault.level !== 'note' && index.isInside(other, id))));
  const section = (title, list) => list.length ? ['', `## ${title}`, '', ...list] : [];
  return [
    `# ${addressOf(index, id)}`, '', `${node.kind} in ${titleOf(index, node.parent ?? id)}${node.lines ? `, ${plural(node.lines, 'line')}` : ''}${node.about ? `. ${node.about}` : ''}.`,
    ...section('Uses', others(index, out, 'to')), ...section('Used by', others(index, into, 'from')),
    ...section('Contains', rows(children, child => `- ${child.line ? `${child.name} (${child.kind}, line ${child.line})` : child.path ? `${child.id} (${plural(child.lines, 'line')})` : `${child.id} (${plural(index.filesIn(child.id).length, 'file')})`}`)),
    ...section('Faults', rows(faults, fault => faultRow(id => addressOf(index, id), fault)))
  ].join('\n') + '\n';
}

const diagram = text => ['```mermaid', text.trimEnd(), '```'].join('\n');

/** What the page shows at this moment, with exact links between the blocks on the screen. */
export function describeView(view) {
  const blocksOf = id => view.childrenOf(id).map(node => ({id: node.id, title: node.path ?? node.name, blocks: view.isOpen(node.id) ? blocksOf(node.id) : []}));
  const pairs = new Map();
  for (const link of view.model.links.filter(view.isWanted)) {
    const from = view.standsFor(link.from), to = view.standsFor(link.to), key = from + '|' + to;
    if (from !== to) pairs.set(key, {from, to, count: (pairs.get(key)?.count ?? 0) + link.count});
  }
  return [`# A view of the architecture of Circus`, '', commitsOf(view.model) + ' A number on an arrow counts the uses. An arrow goes from the user to the used one.', '', diagram(toMermaid(blocksOf(), [...pairs.values()]))].join('\n') + '\n';
}

function childrenDiagram(index, id) {
  const wanted = ({from, to}) => !isTest(index, from) && !isTest(index, to), blocks = index.children(id).filter(child => index.filesIn(child.id).some(file => !file.isTest));
  const lines = index.between(id, wanted).map(({from, to, links}) => ({from, to, count: countOf(links)})).sort((a, b) => b.count - a.count);
  return diagram(toMermaid(blocks.map(({id: block, name}) => ({id: block, title: name})), lines));
}

/** The whole system in one text. */
export function describeMap(index) {
  const {model} = index, uses = new Map(), shown = model.faults.filter(({level}) => level !== 'note');
  for (const {from, to, kind, count} of model.links) if (kind !== 'inside' && !isTest(index, from) && fileOf(from) !== fileOf(to)) uses.set(fileOf(to), (uses.get(fileOf(to)) ?? 0) + count);
  const notes = Map.groupBy(model.faults.filter(({level}) => level === 'note'), ({rule}) => rule);
  return [
    '# Architecture of Circus', '', `${commitsOf(model)} A program made this text from the code. Do not edit it.`, '',
    'An arrow goes from the user to the used one, and its number counts the uses. Tests are left out.', '', childrenDiagram(index), '', '## Parts', '',
    ...index.children().map(({id, name, about}) => `- [${name}](${id}.md) (\`${id}\`): ${about}. ${plural(index.filesIn(id).length, 'file')}`),
    '', '## Links', '', ...Object.entries(model.kinds).map(([kind, {about}]) => `- ${kind}: ${about}`),
    '', '## Faults', '', ...shown.map(fault => faultRow(id => addressOf(index, id), fault)), ...[...notes].map(([rule, own]) => `- note ${rule}: ${plural(own.length, 'file')}`),
    '', '## Most used files', '', ...[...uses].sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1)).slice(0, MOST_USED).map(([id, count]) => `- ${id}: ${count}`)
  ].join('\n') + '\n';
}

/** One part with its modules and files. */
export function describePart(index, id) {
  const {name, about} = index.node(id);
  const list = (owner, space) => index.children(owner).flatMap(child => child.path ? [`${space}- ${child.name} (${child.lines})`] : [`${space}- **${child.name}**`, ...list(child.id, space + '  ')]);
  return [`# ${name}`, '', `${about}. ${commitsOf(index.model)}`, '', childrenDiagram(index, id), '', '## Files with their number of lines', '', ...list(id, '')].join('\n') + '\n';
}
