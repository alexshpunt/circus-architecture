// Follows functions and objects through the code: from the place that makes them, through variables, parameters, results and
// properties, to the place that uses them. A file can use another one that somebody hands to it, and no name tells that.
//
// It does not run the code. A slot is a place that can hold values, such as a variable or the result of a call. A value goes
// on to each slot that the code copies it to. The order of the statements and the conditions do not count, and all calls of a
// function share its parameters. So a slot holds everything that it can ever have, and sometimes more than that.
import {childrenOf, keyOf} from './script.mjs';

const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const CLASSES = new Set(['ClassDeclaration', 'ClassExpression']);
const LISTS = new Set(['Set', 'Map', 'WeakMap', 'WeakSet', 'Array']);
/** The key of all that a list holds, and of all that has a name which the code makes while it runs. */
const ANY = '*';
/** Methods of lists. adds: the arguments that go into the list. gives: what the call returns. */
const ADDS = {add: [0], push: [0, 1, 2, 3], unshift: [0, 1, 2, 3], set: [1]};
const GIVES_ONE = new Set(['get', 'find', 'findLast', 'at', 'pop', 'shift']);
const GIVES_LIST = new Set(['filter', 'slice', 'values', 'reverse', 'sort', 'toSorted', 'toReversed', 'concat', 'splice', 'add', 'set', 'flat']);
const RUNS = new Set(['forEach', 'map', 'filter', 'find', 'findLast', 'some', 'every', 'flatMap', 'sort', 'findIndex']);

const isLoader = (node, name) => node?.type === 'Identifier' && node.name === name;
const isWholeExport = node => node.type === 'MemberExpression' && isLoader(node.object, 'module') && node.property.name === 'exports';
const keyOfMember = node => node.property.type === 'PrivateIdentifier' ? '#' + node.property.name : !node.computed ? node.property.name
  : node.property.type === 'Literal' ? String(node.property.value) : ANY;

/** The calls inside such guards. Each one is a call of everything that the guard ever gets, and says nothing. */
const guardCalls = new WeakSet();
/**
 * A function that only guards another one, such as run => (...values) => {try {return run(...values)} …}. Returns the number of the
 * parameter that it guards. Such a function stands between everything, and with it each caller would call each guarded function.
 */
function guardedBy(node) {
  if (node.type !== 'ArrowFunctionExpression' && node.type !== 'FunctionExpression' && node.type !== 'FunctionDeclaration') return -1;
  let result = node.body;
  if (result.type === 'BlockStatement') {
    const last = result.body.at(-1);
    if (last?.type !== 'ReturnStatement' || !last.argument) return -1;
    result = last.argument;
  }
  while (result.type === 'LogicalExpression') result = result.right;
  if (!FUNCTIONS.has(result.type)) return -1;
  const called = new Map();
  (function look(inner) {
    // Only a call that hands on all arguments.
    if (inner.type === 'CallExpression' && inner.callee.type === 'Identifier' && inner.arguments.length === 1 && inner.arguments[0].type === 'SpreadElement') called.set(inner.callee.name, inner);
    childrenOf(inner).forEach(look);
  })(result.body);
  const guarded = node.params.findIndex(param => called.has(param.name));
  if (guarded >= 0) guardCalls.add(called.get(node.params[guarded].name));
  return guarded;
}

export class Values {
  #slots = new Map(); #values = new Map(); #exports = new Map(); #waiting = [];
  /** What the code uses: [{node, program, value}]. value: {node, program, kind}. A call uses a function, and a method of a list uses the list. */
  uses = [];

  /**
   * Adds code. program: {tree, scopes, keyAt(position), resolve(key, asked)}. scopes: of readNames(). keyAt gives the key of the
   * file around a place, because a page joins many files. resolve gives the key of the file that an import in a file names.
   */
  add(program) {
    program.variables = new Map();
    for (const scope of program.scopes.scopes) {
      for (const variable of scope.variables) for (const {name, node, type} of variable.defs) {
        if (name) program.variables.set(name, variable);
        if (type === 'FunctionName' || type === 'ClassName') this.#put(this.#slot(variable), this.#value(node, program));
      }
      for (const {identifier, resolved} of scope.references) if (resolved) program.variables.set(identifier, resolved);
    }
    this.#read(program.tree, {program});
  }

