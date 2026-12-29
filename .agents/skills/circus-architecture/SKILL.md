---
name: circus-architecture
description: Use when you examine, discuss or plan the architecture of Circus, such as which modules hold a circle, where code belongs, or what a move of a file changes.
---

# Questions about the architecture

The map of [circus-architecture](../../../README.md) knows all parts, modules, files and declarations of Circus and which of them uses which. Ask it with a small script of your own. The tools for these scripts are in [kit/](../../../kit), and they grow with each question.

## Ask a question

ARCHITECTURE in this skill is the folder of the tool, three folders above this file. **Run every command in the checkout of circus-app that you ask about**, also in a worktree: the map is of the checkout of the current folder. In any other folder it is of the `app` next to ARCHITECTURE.

1. Get the overview: `node ARCHITECTURE/cli.mjs map`, or `map interface` for one part.
2. Write a script in `ARCHITECTURE/.local/`, which Git ignores, and run it with `node`. If a package is missing, run `npm ci --prefix ARCHITECTURE` once.
3. Change the script and run it again until the answer is clear. A run takes less than a second.
4. Read the code behind the links that decide the answer. The map knows who uses whom, but not why.
5. Tell the user the answer with its numbers, the variants that you tried and what each one costs.

```js
// ARCHITECTURE/.local/circle.mjs: which module holds the largest circle of the interface?
import {circles, load, without} from '../kit/index.mjs';

const {graph} = await load({old: true}), g = graph('interface');
const size = g => circles(g)[0]?.length ?? 0;
console.log('now', size(g));
for (const id of circles(g)[0]) console.log(id, size(without(g, id)));
```

## Tools

Each tool takes a graph and returns plain data or a new graph. So you can put them together, and the code of Circus stays as it is. The comment above each function has the details.

| Tool | Answer |
| --- | --- |
| `load({old})` | The map `{find, graph, model}`. It reads the code again after a change, which takes about 15 seconds. `old: true` keeps the last map, so all scripts of one discussion have the same numbers. Run `load()` once at the start of the discussion, because the last map can be older than the code |
| `find(address)` of the map | The node at `src/sidebar`, `src/chat.js`, `chat.js#start` or `interface`. An error lists the possible addresses |
| `graph(address, {by, kinds, tests})` of the map | What is directly inside a part, a folder or a file, and the links between. Without an address: the parts. `by: 'file'` gives all files at any depth. `kinds: ['message', 'command']` gives other links than those of code. `tests: true` adds the tests |
| `circles(graph)` | The groups of nodes that need each other, the largest first |
| `reach(graph, id, {back})` | All that a node uses, also through others. `back: true`: all that uses it |
| `path(graph, from, to)` | The links of the shortest way. From a node to itself: its smallest circle |
| `inside(graph, id)` | The files of a module, with the modules that each one uses and that use it |
| `contacts(map, one, other)` | How two places work together, also when no file of the one names the other, such as an extension and a module. Each way is a list of one or two links: a call of `circus` and where it arrives, or a function that the one gave and the other calls |
| `state(map, graph)` | The shared names whose value changes while Circus runs: who declares, who changes and who only reads each one |
| `without(graph, ...things)` | A copy without nodes, files or links `{from, to}`. The ends of a link can be modules, files or names: `{from: 'steps', to: 'chat.js#elapsed'}` |
| `cuts(graph, {cost})` | The cheapest links that make the largest circle smaller, the best first: `[{links, cost, left}]`. `cost: link => Infinity` keeps a link |
| `namesIn(link)` | How many different names a link needs. It is the cost in `cuts` |
| `move(graph, thing, to)` | A copy with a file or a whole module in another module, or in a new one |
| `split(graph, id)` | A copy in which each file of a module is a module of its own |

A graph is `{nodes, links, members, uses}`:

- `nodes`: the IDs, such as `interface/sidebar/`. The files next to the folders of a part are together in one node, such as `interface/(files)/`.
- `links`: `{from, to, count, uses}`. `from` uses `to`.
- `uses`: the single uses, also those inside one node: `{user, used, from, to, kind, names, at}`. `user` and `used` are members, `from` and `to` are declarations, and `at` is the file with the line, if the map knows it. The kind `shared` is a name of another file without an import, because the page joins both files into one script. Such a use is often harder to remove than an import.
- `members`: `{file: node}`. In the graph of a file, the members are its declarations.

The links of code do not have the kind `passed`: a call of a function that somebody handed to the file as a parameter, or a use of a shared list with functions. The user of such a link does not name the other file, so the link is not in the circles. Ask for it with `kinds: ['import', 'shared', 'call', 'passed']`.

All tools take an ID of the graph or the end of it, such as `sidebar` or `prototype.js`.

## Make the tool that is missing

A tool that you make stays for the next agent. This is a part of the work: do it without a question to the user.

1. Look first in the table, in `kit/` and in [tree.mjs](../../../tree.mjs), which has `toMermaid`. Put tools together before you make one.
2. If your script needs something that another question can need too, move it into a file in `kit/` and export it in `kit/index.mjs`. Write it for each graph, not for the module of your question. What is special stays in your script.
3. If a tool can almost do it, improve this tool. Do not add a second one for the same job. If a new tool replaces an old one, delete the old one.
4. Add a test with a small graph to `test/kit.test.mjs`, and a row to the table above. The test fails for a tool without a row.
5. If you learned something that a number alone does not show, add it to the lessons below, with its reason.
6. Run `npm test` in ARCHITECTURE. Commit and push the tool with its row, its test and its lesson, also when the question itself is still open.

If the map itself does not have a link or gives a wrong one, correct the reader of the language in `scan/`.

## Lessons

- **A smaller number is not a better architecture.** `without` a module shows how much it holds together. It is not a plan, because the program needs the module.
- **Separate all files of a mixed folder, not only the busy ones.** The rest stays one node and joins modules that have nothing to do with each other. In the interface, 10 separate files changed nothing in the circle, and `split` of the whole folder took 6 of 32 modules out of it.
- **Look at the circle of the files too.** `circles(graph('interface', {by: 'file'}))` shows which files really need each other. If a move makes the circle of the modules smaller and that of the files stays, the code is only in better folders. Both can be right, but tell which one it is.
- **The cheapest cut can point the wrong way.** `cuts` often proposes a link from a parent to its parts, such as `frame.html` to the title bar, because it has few names. The parent must keep it. Remove the link from the part to the parent.
- **A new folder first makes the circle larger.** A module for the shared controls took 11 of 33 modules out of the circle only when `kit.js` no longer used the styles of the other modules. So judge a step with all its changes, not each change alone.
- **No import does not mean no dependency.** Files imports no extension and no extension imports Files, but `contacts` shows that three extensions work with it. Look at `passed` before you say that a module is free, and before you move it: each such link is a parameter that the new place must also get.
- **Look at who changes a value before you look at who imports what.** A module that only reads a shared value can get it as a parameter. If several modules change it, a move of files does not separate them. First one of them must own the value. This step alone does not make the circle smaller, because the files still use each other for other names. Judge it by the files that no longer take a value from the start script.

## What the map does not see

- a method that Rust or C# calls through a value
- a function in a parameter outside the page and the extensions, such as in the watcher
- which of several functions a parameter has at a given moment: `passed` shows all that it can ever have, so read the code behind a link that surprises you
- whether a method with a name such as `add` or `set` really changes the value: `state` counts each one
- a name that the code puts together while it runs
- the inside of shell and Python scripts

So search the text of the code before you say that nothing uses something.
