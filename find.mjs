// Finds a node of the model by the address that a person or an agent writes.

const plainOf = address => address.replace(/^\.?\/+/, '').replace(/\/+$/, '');
const endsWith = (id, plain) => id.endsWith('/' + plain) || id.endsWith('/' + plain + '/');

/** The first of the ways to match that gives a result. */
const firstFound = (all, ways) => ways.map(isWanted => all.filter(isWanted)).find(found => found.length) ?? [];

/** The IDs that an address can mean: the whole ID or its end. */
export function matchIds(ids, address) {
  const plain = plainOf(address);
  return firstFound(ids, [id => id === address, id => id === plain || id === plain + '/', id => endsWith(id, plain)]);
}

/** A folder on the disk has a different ID in the map: src/sidebar is interface/sidebar/. Its files tell which one. */
function findFolder(index, plain) {
  const below = index.model.nodes.filter(({kind, id, path}) => kind === 'file' && [id, path].some(name => name.startsWith(plain + '/')));
  if (!below.length) return [];
  const [first, ...others] = below.map(({parent}) => index.path(parent)), shared = first.filter((node, depth) => others.every(path => path[depth] === node));
  if (!shared.length) return [...new Set(below.map(({id}) => index.partOf(id)))];
  return [shared.findLast(({name}) => name === plain.split('/').at(-1)) ?? shared.at(-1)];
}

/** All nodes that the address can mean: an ID, a path, the end of either, or a name. */
export function findNodes(index, address) {
  const {nodes} = index.model, plain = plainOf(address);
  const exact = firstFound(nodes, [({id}) => id === plain || id === plain + '/', ({path}) => path === plain]);
  if (exact.length) return exact;
  const folder = findFolder(index, plain);
  return folder.length ? folder : firstFound(nodes, [({id}) => endsWith(id, plain), ({name}) => name === plain]);
}

/** What to write in place of a wrong address. */
export function similarIds(ids, address) {
  const word = plainOf(address).split(/[/#]/).at(-1).replace(/\.\w+$/, '').toLowerCase();
  return word ? ids.filter(id => id.toLowerCase().includes(word)).sort((a, b) => a.includes('#') - b.includes('#') || a.length - b.length).slice(0, 8) : [];
}

/** Takes the only match. Otherwise the error tells which addresses are possible. */
export function onlyOne(found, address, ids) {
  if (found.length === 1) return found[0];
  const list = found.length ? found.slice(0, 20) : similarIds(ids, address), more = found.length > 20 ? ` and ${found.length - 20} more` : '';
  if (found.length) throw new Error(`"${address}" can mean ${found.length} places. Write one of these: ${list.join(', ')}${more}`);
  throw new Error(`Nothing has the address "${address}". ${list.length ? `Similar: ${list.join(', ')}` : 'Write a path such as src/chat.js or an ID such as interface/sidebar/.'}`);
}
