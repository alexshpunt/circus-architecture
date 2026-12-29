// The parsers for Rust and C#.
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';

const require = createRequire(import.meta.url), PACKAGE = '@vscode/tree-sitter-wasm/wasm/';
let ready;

/** language: 'rust' or 'c-sharp'. Returns read(text), which gives the root of the tree. */
export async function openGrammar(language) {
  const {Parser, Language} = require(PACKAGE + 'tree-sitter.js');
  await (ready ??= Parser.init());
  const parser = new Parser();
  parser.setLanguage(await Language.load(readFileSync(require.resolve(PACKAGE + `tree-sitter-${language}.wasm`))));
  return text => parser.parse(text).rootNode;
}

/** Calls visit(node) for each named node. When it returns false, the nodes inside are left out. */
export function visitNodes(node, visit) {
  if (visit(node) === false) return;
  for (const child of node.namedChildren) if (child) visitNodes(child, visit);
}
