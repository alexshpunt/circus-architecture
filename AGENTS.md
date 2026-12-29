# Architecture of Circus

[README.md](README.md) tells what this is and how to run it. To ask about the architecture of Circus, or to change the tools in `kit/`, use the skill [circus-architecture](.agents/skills/circus-architecture/SKILL.md).

- This repository and its history are public. Keep names of machines, home paths and private projects out of it.
- circus-app runs the newest `main` in its CI, so run `npm test` before each push.
- The tool runs the assembly of the page of the app and knows its folders. After a change of `src/assemble.mjs` or of a top folder there, run `node cli.mjs check`.
- Keep each file under 1,000 lines. Write documents and comments in plain English.
