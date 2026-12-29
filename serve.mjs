// Shows the page of the last build. A new build runs in a process of its own, so the page stays usable.
import {execFile} from 'node:child_process';
import {once} from 'node:events';
import {existsSync, readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {findPlaces, readState} from './read.mjs';

const LOOK_MS = 15_000;
const run = promisify(execFile), clients = new Set();
/** Stands in for the page until the first build is done. */
const FIRST = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="color-scheme" content="light dark"><title>Architecture of Circus</title>
<p id="status" role="status" style="font:13px/1.45 'Segoe UI',system-ui,sans-serif;padding:24px;text-align:center">Reading the code…</p>
<script>fetch('/read', {method: 'POST'}).then(async answer => {
  if (answer.ok) location.reload();
  else document.getElementById('status').textContent = 'The code could not be read: ' + await answer.text();
});</script></html>`;
let building;

function build() {
  building ??= run(process.execPath, ['--no-warnings', fileURLToPath(new URL('./cli.mjs', import.meta.url)), 'build'], {maxBuffer: 1e8}).finally(() => { building = undefined; });
  return building;
}

function isOld() {
  const {state} = findPlaces();
  return !existsSync(state) || readFileSync(state, 'utf8') !== readState();
}

function subscribe(response) {
  response.writeHead(200, {'Content-Type': 'text/event-stream'}).write(': open\n\n');
  if (isOld()) response.write('event: changed\ndata: 1\n\n');
  clients.add(response);
  response.on('close', () => clients.delete(response));
}

async function handle(request, response) {
  const route = `${request.method} ${request.url.split('?')[0]}`;
  if (route === 'GET /') {
    const page = join(findPlaces().map, 'architecture.html');
    return response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}).end(existsSync(page) ? readFileSync(page, 'utf8').replace('<html lang="en">', '<html lang="en" data-served="1">') : FIRST);
  }
  if (route === 'GET /events') return subscribe(response);
  if (route === 'POST /read') {
    await build();
    return response.writeHead(204).end();
  }
  response.writeHead(404).end();
}

/** Listens on this computer only. port: 0 for any free one. Resolves with the port. */
export async function serve(port) {
  let hosts, origins;
  const server = createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    // A page of another site must not read the code or start a build.
    if (!hosts.includes(request.headers.host) || (request.headers.origin && !origins.includes(request.headers.origin))) return response.writeHead(403).end();
    handle(request, response).catch(error => response.headersSent ? response.end() : response.writeHead(500, {'Content-Type': 'text/plain; charset=utf-8'}).end(error.stderr || error.message));
  });
  setInterval(() => {
    if (clients.size && !building && isOld()) for (const client of clients) client.write('event: changed\ndata: 1\n\n');
  }, LOOK_MS).unref();
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  const own = server.address().port;
  hosts = [`localhost:${own}`, `127.0.0.1:${own}`];
  origins = hosts.map(host => 'http://' + host);
  return own;
}
