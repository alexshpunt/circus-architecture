// Puts the model, the scripts and the styles into one HTML file without a network.
import {readFileSync} from 'node:fs';
import {pack} from './pack.mjs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
/** In this order, because the scripts become one. */
const SCRIPTS = ['../tree.mjs', 'pack.mjs', '../agents.mjs', 'state.mjs', 'layout.mjs', 'spread.mjs', 'arcs.mjs', 'draw.mjs', 'panel.mjs', 'main.mjs'];

/** A script of its own scope: it gives its exports to the scripts after it. */
function wrap(path) {
  const name = file => '_' + file.replace(/^.*\//, '').replace(/\W/g, '_'), exported = [];
  const body = read(path)
    .replace(/^import \{([^}]+)\} from '([^']+)';$/gm, (_, names, file) => `const {${names}} = ${name(file)};`)
    .replace(/^export (async function|function|const|class) (\w+)/gm, (_, kind, own) => { exported.push(own); return `${kind} ${own}`; });
  return `const ${name(path)} = (() => {\n${body}\nreturn {${exported.join(', ')}};\n})();`;
}

const forScript = text => text.replace(/<\/script/gi, '<\\/script');

export function buildPage(model, rules) {
  // JSON has "<" only inside of texts.
  const parts = {
    '<style>/* styles */</style>': `<style>\n${read('page.css')}</style>`,
    'id="model"></script>': `id="model">${JSON.stringify(pack({...model, rules})).replaceAll('<', '\\u003c')}</script>`,
    'id="elk-worker"></script>': `id="elk-worker">${forScript(read('../node_modules/elkjs/lib/elk-worker.min.js'))}</script>`,
    'id="elk"></script>': `id="elk">${forScript(read('../node_modules/elkjs/lib/elk-api.js'))}</script>`,
    'id="page"></script>': `id="page">\n${forScript(SCRIPTS.map(wrap).join('\n'))}</script>`
  };
  let page = read('page.html');
  for (const [place, content] of Object.entries(parts)) page = page.replace(place, () => content);
  return page;
}
