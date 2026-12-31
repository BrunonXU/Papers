// Run with Node and a local Chrome. Each paper opens in a fresh browser profile context.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');
function launch() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'za-paper-check-'));
  const args = ['--headless=new', '--remote-debugging-pipe', '--no-first-run',
    '--no-default-browser-check', '--disable-background-networking', '--disable-sync',
    '--disable-dev-shm-usage', '--disable-extensions', '--disable-component-update',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--user-data-dir=' + profile, 'about:blank'];
  const child = spawn(process.env.CHROME_BIN || '/usr/bin/google-chrome', args,
    {stdio:['ignore', 'ignore', 'pipe', 'pipe', 'pipe']});
  const pending = new Map(), listeners = new Map();
  let serial = 0, buffer = '', stderr = '', finished = false;
  child.stderr.setEncoding('utf8').on('data', data => { stderr = (stderr + data).slice(-2400); });
  function abort(message) {
    finished = true;
    for (const cb of pending.values()) cb({error:{message:message + '\n' + stderr}});
  }
  child.on('error', err => abort(err.message));
  child.stdio[3].on('error', err => abort(err.message));
  const closed = new Promise(resolve => child.once('close', status => {
    abort('Chrome closed with status ' + status);
    resolve();
  }));
  child.stdio[4].setEncoding('utf8').on('data', chunk => {
    buffer += chunk;
    let i;
    while ((i = buffer.indexOf('\0')) !== -1) {
      const pkg = JSON.parse(buffer.slice(0, i));
      buffer = buffer.slice(i + 1);
      if (pending.has(pkg.id)) pending.get(pkg.id)(pkg);
      else if (listeners.has(pkg.sessionId)) listeners.get(pkg.sessionId)(pkg.method, pkg.params);
    }
  });
  function call(method, params = {}, sessionId) {
    if (finished) return Promise.reject(new Error('Chrome disconnected\n' + stderr));
    const id = ++serial;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error('Timeout ' + method)); }, 20000);
      pending.set(id, msg => {
        pending.delete(id);
        clearTimeout(timer);
        if (msg.error) reject(new Error(method + ' ' + msg.error.message));
        else resolve(msg.result);
      });
      child.stdio[3].write(JSON.stringify({id, method, params, sessionId}) + '\0');
    });
  }
  return {call, listeners, async stop() {
    if (!finished) call('Browser.close').catch(() => {});
    const timer = setTimeout(() => child.kill('SIGKILL'), 2500);
    await closed;
    clearTimeout(timer);
    if (fs.rmSync) fs.rmSync(profile, {recursive:true, force:true, maxRetries:3});
    else fs.rmdirSync(profile, {recursive:true, maxRetries:3});
  }};
}

