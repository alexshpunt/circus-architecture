// The half in a chat of Circus: a tab of the side panel with the graph, for a chat that works in the folder of this tool.
const FOLDER = /(^|\/)(circus-)?architecture(\/|$)/;
const ICON = `<svg xmlns="http://www.w3.org/2000/svg" class="color-icon" viewBox="1 1 14 14" aria-hidden="true"><defs><linearGradient id="architecture-blocks" x1="2" y1="1" x2="13" y2="14" gradientUnits="userSpaceOnUse"><stop stop-color="#7fb0ff"/><stop offset="1" stop-color="#2563c9"/></linearGradient></defs><path fill="none" stroke="#6f9be6" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" d="M8 5v3M4 11V8h8v3"/><g fill="url(#architecture-blocks)" stroke="none"><rect x="5" y="1.5" width="6" height="4" rx="1.2"/><rect x="1.5" y="10.5" width="5" height="4" rx="1.2"/><rect x="9.5" y="10.5" width="5" height="4" rx="1.2"/></g></svg>`;
const STYLES = `
.architecture-tab {display:flex;flex-direction:column}
.architecture-tab>.architecture-note {display:grid;gap:8px;justify-items:center;padding:24px;text-align:center}
.architecture-tab [hidden] {display:none}
`;

export default function showArchitecture(circus) {
  const {webPages, chat} = circus;
  let tab, place, note, words, again;
  let openServer, server, address, page, isWanted = false, isCovered = false;

  function addTab() {
    if (tab || !FOLDER.test(chat.folder ?? '')) return;
    circus.addStyles(STYLES);
    tab = circus.addTab({name: 'Architecture', icon: ICON, open});
    [place, note, words, again] = ['div', 'div', 'span', 'button'].map(name => document.createElement(name));
    tab.box.classList.add('architecture-tab');
    note.className = 'architecture-note';
    Object.assign(again, {type: 'button', className: 'minibtn', textContent: 'Try again', title: 'Try again'});
    again.addEventListener('click', start);
    note.append(words, again);
    tab.box.append(note, place);
  }
  /** Without a text the graph shows. canRetry: the user can do something about it. */
  function tell(text, canRetry = false) {
    isCovered = !!text;
    note.hidden = !text;
    words.textContent = text ?? '';
    again.hidden = !canRetry;
  }

  function open() {
    tab.open();
    isWanted = true;
    if (!page) start();
  }
  function start() {
    if (!webPages) return tell('The graph shows only in the Windows app of Circus.');
    tell('Starting the server of the graph…');
    // After a restart of Circus the tab is there before the half in the window.
    if (!openServer) return;
    server?.close();
    server = openServer((next, error) => {
      // The user closed the tab before the page was there.
      if (!tab.isOpen()) return stop();
      if (error) return tell('The server of the graph did not start. ' + error.message, true);
      address = next;
      load();
    });
  }
  function load() {
    page ??= webPages.connect(place, {
      // The user can comment and draw on the graph.
      comments: {tab},
      aside: () => isCovered,
      onState({loading, failed}) {
        if (!loading) failed ? tell('The server of the graph does not answer.', true) : tell();
      },
      // The tab left the document, and the page went with it.
      onClose: stop
    });
    page.go(`${address}/?theme=${document.documentElement.dataset.theme === 'ink' ? 'dark' : 'light'}`);
  }
  function stop() {
    server?.close();
    server = page = undefined;
    isWanted = false;
  }

  circus.fromWindow(value => {
    openServer = value.openServer;
    if (isWanted && !server) start();
  });
  addTab();
  // The user can choose the folder of a new chat until the first message, and the side panel comes with it.
  circus.on('answers', addTab);
}
