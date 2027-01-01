// Turns the graph into the model that the map, the checks and the agents read: a tree of parts, folders, files and
// declarations with the links between them.
import {Index, fileOf} from './tree.mjs';

/**
 * The kinds of links. isCode: a change of the target can break the source at once, in the same program. isExtra: the page hides
 * these links until the user asks for them, because they are many.
 */
export const KINDS = {
  import: {title: 'Import', isCode: true, about: 'require, import or use of a name from another file'},
  shared: {title: 'Shared script', isCode: true, about: 'A name of another file without an import, because the page joins both files into one script'},
  call: {title: 'Extension call', isCode: true, about: 'A call of the interface circus by an extension'},
  passed: {title: 'Passed on', isExtra: true, about: 'A call of a function that somebody hands to the file, or a use of a list with functions. The file does not name the other one'},
  message: {title: 'Message', about: 'A message or a request to another program, by its name'},
  command: {title: 'Command', about: 'A command of circus'},
  file: {title: 'File name', about: 'Names, reads or starts the file'},
  build: {title: 'Page assembly', about: 'The assembly puts the file into the page'},
  inside: {title: 'Inside the file', about: 'A use of another declaration of the same file'}
};

const under = (folder, rest = '') => new RegExp('^' + folder + '/' + rest);
/** The parts of Circus. The first match wins. strip: the start of the path that the part stands for. */
const APP_PARTS = [
  {id: 'checks', title: 'Checks', is: under('checks'), strip: 'checks/', about: 'Tests of the app'},
  {id: 'kit', title: 'UI kit', is: under('kit'), strip: 'kit/', about: 'The page with all elements'},
  {id: 'windows', title: 'Windows app', is: under('windows'), strip: 'windows/', about: 'C#: windows, web pages, updates'},
  {id: 'extensions', title: 'Built-in extensions', is: under('src/built-in'), strip: 'src/built-in/', about: 'They know only the object circus'},
  {id: 'watcher', title: 'Watcher', is: 'watcher', strip: 'src/', about: 'Node.js in WSL: connects the page with the core'},
  {id: 'build', title: 'Page assembly', is: /^src\/.*\.mjs$/, strip: 'src/', about: 'Node.js: joins the files of the page'},
  {id: 'interface', title: 'Interface', is: under('src'), strip: 'src/', about: 'The page in WebView2'},
  {id: 'app-tools', title: 'App tools', is: /./, strip: '', about: 'Hooks, CI and tools of the repository'}
];
const CRATES = {
  'herdr-core': ['Circus Core', 'Rust: terminals, machines, the command circus'],
  'agent-host': ['Agent host', 'Rust: starts the agents and keeps the history'],
  'ghostty-vt': ['Terminal emulator', 'Rust binding of ghostty']
};

function partOf({repository, path}, watcher) {
  if (repository === 'app') return APP_PARTS.find(({is}) => is === 'watcher' ? watcher.has(path) : is.test(path));
  if (repository !== 'core') return {id: repository, title: repository, strip: '', about: 'An extension in a package of its own'};
  const crate = path.match(/^crates\/([^/]+)\//)?.[1];
  if (!crate) return {id: 'core-tools', title: 'Core tools', strip: '', about: 'Releases, scripts and CI of Circus Core'};
  const [title, about] = CRATES[crate] ?? [crate, 'Rust'];
  const strip = `crates/${crate}/`;
  return {id: crate, title, about, strip: path.startsWith(strip + 'src/') ? strip + 'src/' : strip};
}

/** The files next to the folders of a part share this folder, so the part shows few blocks. */
const LOOSE = '(files)';

/** Returns the names of the folders from the part to the file. In Rust, name.rs and the folder name/ are one module. */
function foldersOf(rest, folders) {
  const words = rest.split('/').slice(0, -1), own = rest.replace(/\.rs$/, '');
  if (rest.endsWith('.rs') && folders.has(own)) return own.split('/');
  return words.length ? words : folders.size ? [LOOSE] : [];
}

function buildTree(graph, watcher) {
  const nodes = new Map(), placed = [];
  for (const file of graph.files.values()) {
    const part = partOf(file, watcher);
    nodes.set(part.id, {id: part.id, kind: 'part', name: part.title, about: part.about});
    placed.push({file, part, rest: file.path.slice(part.strip.length)});
  }
  for (const [part, own] of Map.groupBy(placed, ({part: {id}}) => id)) {
    const folders = new Set(own.flatMap(({rest}) => rest.split('/').slice(0, -1).map((_, i, all) => all.slice(0, i + 1).join('/'))));
    for (const {file, rest} of own) {
      let parent = part;
      for (const name of foldersOf(rest, folders)) {
        const id = parent + '/' + name + '/';
        if (!nodes.has(id)) nodes.set(id, {id, kind: 'folder', name, parent});
        parent = id;
      }
      const {id, path, lines, tags} = file;
      nodes.set(id, {id, kind: 'file', name: path.split('/').at(-1), parent, path, lines, tags: [...new Set(tags)].sort(), ...(isTest(file) && {isTest: true})});
    }
  }
  return nodes;
}
const isTest = ({path, tags}) => tags.includes('test') || /(^|\/)(checks|tests?|scenarios)\/|\.test\.|(^|\/)test_/.test(path);

/** repositories: those that scan() read. Returns {repositories, kinds, nodes, links}; nodes and links are lists. */
export function createModel(graph, repositories) {
  const app = repositories.find(({id}) => id === 'app');
  const watcher = new Set(app.read('windows/watcher-files.txt').split('\n').filter(Boolean));
  const nodes = buildTree(graph, watcher);
  for (const {id, file, name, path, kind, line, end, isChanged} of graph.declarations.values()) {
    const owner = file + '#' + path.split('.').slice(0, -1).join('.');
    nodes.set(id, {id, kind, name, parent: graph.declarations.has(owner) ? owner : file, line, end, ...isChanged && {isChanged}});
  }
  return {
    repositories: repositories.map(({id, commit, behind, edited}) => ({id, ...commit, behind, edited})),
    kinds: KINDS, nodes: [...nodes.values()], links: graph.links
  };
}

export {Index, fileOf};
