// Which checkout of the app the tool reads. Run: node --test test/*.test.mjs
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {findApp} from '../read.mjs';

test('a command in a worktree of the app reads this worktree', context => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'architecture-app-')));
  context.after(() => rmSync(folder, {recursive: true, force: true}));
  for (const name of ['src/list', 'windows']) mkdirSync(join(folder, name), {recursive: true});
  writeFileSync(join(folder, 'src/assemble.mjs'), '');
  writeFileSync(join(folder, 'windows/watcher-files.txt'), '');
  execFileSync('git', ['init', '-q', folder]);
  assert.equal(findApp(join(folder, 'src/list')), folder);
});
