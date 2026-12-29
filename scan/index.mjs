// Reads all code of Circus into one graph.
import {Graph} from './graph.mjs';
import {CSharp} from './csharp.mjs';
import {JavaScript} from './javascript.mjs';
import {linkMentions} from './mentions.mjs';
import {Messages} from './messages.mjs';
import {linkPassed} from './passed.mjs';
import {Rust} from './rust.mjs';

const CODE = /\.(m?js|cjs|ts|css|html|cs|rs|sh|py|ps1|yml)$|(^|\/)(justfile|commit-msg|pre-commit|pre-push)$/;
const isOwn = path => CODE.test(path) && !/(^|\/)(vendor|node_modules|notices)\//.test(path);

/** app: the repository of the app. core: that of Circus Core, or undefined. packages: extensions in packages of their own. */
export async function scan({app, core, packages = []}) {
  const graph = new Graph(), all = [app, core, ...packages].filter(Boolean);
  for (const repository of all) for (const path of repository.files.filter(isOwn)) graph.addFile(repository, path);

  const scripts = all.map(repository => new JavaScript(graph, repository));
  for (const script of scripts) script.declare();
  const windows = new CSharp(graph, app), rust = core && new Rust(graph, core);
  await windows.declare();
  await rust?.declare();

  for (const script of scripts) script.link();
  await scripts[0].linkPage();
  linkPassed(graph, all, scripts);
  windows.link();
  rust?.link();
  new Messages(graph, app, scripts[0], core).link();
  for (const repository of all) linkMentions(graph, repository);
  return graph;
}