  /** The slot of what a file exports. */
  exportsOf(key) {
    if (!this.#exports.has(key)) {
      const slot = this.#newSlot(), own = {kind: 'object', fields: new Map(), spread: this.#newSlot()};
      this.#exports.set(key, {slot, own});
      this.#put(slot, own);
    }
    return this.#exports.get(key).slot;
  }

  /** Each function that `to` exports, with a first parameter of this name, gets there what the functions that `from` exports return. */
  hand(from, to, name) {
    const made = this.#newSlot(), all = this.exportsOf(to);
    this.#each(this.exportsOf(from), maker => maker.kind === 'function' && this.#flow(maker.result, made));
    for (const slot of [all, this.#load(all, 'default')]) this.#each(slot, target => target.kind === 'function' && target.node.params[0]?.name === name && this.#flow(made, this.#param(target, 0)));
  }

  /** Lets all values go on until nothing changes. */
  run() {
    for (let task; (task = this.#waiting.pop());) {
      const {slot, value} = task;
      for (const next of slot.next) this.#put(next, value);
      for (const run of slot.watchers) run(value);
    }
  }

  /** Whether a list holds functions, such as what extensions add. Other lists are data, and a use of data is not a link. */
  hasFunctions({fields}) { return [...fields.get(ANY)?.values ?? []].some(({kind}) => kind === 'function'); }

  // ---- slots and values

  #newSlot() { return {values: new Set(), next: new Set(), watchers: [], loads: new Map()}; }
  #slot(key) {
    if (!this.#slots.has(key)) this.#slots.set(key, this.#newSlot());
    return this.#slots.get(key);
  }
  #put(slot, value) {
    if (slot.values.has(value)) return;
    slot.values.add(value);
    this.#waiting.push({slot, value});
  }
  #flow(from, to) {
    if (from === to || from.next.has(to)) return;
    from.next.add(to);
    for (const value of from.values) this.#put(to, value);
  }
  /** Runs for each value of the slot, also for those that come later. A value that still waits comes from run(). */
  #each(slot, run) {
    const seen = new Set(), once = value => {
      if (seen.has(value)) return;
      seen.add(value);
      run(value);
    };
    slot.watchers.push(once);
    for (const value of [...slot.values]) once(value);
  }

