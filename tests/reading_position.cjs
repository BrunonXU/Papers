// Run with node tests/reading_position.cjs [site-root]. No server or user profile needed.
const fs = require('fs');
const path = require('path');
const {pathToFileURL} = require('url');
const {launch} = require('./reader_smoke.cjs');

// Serve the actual site through Chrome's request interception. This gives papers
// a shared HTTP origin, including on machines that disallow listening on a port.
const origin = 'http://papers.test';
const types = {'.html':'text/html', '.css':'text/css', '.js':'text/javascript',
  '.woff2':'font/woff2', '.woff':'font/woff', '.webp':'image/webp', '.svg':'image/svg+xml'};
async function respond(root, send, request) {
  const {requestId} = request;
  const url = new URL(request.request.url);
  const file = path.resolve(root, '.' + decodeURIComponent(url.pathname));
  if (url.origin !== origin || !file.startsWith(root + path.sep) || !fs.existsSync(file)) {
    return send('Fetch.fulfillRequest', {requestId, responseCode:404});
  }
  const mime = types[path.extname(file)] || 'application/octet-stream';
  return send('Fetch.fulfillRequest', {requestId, responseCode:200,
    responseHeaders:[{name:'Content-Type', value:mime}],
    body:fs.readFileSync(file).toString('base64')});
}

// Executed in the reader. Measure the paragraph itself, never its page percentage
// or the reader's saved position. Restoring the wrong paragraph must fail.
async function reader(action, state) {
  const $ = id => document.getElementById(id);
  const article = $('paper-content'), paper = document.body.dataset.paperId;
  const check = (ok, message) => { if (!ok) throw Error(paper + ' ' + action + ': ' + message); };
  async function settle() {
    await document.fonts.ready;
    for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
  }
  await settle();
  check(paper === state.paper, 'unexpected paper ' + state.paper);
  if (action === 'first') {
    check(scrollY < 5, 'a different paper supplied the initial position');
    const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT);
    let quote = '';
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!node.parentElement.closest('#paper-content > p') || node.parentElement.closest('button,.katex')) continue;
      quote = node.data.trim().slice(0, 28);
      if (quote.length >= 12) break;
    }
    const createdAt = new Date().toISOString();
    const old = {id:'old', note:'原有笔记', color:'gold', createdAt};
    if (quote.length >= 12) old.anchor = {quote};
    const notes = {
      ['papers:notes:v1:' + paper]: JSON.stringify([old]),
      ['papers:notes:v2:' + paper + ':item:page']: JSON.stringify(
        {id:'page', note:'原有整篇笔记', color:'gold', createdAt})
    };
    for (const key of Object.keys(notes)) localStorage.setItem(key, notes[key]);
    const id = selector => (article.querySelector(selector) || {}).id;
    state = {paper, notes, highlight:!!old.anchor,
      appendix:id('.app-body p[id]'), references:id('.bib-item[hidden][id]'),
      table:id('.app-body .paper-table-block[id]') || id('.paper-table-block[id]'),
      section:id('h2[id^="sec-"]')};
  } else {
    for (const key of Object.keys(state.notes)) {
      check(localStorage.getItem(key) === state.notes[key], 'changed note ' + key);
    }
    if (state.highlight) check(article.querySelector('mark[data-note-id="old"]'), 'saved highlight disappeared');
  }
  if (action === 'top') {
    scrollTo({top:0,behavior:'instant'});
    return;
  }
  if (action === 'verify' || action === 'hash') {
    if (!state.id) {
      check(scrollY < 5, 'unexpected scroll on a short page');
      return 0;
    }
    const node = $(state.id);
    check(node && !node.closest('[hidden]'), 'hidden or missing #' + state.id);
    const top = node.getBoundingClientRect().top;
    if (action === 'hash') {
      const atEnd = scrollY + innerHeight >= document.documentElement.scrollHeight - 1;
      check(location.hash === '#' + state.id && top >= 50 && top <= (atEnd ? innerHeight : 185),
        'expected #' + state.id + ' below header, got y=' + top);
    } else {
      check(Math.abs(top - state.top) < 60,
        '#' + state.id + ' moved from ' + state.top + ' to ' + top);
      if (state.folded) check($(state.folded).hasAttribute('hidden'), 'unrelated appendix was expanded');
      return Math.abs(top - state.top);
    }
    return;
  }
  let candidates;
  if (action === 'appendix') {
    $('apps-toggle').click();
    candidates = article.querySelectorAll('.app-body p[id]');
  } else if (action === 'references') {
    $('refs-toggle').click();
    candidates = article.querySelectorAll('.bib-item:not([data-rank])');
  } else {
    candidates = article.querySelectorAll('#paper-content > p[id]');
  }
  await settle();
  // A short paper may not have a paragraph that can reach the reading line.
  const max = document.documentElement.scrollHeight - innerHeight;
  const targets = Array.from(candidates).filter(el => {
    const y = el.getBoundingClientRect().top + scrollY - 115;
    return y > 1 && y <= max;
  });
  if (!targets.length) return {...state, id:null};
  const node = targets[Math.floor(targets.length * (action === 'first' ? .65 : .3))];
  check(!node.closest('[hidden]'), 'target remained hidden #' + node.id);
  scrollBy({top:node.getBoundingClientRect().top - 115, behavior:'instant'});
  await settle();
  const top = node.getBoundingClientRect().top;
  check(Math.abs(top - 115) < 20, 'could not reach #' + node.id);
  if (action === 'appendix') {
    const distant = Array.from(article.querySelectorAll('.app-body')).find(group =>
      group.previousElementSibling.getBoundingClientRect().top > innerHeight);
    if (distant) state.folded = distant.id;
  }
  return {...state, id:node.id, top};
}

