// Reads the page as the browser runs it. Its files share their names in one script, so no file alone tells what it uses.
// The real assembly of the page runs here with a sign at the start and the end of each file, and the joined script is read.
import {pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {parseScript, readDeclarations, readNames} from './script.mjs';

const SOURCES = 'src/', MODULES = SOURCES + 'editor/vendor/modules.json';
const SIGN = /"@@(start|end) ([^"@]*)@@";/g;
const sign = (side, path) => `"@@${side} ${path}@@";`;
const signed = (path, text) => sign('start', path) + '\n' + text + '\n' + sign('end', path) + '\n';
const isVendor = path => path.includes('/vendor/');

/** The path of a file that the assembly asks for, such as 'editor/vendor/../quote.js'. */
const pathOf = file => new URL(file, 'file:///' + SOURCES).pathname.slice(1);

/** {name: path} of the modules that require() knows. Bundled packages have the kind 'package'. */
export function readModuleList(repository) {
  return new Map(Object.entries(JSON.parse(repository.read(MODULES))).map(([name, [first]]) => {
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

/** Finds the file of a place in a joined script. host: the page around all files. */
function filesOf(script, host) {
  const spans = [{path: host, at: 0}], open = [host];
  for (const {1: side, 2: path, index} of script.matchAll(SIGN)) {
    if (side === 'start') open.push(path); else open.pop();
    spans.push({path: open.at(-1), at: index});
  }
  return position => {
    let low = 0, high = spans.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (spans[middle].at <= position) low = middle + 1; else high = middle;
    }
    return spans[low - 1].path;
  };
}

function readDocument(html, host) {
  const text = scriptsOf(html), tree = parseScript(text), fileAt = filesOf(text, host);
  return {tree, fileAt, declarations: readDeclarations(tree, fileAt), names: readNames(tree)};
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
