(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  let catalog = { categories: [], papers: [] };
  let activeCategory = 'ALL';

  function setTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem('papers:theme', theme); } catch {}
    const btn = $('toggle-theme');
    if (btn) btn.textContent = theme === 'dark' ? '日间' : '夜间';
  }
  setTheme((() => { try { return localStorage.getItem('papers:theme') || 'light'; } catch { return 'light'; } })());
  $('toggle-theme')?.addEventListener('click', () => {
    setTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  });

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function allCategories() {
    const base = Array.isArray(catalog.categories) ? [...catalog.categories] : [];
    for (const p of catalog.papers) {
      for (const c of (p.categories || [])) {
        if (!base.includes(c)) base.push(c);
      }
    }
    return base;
  }

  function renderCategories() {
    const box = $('cat-list');
    box.replaceChildren();
    const cats = ['ALL', ...allCategories()];
    for (const cat of cats) {
      const count = cat === 'ALL'
        ? catalog.papers.length
        : catalog.papers.filter(p => (p.categories || []).includes(cat)).length;
      const btn = el('button', `cat-btn${activeCategory === cat ? ' active' : ''}`);
      btn.type = 'button';
      btn.append(el('span', '', cat === 'ALL' ? '全部论文' : cat));
      btn.append(el('span', 'cat-count', String(count)));
      btn.addEventListener('click', () => {
        activeCategory = cat;
        const url = new URL(location.href);
        if (cat === 'ALL') url.searchParams.delete('cat');
        else url.searchParams.set('cat', cat);
        history.replaceState({}, '', url);
        renderCategories();
        renderList();
      });
      box.append(btn);
    }
  }

  function renderList() {
    const q = ($('search-input')?.value || '').trim().toLocaleLowerCase();
    const matched = catalog.papers.filter(p => {
      if (activeCategory !== 'ALL' && !(p.categories || []).includes(activeCategory)) return false;
      if (!q) return true;
      const hay = [p.title_zh, p.title_en, p.arxiv_id, p.authors, p.summary, ...(p.categories || [])].filter(Boolean).join(' ').toLocaleLowerCase();
      return hay.includes(q);
    });
    $('list-heading').textContent = activeCategory === 'ALL' ? '全部论文' : activeCategory;
    $('list-count').textContent = `${matched.length} 篇`;

    const list = $('paper-list');
    list.replaceChildren();
    if (!matched.length) {
      list.append(el('div', 'empty-msg', q ? '没有匹配的论文，请尝试其他关键词。' : '该分类下暂无论文，后续收录将自动展示在这里。'));
      return;
    }
    for (const p of matched) {
      const row = el('article', 'paper-row');
      const main = el('div');

      const top = el('div', 'paper-meta-top');
      if (p.arxiv_id) top.append(el('span', 'arxiv-tag', `arXiv:${p.arxiv_id}`));
      for (const c of (p.categories || [])) top.append(el('span', 'cat-pill', c));
      if (p.translated_date) top.append(el('span', 'paper-date', p.translated_date));
      main.append(top);

      const titleLink = el('a', 'paper-title-link', p.title_zh);
      titleLink.href = p.html_path;
      main.append(titleLink);

      if (p.title_en) main.append(el('p', 'paper-en-title', p.title_en));
      if (p.authors) main.append(el('p', 'paper-authors', p.authors));
      if (p.summary) main.append(el('p', 'paper-summary', p.summary));
      row.append(main);

      const actions = el('div', 'paper-actions');
      const readBtn = el('a', 'act-primary', '阅读全文');
      readBtn.href = p.html_path;
      actions.append(readBtn);
      if (p.pdf_path) {
        const pdfBtn = el('a', 'act-secondary', '中文 PDF');
        pdfBtn.href = p.pdf_path;
        pdfBtn.target = '_blank';
        pdfBtn.rel = 'noopener noreferrer';
        actions.append(pdfBtn);
      }
      if (p.arxiv_url) {
        const axBtn = el('a', 'act-secondary', 'arXiv ↗');
        axBtn.href = p.arxiv_url;
        axBtn.target = '_blank';
        axBtn.rel = 'noopener noreferrer';
        actions.append(axBtn);
      }
      row.append(actions);
      list.append(row);
    }
  }

  $('search-input')?.addEventListener('input', renderList);

  const initialCat = new URLSearchParams(location.search).get('cat');
  fetch('data/papers.json', { cache: 'no-cache' })
    .then(r => { if (!r.ok) throw Error('HTTP ' + r.status); return r.json(); })
    .then(data => {
      catalog = data;
      if (initialCat && allCategories().includes(initialCat)) activeCategory = initialCat;
      renderCategories();
      renderList();
    })
    .catch(() => {
      $('paper-list').replaceChildren(el('div', 'empty-msg', '无法加载论文目录，请刷新重试。'));
    });
})();
