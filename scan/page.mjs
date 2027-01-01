// Reads the page as the browser runs it. Its files share their names in one script, so no file alone tells what it uses.
// The real assembly of the page runs here with a sign at the start and the end of each file, and the joined script is read.
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {lineCounter} from './graph.mjs';
import {parseScript, readDeclarations, readNames} from './script.mjs';

const SOURCES = 'src/';
// The bundled packages, the connection to the agents, the views of their work and the settings had no list of their own in older commits.
const MODULES = ['modules.json', 'packages.json', 'agent-modules.json', 'work-modules.json', 'settings-modules.json'].map(name => `${SOURCES}editor/vendor/${name}`);
const SIGN = /"@@(start|end) ([^"@]*)@@";/g;
const sign = (side, path) => `"@@${side} ${path}@@";`;
const signed = (path, text) => sign('start', path) + '\n' + text + '\n' + sign('end', path) + '\n';
const isVendor = path => path.includes('/vendor/');

/** The path of a file that the assembly asks for, such as 'editor/vendor/../quote.js'. */
const pathOf = file => new URL(file, 'file:///' + SOURCES).pathname.slice(1);

/** {name: path} of the modules that require() knows. Bundled packages have the kind 'package'. */
export function readModuleList(repository) {
  const lists = MODULES.filter(path => repository.has(path)).map(path => JSON.parse(repository.read(path)));
  return new Map(Object.entries(Object.assign({}, ...lists)).map(([name, [first]]) => {
    const path = pathOf('editor/vendor/' + first);
    return [name, {path, isPackage: isVendor(path)}];
  }));
}

/** The reader for the assembly. It writes down each file that goes into the page, and each one that is not there. */
function readerOf(repository, used, absent) {
  return file => {
    const path = pathOf(file);
    if (!repository.has(path)) {
      absent.add(path);
      return '';
    }
    const text = repository.read(path);
    if (isVendor(path) && path.endsWith('.js')) return '';
    used.add(path);
    // The files of the built-in extensions are texts in the page and not a part of its script.
    if (!path.endsWith('.js') || path.startsWith(SOURCES + 'built-in/')) return text;
    return signed(path, text);
  };
}

const scriptsOf = html => [...html.matchAll(/<script\b([^>]*)>([^]*?)<\/script>/g)].filter(([, kind]) => !/type=/.test(kind)).map(([, , text]) => text).join('\n;\n');

/**
 * Finds the file of a place in a joined script. host: the page around all files. Returns {fileAt(position), lineAt(position)}.
 * lineAt gives the line in this file, or nothing for a place in the page itself.
 */
function filesOf(script, host) {
  const spans = [{path: host, at: 0}], open = [{path: host}], lineOf = lineCounter(script);
  for (const {0: whole, 1: side, 2: path, index} of script.matchAll(SIGN)) {
    // first: the line of the joined script that would be line 1 of the file. A file inside a file moves the rest of it down.
    const next = lineOf(index + whole.length + 1), around = open.at(-1);
    if (side === 'start') open.push({path, first: next, slot: around.first && lineOf(index) - around.first + 1});
    else {
      const {slot} = open.pop();
      if (slot) open.at(-1).first = next - slot + 1;
    }
    spans.push({path: open.at(-1).path, first: open.at(-1).first, at: index});
  }
  const spanAt = position => {
    let low = 0, high = spans.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (spans[middle].at <= position) low = middle + 1; else high = middle;
    }
    return spans[low - 1];
  };
  return {fileAt: position => spanAt(position).path, lineAt(position) {
    const {first} = spanAt(position);
    return first && lineOf(position) - first + 1;
  }};
}

function readDocument(html, host) {
  const text = scriptsOf(html), tree = parseScript(text), {fileAt, lineAt} = filesOf(text, host);
  return {tree, fileAt, lineAt, declarations: readDeclarations(tree, fileAt), names: readNames(tree)};
}

/**
 * Runs the assembly of the app with signs around its stand-ins that are texts. The assembly takes them from
 * app/stand-ins.mjs and does not ask the reader, so their names would belong to the file around them.
 */
async function withStandIns(repository, run) {
  const path = SOURCES + 'app/stand-ins.mjs';
  if (!repository.has(path)) return run();
  const {standIns} = await import(pathToFileURL(join(repository.root, path))), before = {...standIns};
  for (const [file, text] of Object.entries(before)) {
    if (typeof text === 'string' && file.endsWith('.js') && !file.startsWith('built-in/')) standIns[file] = signed(SOURCES + file, text);
  }
  try {
    return run();
  } finally {
    Object.assign(standIns, before);
  }
}

/**
 * Returns {app, prototype}: {used, absent, documents} for each of the two pages. used: the files in it. absent: files that it names and that are not there. documents: the two
 * scripts, the window and the desktop around it.
 */
export async function readPages(repository) {
  const {assemble, assembleApp} = await import(pathToFileURL(join(repository.root, SOURCES, 'assemble.mjs')));
  const page = build => {
    const used = new Set(), absent = new Set(), documents = [];
    build(readerOf(repository, used, absent), (frame, desktop) => {
      // The desktop has the whole window as a text, which must not count as its own script.
      documents.push(readDocument(frame, SOURCES + 'frame.html'), readDocument(desktop, SOURCES + 'desktop.html'));
    });
    return {used, absent, documents};
  };
  const example = JSON.parse(repository.read(SOURCES + 'example.json'));
  return {
    app: await withStandIns(repository, () => page((read, take) => assembleApp(read, take))),
    prototype: page((read, take) => assemble(read, example, 'demo', take))
  };
}
