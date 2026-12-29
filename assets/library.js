(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const root = document.documentElement;
  const search = $('search-input');
  const list = $('paper-list');
  const query = new URL(location.href).searchParams;
  const namespace = 'papers:library:v1:';
  const expanded = new Set();
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const batchSize = 20;
  const visibleRows = new Map();
  const byId = new Map();
  let limit = batchSize;
  let lastFilter = '';
  const views = {
    all: ['全部论文', 'library'],
    unread: ['未读', 'unread'],
    read: ['已读', 'read'],
    starred: ['星标', 'star']
  };
  const paths = {
    library: 'M3 4v16m4-16v16m4-16v16M15 5l3-1 4 15-3 1z',
    unread: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Z',
    tick: 'M5.5 12.5 10 17l8.5-10',
    read: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM8.3 12l2.5 2.6 5-5.3',
    star: 'M12 2.8 15 9l6.8 1-4.9 4.7 1.2 6.7-6.1-3.2-6.1 3.2 1.2-6.7L2.2 10 9 9Z',
    tag: 'M3 4v7.4c0 .5.2.9.5 1.2l8.1 8a1.5 1.5 0 0 0 2.1 0l6.9-6.9a1.5 1.5 0 0 0 0-2.1l-8-8A2 2 0 0 0 11 3H4a1 1 0 0 0-1 1Zm5 2.8a1.2 1.2 0 1 0 0 2.4 1.2 1.2 0 1 0 0-2.4Z',
    calendar: 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7.5 3v4m9-4v4M3 10.5h18',
    search: 'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 1 1 13 0M15.5 15.5l5 5',
    moon: 'M20.8 13.5A9 9 0 1 1 10.5 3.2a7.3 7.3 0 0 0 10.3 10.3Z',
    sun: 'M16 12a4 4 0 1 0-8 0 4 4 0 1 0 8 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
    descending: 'M4 5h10M4 10h7M4 15h4m10-9v14m-4-4 4 4 4-4',
    ascending: 'M4 18h10M4 13h7M4 8h4m10 10V4m-4 4 4-4 4 4',
    overview: 'M3 4h5v6H3zM3 14h5v6H3zM12 5h9m-9 4h6m-6 6h9m-9 4h6',
    compact: 'M4 5h16M4 12h16M4 19h16',
    external: 'M6 18 18 6M6 6h12v12',
    file: 'M5 3h9l5 5v13H5zM14 3v6h5M9 13h6M9 17h4',
    arrow: 'M4 12h16m-6-6 6 6-6 6',
    more: 'm6 9 6 6 6-6',
    close: 'm6 6 12 12M6 18 18 6'
  };
  let catalog = [], categories = [];
  let view = Object.hasOwn(views, query.get('view')) ? query.get('view') : 'all';
  let category = query.get('cat') || '';
  let oldest = query.get('sort') === 'oldest';
  let ready = false;
  let toastTimer;
  search.value = query.get('q') || '';

  function element(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    const path = document.createElementNS(svg.namespaceURI,'path');
    path.setAttribute('d',paths[name]);
    svg.append(path);
    return svg;
  }
  function button(cls, text, action, title) {
    const b = element('button', cls, text);
    b.type = 'button';
    if (action) b.dataset.action = action;
    if (title) b.title = title;
    return b;
  }
  function link(cls, href, text, external=false) {
    const a = element('a',cls,text);
    a.href = href;
    if (external) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
    return a;
  }
  function toast(message, undo) {
    const t = $('toast');
    t.replaceChildren(message);
    if (undo) {
      const back = button('', '撤销');
      back.onclick = () => { t.hidden = true; undo(); };
      t.append(back);
    }
    clearTimeout(toastTimer);
    t.hidden = false;
    toastTimer = setTimeout(() => { t.hidden = true; }, 4500);
  }
  function load(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }
  function save(key, value) {
    try {
      if (value == null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
      return true;
    } catch {
      toast('未能保存，请检查浏览器的存储空间和权限。');
      return false;
    }
  }
  function setTheme(dark) {
    root.dataset.theme = dark ? 'dark' : 'light';
    const ctrl = $('toggle-theme');
    ctrl.title = dark ? '切换到日间模式' : '切换到夜间模式';
    ctrl.setAttribute('aria-label', ctrl.title);
    ctrl.replaceChildren(icon(dark ? 'sun' : 'moon'));
  }
  function setDensity(value) {
    root.dataset.density = value === 'compact' ? 'compact' : 'overview';
    for (const b of document.querySelectorAll('.density button')) {
      b.setAttribute('aria-pressed',b.dataset.density === root.dataset.density);
    }
  }
  function dateOf(str) {
    if (!str || !Number.isFinite(Date.parse(str))) return null;
    const d = new Date(str);
    const part = n => String(n).padStart(2,'0');
    const day = [d.getFullYear(),part(d.getMonth()+1),part(d.getDate())].join('-');
    const time = [part(d.getHours()),part(d.getMinutes()),part(d.getSeconds())].join(':');
    return {day, full: day + ' ' + time + ' · ' + timeZone};
  }
  function flagKey(id, kind) { return namespace + id + ':' + kind; }
  function marks(p) {
    return {read:load(flagKey(p.id,'read')),star:load(flagKey(p.id,'star'))};
  }
  function matchView(row, status) {
    if (status === 'read') return !!row.read;
    if (status === 'unread') return !row.read;
    if (status === 'starred') return !!row.star;
    return true;
  }

  function sidebar() {
    for (const [value,[title,mark]] of Object.entries(views)) {
      const b = button('nav-item');
      b.dataset.view = value;
      b.append(icon(mark),element('span','',title),element('span','count'));
      $('views').append(b);
    }
    for (const cat of categories) {
      const b = button('nav-item');
      b.dataset.cat = cat;
      b.append(icon('tag'),element('span','',cat),element('span','count'));
      $('categories').append(b);
    }
  }
  function updateSidebar(rows) {
    for (const b of $('views').children) {
      const value = b.dataset.view;
      b.setAttribute('aria-pressed',view === value);
      b.lastChild.textContent = rows.filter(p=>matchView(p,value)).length;
    }
    for (const b of $('categories').children) {
      const cat = b.dataset.cat;
      const count = rows.filter(p=>matchView(p,view) && p.categories.includes(cat)).length;
      b.lastChild.textContent = count;
      b.classList.toggle('none', !count);
      b.setAttribute('aria-pressed',category === cat);
    }
  }
  function markButton(p, type, b = button('flag', '', type)) {
    const read = type === 'read';
    const on = !!p[type];
    const name = read ? (on ? '已读' : '标为已读') : (on ? '已星标' : '星标');
    const label = read ? (on ? '标为未读' : '标为已读') : (on ? '取消星标' : '星标为重要论文');
    b.title = label;
    b.setAttribute('aria-pressed',on);
    b.setAttribute('aria-label',label+' · '+p.title);
    b.replaceChildren(icon(read && on ? 'tick' : type),element('span','',name));
    return b;
  }
  function detailBlock(p) {
    const details = element('section','details');
    details.id = 'details-'+p.id;
    details.hidden = !expanded.has(p.id);
    if (details.hidden) return details;
    const dl = element('dl');
    function line(title, text) {
      if (text) dl.append(element('dt','',title),element('dd','',text));
    }
    line('中文题名',p.title_zh);
    line('英文题名',p.title_en);
    line('作者',p.authors);
    line('摘要',p.summary);
    line('arXiv',p.arxiv_id);
    line('翻译日期',p.translated_date);
    line('收录时间',p.date?.full || '暂无记录');
    if (p.read) line('标为已读',dateOf(p.read)?.full);
    if (p.star) line('添加星标',dateOf(p.star)?.full);
    details.append(dl);
    return details;
  }
  function paperRow(p, index) {
    const row = element('article','paper');
    row.dataset.id = p.id;
    const cover = link('cover',p.html_path);
    cover.tabIndex = -1;
    cover.setAttribute('aria-hidden','true');
    if (p.cover_path) {
      const img = element('img');
      img.alt = '';
      img.src = p.cover_path;
      img.loading = index < 2 && root.dataset.density === 'overview' ? 'eager' : 'lazy';
      img.decoding = 'async';
      img.onerror = () => img.replaceWith(icon('file'));
      cover.append(img);
    } else cover.append(icon('file'));

    const info = element('div','info');
    const meta = element('div','meta');
    const stamp = element('span','added');
    stamp.append(icon('calendar'));
    if (p.date) {
      const time = element('time','',p.date.day);
      time.dateTime = p.added_at;
      stamp.title = '首次收录于 '+p.date.full;
      stamp.append('收录于',time);
    } else stamp.append('暂无收录时间');
    meta.append(stamp);
    if (p.page_count) meta.append(element('span','pages',p.page_count+' 页'));
    if (p.arxiv_id) meta.append(element('span','identifier','arXiv:'+p.arxiv_id));
    const actions = element('div','actions');
    actions.append(markButton(p,'read'), markButton(p,'star'));
    meta.append(actions);
    const h = element('h2');
    const title = link('paper-title-link',p.html_path,p.title);
    title.title = p.title_zh;
    h.append(title);
    info.append(meta,h);
    if (p.title_en) info.append(element('p','english',p.title_en));
    if (p.overview || p.summary) info.append(element('p','summary',p.overview || p.summary));

    const footer = element('footer','paper-links');
    const tags = element('div','tags');
    for (const c of p.categories) {
      const tag = button('tag',c,'category','筛选 '+c);
      tag.dataset.category = c;
      tag.setAttribute('aria-pressed',category === c);
      tags.append(tag);
    }
    const links = element('div','links');
    const details = button('detail-toggle','详情','details');
    details.setAttribute('aria-expanded',expanded.has(p.id));
    details.setAttribute('aria-controls','details-'+p.id);
    details.append(icon('more'));
    links.append(details);
    if (p.pdf_path) {
      const pdf = link('pdf',p.pdf_path,'中文 PDF',true);
      pdf.prepend(icon('file'));
      links.append(pdf);
    }
    if (p.arxiv_url) {
      const arxiv = link('arxiv',p.arxiv_url,'arXiv',true);
      arxiv.title = p.arxiv_id;
      arxiv.append(icon('external'));
      links.append(arxiv);
    }
    const read = link('open',p.html_path,'阅读全文');
    read.append(icon('arrow'));
    links.append(read);
    footer.append(tags,links);
    info.append(footer,detailBlock(p));
    row.append(cover,info);
    return row;
  }
  function updateURL() {
    const url = new URL(location.href);
    const values = {q:search.value.trim(),cat:category,view:view==='all'?'':view,sort:oldest?'oldest':''};
    for (const [key,value] of Object.entries(values)) {
      if (value) url.searchParams.set(key,value); else url.searchParams.delete(key);
    }
    if (location.href!==url.href) history.replaceState(null,'',url);
  }
  function reconcile(results) {
    const page = results.slice(0,limit);
    const wanted = new Set(page.map(p=>p.id));
    for (const [id,row] of visibleRows) {
      if (wanted.has(id)) continue;
      row.remove();
      visibleRows.delete(id);
    }
    let next = list.firstChild;
    for (const [index,p] of page.entries()) {
      let row = visibleRows.get(p.id);
      if (!row) {
        row = paperRow(p,index);
        visibleRows.set(p.id,row);
      } else if (row.dataset.category !== category) {
        for (const tag of row.querySelectorAll('.tag')) {
          tag.setAttribute('aria-pressed',tag.dataset.category === category);
        }
      }
      row.dataset.category = category;
      if (row !== next) list.insertBefore(row,next);
      next = row.nextSibling;
    }
    $('load-more').hidden = results.length <= limit;
  }
  function render() {
    if (!ready) return;
    const previous = document.activeElement;
    const terms = search.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const key = JSON.stringify([terms,category,view,oldest]);
    if (key !== lastFilter) limit = batchSize;
    lastFilter = key;
    const results = catalog.filter(p=>matchView(p,view) && (!category || p.categories.includes(category))
      && terms.every(term=>p.search.includes(term)));
    updateURL();
    updateSidebar(catalog);
    $('list-heading').textContent = views[view][0] + (view==='all'?'':'论文');
    $('list-count').textContent = results.length+' 篇';
    $('order').replaceChildren(icon(oldest?'ascending':'descending'),oldest?'最早收录':'最新收录');
    $('filters').hidden = !category && !terms.length;
    $('filters').replaceChildren();
    for (const [kind,label] of [['cat',category],['q',search.value.trim()]]) {
      if (!label) continue;
      const b=button('filter',label,'clear','移除此筛选');
      b.dataset.kind=kind;
      b.append(icon('close'));
      $('filters').append(b);
    }
    reconcile(results);
    list.setAttribute('aria-busy','false');
    $('empty').hidden = !!results.length;
    if (!results.length) {
      const filtered = category || terms.length;
      const titles = {read:'还没有已读论文',unread:'没有未读论文',starred:'还没有星标论文',all:'论文库暂无收录'};
      const hints = {read:'读完一篇后，点「标为已读」就能在这里找到它。',starred:'点论文旁的星形按钮，把重要的论文放在这里。'};
      $('empty').querySelector('h2').textContent = filtered?'没有匹配的论文':titles[view];
      $('empty').querySelector('p').textContent = filtered?'试试其他关键词，或清除筛选。':hints[view] || '';
    }
    if (!previous?.isConnected) $('views').querySelector('[aria-pressed=true]')?.focus({preventScroll:true});
  }
  function sortCatalog() {
    catalog.sort((a,b)=>{
      if (!a.date || !b.date) return Number(!!b.date)-Number(!!a.date);
      return (a.timestamp-b.timestamp)*(oldest?1:-1);
    });
  }
  // Keep the thumbnail, text, focus and scroll position when a flag changes.
  function refreshMarks(papers) {
    let membershipChanged = false;
    for (const p of papers) {
      const old = matchView(p,view);
      const values = marks(p);
      const row = visibleRows.get(p.id);
      let changed = false;
      for (const kind of ['read','star']) {
        if (p[kind] === values[kind]) continue;
        p[kind] = values[kind];
        changed = true;
        if (row) markButton(p,kind,row.querySelector('[data-action='+kind+']'));
      }
      if (changed && row && expanded.has(p.id)) row.querySelector('.details').replaceWith(detailBlock(p));
      if (old !== matchView(p,view)) membershipChanged = true;
    }
    if (membershipChanged) render();
    else updateSidebar(catalog);
  }
  function mark(id,kind) {
    const key = flagKey(id,kind);
    const previous = load(key);
    const value = previous ? null : new Date().toISOString();
    if (!save(key,value)) return;
    const paper = byId.get(id);
    refreshMarks([paper]);
    const removed = !visibleRows.has(id);
    if (removed) {
      const message = kind==='star'?'已取消星标':value?'已标为已读':'已标为未读';
      toast(message,()=>{
        if (load(key) === value && save(key,previous)) refreshMarks([paper]);
      });
    }
  }
  function reset() {
    view='all';category='';search.value='';
    render();
  }
  function selectCategory(cat) {
    category = cat===category?'':cat;
    render();
  }
  document.querySelectorAll('[data-icon]').forEach(n=>n.prepend(icon(n.dataset.icon)));
  setTheme(load('papers:theme') === 'dark');
  setDensity(query.get('layout') || load('papers:density'));
  $('toggle-theme').onclick=()=>{
    setTheme(root.dataset.theme!=='dark');
    save('papers:theme',root.dataset.theme);
  };
  $('order').onclick=()=>{oldest=!oldest;sortCatalog();render()};
  $('load-more').onclick=()=>{
    const before = list.children.length;
    limit += batchSize;
    render();
    list.children[before]?.querySelector('.paper-title-link')?.focus({preventScroll:true});
  };
  document.querySelector('.density').onclick=e=>{
    const control = e.target.closest('button');
    if (!control) return;
    setDensity(control.dataset.density);
    save('papers:density', root.dataset.density);
    const url = new URL(location.href);
    if (url.searchParams.has('layout')) {
      url.searchParams.set('layout',root.dataset.density);
      history.replaceState(null,'',url);
    }
  };
  $('views').onclick=e=>{
    const b = e.target.closest('button');
    if (!b) return;
    view=b.dataset.view;render();
  };
  $('categories').onclick=e=>{
    const b=e.target.closest('button');
    if (b) selectCategory(b.dataset.cat);
  };
  $('filters').onclick=e=>{
    const b=e.target.closest('button');
    if (!b) return;
    if (b.dataset.kind==='cat') category=''; else search.value='';
    render();
  };
  document.querySelector('[data-action=reset]').onclick=reset;
  list.onclick=e=>{
    const b=e.target.closest('button');
    if (!b) return;
    const id=b.closest('article').dataset.id;
    switch(b.dataset.action) {
      case 'category':selectCategory(b.dataset.category);break;
      case 'details': {
        const open=!expanded.has(id);
        if (open) expanded.add(id); else expanded.delete(id);
        b.setAttribute('aria-expanded',open);
        const panel=detailBlock(byId.get(id));
        $(b.getAttribute('aria-controls')).replaceWith(panel);
        if (open && panel.getBoundingClientRect().bottom > innerHeight - 12) {
          const region=b.closest('article').getBoundingClientRect();
          const delta=Math.min(region.top - document.querySelector('.lib-header').offsetHeight, region.bottom - innerHeight);
          if (delta > 0) scrollBy({top:delta,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
        }
        break;
      }
      case 'read':case 'star':mark(id,b.dataset.action);break;
    }
  };
  search.addEventListener('input',render);
  document.addEventListener('keydown',e=>{
    if (e.metaKey||e.ctrlKey||e.altKey||e.isComposing) return;
    if (e.key==='/' && e.target!==search) { e.preventDefault();search.focus();search.select(); }
    if (e.key==='Escape' && e.target===search) { e.preventDefault();search.value='';search.blur();render(); }
  });
  window.addEventListener('storage',e=>{
    if (!e.key) refreshMarks(catalog);
    else if (e.key.startsWith(namespace)) {
      const id = e.key.slice(namespace.length,e.key.lastIndexOf(':'));
      const paper = byId.get(id);
      if (paper) refreshMarks([paper]);
    }
    if (!e.key || e.key==='papers:theme') setTheme(load('papers:theme')==='dark');
    if (!e.key || e.key==='papers:density') setDensity(load('papers:density'));
  });
  window.addEventListener('pageshow',e=>{
    if (e.persisted) {setTheme(load('papers:theme')==='dark');refreshMarks(catalog);}
  });
  async function init() {
    try {
      const response = await fetch('data/papers.json');
      if (!response.ok) throw Error('HTTP '+response.status);
      const data=await response.json();
      catalog=data.papers.map(p=>{
        const title=p.display_title || p.title_zh || p.title_en;
        const categories=p.categories || [];
        const fields=[title,p.title_zh,p.title_en,p.authors,p.arxiv_id,p.summary,p.overview,...categories];
        const paper = {...p,categories,title,date:dateOf(p.added_at),timestamp:Date.parse(p.added_at),
          ...marks(p),search:fields.filter(Boolean).join(' ').toLowerCase()};
        byId.set(p.id,paper);
        return paper;
      });
      categories=[...new Set([...(data.categories||[]),...catalog.flatMap(p=>p.categories)])];
      if (!categories.includes(category)) category='';
      sortCatalog();
      sidebar();
      ready=true;
      render();
    } catch (error) {
      list.setAttribute('aria-busy','false');
      list.replaceChildren(element('p','failure','无法加载论文目录，请刷新重试。'));
      console.error(error);
    }
  }
  init();
})();
