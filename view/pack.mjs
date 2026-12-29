// Makes the model small for the page: columns of numbers in place of many objects with long names.

/** Gives each different value a number. */
function table() {
  const values = [], numbers = new Map();
  return {values, numberOf(value) {
    if (value === undefined) return -1;
    if (!numbers.has(value)) numbers.set(value, values.push(value) - 1);
    return numbers.get(value);
  }};
}

const derivedId = (parent, name) => parent.kind === 'file' ? parent.id + '#' + name : parent.id + '.' + name;
const isInFile = ({line}) => line !== undefined;

export function pack({repositories, kinds, nodes, links, faults, rules}) {
  const words = table(), at = new Map(nodes.map(({id}, i) => [id, i])), kindNames = Object.keys(kinds);
  return {
    repositories, kinds, faults, rules, words: words.values,
    // The rest: what only the parts, the folders and the files have, and IDs that do not follow from the name.
    nodes: nodes.map(node => {
      const {id, kind, name, parent, line, end, ...rest} = node, owner = nodes[at.get(parent)];
      if (!isInFile(node)) return [words.numberOf(kind), words.numberOf(name), at.get(parent) ?? -1, {id, ...rest}];
      return [words.numberOf(kind), words.numberOf(name), at.get(parent), line, end, ...derivedId(owner, name) === id ? [] : [id]];
    }),
    // calls and changes are for scripts and not for the page.
    links: links.map(({from, to, kind, names, count, line}) => [at.get(from), at.get(to), kindNames.indexOf(kind), count, line ?? 0, ...names.map(words.numberOf)])
  };
}

export function unpack({words, nodes: packedNodes, links: packedLinks, ...rest}) {
  const nodes = [], kindNames = Object.keys(rest.kinds);
  // An owner can stand after its content, so each node is made when something asks for it.
  const nodeAt = i => {
    if (nodes[i]) return nodes[i];
    const [kind, name, parentAt, more, end, id] = packedNodes[i], parent = parentAt < 0 ? undefined : nodeAt(parentAt);
    const common = {kind: words[kind], name: words[name], parent: parent?.id};
    return nodes[i] = typeof more === 'object' ? {...common, ...more} : {...common, id: id ?? derivedId(parent, words[name]), line: more, end};
  };
  packedNodes.forEach((_, i) => nodeAt(i));
  const links = packedLinks.map(([from, to, kind, count, line, ...names]) =>
    ({from: nodes[from].id, to: nodes[to].id, kind: kindNames[kind], count, line: line || undefined, names: names.map(name => words[name])}));
  return {...rest, nodes, links};
}
