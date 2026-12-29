# Architecture of Circus

Reads the real structure of [Circus](https://github.com/alexshpunt/circus-app) and [Circus Core](https://github.com/alexshpunt/circus-core) out of their code: parts, modules, files and declarations, and which of them uses which. You see it as a graph, and agents ask it with commands and small scripts. No model takes part, so the same code always gives the same result.

## Start

Put the checkouts next to each other: this one, the app as `app` or `circus-app`, and Circus Core as `core` or `circus-core`. The core is optional. Then install the packages once and show the page at http://localhost:41786/:

```sh
npm ci
node cli.mjs serve
```

If you run a command inside a checkout of the app, such as a worktree, it reads this checkout. Each checkout has its own map.

## In Circus

This folder is also an extension of Circus. Add its path to `packages` in `~/.pi/agent/settings.json`. Then a chat in a folder with the name `architecture` or `circus-architecture` has the view **Architecture** in the side panel. It shows the same page, and you can comment and draw on it for the agent.

Circus starts the server when the tab opens, and ends it soon after the last tab closes. The server takes port 41786, or any free port if another program has that one. The page has the theme that Circus has when the tab opens. It shows only in the Windows app.

## The page

- **Move**: drag the background and turn the wheel. The key `0` shows everything. **Force field** pushes the blocks apart, so that you can follow single lines.
- **Open**: press the chevron of a block, or press the block two times. **Open to** opens all blocks to one level.
- **Select** a block to see what it uses and what uses it, or a line to see its single links. Each link is an arch of its own. For a selected block, solid blue shows what it uses and dashed purple shows what uses it. **Only neighbours** hides all other blocks.
- **Links** chooses the kinds of links. **Passed on** is off at the start: it shows which function or shared list a file gets from another one as a parameter, such as a service that an extension uses through `circus`.
- **Checks** lists the faults. Press one to see it in the graph.
- **Copy for an agent** copies the blocks on the screen as a Mermaid diagram.

The page does not change by itself. When the code changed, it shows a button that reads the code again.

## Commands

| Command | Result |
| --- | --- |
| `show src/chat.js` | What a file, a folder or a declaration uses, and what uses it. Write a declaration as `src/chat.js#name` |
| `map` | The whole architecture as Markdown with Mermaid. `map interface` gives one part |
| `check` | All faults. The command fails if one of them is an error |
| `check --since origin/develop` | Only the faults that this commit of the app did not have. It fails on errors and warnings |
| `build` | The page, a JSON file and the Markdown files in `.local/`, in a folder with the name of the checkout |

## Questions of your own

For a question that no command answers, write a small script with the tools in [kit](kit). The skill [circus-architecture](.agents/skills/circus-architecture/SKILL.md) has the tools, and tells how to add one that is missing. This is how an agent and you discuss a change of the architecture before anybody writes it.

If a tool is missing, the agent makes it and adds it here with a test, so the kit grows with each question.

## The check

The rules of the check and the reason for each one are in [rules.mjs](rules.mjs).

circus-app runs `check --since` in its CI and only warns: new faults are annotations and a list in the summary of the run. CI has only the app, so it does not check the links to Circus Core.

## Settings

`.local/settings.json` names other folders, a commit of the core, or packages of extensions. All fields are optional, and the folders are relative to this one:

```json
{"app": "../app", "core": "../core", "coreRef": "origin/develop", "packages": ["../my-extension"]}
```

## What it does not see

The tool runs only the assembly of the page and reads all other code, so it does not see these links:

- a method that Rust or C# calls through a value, because it does not know the types
- a function that a file gets as a parameter, outside the page and the extensions. Inside them, it shows each function that the parameter can ever have
- a name that the code puts together while it runs
- the inside of shell and Python scripts: it sees only the files that they name

## Work on it

`npm test` runs the tests on a small app with one planted fault of each kind. The parts of Circus are in [model.mjs](model.mjs), the readers of the languages in [scan](scan), the page in [view](view), and the extension of Circus in [circus](circus). [checks/circus.cjs](checks/circus.cjs) runs the extension in the real Circus: start it in a checkout of circus-app on [a machine for the checks](https://github.com/alexshpunt/circus-app/blob/develop/docs/development.md#checks). A push to `main` runs the tests and reads the current app.

## Licence

[Apache License 2.0](LICENSE)
