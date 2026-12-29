// Links from scripts, projects and jobs of CI to the files that they name. Without them such a file looks unused.
const NAMING = /\.(sh|py|ps1|yml|csproj|json|rs|m?js|cjs|ts|css|html)$|(^|\/)(justfile|commit-msg|pre-\w+)$/;
const NAMED = /\.(m?js|cjs|ts|css|html|sh|py|ps1|cs)$/;
const wordsOf = text => new Set((text.match(/[\w@./-]+/g) ?? []).filter(word => NAMED.test(word)));

/** Links each file that names another one by its full path, or by its path from the same folder. A document gives the file the tag 'documented'. */
export function linkMentions(graph, repository) {
  const idOf = path => repository.id + '/' + path;
  const byName = Map.groupBy(repository.files.filter(path => graph.files.has(idOf(path))), path => path.split('/').at(-1));
  for (const path of repository.files.filter(name => !/(^|\/)(vendor|node_modules)\/|package-lock/.test(name))) {
    // The source map lists every file, so it says nothing about the use.
    const isDocument = path.endsWith('.md') && !path.endsWith('source-map.md');
    if (!isDocument && !(NAMING.test(path) && graph.files.has(idOf(path)))) continue;
    const folder = path.split('/').slice(0, -1).map(name => name + '/').join('');
    for (const word of wordsOf(repository.read(path))) {
      const plain = word.replace(/^(\.{0,2}\/)+/, '');
      for (const other of byName.get(plain.split('/').at(-1)) ?? []) {
        if (other !== plain && other !== folder + plain && !(plain.includes('/') && (other.endsWith('/' + plain) || plain.endsWith('/' + other)))) continue;
        if (isDocument) graph.files.get(idOf(other)).tags.push('documented');
        else graph.link(idOf(path), idOf(other), 'file', word);
      }
    }
  }
}