  #value(node, program, kind = FUNCTIONS.has(node.type) ? 'function' : CLASSES.has(node.type) ? 'class' : 'object') {
    const key = kind === 'instance' ? node.body : node;
    if (!this.#values.has(key)) {
      this.#values.set(key, {node, program, kind, fields: new Map(), spread: this.#newSlot(), ...kind === 'function' && {params: new Map(), result: this.#newSlot(), guards: guardedBy(node)}});
    }
    return this.#values.get(key);
  }
  #field(value, key) {
    if (!value.fields.has(key)) value.fields.set(key, this.#newSlot());
    return value.fields.get(key);
  }
  #param(value, number) {
    if (!value.params.has(number)) value.params.set(number, this.#newSlot());
    return value.params.get(number);
  }
  /** The slot with this property of all values in a slot. */
  #load(slot, key) {
    if (slot.loads.has(key)) return slot.loads.get(key);
    const found = this.#newSlot();
    slot.loads.set(key, found);
    this.#each(slot, value => {
      this.#flow(this.#field(value, key), found);
      if (value.kind !== 'list' && key !== ANY) this.#flow(this.#field(value, ANY), found);
      this.#flow(this.#load(value.spread, key), found);
    });
    return found;
  }

  // ---- code

  #assign(target, slot, program) {
    if (!target) return;
    if (target.type === 'Identifier') {
      const variable = program.variables.get(target);
      if (variable) this.#flow(slot, this.#slot(variable));
    } else if (target.type === 'MemberExpression') {
      if (isWholeExport(target)) this.#flow(slot, this.exportsOf(program.keyAt(target.start)));
      else this.#each(this.#slot(target.object), value => this.#flow(slot, this.#field(value, keyOfMember(target))));
    } else if (target.type === 'AssignmentPattern') {
      const either = this.#newSlot();
      this.#flow(slot, either);
      this.#flow(this.#slot(target.right), either);
      this.#assign(target.left, either, program);
    } else if (target.type === 'ObjectPattern') {
      for (const property of target.properties) {
        if (property.type === 'RestElement') this.#assign(property.argument, slot, program);
        else this.#assign(property.value, this.#load(slot, keyOf(property) ?? ANY), program);
      }
    } else if (target.type === 'ArrayPattern') {
      target.elements.forEach((element, i) => element?.type === 'RestElement' ? this.#assign(element.argument, slot, program) : element && this.#assign(element, this.#load(slot, String(i)), program));
    }
  }

  /** owner: the value of the function around the node. self: the slot of `this`. */
  #read(node, around) {
    const {program, owner, self} = around, slot = () => this.#slot(node), from = other => other && this.#flow(this.#slot(other), slot());
    let inside = around;
    switch (node.type) {
      case 'Identifier': {
        if (node.name === 'exports' && program.keyAt) this.#put(slot(), this.#ownExports(program.keyAt(node.start)));
        else if (program.variables.has(node)) this.#flow(this.#slot(program.variables.get(node)), slot());
        break;
      }
      case 'ThisExpression': if (self) this.#flow(self, slot()); break;
      case 'FunctionDeclaration': case 'FunctionExpression': case 'ArrowFunctionExpression': {
        const value = this.#value(node, program);
        this.#put(slot(), value);
        node.params.forEach((param, i) => {
          if (param.type !== 'RestElement') return this.#assign(param, this.#param(value, i), program);
          const rest = this.#value(param, program, 'list');
          for (let other = i; other < i + 6; other++) this.#flow(this.#param(value, other), this.#field(rest, ANY));
          const holder = this.#newSlot();
          this.#put(holder, rest);
          this.#assign(param.argument, holder, program);
        });
        if (node.body.type !== 'BlockStatement') this.#flow(this.#slot(node.body), value.result);
        inside = {program, owner: value, self: node.type === 'ArrowFunctionExpression' ? self : around.object};
        break;
      }
      case 'ClassDeclaration': case 'ClassExpression': {
        const value = this.#value(node, program), instance = this.#value(node, program, 'instance'), selfSlot = this.#newSlot();
        this.#put(slot(), value);
        this.#put(selfSlot, instance);
        if (node.superClass) this.#each(this.#slot(node.superClass), parent => parent.kind === 'class' && this.#put(instance.spread, this.#value(parent.node, parent.program, 'instance')));
        for (const {static: isStatic, key, value: content, kind, computed} of node.body.body) {
          if (!content) continue;
          const name = computed ? ANY : key.type === 'PrivateIdentifier' ? '#' + key.name : key.name ?? String(key.value), field = this.#field(isStatic ? value : instance, name);
          if (kind === 'constructor') value.maker = this.#value(content, program);
          else if (kind === 'get') this.#flow(this.#value(content, program).result, field);
          else this.#flow(this.#slot(content), field);
        }
        inside = {program, owner, self: selfSlot, object: selfSlot};
        break;
      }
      case 'ObjectExpression': {
        const value = this.#value(node, program);
        this.#put(slot(), value);
        for (const property of node.properties) {
          if (property.type === 'SpreadElement') this.#flow(this.#slot(property.argument), value.spread);
          else if (property.kind === 'get') this.#flow(this.#value(property.value, program).result, this.#field(value, keyOf(property) ?? ANY));
          else this.#flow(this.#slot(property.value), this.#field(value, keyOf(property) ?? ANY));
        }
        inside = {...around, object: slot()};
        break;
      }
      case 'ArrayExpression': {
        const value = this.#value(node, program, 'list');
        this.#put(slot(), value);
        node.elements.forEach((element, i) => {
          if (!element) return;
          if (element.type === 'SpreadElement') {
            this.#useList(element, element.argument, program);
            return this.#flow(this.#load(this.#slot(element.argument), ANY), this.#field(value, ANY));
          }
          for (const key of [ANY, String(i)]) this.#flow(this.#slot(element), this.#field(value, key));
        });
        break;
      }
      case 'MemberExpression':
        if (isWholeExport(node)) this.#flow(this.exportsOf(program.keyAt(node.start)), slot());
        else this.#flow(this.#load(this.#slot(node.object), keyOfMember(node)), slot());
        break;
      case 'AssignmentExpression': from(node.right); if (/^(=|\|\|=|&&=|\?\?=)$/.test(node.operator)) this.#assign(node.left, this.#slot(node.right), program); break;
      case 'VariableDeclarator': if (node.init) this.#assign(node.id, this.#slot(node.init), program); break;
      case 'ForOfStatement':
        this.#useList(node, node.right, program);
        this.#assign(node.left.type === 'VariableDeclaration' ? node.left.declarations[0].id : node.left, this.#load(this.#slot(node.right), ANY), program);
        break;
      case 'ReturnStatement': if (node.argument && owner) this.#flow(this.#slot(node.argument), owner.result); break;
      case 'ConditionalExpression': from(node.consequent); from(node.alternate); break;
      case 'LogicalExpression': from(node.left); from(node.right); break;
      case 'SequenceExpression': from(node.expressions.at(-1)); break;
      case 'AwaitExpression': from(node.argument); break;
      case 'ChainExpression': from(node.expression); break;
      case 'ImportDeclaration': case 'ExportNamedDeclaration': case 'ExportDefaultDeclaration': this.#readModule(node, program); break;
      case 'NewExpression': this.#readNew(node, program); break;
      case 'CallExpression': this.#readCall(node, program); break;
    }
    for (const child of childrenOf(node)) this.#read(child, inside);
  }
  #readModule(node, program) {
    const own = name => this.#field(this.#ownExports(program.keyAt(node.start)), name);
    const key = node.source && program.resolve(program.keyAt(node.start), node.source.value), source = key && this.exportsOf(key);
    if (node.type === 'ExportDefaultDeclaration') return this.#flow(this.#slot(node.declaration), own('default'));
    if (node.type === 'ImportDeclaration') {
      if (source) for (const {type, local, imported} of node.specifiers) this.#assign(local, type === 'ImportNamespaceSpecifier' ? source : this.#load(source, imported?.name ?? 'default'), program);
      return;
    }
    const {declaration} = node;
    for (const {id} of declaration?.declarations ?? (declaration ? [declaration] : [])) {
      if (program.variables.has(id)) this.#flow(this.#slot(program.variables.get(id)), own(id.name));
    }
    for (const {local, exported} of node.specifiers) {
      if (source) this.#flow(this.#load(source, local.name), own(exported.name));
      else if (program.variables.has(local)) this.#flow(this.#slot(program.variables.get(local)), own(exported.name));
    }
  }
  #ownExports(key) {
    this.exportsOf(key);
    return this.#exports.get(key).own;
  }

  #useList(node, list, program) {
    this.#each(this.#slot(list), value => value.kind === 'list' && value.node && this.uses.push({node, program, value}));
  }

  #handArguments(value, given) {
    let spreadFrom = -1;
    given.forEach((argument, i) => {
      if (argument.type === 'SpreadElement') {
        spreadFrom = spreadFrom < 0 ? i : spreadFrom;
        for (let other = i; other < i + 4; other++) this.#flow(this.#load(this.#slot(argument.argument), ANY), this.#param(value, other));
      } else if (spreadFrom < 0) this.#flow(this.#slot(argument), this.#param(value, i));
    });
  }

  #call(callee, given, node, program) {
    this.#each(callee, value => {
      if (value.kind !== 'function') return;
      if (!guardCalls.has(node)) this.uses.push({node, program, value});
      this.#handArguments(value, given);
      if (value.guards >= 0 && given[value.guards]) this.#flow(this.#slot(given[value.guards]), this.#slot(node));
      else this.#flow(value.result, this.#slot(node));
    });
  }

  #readNew(node, program) {
    if (node.callee.type === 'Identifier' && LISTS.has(node.callee.name)) {
      const value = this.#value(node, program, 'list');
      this.#put(this.#slot(node), value);
      if (node.arguments[0]) this.#flow(this.#load(this.#slot(node.arguments[0]), ANY), this.#field(value, ANY));
      return;
    }
    this.#each(this.#slot(node.callee), value => {
      if (value.kind !== 'class') return;
      this.uses.push({node, program, value});
      this.#put(this.#slot(node), this.#value(value.node, value.program, 'instance'));
      if (value.maker) this.#handArguments(value.maker, node.arguments);
    });
  }

  #readCall(node, program) {
    const {callee, arguments: given} = node, slot = this.#slot(node);
    if (isLoader(callee, 'require') && given[0]?.type === 'Literal') {
      const key = program.resolve(program.keyAt(node.start), given[0].value);
      if (key) this.#flow(this.exportsOf(key), slot);
      return;
    }
    if (callee.type === 'MemberExpression' && !callee.computed) {
      const name = callee.property.name, object = this.#slot(callee.object);
      if (callee.object.name === 'Object' && !program.variables.has(callee.object)) return this.#readObject(name, node, program);
      if (callee.object.name === 'Promise' && given[0]) return this.#flow(this.#slot(given[0]), slot);
      if (name === 'then' && given[0]) {
        this.#each(this.#slot(given[0]), value => value.kind === 'function' && (this.#flow(object, this.#param(value, 0)), this.#flow(value.result, slot)));
      } else if (['catch', 'finally', 'bind'].includes(name)) this.#flow(object, slot);
      else if (name === 'call') this.#call(object, given.slice(1), node, program);
      this.#each(object, value => value.kind === 'list' && this.#useMethod(name, value, node, program));
    }
    this.#call(this.#slot(callee), given, node, program);
  }

  #useMethod(name, list, node, program) {
    const {arguments: given} = node, slot = this.#slot(node), all = this.#field(list, ANY);
    if (list.node) this.uses.push({node, program, value: list});
    for (const i of ADDS[name] ?? []) {
      if (given[i]?.type === 'SpreadElement') this.#flow(this.#load(this.#slot(given[i].argument), ANY), all);
      else if (given[i]) this.#flow(this.#slot(given[i]), all);
    }
    if (GIVES_ONE.has(name)) this.#flow(all, slot);
    if (GIVES_LIST.has(name)) this.#put(slot, list);
    if (!RUNS.has(name) || !given[0]) return;
    const made = name === 'map' || name === 'flatMap' ? this.#value(node, program, 'list') : undefined;
    if (made) this.#put(slot, made);
    this.#each(this.#slot(given[0]), value => {
      if (value.kind !== 'function') return;
      this.#flow(all, this.#param(value, 0));
      if (!made) return;
      this.#flow(value.result, this.#field(made, ANY));
      if (name === 'flatMap') this.#flow(this.#load(value.result, ANY), this.#field(made, ANY));
    });
  }

  #readObject(name, node, program) {
    const {arguments: given} = node, slot = this.#slot(node);
    if (!given[0]) return;
    if (name === 'fromEntries') {
      // Object.fromEntries(Object.entries(x).map(…)) keeps the properties of x.
      const value = this.#value(node, program);
      this.#put(slot, value);
      (function look(inner, found) {
        if (inner.type === 'CallExpression' && inner.callee.object?.name === 'Object' && inner.callee.property.name === 'entries') found(inner.arguments[0]);
        childrenOf(inner).forEach(child => look(child, found));
      })(given[0], source => source && this.#flow(this.#slot(source), value.spread));
    } else if (name === 'values') {
      const value = this.#value(node, program, 'list');
      this.#put(slot, value);
      this.#each(this.#slot(given[0]), object => {
        for (const field of object.fields.values()) this.#flow(field, this.#field(value, ANY));
      });
    } else if (name === 'assign') {
      this.#flow(this.#slot(given[0]), slot);
      this.#each(this.#slot(given[0]), target => given.slice(1).forEach(source => source.type !== 'SpreadElement' && this.#flow(this.#slot(source), target.spread)));
    } else if (name === 'freeze') this.#flow(this.#slot(given[0]), slot);
  }
}
