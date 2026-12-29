// Shows the page of the last build. A new build runs in a process of its own, so the page stays usable.
import {execFile} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';
import {LOCAL, readState, STATE} from './read.mjs';

const PAGE = join(LOCAL, 'architecture.html'), LOOK_MS = 15_000;
const run = promisify(execFile), clients = new Set();
let building;

function build() {
  building ??= run(process.execPath, ['--no-warnings', fileURLToPath(new URL('./cli.mjs', import.meta.url)), 'build'], {maxBuffer: 1e8}).finally(() => { building = undefined; });
  return building;
}

const isOld = () => !existsSync(STATE) || readFileSync(STATE, 'utf8') !== readState();

function subscribe(response) {
  response.writeHead(200, {'Content-Type': 'text/event-stream'}).write(': open\n\n');
  if (isOld()) response.write('event: changed\ndata: 1\n\n');
  clients.add(response);
  response.on('close', () => clients.delete(response));
}

async function handle(request, response) {
  const route = `${request.method} ${request.url.split('?')[0]}`;
  if (route === 'GET /') {
    if (!existsSync(PAGE)) await build();
    return response.writeHead(200, {'Content-Type': 'text/html; charset=utf-8'}).end(readFileSync(PAGE, 'utf8').replace('<html lang="en">', '<html lang="en" data-served="1">'));
  }
  if (route === 'GET /events') return subscribe(response);
  if (route === 'POST /read') {
    await build();
    return response.writeHead(204).end();
  }
  response.writeHead(404).end();
}

export function serve(port) {
  const hosts = [`localhost:${port}`, `127.0.0.1:${port}`], origins = hosts.map(host => 'http://' + host);
  const server = createServer((request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    // A page of another site must not read the code or start a build.
    if (!hosts.includes(request.headers.host) || (request.headers.origin && !origins.includes(request.headers.origin))) return response.writeHead(403).end();
    handle(request, response).catch(error => response.headersSent ? response.end() : response.writeHead(500, {'Content-Type': 'text/plain; charset=utf-8'}).end(error.stderr || error.message));
  });
  setInterval(() => {
    if (clients.size && !building && isOld()) for (const client of clients) client.write('event: changed\ndata: 1\n\n');
  }, LOOK_MS).unref();
  server.listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}/`));
}
