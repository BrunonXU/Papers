(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const all = (q, scope = document) => Array.from(scope.querySelectorAll(q));
  const root = document.documentElement, body = document.body;
  const article = $('paper-content'), paperId = body.dataset.paperId;
  const blocked = 'script, style, .katex, .metric-value, .paper-listing, button';
  const legacyKey = 'papers:notes:v1:' + paperId;
  const itemPrefix = 'papers:notes:v2:' + paperId + ':item:';
  function read(key) {
    try { return localStorage.getItem(key); }
    catch { return null; }
  }
  function write(key, value) {
    try { localStorage.setItem(key, value); return true; }
    catch { toast('未能保存，请检查浏览器存储空间和权限'); return false; }
  }
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const paths = {
    check:'M5 12l4 4L19 6',
    toc:'M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1',
    left:'M14.5 6l-6 6 6 6',right:'M9 6l6 6-6 6',
    moon:'M20.8 13.5A9 9 0 1 1 10.5 3.2a7.3 7.3 0 0 0 10.3 10.3Z',
    sun:'M16 12a4 4 0 1 0-8 0 4 4 0 1 0 8 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
    marker:'M3 21h6m-4-4 3-4 4 4-4 3m0-7L18 3l4 4-10 10M14 21h7',
    off:'M2 2l20 20M13 8l5-5 4 4-5 5m-5 5-4 3H3l5-7M14 21h7',
    notes:'M5 3h14a1 1 0 0 1 1 1v12l-5 5H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1ZM15 21v-5h5M8 8h8m-8 4h5',
    new:'M11 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-6M10 11l9-9 3 3-9 9-4 1Z',
    external:'M6 18 18 6M6 6h12v12',
    file:'M5 3h9l5 5v13H5zM14 3v6h5M9 13h6M9 17h4',
    download:'M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3M12 3v12m-5-5 5 5 5-5',
    search:'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0M15.5 15.5l5 5',
    trash:'M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15m-9 4v7m4-7v7',
    local:'M6 10h12a2 2 0 0 1 2 2v8H4v-8a2 2 0 0 1 2-2ZM8 10V7a4 4 0 0 1 8 0v3m-4 4v2'
  };
  function icon(node, name) {
    node.querySelector('svg')?.remove();
    node.insertAdjacentHTML('afterbegin','<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[name]+'"/></svg>');
    return node;
  }
  function tool(cls, name, title, run) {
    const btn=el('button',cls);
    btn.type='button';
    btn.title=title;
    btn.setAttribute('aria-label',title);
    btn.onclick=run;
    return name ? icon(btn,name) : btn;
  }
  all('[data-icon]').forEach(node=>icon(node,node.dataset.icon));
  let toastTimer;
  function toast(text, restore) {
    const t=$('toast');
    t.textContent=text;
    clearTimeout(toastTimer);
    if (restore) {
      const btn=el('button','', '撤销');
      btn.onclick=()=>{t.classList.remove('visible');restore()};
      t.append(btn);
    }
    t.classList.add('visible');
    toastTimer=setTimeout(()=>{t.classList.remove('visible');t.replaceChildren()},restore?5500:1700);
  }
  const pressed = (node,yes) => node.setAttribute('aria-pressed',String(yes));
  const defaults = {font:19, leading:1.95, measure:34, spacing:1.25, size:'md'};
  const layoutKey = 'papers:layout';
  let prefs = {};
  try { prefs = JSON.parse(read(layoutKey)) || {}; } catch {}
  const savedSize = read('papers:font');
  if (['sm','md','lg'].includes(savedSize)) prefs.size=savedSize;
  let marksVisible=true;
  const toc = document.querySelector('.toc-rail');
  const list = $('notes-list'), editor=$('note-form'), input=$('note-modal-input');
  const popup=$('sel-popup');
  const margins=$('margins');
  let activeId='', draft=null, pending=null, filter='all';
  let draftOrigin=null, inlineDraft=false, draftRange=null, initialColor='';
  const quickNav=$('chapters');
  let notes=[], resolvedPos=new Map(), markFor=new Map();
  function setTheme(dark) {
    root.dataset.theme=dark?'dark':'light';
    const b=icon($('toggle-theme'),dark?'sun':'moon');
    b.title=dark?'日间':'夜间';
    b.setAttribute('aria-label',b.title);
  }
  setTheme(read('papers:theme')==='dark');
  $('toggle-theme').onclick=()=>{const dark=root.dataset.theme!='dark';setTheme(dark);write('papers:theme',root.dataset.theme)};
  function toggleSettings(open) {
    $('settings').hidden=!open;
    if (open) metrics();
    $('settings-toggle').setAttribute('aria-expanded',String(open));
  }
  $('settings-toggle').onclick=()=>toggleSettings($('settings').hidden);
  document.addEventListener('pointerdown',e=>{
    if (!e.target.closest('#settings,#settings-toggle')) toggleSettings(false);
    if (!e.target.closest('#sel-popup')) hidePopup();
  });
  function setToc(open) {
    body.dataset.toc=open?'open':'collapsed';
    pressed($('toggle-toc'),open);
    if(open) syncToc(true);
  }
  function setNotes(open) {
    if(!open && inlineDraft) {
      if(dirty()) {input.focus({preventScroll:true});toast('请先保存或取消这条笔记');return}
      closeEditor();
    }
    body.dataset.notes=open?'open':'closed';
    pressed($('toggle-notes'),open);
    if (open&&draft) previewDraft(draft);
    if (!open) {
      CSS.highlights?.delete('draft-ink');
      selectId('');
      positionNotes();
    }
  }
  function setMarks(on) {
    marksVisible=on;
    body.dataset.marks=on?'on':'off';
    if($('toggle-marks')) {
      const btn=icon($('toggle-marks'),on?'marker':'off');
      btn.title=on?'隐藏高亮和旁注':'显示高亮和旁注';
      pressed(btn,on);
    }
    updateMarkControls();
    if (on) {
      positionNotes();
      if(draft&&body.dataset.notes==='open') {
        previewDraft(draft);selectId(draft.id);
      }
    } else {
      CSS.highlights?.delete('draft-ink');
      selectId('');
    }
  }
  $('toggle-toc').onclick=()=>setToc(body.dataset.toc!=='open');
  $('close-toc').onclick=()=>setToc(false);
  $('toggle-notes').onclick=()=>setNotes(body.dataset.notes!=='open');
  $('close-notes').onclick=()=>setNotes(false);
  if($('toggle-marks')) $('toggle-marks').onclick=()=>setMarks(!marksVisible);
  // Keep the word under the reading line in view when the type changes.
  function bookmark() {
    const x=innerWidth/2, y=124;
    const target=document.elementFromPoint(x,y)?.closest('#paper-content > *');
    if (!target) return ()=>{};
    const rect=target.getBoundingClientRect();
    const range=document.caretRangeFromPoint?.(x,y);
    if (target.matches('p,section') && rect.top < 70 && range && target.contains(range.startContainer)) {
      const before=range.getBoundingClientRect().top;
      if(before>0) return ()=>scrollBy(0,range.getBoundingClientRect().top-before);
    }
    return ()=>scrollBy(0,target.getBoundingClientRect().top-rect.top);
  }
  function metrics() {
    if ($('settings').hidden) return;
    const p=article.querySelector('#sec-1 ~ p') || article.querySelector('p') || article;
    const cs=getComputedStyle(p);
    const width=Math.round(p.getBoundingClientRect().width);
    $('metrics').textContent=cs.fontSize+' 字号 · '+Number(parseFloat(cs.lineHeight).toFixed(1))+'px 行高 · '+width+'px 栏宽';
  }
  function applyLayout() {
    const settings={...defaults,...prefs};
    root.style.setProperty('--paper-font-size', (settings.font+({sm:-2,md:0,lg:2})[settings.size])+'px');
    for(const key of ['leading','measure','spacing']) {
      root.style.setProperty('--'+key,settings[key]);
      $(key).value=settings[key];
    }
    $('lh').textContent=settings.leading.toFixed(2);
    $('em').textContent=settings.measure+' 字';
    $('gap').textContent=settings.spacing+'em';
    all('[data-font]').forEach(b=>pressed(b,b.dataset.font===settings.size));
    metrics();
  }
  function changeLayout(mods) {
    const restore=bookmark();
    prefs=mods?{...prefs,...mods}:{};
    applyLayout();restore();positionNotes();
    write(layoutKey, JSON.stringify(prefs));
    write('papers:font',prefs.size || 'md');
  }
  all('[data-font]').forEach(b=>b.onclick=()=>changeLayout({size:b.dataset.font}));
  ['leading','measure','spacing'].forEach(k=>$(k).oninput=()=>changeLayout({[k]:Number($(k).value)}));
  $('reset-settings').onclick=()=>changeLayout();
  applyLayout();
  // Keep collapsed appendices out of the initial KaTeX pass. A saved quote
  // needs the canonical text of the whole paper, including hidden material.
  const pendingMath = new Set();
  function typesetAppendix(node) {
    const section=node.closest('.app-body');
    if(section && pendingMath.delete(section)) typeset(section);
  }
  function finishMath() {
    for(const section of pendingMath) typesetAppendix(section);
  }
  function typeset(node) {
    // These cells already use the table's tabular numerals and bold weights.
    // Avoid allocating a math tree for a single plain percentage score.
    for(const cell of node.querySelectorAll('td.metric')) {
      if(cell.childElementCount)continue;
      const score=cell.textContent.match(/^\$(?:\\mathbf\{(\d+(?:\.\d+)?)\}|(\d+(?:\.\d+)?))\$$/);
      if(!score)continue;
      cell.classList.add('metric-value');
      cell.textContent=score[1]||score[2];
    }
    window.renderMathInElement(node, {
      ignoredClasses:['app-body','metric-value','katex'],
      delimiters: [
        { left: '$$', right: '$$', display: true },
        { left: '\\[', right: '\\]', display: true },
        { left: '$', right: '$', display: false },
        { left: '\\(', right: '\\)', display: false }
      ],
      throwOnError: false,
      strict: false,
      ignoredTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code']
    });
  }
  if (typeof window.renderMathInElement === 'function') {
    typeset(article);
    for(const section of article.querySelectorAll('.app-body'))pendingMath.add(section);
    if(pendingMath.size) {
      const visibleMath=()=>{for(const section of pendingMath)if(!section.hidden)typesetAppendix(section)};
      visibleMath();
      article.addEventListener('paperfold',visibleMath);
      window.addEventListener('beforeprint',finishMath);
      if(window.paperNavigation)window.paperNavigation.typeset=typesetAppendix;
    }
  }

  /* ── Citation Hover Preview ─────────────────────────────────────────── */
  const fragment=hash=>window.paperNavigation?.target(hash)||$(hash.slice(1));
  const bibPop = $('bib-popover');
  if (bibPop) {
    article.addEventListener('mouseover', ev => {
      const link = ev.target.closest('a.cite-link');
      if (!link) return;
      const bibEl = fragment(link.hash);
      if (!bibEl) return;
      bibPop.textContent = bibEl.querySelector('.bib-text')?.textContent || bibEl.textContent;
      bibPop.hidden = false;
      const r = link.getBoundingClientRect();
      const top = Math.min(window.innerHeight - bibPop.offsetHeight - 12, r.bottom + 8);
      const left = Math.max(12, Math.min(window.innerWidth - bibPop.offsetWidth - 12, r.left));
      bibPop.style.top = Math.max(60, top) + 'px';
      bibPop.style.left = left + 'px';
    });
    article.addEventListener('mouseout', ev => {
      if (ev.target.closest('a.cite-link')) bibPop.hidden = true;
    });
  }

  /* ── Image Click-to-Zoom Lightbox ───────────────────────────────────── */
  const lightbox = $('img-lightbox');
  if (lightbox && !lightbox.classList.contains('viewer')) {
    article.querySelectorAll('.paper-figure img').forEach(img => {
      img.addEventListener('click', () => {
        $('lightbox-img').src = img.currentSrc || img.src;
        $('lightbox-img').alt = img.alt || '论文插图';
        $('lightbox-cap').textContent = img.alt || '原图预览';
        lightbox.showModal();
      });
    });
    $('close-lightbox')?.addEventListener('click', () => lightbox.close());
    lightbox.addEventListener('click', ev => {
      if (ev.target === lightbox) lightbox.close();
    });
  }

  // The article is static after math rendering. A highlight can split or merge
  // text nodes, so invalidate the index each time those nodes change.
  let textMap=null;
  function buildTextMap() {
    if (textMap) return textMap;
    finishMath();
    const byNode = new WeakMap();
    const nodes = [];
    let text = '';
    const walker = document.createTreeWalker(article, NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT, {
      acceptNode: node => {
        if(node.nodeType===Node.ELEMENT_NODE)
          return node.matches(blocked)?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_SKIP;
        return node.data?NodeFilter.FILTER_ACCEPT:NodeFilter.FILTER_REJECT;
      }
    });
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const entry={ node, start:text.length, end:text.length+node.length };
      nodes.push(entry);
      byNode.set(node,entry);
      text += node.data;
    }
    textMap={ nodes, text, byNode };
    return textMap;
  }

  function resolveAnchor(anchor, text) {
    if (!anchor || !anchor.quote) return null;
    const matches = [];
    let from = 0, idx;
    while ((idx = text.indexOf(anchor.quote, from)) !== -1) {
      matches.push({ start: idx, end: idx + anchor.quote.length });
      from = idx + 1;
    }
    if (matches.length === 1) return matches[0];
    const filtered = matches.filter(p =>
      (!anchor.prefix || text.slice(Math.max(0, p.start - anchor.prefix.length), p.start) === anchor.prefix) &&
      (!anchor.suffix || text.slice(p.end, p.end + anchor.suffix.length) === anchor.suffix)
    );
    return filtered.length ? filtered[0] : (matches[0] || null);
  }

  function clearMarks() {
    textMap=null;
    article.querySelectorAll('mark.hl-mark').forEach(m => m.replaceWith(...m.childNodes));
    article.normalize();
  }

  // Outline: show the current branch; keep the full hierarchy reachable.
  let group=null, current=null, scheduled=false;
  const targets=[];
  for (const a of all('#toc-list a')) {
    const target=fragment(a.hash);
    if (!target) continue;
    const label=a.textContent.trim();
    if (!group || a.matches('.toc-level-1')) {
      group={link:a,children:[],explicit:null};
      const title=label.match(/^(\d+)\.\s+(.+)$/);
      if (title) a.replaceChildren(el('span','',title[1].padStart(2,'0')),title[2]);
    } else group.children.push(a.parentElement);
    targets.push({target,a,group,label});
  }
  const groups=[...new Set(targets.map(i=>i.group))];
  // A short, keyboard-accessible chapter index. The full outline is still in the toolbar.
  const appendix=toc.querySelector('.toc-divider');
  const inAppendix=g=>!!appendix && /^#app-[A-Z]+$/.test(g.link.hash);
  const appendixItems=targets.filter(t=>inAppendix(t.group)).map(t=>t.a.parentElement);
  let toAppendix;
  for (const g of groups) {
    if (inAppendix(g) && toAppendix) continue;
    const mini=el('a','chapter-link');
    const label=inAppendix(g)?'附录':targets.find(t=>t.a===g.link).label;
    mini.href=inAppendix(g)&&$('appendices')?'#appendices':g.link.hash;
    mini.setAttribute('aria-label',label);
    mini.append(el('span','',label));
    quickNav.append(mini);
    if (inAppendix(g)) toAppendix=mini;
    g.mini=mini;
  }
  function expand(g,open) {
    if (!g.toggle) return;
    g.toggle.setAttribute('aria-expanded',String(open));
    g.children.forEach(li=>li.hidden=!open);
  }
  for (const g of groups.filter(g=>g.children.length)) {
    g.toggle=tool('toggle-group','right','展开或收起 '+g.link.textContent,()=>{
      g.explicit=g.toggle.getAttribute('aria-expanded')!=='true';
      expand(g,g.explicit);
    });
    g.link.after(g.toggle);
    expand(g,false);
  }
  let appendixButton;
  function showAppendix(open) {
    if (!appendixButton) return;
    appendixButton.setAttribute('aria-expanded',String(open));
    appendixItems.forEach(li=>li.classList.toggle('hidden-appendix',!open));
  }
  if (toAppendix) {
    appendixButton=tool('appendix-toggle','right','附录',()=>showAppendix(appendixButton.getAttribute('aria-expanded')!=='true'));
    appendixButton.append('附录');
    appendix.replaceChildren(appendixButton);
    showAppendix(false);
  }
  // The outline follows document order. Read live positions so late fonts and
  // figures cannot invalidate the active chapter.
  let visibleTargets=targets.filter(t=>!t.target.closest('[hidden]'));
  const appendixStart=$('appendices'), firstAppendix=targets.find(t=>inAppendix(t.group));
  article.addEventListener('paperfold',()=>{
    visibleTargets=targets.filter(t=>!t.target.closest('[hidden]'));
    positionNotes();
    syncToc(true);
  });
  function currentSection() {
    const targets=visibleTargets;
    let low=0, high=targets.length;
    while (low<high) {
      const mid=(low+high)>>>1;
      if (targets[mid].target.getBoundingClientRect().top<=132) low=mid+1;
      else high=mid;
    }
    const found=targets[Math.max(0,low-1)];
    if(appendixStart && firstAppendix && found &&
       (found.target.compareDocumentPosition(appendixStart)&Node.DOCUMENT_POSITION_FOLLOWING) &&
       (appendixStart.getBoundingClientRect().top<=132 || scrollY+innerHeight>=root.scrollHeight-1)) {
      return firstAppendix;
    }
    return found;
  }
  const progress=$('progress');
  progress.style.width='100%';
  progress.style.transformOrigin='left';
  function syncToc(force=false) {
    scheduled=false;
    positionDraft();
    const item=currentSection();
    const maxScroll=Math.max(1,document.documentElement.scrollHeight-innerHeight);
    const fraction=Math.max(32/root.clientWidth,Math.min(1,scrollY/maxScroll));
    progress.style.transform='scaleX('+fraction+')';
    if (!item || (!force && item===current)) return;
    if(current) {
      current.a.classList.remove('active');
      current.a.removeAttribute('aria-current');
    }
    if (item.group!==current?.group || force) {
      groups.forEach(g=>expand(g,g.explicit??(g===item.group)));
    }
    if(appendixItems.includes(item.a.parentElement)) showAppendix(true);
    current=item;
    for(const a of quickNav.children) {
      if (a===(item.group.mini||toAppendix)) a.setAttribute('aria-current','location');
      else a.removeAttribute('aria-current');
    }
    const link=item.a.parentElement.hidden?item.group.link:item.a;
    all('.active',toc).forEach(a=>{a.classList.remove('active');a.removeAttribute('aria-current')});
    link.classList.add('active');link.setAttribute('aria-current','location');
    if(body.dataset.toc==='open'&&!toc.matches(':hover')) {
      const r=link.getBoundingClientRect();
      if(r.top<65||r.bottom>innerHeight-10) toc.scrollTop+=r.top-innerHeight*.4;
    }
  }
  window.addEventListener('scroll',()=>{
    if(!scheduled){scheduled=true;requestAnimationFrame(()=>syncToc())}
    if(!popup.hidden) hidePopup();
  },{passive:true});

  const markParts=new Map();
  const markEl = id => markFor.get(id);
  // Use one visual line for both the margin indicator and its editor. A short
  // fragment at the previous line's end should not pull the note up a row.
  function anchorLine(id,range=null) {
    const pieces=range?[range]:markParts.get(id)||[];
    const lines=[];
    for(const piece of pieces) {
      for(const rect of piece.getClientRects()) {
        if(rect.width<1||rect.height<1) continue;
        const center=rect.top+rect.height/2, last=lines.at(-1);
        if(last&&Math.abs(center-last.center)<4) {
          last.left=Math.min(last.left,rect.left);
          last.right=Math.max(last.right,rect.right);
        } else {
          if(lines.length===2) break;
          lines.push({left:rect.left,right:rect.right,center,top:rect.top});
        }
      }
      if(lines.length===2&&lines[1].right-lines[1].left>200) break;
    }
    const [first,second]=lines;
    return second && first.right-first.left < .55*(second.right-second.left) ? second : first;
  }
  const byId = id => notes.find(n=>n.id===id);
  const colors={gold:'黄',mint:'绿',lilac:'紫'};
  const paperOrder = n => resolvedPos.get(n.id)?.start ?? Number.MAX_SAFE_INTEGER;
  const sorted = () => [...notes].sort((a,b)=>paperOrder(a)-paperOrder(b));
  function updateMarkControls() {
    for (const [id,mark] of markFor) {
      if(marksVisible && !mark.closest('a')) {
        mark.tabIndex=0; mark.setAttribute('role','button');
        mark.setAttribute('aria-label',(byId(id)?.note?'查看批注，':'查看高亮，')+(byId(id)?.anchor?.quote||mark.textContent));
      } else {
        mark.removeAttribute('role');mark.removeAttribute('tabindex');mark.removeAttribute('aria-label');
      }
    }
  }
  function drawMarks() {
    if (markFor.size) clearMarks();
    resolvedPos.clear();markFor.clear();markParts.clear();
    if (!notes.some(n=>n.anchor)) return;
    const map=buildTextMap();
    const hits=[];
    for (const n of notes) {
      const pos=resolveAnchor(n.anchor,map.text);
      if(!pos||hits.some(h=>h.start<pos.end&&h.end>pos.start)) continue;
      hits.push({...pos,n});resolvedPos.set(n.id,pos);
    }
    if (hits.length) textMap=null;
    let cursor=map.nodes.length-1;
    for (const {n,start,end} of hits.sort((a,b)=>b.start-a.start)) {
      const parts=[];
      // Ranges are disjoint and descending. Revisit a split text node only
      // when the next quote might also begin in that node.
      while(cursor>=0 && map.nodes[cursor].start>=end)cursor--;
      for (let i=cursor;i>=0;i--) {
        const entry=map.nodes[i];
        if(entry.end<=start) break;
        if(entry.start>=end) continue;
        const node=entry.node;
        const s=Math.max(0,start-entry.start),e=Math.min(entry.end,end)-entry.start;
        if (e<node.length) node.splitText(e);
        const target=s?node.splitText(s):node;
        if(!target.length) continue;
        const mark=el('mark','hl-mark'+(n.note?' has-note':''));
        mark.dataset.noteId=n.id;mark.dataset.color=n.color;
        mark.classList.toggle('focused',activeId===n.id);
        target.replaceWith(mark);mark.append(target);parts.push(mark);
      }
      if(parts.length) {
        parts.reverse();
        parts[0].classList.add('first');
        parts.at(-1).classList.add('last');
        markFor.set(n.id,parts[0]);markParts.set(n.id,parts);
      }
    }
    updateMarkControls();
  }
  function where(n) {
    if(!n.anchor) return '整篇';
    const mark=markEl(n.id);
    if(!mark) return '未定位';
    const bib=mark.closest('.bib-item');
    if (bib) return '参考文献 '+bib.querySelector('.bib-num').textContent;
    const table=mark.closest('.paper-table-block');
    if (table) return table.querySelector('.plate-no')?.textContent.replace(/[：:]$/,'')||'表格';
    const fig=mark.closest('figure');
    if(fig) return fig.querySelector('figcaption strong')?.textContent.replace(/[：:]$/,'')||'插图';
    return targets.findLast(t=>!!(t.target.compareDocumentPosition(mark)&Node.DOCUMENT_POSITION_FOLLOWING))?.label||'标题';
  }
  function positionNotes() {
    if(!margins.firstElementChild || !margins.offsetWidth) return;
    const top=margins.getBoundingClientRect().top;
    const positions=all('.margin-note',margins).filter(b=>{
      b.hidden=!!markEl(b.dataset.noteId)?.closest('[hidden]');
      return !b.hidden;
    }).map(b=>({
      b,y:(anchorLine(b.dataset.noteId)?.center??markEl(b.dataset.noteId).getBoundingClientRect().top)-top-10,h:b.offsetHeight
    }));
    let min=0;
    positions.forEach(({b,y,h})=>{
      const offset=Math.max(min,y);
      b.classList.toggle('offset',offset-y>20);
      b.style.top=offset+'px';min=offset+h+18;
    });
  }
  function renderMargin() {
    margins.replaceChildren();
    for(const n of sorted()) {
      if(!n.note||!markEl(n.id)) continue;
      const btn=tool('margin-note',null,n.note,()=>inspectMark(n.id));
      btn.removeAttribute('title');
      btn.dataset.noteId=n.id;btn.dataset.color=n.color;
      const label=el('span','meta');
      label.append(el('span','','我的笔记'));
      label.append(icon(el('i','edit-sign'),'new'));
      btn.append(label,el('span','excerpt',n.note));
      margins.append(btn);
    }
    positionNotes();
  }
  function renderList() {
    $('notes-count-hdr').textContent=notes.length;
    $('export-notes').disabled=$('backup-notes').disabled=!notes.length;
    const search=$('search').value.trim().toLowerCase();
    const matches=sorted().filter(n=>!search||[n.note,n.anchor?.quote,where(n)].join(' ').toLowerCase().includes(search));
    const categories={all:matches,notes:matches.filter(n=>n.note),marks:matches.filter(n=>!n.note)};
    for(const btn of all('[data-filter]')) {
      pressed(btn,btn.dataset.filter===filter);
      btn.querySelector('span')?.remove();
      btn.append(el('span','',categories[btn.dataset.filter].length));
    }
    list.replaceChildren();
    for (const n of categories[filter]) {
      const card=el('article','note-card');
      card.classList.toggle('active',n.id===activeId);
      card.dataset.noteId=n.id;card.dataset.color=n.color;
      const line=el('div','line');
      line.append(el('span','dot'),el('span','where',where(n)));
      card.classList.toggle('unplaced', !!n.anchor && !markEl(n.id));
      const tools=el('div','tools');
      tools.append(tool('tool note-edit','new',n.note?'编辑':'加笔记',()=>edit(n)),
        tool('tool note-del','trash','删除',()=>remove(n)));
      line.append(tools);card.append(line);
      if(n.note) card.append(el('p','note-body',n.note));
      if(n.anchor) {
        const quote=el('button','note-quote-btn');
        quote.title='回到原文';
        quote.append(el('span','note-quote-inner',n.anchor.quote));
        quote.onclick=()=>focusNote(n.id,true);
        card.append(quote);
      }
      list.append(card);
    }
    if(!categories[filter].length) list.append(el('p','notes-empty',search?'没有匹配的笔记或摘录。':'选中正文，就能高亮或写笔记。'));
  }
  function render() {
    drawMarks();renderList();renderMargin();
    if(draft&&body.dataset.notes==='open') {previewDraft(draft);positionDraft()}
  }
  // The original array stays intact. Each change overlays just one record by ID.
  // A tombstone keeps a deleted original from reappearing on the next load.
  function normalise(n) {
    if (!n || typeof n.id!=='string' || !n.id || typeof n.note!=='string') return null;
    const a=n.anchor;
    if (a!=null && (typeof a.quote!=='string' || !a.quote ||
        (a.prefix!=null && typeof a.prefix!=='string') ||
        (a.suffix!=null && typeof a.suffix!=='string'))) return null;
    if (!a && !n.note) return null;
    const color=Object.hasOwn(colors,n.color)?n.color:'gold';
    return {...n, color};
  }
  function loadNotes() {
    const records=new Map();
    let invalid=false;
    try {
      const raw=localStorage.getItem(legacyKey);
      if (raw!=null) {
        let legacy;
        try { legacy=JSON.parse(raw); } catch { invalid=true; }
        if (Array.isArray(legacy)) {
          for (const item of legacy) {
            const n=normalise(item);
            if (n) records.set(n.id,n);
            else invalid=true;
          }
        } else invalid=true;
      }
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith(itemPrefix)) continue;
        const raw=localStorage.getItem(key);
        if (raw==null) continue;
        let item;
        try { item=JSON.parse(raw); } catch { invalid=true;continue; }
        if (!item?.id || key!==itemPrefix+item.id) { invalid=true;continue; }
        if (item.deleted===true) records.delete(item.id);
        else {
          const n=normalise(item);
          if (n) records.set(n.id,n);
          else invalid=true;
        }
      }
    } catch {
      toast('无法读取本地笔记，请检查浏览器存储权限');
      return false;
    }
    notes=[...records.values()];
    if (invalid) toast('部分记录无法读取，原始数据已保留');
    return true;
  }
  loadNotes();
  window.addEventListener('storage',event=>{
    if(event.key===null || event.key===legacyKey || event.key.startsWith(itemPrefix)) {
      if(loadNotes()) render();
    }
  });
  function commitNote(n,expected,action='save') {
    if (!loadNotes()) return false;
    if(JSON.stringify(byId(n.id)??null)!==JSON.stringify(expected??null)) {
      render();
      toast('这条标注在另一页有改动。请先复制草稿，再重新打开。');
      return false;
    }
    // Keep older overlapping and unlocated notes editable. Only new selections
    // can introduce an overlap, including one made in another tab.
    if(action==='save' && n.anchor && !expected) {
      const {text}=buildTextMap();
      const span=resolveAnchor(n.anchor,text);
      const overlaps=notes.some(other=>{
        if(!other.anchor||!span) return false;
        const p=resolveAnchor(other.anchor,text);
        return p && span.start<p.end && p.start<span.end;
      });
      if(overlaps||!span) {
        render();
        toast(overlaps?'选区与已有标注重叠，请调整选区或编辑原标注':'找不到对应原文，请重新选取');
        return false;
      }
    }
    if(!write(itemPrefix+n.id,JSON.stringify(action==='delete'?{id:n.id,deleted:true}:n))) return false;
    loadNotes();
    render();
    return true;
  }
  function remove(n) {
    if(draft?.id===n.id&&dirty()) {
      toast('有未保存的修改，请先保存或取消');return;
    }
    if(!commitNote(n,n,'delete')) return;
    if(draft?.id===n.id) closeEditor();
    if(activeId===n.id) selectId('');
    toast('已删除'+(n.note?'笔记':'高亮'),()=>commitNote(n,null,'restore'));
  }
  all('[data-filter]').forEach(b=>b.onclick=()=>{
    filter=b.dataset.filter;renderList();list.scrollTop=0;
  });
  $('search').oninput=()=>{renderList();list.scrollTop=0};
  $('search-toggle').onclick=()=>{
    const field=$('search');field.hidden=!field.hidden;
    if(field.hidden){field.value='';renderList()} else field.focus();
  };
  function selectId(id) {
    if (activeId===id) return;
    activeId=id;
    all('mark.hl-mark,.note-card').forEach(e=>e.classList.toggle(e.matches('mark')?'focused':'active',e.dataset.noteId===id));
  }
  function inspectMark(id) {
    if(body.dataset.notes==='closed'||inlineDraft) {
      const n=byId(id);
      if(n) edit(n);
    } else focusNote(id,false);
  }
  function focusNote(id,jump) {
    const n=byId(id);
    if(!n) return;
    setNotes(true);
    if(!jump && (filter!=='all' || $('search').value)){filter='all';$('search').value='';renderList()}
    selectId(id);
    if(jump) {
      setMarks(true);
      const mark=markEl(id);
      if(mark) window.paperNavigation?.reveal(mark);
      if(mark) mark.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
      else toast('未找到对应原文');
    }
    const card=all('.note-card',list).find(c=>c.dataset.noteId===id);
    if(card){
      const r=card.getBoundingClientRect(),p=list.getBoundingClientRect();
      if(r.bottom>p.bottom||r.top<p.top) list.scrollTop+=r.top-p.top-4;
    }
  }
  let hovered='';
  document.addEventListener('mouseover',e=>{
    const id=e.target.closest('[data-note-id]')?.dataset.noteId||'';
    if(hovered===id) return;
    hovered=id;
    all('[data-note-id]').forEach(x=>x.classList.toggle('hovered',x.dataset.noteId===id));
  });
  article.addEventListener('click',e=>{
    const mark=e.target.closest('mark.hl-mark');
    if(!getSelection().isCollapsed) return;
    if(!mark||!marksVisible) {if(!draft) selectId('');return}
    if(e.target.closest('a')) return;
    inspectMark(mark.dataset.noteId);
  });
  article.addEventListener('keydown',e=>{
    if(e.target.matches('mark.hl-mark')&&['Enter',' '].includes(e.key)&&marksVisible) {
      e.preventDefault();inspectMark(e.target.dataset.noteId);
    }
  });

  function hidePopup() {popup.hidden=true;pending=null}
  function captureSelection() {
    const sel=getSelection();
    if(!sel?.rangeCount||sel.isCollapsed) return hidePopup();
    const range=sel.getRangeAt(0);
    if(!article.contains(range.startContainer)||!article.contains(range.endContainer)||
       range.startContainer.parentElement?.closest(blocked)||range.endContainer.parentElement?.closest(blocked)) return hidePopup();
    const map=buildTextMap();
    const first=map.byNode.get(range.startContainer) || map.nodes.find(entry=>range.intersectsNode(entry.node));
    const last=map.byNode.get(range.endContainer) || map.nodes.findLast(entry=>range.intersectsNode(entry.node));
    if (!first || !last) return hidePopup();
    let start=first.start+(range.startContainer===first.node?range.startOffset:0);
    let end=last.start+(range.endContainer===last.node?range.endOffset:last.node.length);
    while(start<end&&/\s/.test(map.text[start])) start++;
    while(end>start&&/\s/.test(map.text[end-1])) end--;
    if(end<=start) return hidePopup();
    const anchor={quote:map.text.slice(start,end),prefix:map.text.slice(Math.max(0,start-40),start),suffix:map.text.slice(end,end+40)};
    const overlap=notes.find(n=>{
      const p=resolvedPos.get(n.id);
      return p&&p.start<end&&p.end>start;
    });
    pending={anchor,overlap};
    const rect=range.getBoundingClientRect(), r=Array.from(range.getClientRects()).find(r=>r.width>2&&r.top>=58)||rect;
    popup.hidden=false;
    popup.style.left=Math.max(10,Math.min(innerWidth-popup.offsetWidth-10,r.left+r.width/2-popup.offsetWidth/2))+'px';
    const top=r.top-popup.offsetHeight-9;
    popup.style.top=Math.min(innerHeight-popup.offsetHeight-10,top<60?r.bottom+7:top)+'px';
  }
  let pointerSelecting=false;
  article.addEventListener('pointerdown',()=>{pointerSelecting=true});
  document.addEventListener('pointerup',()=>{
    if(!pointerSelecting) return;
    pointerSelecting=false;
    // A drag can finish outside the paper, in the whitespace beside it.
    requestAnimationFrame(()=>{if(!pointerSelecting&&popup.hidden) captureSelection()});
  });
  article.addEventListener('mouseup',captureSelection);
  document.addEventListener('pointercancel',()=>{pointerSelecting=false});
  document.addEventListener('selectionchange',()=>{
    if(!pointerSelecting && !popup.contains(document.activeElement)) captureSelection();
  });
  popup.addEventListener('pointerdown',e=>e.preventDefault());
  const newId=()=>'n-'+Date.now()+'-'+Math.random().toString(36).slice(2);
  const fresh=(anchor,color)=>({id:newId(),anchor,note:'',color,createdAt:new Date().toISOString()});
  function takeSelection(color) {
    if(!pending) return;
    const {anchor,overlap}=pending;
    hidePopup();getSelection().removeAllRanges();
    if(overlap) {
      if(overlap.anchor.quote===anchor.quote) return overlap;
      focusNote(overlap.id,false);toast('与已有标注重叠，请调整选区或编辑原标注');return;
    }
    return fresh(anchor,color);
  }
  all('button[data-color]',popup).forEach(btn=>btn.onclick=()=>{
    const color=btn.dataset.color;
    const n=takeSelection(color);
    if(!n) return;
    if(!draft) selectId('');
    const prev=byId(n.id);
    const next={...n,color};
    if(!commitNote(next,prev)) return;
    toast(!marksVisible?'已保存，高亮显示已关闭':prev?'已更新颜色':'已高亮',()=>commitNote(prev||next,next,prev?'save':'delete'));
  });
  $('btn-add-note').onclick=()=>{
    const n=takeSelection('mint');
    if(n) edit(n);
  };
  function paint() {
    editor.dataset.color=root.dataset.ink=draft.color;
    all('button',$('ink-choice')).forEach(b=>pressed(b,b.dataset.color===draft.color));
    for (const part of markParts.get(draft.id)||[]) part.dataset.color=draft.color;
  }
  for (const [key,label] of Object.entries(colors)) {
    const b=tool('','check',label+'色高亮',()=>{draft.color=key;paint()});
    b.dataset.color=key;
    $('ink-choice').append(b);
  }
  const dirty=()=>!!draft&&(input.value.trim()!==draft.note||draft.color!==initialColor);
  function previewDraft(n) {
    draftRange=null;
    CSS.highlights?.delete('draft-ink');
    if(!n.anchor) return;
    if(markEl(n.id)) {paint();return}
    const map=buildTextMap();
    const pos=resolveAnchor(n.anchor,map.text);
    if(!pos) return;
    const first=map.nodes.find(t=>t.end>pos.start);
    const last=map.nodes.findLast(t=>t.start<pos.end);
    draftRange=new Range();
    draftRange.setStart(first.node,pos.start-first.start);
    draftRange.setEnd(last.node,pos.end-last.start);
    if(marksVisible && CSS.highlights) CSS.highlights.set('draft-ink',new Highlight(draftRange));
  }
  function positionDraft() {
    if(!inlineDraft||!draft||editor.hidden) return;
    const target=anchorLine(draft.id,draftRange)?.top??100;
    const railTop=editor.parentElement.getBoundingClientRect().top;
    const max=innerHeight-railTop-editor.offsetHeight-18;
    editor.style.setProperty('--draft-y',Math.max(12,Math.min(target-railTop-15,max))+'px');
  }
  function edit(n) {
    if(draft&&draft.id!==n.id&&dirty()) {
      input.focus({preventScroll:true});toast('请先保存或取消正在编辑的笔记');return;
    }
    if(draft?.id===n.id) {setNotes(true);input.focus({preventScroll:true});return}
    inlineDraft=!!n.anchor&&(body.dataset.notes==='closed'||inlineDraft);
    body.dataset.writing=inlineDraft?'inline':'list';
    draftOrigin=byId(n.id);initialColor=n.color;
    draft={...n};
    setNotes(true);
    selectId(n.id);
    $('draft-remove').hidden=!inlineDraft||!draftOrigin;
    $('note-controls').hidden=true;
    $('editor-title').textContent=n.note?'编辑笔记':n.anchor?'随文笔记':'整篇笔记';
    $('note-modal-quote').textContent=n.anchor?.quote||'';
    $('ink-choice').hidden=!n.anchor;
    input.value=n.note;
    paint();editor.hidden=false;
    positionDraft();
    input.focus({preventScroll:true});
  }
  function closeEditor() {
    CSS.highlights?.delete('draft-ink');
    const restore=inlineDraft;
    const saved=draft&&byId(draft.id);
    if(saved) for(const part of markParts.get(saved.id)||[]) part.dataset.color=saved.color;
    inlineDraft=false;delete body.dataset.writing;
    draft=null;draftOrigin=null;draftRange=null;
    editor.hidden=true;$('note-controls').hidden=false;
    input.value='';selectId('');
    if(restore) setNotes(false);
  }
  $('draft-remove').onclick=()=>{if(draftOrigin) remove(draftOrigin)};
  $('new-page-note').onclick=()=>edit(fresh(null,'lilac'));
  $('cancel-note').onclick=closeEditor;
  editor.onsubmit=e=>{
    e.preventDefault();
    if(!draft) return;
    const note=input.value.trim();
    if(!note&&!draft.anchor){input.focus();toast('请先输入笔记');return}
    const n={...draft,note};
    const restore=inlineDraft;
    if(!commitNote(n,draftOrigin)) return;
    closeEditor();
    if(!restore) focusNote(n.id,false);
    else {
      const margin=all('.margin-note',margins).find(b=>b.dataset.noteId===n.id);
      if(margin&&!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        margin.animate([{opacity:.35},{opacity:1}],{duration:320});
      }
    }
    toast(!marksVisible&&n.anchor?'已保存，高亮显示已关闭':note?'笔记已保存':'已保存为高亮');
  };
  input.onkeydown=e=>{
    if((e.metaKey||e.ctrlKey)&&e.key==='Enter'){e.preventDefault();editor.requestSubmit()}
  };
  window.addEventListener('beforeunload',e=>{
    if(dirty()){e.preventDefault();e.returnValue=''}
  });
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!$('img-lightbox').open&&$('plate-index')?.getAttribute('aria-expanded')!=='true'){
      if(!popup.hidden) {hidePopup();getSelection().removeAllRanges()}
      else if(!$('settings').hidden) toggleSettings(false);
      else if(body.dataset.notes==='open') setNotes(false);
    }
  });
  $('export-notes').onclick=()=>{
    if(!notes.length) return;
    const lines=['# '+article.querySelector('h1').textContent.trim()+' · 阅读笔记',''];
    for(const n of sorted()) {
      lines.push('## '+where(n),'');
      if(n.anchor) lines.push('> '+n.anchor.quote.replace(/\n/g,'\n> '),'');
      if(n.note) lines.push(n.note,'');
    }
    download(lines.join('\n'),'md','text/markdown');
  };
  function download(content, extension, type) {
    const a=el('a');
    a.href=URL.createObjectURL(new Blob([content],{type:type+';charset=utf-8'}));
    a.download=paperId+'-notes.'+extension;
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  }
  $('backup-notes').onclick=()=>{
    if (!loadNotes() || !notes.length) return;
    const backup={format:'za-papers.notes',version:1,paperId,notes};
    download(JSON.stringify(backup,null,2),'json','application/json');
  };
  function signature(n) {
    const a=n.anchor;
    return JSON.stringify([n.sourceId || n.id,n.note,n.color,a?.quote,a?.prefix,a?.suffix]);
  }
  function importNotes(data) {
    if (data?.format!=='za-papers.notes' || data.version!==1 || !Array.isArray(data.notes)) {
      toast('请选择 ZA-Papers 的 JSON 笔记备份');return;
    }
    if (data.paperId!==paperId) {toast('备份属于其他论文，请在对应论文中导入');return}
    const entries=data.notes.map(normalise);
    if (entries.some(n=>!n || n.deleted || n.sample)) {
      toast('备份包含无效记录，未导入');return;
    }
    if (!loadNotes()) return;
    const seen=new Set(notes.map(signature)), ids=new Set(notes.map(n=>n.id));
    let added=0;
    for (let n of entries) {
      const key=signature(n);
      if (seen.has(key)) continue;
      // If both versions were edited, keep both. Retrying the same backup is safe.
      if (ids.has(n.id)) n={...n,sourceId:n.sourceId || n.id,id:newId()};
      if (!write(itemPrefix+n.id, JSON.stringify(n))) {
        loadNotes();render();
        toast('已导入 '+added+' 条，存储失败，请检查空间后重试');return;
      }
      added++;
      ids.add(n.id);
      seen.add(key);
    }
    filter='all';
    $('search').value='';
    loadNotes();render();
    toast(added?'已导入 '+added+' 条，原有笔记已保留':'没有需要新增的笔记');
  }
  const file=el('input');
  file.type='file';
  file.accept='.json,application/json';
  file.onchange=async()=>{
    const selected=file.files[0];
    if (!selected) return;
    let data;
    try { data=JSON.parse(await selected.text()); }
    catch {toast('无法读取 JSON 备份，未导入');return}
    importNotes(data);
  };
  $('import-notes').onclick=()=>{
    if (draft) {toast('请先保存或取消正在编辑的笔记');return}
    file.value='';file.click();
  };
  setToc(false);setNotes(false);setMarks(true);render();
  new ResizeObserver(()=>{positionNotes();metrics();syncToc()}).observe(article);
  new ResizeObserver(positionDraft).observe(editor);
  window.addEventListener('resize',()=>{positionNotes();hidePopup()});
  document.fonts.ready.then(()=>{positionNotes();syncToc(true)});
})();