// This function runs in the page. Time only the initial visit, before exercising controls.
async function exercise() {
  const $ = id => document.getElementById(id);
  const all = selector => Array.from(document.querySelectorAll(selector));
  function check(ok, message) { if (!ok) throw Error(message); }
  function click(id) { $(id).click(); }
  await document.fonts.ready;
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  for (let i=0; i<8 && !performance.getEntriesByName('first-contentful-paint').length; i++) {
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  check(document.documentElement.scrollWidth <= innerWidth + 1, 'Horizontal overflow');
  check(!document.querySelector('.app-body[hidden] .katex'), 'Collapsed formulas rendered on clean load');
  const stats = {
    fcp: Math.round((performance.getEntriesByName('first-contentful-paint')[0] || {}).startTime) || null,
    load: Math.round(performance.getEntriesByType('navigation')[0].loadEventEnd),
    initialMath: all('article .katex').length
  };
  click('toggle-notes');
  check(document.body.dataset.notes === 'open', 'Notes did not open');
  click('toggle-notes');
  if ($('plate-index')) {
    const y = scrollY;
    click('plate-index');
    check($('plate-index').getAttribute('aria-expanded') === 'true', 'Plate index did not open');
    for (const [id, list] of [['menu-figs','figure-list'],['menu-tabs','table-list']]) {
      if ($(id).hidden) continue;
      click(id);
      check(!$(list).hidden && $(list).querySelector('a'), 'Empty list ' + list);
    }
    click('menu-close');
    check(scrollY === y, 'Plate index moved the article');
  }
  if ($('refs-toggle')) {
    click('refs-toggle');
    check(!document.querySelector('.bib-item[hidden]'), 'Hidden reference after expansion');
    click('refs-toggle');
  }
  window.dispatchEvent(new Event('beforeprint'));
  stats.fullMath = all('article .katex').length;
  if ($('apps-toggle')) {
    click('apps-toggle');
    check(!document.querySelector('.app-body[hidden]'), 'Hidden appendix after expansion');
    check(stats.fullMath === all('article .katex').length, 'Print skipped math');
  }
  for (const table of all('article .paper-table:has(td.metric)')) {
    const view = table.closest('.table-scroll');
    if (!view || view.scrollWidth <= view.clientWidth) continue;
    const label = table.querySelector('td:first-child:not([colspan])');
    check(!label || label.offsetWidth <= view.clientWidth * .6,
      'Frozen label obscures scores in ' + table.getAttribute('aria-labelledby'));
  }
  if ($('apps-toggle')) {
    click('apps-toggle');
    check(!document.querySelector('.app-body:not([hidden])'), 'Appendix did not collapse');
  }
  check(!document.querySelector('.katex-error, .katex [style*="color:#cc0000"]'), 'KaTeX error');
  check(all('.bib-item').length === all('.bib-link').length, 'Missing reference link');
  // Exercise a legacy note in this disposable context, preferring a folded passage.
  const walker = document.createTreeWalker($('paper-content'), NodeFilter.SHOW_TEXT);
  let quote = '';
  while (walker.nextNode()) {
    const node = walker.currentNode, parent = node.parentElement;
    if (!parent.closest('p') || parent.closest('button,script,style,pre,.katex,[hidden="hidden"]')) continue;
    const sample = node.data.trim().slice(0, 40);
    if (sample.length < 8) continue;
    if (!quote) quote = sample;
    if (parent.closest('.app-body')) { quote = sample; break; }
  }
  if (quote) {
    const key = 'papers:notes:v1:' + document.body.dataset.paperId;
    const note = {id:'smoke',note:'旧笔记',anchor:{quote},color:'gold',createdAt:new Date().toISOString()};
    localStorage.setItem(key, JSON.stringify([note]));
    window.dispatchEvent(new StorageEvent('storage', {key}));
    const mark = document.querySelector('mark[data-note-id="smoke"]');
    check(mark && mark.textContent === quote, 'Could not restore a saved quote');
    document.querySelector('#notes-list .note-quote-btn').click();
    check(!mark.closest('[hidden]'), 'Note jump remained folded');
  }
  return stats;
}

async function visit(browser, paper, width, root) {
  const {browserContextId} = await browser.call('Target.createBrowserContext');
  try {
    const {targetId} = await browser.call('Target.createTarget', {browserContextId,url:'about:blank'});
    const {sessionId} = await browser.call('Target.attachToTarget', {targetId,flatten:true});
    const send = (method, params) => browser.call(method, params, sessionId);
    const errors = [], requests = [];
    let loaded;
    const ready = new Promise(resolve => { loaded = resolve; });
    browser.listeners.set(sessionId, (method, data) => {
      if (method === 'Network.requestWillBeSent') requests.push(data.request.url);
      if (method === 'Runtime.exceptionThrown') errors.push(data.exceptionDetails.text);
      if (method === 'Network.loadingFailed' && !data.canceled) errors.push(data.errorText);
      if (method === 'Page.loadEventFired') loaded();
    });
    for (const domain of ['Page', 'Runtime', 'Network']) await send(domain+'.enable');
    await send('Network.setCacheDisabled', {cacheDisabled:true});
    await send('Emulation.setDeviceMetricsOverride', {width,height:900,deviceScaleFactor:1,mobile:false});
    const file = path.resolve(root,paper.html_path,'index.html');
    fs.accessSync(file);
    const {errorText} = await send('Page.navigate',{url:pathToFileURL(file).href});
    if (errorText) throw Error(errorText);
    let timeout;
    try {
      await Promise.race([ready, new Promise((_, reject) => {
        timeout = setTimeout(() => reject(Error('Page load timed out')), 30000);
      })]);
    } finally { clearTimeout(timeout); }
    // file:// has no reliable Resource Timing entries. Read the actual requests.
    const resources = requests.length;
    if (!resources || requests.some(url => /\/thumbs\/|\.pdf(?:$|[?#])/i.test(url))) {
      throw Error('Check the initial resource list: ' + requests.join(', '));
    }
    const result = await send('Runtime.evaluate', {
      expression:'('+exercise.toString()+')()', awaitPromise:true, returnByValue:true
    });
    browser.listeners.delete(sessionId);
    if (result.exceptionDetails) throw Error(result.exceptionDetails.exception.description);
    if (errors.length) throw Error(errors.join(', '));
    return {...result.result.value, resources};
  } finally { await browser.call('Target.disposeBrowserContext', {browserContextId}); }
}

async function main() {
  const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
  const papers = JSON.parse(fs.readFileSync(path.join(root, 'data/papers.json'), 'utf8')).papers;
  const browser = launch();
  try {
    for (const paper of papers) for (const width of [1080,1440]) {
      try {
        const metrics = await visit(browser,paper,width,root);
        console.log('PASS', paper.id, width, JSON.stringify(metrics));
      } catch (e) {
        console.error('FAIL', paper.id, width, e.message);
        process.exitCode = 1;
      }
    }
  } finally { await browser.stop(); }
}
module.exports = {launch};
if (require.main === module) main().catch(e => {console.error(e);process.exitCode = 1;});