async function run(browser, root, papers, local) {
  const {browserContextId} = await browser.call('Target.createBrowserContext');
  let sessionId;
  try {
    const {targetId} = await browser.call('Target.createTarget', {browserContextId,url:'about:blank'});
    ({sessionId} = await browser.call('Target.attachToTarget', {targetId,flatten:true}));
    const send = (method, params) => browser.call(method, params, sessionId);
    const errors = [];
    let loaded;
    browser.listeners.set(sessionId, (method, data) => {
      if (method === 'Page.loadEventFired' && loaded) loaded();
      if (method === 'Runtime.exceptionThrown') errors.push(data.exceptionDetails.text);
      if (method === 'Fetch.requestPaused') respond(root, send, data).catch(e => errors.push(e.message));
    });
    await send('Page.enable');
    await send('Runtime.enable');
    if (!local) await send('Fetch.enable', {patterns:[{urlPattern:'http://papers.test/*'}]});
    const resize = width => send('Emulation.setDeviceMetricsOverride', {width,height:900,deviceScaleFactor:1,mobile:false});
    await resize(1440);
    async function open(url) {
      const ready = new Promise(resolve => { loaded = resolve; });
      const result = url ? await send('Page.navigate', {url}) : await send('Page.reload');
      if (result.errorText) throw Error(result.errorText);
      let timer;
      try {
        await Promise.race([ready, new Promise((_, reject) => {
          timer = setTimeout(() => reject(Error('Timeout loading ' + (url || 'reload'))), 15000);
        })]);
      } finally { clearTimeout(timer); loaded = null; }
    }
    async function act(action, state) {
      const result = await send('Runtime.evaluate', {
        expression:'(' + reader.toString() + ')(' + JSON.stringify(action) + ',' + JSON.stringify(state) + ')',
        awaitPromise:true, returnByValue:true
      });
      if (result.exceptionDetails) throw Error(result.exceptionDetails.exception.description);
      if (errors.length) throw Error(errors.join(', '));
      return result.result.value;
    }
    const records = [];
    for (const paper of papers) {
      const name = paper.html_path + 'index.html';
      const url = local ? pathToFileURL(path.join(root, name)).href : origin + '/' + name;
      await open(url);
      records.push({url, state:await act('first', {paper:paper.id})});
    }
    // Reopen after reflow. Restoring an absolute scrollY would miss the paragraph.
    await open('about:blank');
    await resize(1080);
    const drift = [];
    for (const {url, state} of records) {
      await open(url);
      drift.push(await act('verify', state));
    }
    const coverage = [];
    // Select each interaction independently. A library can contain one short
    // paper, or have its tables and appendices in different papers.
    for (const feature of ['id', 'appendix', 'references', 'table', 'section']) {
      const record = records.find(r => r.state[feature]);
      if (!record) continue;
      const {url, state} = record;
      const hash = feature === 'table' || feature === 'section';
      await open('about:blank');
      await open(url + (hash ? '#' + state[feature] : ''));
      if (hash) {
        await act('hash', {...state, id:state[feature]});
        coverage.push('#' + state[feature]);
        if (feature !== 'section') continue;
      }
      // Also refresh after scrolling away from an explicit section link.
      const action = feature === 'id' || hash ? 'move' : feature;
      const saved = await act(action, state);
      if (!saved.id) continue;
      if (action === 'move') await open();
      else { await open('about:blank'); await open(url); }
      drift.push(await act('verify', saved));
      coverage.push(hash ? 'hash-reload' : action === 'move' ? 'reload' : action);
      if (hash) {
        await open('about:blank');
        await open(url + '#' + state[feature]);
        await act('top', state);
        await open('about:blank');
        await open(url);
        await act('verify', {...state, id:null});
        coverage.push('return-to-top');
      }
    }
    console.log('PASS', local ? 'file://' : origin, 'max drift ' + Math.max(0,...drift).toFixed(1) + 'px',
      coverage.join(', '), records.map(r => r.state.paper).join(', '));
  } finally {
    browser.listeners.delete(sessionId);
    await browser.call('Target.disposeBrowserContext', {browserContextId});
  }
}

async function main() {
  const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
  const papers = JSON.parse(fs.readFileSync(path.join(root, 'data/papers.json'), 'utf8')).papers;
  const browser = launch();
  try {
    for (const local of [false, true]) await run(browser, root, papers, local);
  } finally { await browser.stop(); }
}
main().catch(e => {console.error(e); process.exitCode = 1;});
