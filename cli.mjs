// The command of the architecture. Run it without arguments to see what it can do.
import {appendFileSync, mkdirSync, rmSync, writeFileSync} from 'node:fs';
import {join, relative} from 'node:path';
import {parseArgs} from 'node:util';
import {describeFaults, describeMap, describeNode, describePart} from './agents.mjs';
import {LOCAL, readArchitecture, readState, STATE} from './read.mjs';
import {findNew, RULES} from './rules.mjs';
import {Index} from './tree.mjs';

const HELP = `Usage: node tools/architecture/cli.mjs <command>

  build                 Writes the page, the JSON and the Markdown into .local/architecture
  serve [--port 41786]  Shows the page at http://localhost:41786/ and tells it when the code changed
  map [<part>]          Prints the whole architecture, or one part, as Markdown with Mermaid
  show <name>...        Prints what a file, a folder or a declaration uses and what uses it
  check [--since <ref>] Finds faults and ends with 1 if one of them is an error.
                        With --since: only the faults that the commit <ref> of the app did not have, warnings too
                        With --github: shows them as warnings in a run of GitHub, and faults do not make it fail
`;

async function build() {
  const {buildPage} = await import('./view/build.mjs'), state = readState(), model = await readArchitecture(), index = new Index(model), texts = join(LOCAL, 'map');
  rmSync(texts, {recursive: true, force: true});
  mkdirSync(texts, {recursive: true});
  const files = {'architecture.html': buildPage(model, RULES), 'architecture.json': JSON.stringify(model), 'map/README.md': describeMap(index)};
  for (const {id} of index.children()) files[`map/${id}.md`] = describePart(index, id);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(LOCAL, name), text);
  writeFileSync(STATE, state);
  console.log(['architecture.html', 'architecture.json', 'map/README.md'].map(name => relative(process.cwd(), join(LOCAL, name))).join('\n'));
}

/** The nodes that a person can mean: by the ID, by the path or by the end of either. */
function findNodes(index, name) {
  const all = index.model.nodes, plain = name.replace(/^\.\//, '').replace(/\/$/, '');
  const tries = [node => node.id === plain || node.id === plain + '/', node => node.path === plain, node => node.id.endsWith('/' + plain) || node.id.endsWith('/' + plain + '/'), node => node.name === plain];
  return tries.map(isWanted => all.filter(isWanted)).find(found => found.length) ?? [];
}

async function show(names) {
  const index = new Index(await readArchitecture());
  for (const name of names) {
    const found = findNodes(index, name);
    if (!found.length) {
      console.error(`Nothing has the name ${name}. Write a path such as src/chat.js, a declaration such as src/chat.js#createChat, or a part such as interface.`);
      process.exitCode = 1;
    } else if (found.length > 1) console.log(`# ${name}\n\n${found.length} places have this name. Ask for one of them:\n\n${found.slice(0, 40).map(({id}) => '- ' + id).join('\n')}\n`);
    else console.log(describeNode(index, found[0].id));
  }
}

async function map([part]) {
  const index = new Index(await readArchitecture());
  if (part && index.node(part)?.kind !== 'part') {
    console.error(`There is no part ${part}. The parts are ${index.children().map(({id}) => id).join(', ')}.`);
    process.exitCode = 1;
  } else console.log(part ? describePart(index, part) : describeMap(index));
}

/** The commands of GitHub Actions: a warning at each fault, and all of them in the summary of the run. */
function tellGitHub(faults, since) {
  const safe = text => text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A'), safeValue = text => safe(text).replace(/:/g, '%3A').replace(/,/g, '%2C');
  const bad = faults.filter(({level}) => level !== 'note');
  for (const {rule, nodes: [first, second], text, line} of bad) {
    const file = first.startsWith('app/') && first.match(/^app\/([^#]+)/)[1];
    console.log(`::warning ${file ? `file=${safeValue(file)},` : ''}${file && line ? `line=${line},` : ''}title=${safeValue(RULES[rule].title)}::${safe([rule !== 'cycle' && (second ?? first), text].filter(Boolean).join(': '))}`);
  }
  const summary = `## Architecture\n\n${bad.length ? describeFaults(bad) : `No new fault since ${since ?? 'the start'}.\n`}`;
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
}

async function check({since, github}) {
  const {faults} = await readArchitecture(), shown = since ? findNew(faults, (await readArchitecture({appRef: since})).faults) : faults;
  if (github) tellGitHub(shown, since);
  for (const [rule, own] of Map.groupBy(shown, fault => fault.rule)) {
    const {level, title, why} = RULES[rule];
    console.log(`\n${level}: ${title} (${own.length})\n  ${why}`);
    for (const {nodes, text, line} of level === 'note' ? own.slice(0, 5) : own) console.log('  - ' + (rule === 'cycle' ? text : nodes.slice(0, 2).join(' -> ') + (line ? ':' + line : '') + (text ? ' ' + text : '')));
    if (level === 'note' && own.length > 5) console.log(`  - and ${own.length - 5} more, see the page`);
  }
  const bad = shown.filter(({level}) => level === 'error' || (since && level === 'warning')).length;
  console.log(`\n${shown.length} ${since ? 'new ' : ''}faults, ${bad} ${since ? 'errors and warnings' : 'errors'}`);
  if (bad && !github) process.exitCode = 1;
}

const {values, positionals: [command, ...names]} = parseArgs({allowPositionals: true, options: {since: {type: 'string'}, github: {type: 'boolean'}, port: {type: 'string'}}});
const COMMANDS = {
  build, map: () => map(names), check: () => check(values), serve: async () => (await import('./serve.mjs')).serve(Number(values.port ?? 41786)),
  show: () => names.length ? show(names) : console.log(HELP)
};
if (COMMANDS[command]) await COMMANDS[command](); else {
  console.log(HELP);
  process.exitCode = command ? 1 : 0;
}
