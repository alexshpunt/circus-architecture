// Reads the repositories into the model with its faults. The command and the server use it.
import {existsSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {basename, join, resolve} from 'node:path';
import {createModel} from './model.mjs';
import {findFaults} from './rules.mjs';
import {scan} from './scan/index.mjs';
import {openRepository, stateOf} from './scan/sources.mjs';

export const APP = fileURLToPath(new URL('../../', import.meta.url));
export const LOCAL = join(APP, '.local/architecture');
/** What this machine has: {core, coreRef, packages: [folder of an extension in a package of its own]}, all optional. */
const SETTINGS = join(LOCAL, 'settings.json');

/** The state of the code that the last build read, see readState(). */
export const STATE = join(LOCAL, 'state.txt');

function readSettings() {
  const settings = existsSync(SETTINGS) ? JSON.parse(readFileSync(SETTINGS, 'utf8')) : {};
  const core = resolve(APP, settings.core ?? '../core');
  return {core: existsSync(join(core, 'Cargo.toml')) ? core : undefined, coreRef: settings.coreRef, packages: (settings.packages ?? []).map(folder => resolve(APP, folder))};
}

/** A text that tells if the code is still the same. */
export function readState() {
  const {core, coreRef, packages} = readSettings();
  return [stateOf(APP), core ? stateOf(core, coreRef) : '', ...packages.map(folder => stateOf(folder))].join('\n\n');
}

/** appRef, coreRef: commits. Without them the files on the disk, or the commit of the core that the settings name. */
export async function readArchitecture({appRef, coreRef} = {}) {
  const settings = readSettings(), opened = [];
  const open = (...source) => {
    opened.push(openRepository(...source));
    return opened.at(-1);
  };
  try {
    const app = open('app', APP, appRef), core = settings.core && open('core', settings.core, coreRef ?? settings.coreRef);
    const packages = settings.packages.map(folder => open(basename(folder), folder));
    const graph = await scan({app, core, packages}), model = createModel(graph, opened);
    return {...model, faults: findFaults(model, graph.facts)};
  } finally {
    for (const repository of opened) repository.close();
  }
}
