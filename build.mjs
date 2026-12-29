// Writes the map into .local/: the page, the JSON and the texts for agents.
import {mkdirSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {describeMap, describePart} from './agents.mjs';
import {findPlaces, readArchitecture, readState} from './read.mjs';
import {RULES} from './rules.mjs';
import {Index} from './tree.mjs';
import {buildPage} from './view/build.mjs';

/** Another process can read the file at the same time, so it gets the old one or the new one, never a part. */
function replaceFile(path, text) {
  const next = `${path}.${process.pid}`;
  writeFileSync(next, text);
  renameSync(next, path);
}

/** Reads the code and returns its model. */
export async function build() {
  const places = findPlaces(), state = readState(), model = await readArchitecture(), index = new Index(model), texts = join(places.map, 'map');
  rmSync(texts, {recursive: true, force: true});
  mkdirSync(texts, {recursive: true});
  const files = {'architecture.html': buildPage(model, RULES), 'architecture.json': JSON.stringify(model), 'map/README.md': describeMap(index)};
  for (const {id} of index.children()) files[`map/${id}.md`] = describePart(index, id);
  for (const [name, text] of Object.entries(files)) replaceFile(join(places.map, name), text);
  replaceFile(places.state, state);
  return model;
}
