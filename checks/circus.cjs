// The package in the real Circus: its watcher, Circus Core and the server of the graph. Only the window of Windows is played, so the
// check opens the address of the graph itself. Run it in a checkout of Circus: node <this file>. SHOTS: a folder for pictures.
const assert = require('node:assert/strict');
const {mkdirSync, readdirSync, readFileSync} = require('node:fs');
const path = require('node:path');
const lib = name => require(path.resolve('checks/lib', name));
const {chromium} = lib('browser.cjs'), {openView} = lib('panel.cjs'), native = lib('native.cjs');
// The Windows app can show web pages.
const {openNative} = native;
native.openNative = (page, start, change) => openNative(page, {...start, pages: true}, change);
const {startApp} = lib('real-app.cjs');

const PACKAGE = path.dirname(__dirname), TAB = 'Architecture';
/** Circus ends a server 10 seconds after its last user. */
const LINGER_MS = 20_000;

const servers = () => readdirSync('/proc').filter(name => /^\d+$/.test(name)).filter(pid => {
  try { return readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0')[1] === path.join(PACKAGE, 'circus/server.mjs'); } catch { return false; }
}).length;
async function until(test, limit) {
  for (const end = Date.now() + limit; !await test();) {
    assert.ok(Date.now() < end, 'It did not happen in time: ' + test);
    await new Promise(done => setTimeout(done, 200));
  }
}

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH, args: ['--disable-features=LocalNetworkAccessChecks']});
  const circus = await startApp(browser, {packages: [PACKAGE]}), {page, app, home} = circus;
  page.on('pageerror', error => console.log('page:', error.stack.slice(0, 600)));
  const shot = (target, name) => process.env.SHOTS && target.screenshot({path: path.join(process.env.SHOTS, name + '.png')});
  const sent = op => page.evaluate(op => messages.filter(({type, op: own}) => type === 'page' && own === op), op);
  circus.model.answer('Hello', 'Good evening.');
  /** The side panel comes with the first message. */
  async function greet() {
    await circus.chat.send('Hello');
    await circus.chat.answered('Good evening.');
  }
  const row = app.locator(`#docNew .view-row:has(> span:text-is("${TAB}"))`);
  /** The page of the graph has loaded, as the Windows app tells it. */
  async function answer() {
    const {id, url} = (await sent('go')).at(-1);
    await page.evaluate(message => fromApp(message), {type: 'page', id, event: 'state', url, title: 'Architecture of Circus', loading: false, back: false, forward: false});
    await app.locator('.architecture-note').waitFor({state: 'hidden'});
    return url;
  }
  try {
    await page.waitForFunction(() => runner.agents?.on().agents().length);
    await circus.chat.open();
    await greet();
    await openView(app, 'Files');
    await app.locator('#addPane').click();
    await app.locator('#docNew .view-row').first().waitFor();
    assert.equal(await row.count(), 0);
    assert.equal(servers(), 0);
    console.log('ok   another folder has no graph');

    const folder = path.join(home, 'architecture');
    mkdirSync(folder);
    await page.getByRole('button', {name: 'New chat'}).first().click();
    await app.locator('#input:visible').waitFor();
    await until(() => app.locator('#chat .reply').count().then(count => !count), 10_000);
    // The user chooses another folder before the first message.
    await app.locator('button#folder:visible').click();
    await app.getByText('Choose Folder…').click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type(folder);
    await page.keyboard.press('Enter');
    await app.locator('button#folder:visible').filter({hasText: folder}).waitFor();
    await greet();
    await openView(app, TAB);
    await until(async () => (await sent('go')).length === 1, 20_000);
    const url = await answer();
    assert.match(url, /^http:\/\/localhost:\d+\/\?theme=light$/);
    assert.equal(servers(), 1);
    await shot(page, '1-tab');
    console.log('ok   the tab starts the server and shows the graph');

    const graph = await browser.newPage({viewport: {width: 520, height: 820}});
    await graph.goto(url);
    await graph.locator('#graph .node').first().waitFor({timeout: 90_000});
    assert.equal(await graph.locator('#theme').isVisible(), false);
    await graph.waitForTimeout(1500);
    await shot(graph, '2-graph');
    await graph.goto(url.replace('light', 'dark'));
    await graph.locator('#graph .node').first().waitFor();
    await graph.waitForTimeout(1500);
    await shot(graph, '3-dark');
    await graph.close();
    console.log('ok   the graph in the width of the side panel');

    await app.locator('#paneTabs').getByRole('tab', {name: TAB, exact: true}).click({button: 'middle'});
    await until(() => servers() === 0, LINGER_MS);
    console.log('ok   the server ends after the tab');

    await openView(app, TAB);
    await until(async () => (await sent('go')).length === 2, 20_000);
    assert.equal(await answer(), url);
    await circus.reload();
    await until(async () => (await sent('go')).length === 1, 20_000);
    assert.equal(await answer(), url);
    console.log('ok   the tab opens again, and it is back after a restart, at the same address');
  } catch (error) {
    await shot(page, 'failed');
    throw error;
  } finally {
    await circus.close();
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
