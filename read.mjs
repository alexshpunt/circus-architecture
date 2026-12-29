// Finds the checkouts of Circus and reads them into the model with its faults.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {basename, join, resolve} from 'node:path';
import {createModel} from './model.mjs';
import {findFaults} from './rules.mjs';
import {scan} from './scan/index.mjs';
import {openRepository, stateOf} from './scan/sources.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
/** What this machine has: {app, core, coreRef, packages: [folder of an extension in a package of its own]}, all optional. */
const SETTINGS = join(HERE, '.local/settings.json');
const settings = existsSync(SETTINGS) ? JSON.parse(readFileSync(SETTINGS, 'utf8')) : {};
const inSettings = folder => resolve(HERE, folder);

/** The checkout that holds this folder. */
function checkoutOf(folder) {
  try {
    return execFileSync('git', ['-C', folder, 'rev-parse', '--show-toplevel'], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).trim();
  } catch {
    return undefined;
  }
}

/** The app: the checkout of the current folder, so that work in a worktree gets the map of this worktree. Else the one next to this folder. */
export function findApp(folder = process.cwd()) {
  const isApp = path => path && existsSync(join(path, 'src/assemble.mjs')) && existsSync(join(path, 'windows/watcher-files.txt'));
  const app = [checkoutOf(folder), ...[settings.app, '../app', '../circus-app'].filter(Boolean).map(inSettings)].find(isApp);
  if (!app) throw new Error('There is no checkout of circus-app. Run this in one, or put one next to this folder as app or circus-app.');
  return app;
}

let places;
/** {app, map, state}: the checkout of the app, the folder of its map, and the file with the state of the code that the last build read, see readState(). */
export function findPlaces() {
  if (!places) {
    const app = findApp(), map = join(HERE, '.local', basename(app));
    places = {app, map, state: join(map, 'state.txt')};
  }
  return places;
}

const core = (settings.core ? [settings.core] : ['../core', '../circus-core']).map(inSettings).find(folder => existsSync(join(folder, 'Cargo.toml')));
const packages = (settings.packages ?? []).map(inSettings);

/** The files of this tool that decide what is in a map. */
const readers = () => [...readdirSync(join(HERE, 'scan')).map(name => 'scan/' + name), 'model.mjs', 'rules.mjs'];
const stateOfReaders = () => readers().reduce((hash, path) => hash.update(readFileSync(join(HERE, path))), createHash('sha256')).digest('hex');

/** A text that tells if the code and the way to read it are still the same. */
export function readState() {
  return [stateOfReaders(), stateOf(findPlaces().app), core ? stateOf(core, settings.coreRef) : '', ...packages.map(folder => stateOf(folder))].join('\n\n');
}

/** appRef, coreRef: commits. Without them the files on the disk, or the commit of the core that the settings name. */
export async function readArchitecture({appRef, coreRef} = {}) {
  const opened = [];
  const open = (...source) => {
    opened.push(openRepository(...source));
    return opened.at(-1);
  };
  try {
    const app = open('app', findPlaces().app, appRef), rust = core && open('core', core, coreRef ?? settings.coreRef), others = packages.map(folder => open(basename(folder), folder));
    const graph = await scan({app, core: rust, packages: others}), model = createModel(graph, opened);
    return {...model, faults: findFaults(model, graph.facts)};
  } finally {
    for (const repository of opened) repository.close();
  }
}
