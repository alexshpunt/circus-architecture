// The server as Circus starts it, see circus/server.mjs. The app is the checkout next to this folder.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {join} from 'node:path';
import {test} from 'node:test';

function start(context) {
  const server = spawn(process.execPath, ['--no-warnings', join(import.meta.dirname, '../circus/server.mjs')], {cwd: join(import.meta.dirname, '..'), stdio: ['pipe', 'pipe', 'inherit']});
  context.after(() => server.kill());
  return server;
}
const addressOf = async server => String((await once(server.stdout, 'data'))[0]).split('\n')[0];

test('Circus gets an address with the page, and the server ends with Circus', {timeout: 20_000}, async context => {
  const server = start(context), address = await addressOf(server);
  assert.match(address, /^http:\/\/localhost:\d+$/);
  // Circus shows an address only if this request has an answer in time, so it must not wait for the first build.
  const answer = await fetch(address + '/?theme=dark');
  assert.equal(answer.status, 200);
  assert.match(await answer.text(), /<title>Architecture of Circus<\/title>/);
  assert.equal((await fetch(address, {headers: {Origin: 'https://example.com'}})).status, 403);
  server.stdin.end();
  assert.deepEqual(await once(server, 'exit'), [0, null]);
});

test('a second server takes another port', {timeout: 20_000}, async context => {
  const first = await addressOf(start(context)), second = await addressOf(start(context));
  assert.notEqual(first, second);
  assert.equal((await fetch(second)).status, 200);
});
