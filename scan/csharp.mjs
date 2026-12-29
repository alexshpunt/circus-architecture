// Links between the files in C#: a file uses the types that another file declares.
import {posix} from 'node:path';
import {openGrammar, visitNodes} from './grammar.mjs';
import {finderOf} from './script.mjs';

const TYPES = {class_declaration: 'class', record_declaration: 'class', struct_declaration: 'struct', interface_declaration: 'interface',
  enum_declaration: 'enum', delegate_declaration: 'type'};
const MEMBERS = new Set(['method_declaration', 'constructor_declaration']);

/** The right side of a member access and the names of arguments are not types, also when a type has the same name. */
function canBeType({parent, id}) {
  if (parent.type === 'member_access_expression' || parent.type === 'member_binding_expression') return parent.childForFieldName('name')?.id !== id;
  if (parent.type === 'name_colon' || parent.type === 'labeled_statement') return false;
  return parent.childForFieldName('name')?.id !== id || parent.type === 'qualified_name';
}

export class CSharp {
  #graph; #repository; #files = [];

  constructor(graph, repository) {
    this.#graph = graph;
    this.#repository = repository;
  }

  async declare() {
    const parse = await openGrammar('c-sharp');
    for (const path of this.#repository.files.filter(name => name.endsWith('.cs'))) {
      const file = this.#graph.files.get(this.#repository.id + '/' + path), declarations = [], names = [];
      visitNodes(parse(this.#repository.read(path)), node => {
        const kind = TYPES[node.type] ?? (MEMBERS.has(node.type) ? 'method' : undefined);
        if (kind) {
          const name = node.childForFieldName('name').text, owner = kind === 'method' && declarations.findLast(({kind: other, end}) => other !== 'method' && end >= node.endIndex);
          const entry = {name, path: owner ? owner.path + '.' + name : name, kind, file: path, start: node.startIndex, end: node.endIndex, depth: owner ? 1 : 0};
          declarations.push(entry);
          this.#graph.addDeclaration(file, entry);
        }
        if (node.type === 'identifier' && canBeType(node)) names.push({name: node.text, position: node.startIndex});
      });
      this.#files.push({path, file, declarations, names});
    }
  }

  link() {
    const types = new Map(this.#files.flatMap(({file, declarations}) => declarations.filter(({kind}) => kind !== 'method').map(({name, path}) => [name, {file, path}])));
    for (const {path, file, declarations, names} of this.#files) {
      const find = finderOf(declarations);
      for (const {name, position} of names) {
        const type = types.get(name);
        // The checks are programs of their own. They take in files of the app, and the app takes nothing from them.
        if (!type || (type.file.path.startsWith('checks/') && posix.dirname(type.file.path) !== posix.dirname(path))) continue;
        const from = this.#graph.target(file.id, find(position, path)?.path), to = this.#graph.target(type.file.id, type.path);
        if (!from.startsWith(to)) this.#graph.link(from, to, type.file === file ? 'inside' : 'import', name, file.lineAt(position));
      }
    }
  }
}
