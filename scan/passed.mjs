// Links to what a file uses without its name: functions and lists that come as parameters, such as the services that the page
// gives to the interface of extensions, and the functions that an extension gives to Circus.
import {fileOf} from '../tree.mjs';
import {readNames, finderOf} from './script.mjs';
import {Values} from './values.mjs';

const API = 'app/src/extensions/api.js', BUILT_IN = /^src\/built-in\/([^/]+)\//;
/** The kinds of links that name the other file. Next to one of these, a link of this kind says nothing new. */
const NAMED = new Set(['import', 'shared', 'call']);

/** The name at the end of a callee, with what is before it: 'fileKinds.addKind'. */
function nameOf(node) {
  if (node.type === 'CallExpression' || node.type === 'NewExpression') return nameOf(node.callee);
  if (node.type === 'ForOfStatement') return nameOf(node.right);
  if (node.type === 'SpreadElement') return nameOf(node.argument);
  if (node.type === 'ChainExpression') return nameOf(node.expression);
  if (node.type === 'Identifier') return node.name;
  if (node.type !== 'MemberExpression' || node.computed) return;
  const before = nameOf(node.object);
  return (before ? before.split('.').at(-1) + '.' : '') + node.property.name;
}

/** The scripts of extensions: those in the app, and all of the other packages. */
const isExtension = (repository, path) => repository.id === 'app' ? BUILT_IN.test(path) : repository.id !== 'core' && !/(^|\/)(tests?|checks|scenarios)\/|\.test\./.test(path);

/** scripts: the reader of JavaScript of each repository, in the same order. The first one is the app. */
export function linkPassed(graph, repositories, scripts) {
  const values = new Values(), [app] = scripts, {tree, names, fileAt, lineAt, declarations} = app.window;
  const pageFind = finderOf(declarations), pageKey = position => 'app/' + fileAt(position);
  values.add({
    tree, scopes: names.scopes, keyAt: pageKey, resolve: (from, asked) => app.resolve(from.slice('app/'.length), asked), lineAt,
    placeAt: position => graph.target(pageKey(position), pageFind(position, fileAt(position))?.path)
  });
  const starts = [];
  repositories.forEach((repository, i) => {
    for (const [path, entry] of scripts[i].trees) {
      if (!isExtension(repository, path)) continue;
      const id = repository.id + '/' + path, file = graph.files.get(id);
      values.add({
        tree: entry.tree, scopes: readNames(entry.tree, entry).scopes, keyAt: () => id, resolve: (_, asked) => scripts[i].resolve(path, asked), lineAt: file.lineAt,
        placeAt: position => graph.target(id, entry.find(position, path)?.path)
      });
      starts.push(id);
    }
  });
  // Circus starts each extension with the object that api.js makes.
  for (const id of starts) values.hand(API, id, 'circus');
  values.run();

  const named = new Set(graph.links.filter(({kind}) => NAMED.has(kind)).map(({from, to}) => fileOf(from) + '|' + fileOf(to)));
  for (const {node, program, value} of values.uses) {
    if (value.kind === 'list' && !values.hasFunctions(value)) continue;
    const from = program.placeAt(node.start), to = value.program.placeAt(value.node.start);
    if (fileOf(from) !== fileOf(to) && !named.has(fileOf(from) + '|' + fileOf(to))) {
      const line = program.lineAt(node.start), {lineAt} = value.program;
      graph.link(from, to, 'passed', nameOf(node), line, {call: line && [line, lineAt(value.node.start), lineAt(value.node.end)]});
    }
  }
}
