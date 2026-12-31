(() => {
  'use strict';
  const $ = (s,n=document) => n.querySelector(s);
  const all = (s,n=document) => Array.from(n.querySelectorAll(s));
  const article=$('#paper-content'), dialog=$('#img-lightbox');
  const items = all('.paper-table-block,figure.paper-figure',article).filter(n=>$('.plate-open',n));
  const isTable = block=>block.matches('.paper-table-block');
  const label = block=>$('.plate-no',block).textContent.replace(/：$/,'');
  const title = block=>$('.plate-short',block)?.dataset.title || $('.plate-title',block).textContent.replace(/[。：]$/,'');
  const paths={
    prev:'M15 6 9 12l6 6', next:'M9 6l6 6-6 6', close:'M6 6l12 12M18 6 6 18',
    minus:'M5 12h14', plus:'M5 12h14M12 5v14',
    fit:'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5M8 9h8v6H8z',
    side:'M3 5h18v14H3zM14 5v14', jump:'M19 5H9a5 5 0 0 0 0 10h9m-4-4 4 4-4 4',
    bars:'M4 3v18M8 6h9M8 12h13M8 18h5', up:'M6 15l6-6 6 6',
    grid:'M3 4h7v6H3zM14 4h7v6h-7zM3 14h7v6H3zM14 14h7v6h-7z'
  };
  const control=(id,icon,tip,caption='')=>`<button type="button" id="${id}" aria-label="${tip}" title="${tip}"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[icon]}"/></svg>${caption}</button>`;
  const pressed=(btn,on)=>btn.setAttribute('aria-pressed',String(!!on));
  function setBars(block,on) {
    block.dataset.bars=on?'on':'off';
    pressed($('.plate-bars',block),on);
    if(dialog.open && state.block===block) {
      dialog.dataset.bars=block.dataset.bars;
      pressed($('#view-bars'),on);
      if(on)trackSizes($('.table-scroll',dialog));
    }
  }
  function trackSizes(wrap){
    const table=$('table',wrap);
    if(!table)return;
    if(table.classList.contains('has-setting')){
      table.style.setProperty('--setting-w',table.rows[0].cells[0].getBoundingClientRect().width+'px');
    }
    if(!wrap.closest('[data-bars=on]'))return;
    const cols=all('thead th.num',table);
    if(!cols.length)return;
    const minWidth=Math.min(...cols.map(col=>col.getBoundingClientRect().width));
    const size=Number.parseFloat(getComputedStyle(table).fontSize);
    table.style.setProperty('--track-w',Math.max(22,Math.min(158,Math.floor(minWidth - 4.35*size)))+'px');
  }
  // Throttle geometry work to visible tables only.
  const measure=wrap=>{
    const wide=wrap.scrollWidth-wrap.clientWidth>1;
    wrap.classList.toggle('more',wide && wrap.scrollLeft<wrap.scrollWidth-wrap.clientWidth-1);
    wrap.classList.toggle('moved',wrap.scrollLeft>1);
    if(wide || wrap.scrollHeight>wrap.clientHeight+1) {
      wrap.tabIndex=0;
      wrap.setAttribute('role','region');
      wrap.setAttribute('aria-label',wide?'表格，可左右滚动':'表格，可上下滚动');
    } else {
      wrap.removeAttribute('tabindex');
      wrap.removeAttribute('role');
      wrap.removeAttribute('aria-label');
    }
  };
  const sizeWatch = new ResizeObserver(entries=>{
    const wraps = new Set(entries.map(e=>e.target.closest('.table-scroll')));
    for(const w of wraps)if(w){measure(w);trackSizes(w)}
  });
  const inView=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries) {
      if(isIntersecting) {
        sizeWatch.observe(target);
        sizeWatch.observe(target.firstElementChild);
      } else {
        sizeWatch.unobserve(target);
        sizeWatch.unobserve(target.firstElementChild);
      }
    }
  },{rootMargin:'250px'});
  const refs=new Map(items.map(x=>[x.id,[]]));
  for (const a of all('.plate-ref',article)) refs.get(a.hash.slice(1))?.push(a);
  // Only cells displaced by spans need an explicit zero-based column.
  const columnOf=cell=>Number(cell.dataset.col ?? cell.cellIndex);
  const tableColumns=new WeakMap();
  function columnCells(table,i){
    let columns=tableColumns.get(table);
    if(!columns){
      columns=[];
      for(const row of table.rows) for(const cell of row.cells){
        if(cell.colSpan===1)(columns[columnOf(cell)]??=[]).push(cell);
      }
      tableColumns.set(table,columns);
    }
    return columns[i];
  }
  for(const item of items.filter(isTable)){
    const scroll=$('.table-scroll',item);
    const summary=all('thead th',item).find(x=>x.colSpan===1 && x.textContent.includes('综合'));
    if(summary) for(const c of columnCells($('table',item),columnOf(summary)))c.classList.add('summary');
    if($('.plate-bars',item)) setBars(item,false);
    inView.observe(scroll);
  }
  document.addEventListener('scroll',ev=>{
    const w=ev.target;
    if(w.classList?.contains('table-scroll')) measure(w);
  },{capture:true,passive:true});
  let tracked=null;
  function track(cell) {
    if (cell && (cell.colSpan!==1 || !cell.classList.contains('num'))) cell=null;
    const table=cell?.closest('table'), i=cell && columnOf(cell);
    if (tracked && tracked.table===table && tracked.i===i) return;
    if (tracked) {for(const c of tracked.cells)c.classList.remove('tracking');tracked=null}
    if (!cell) return;
    const cells=columnCells(table,i);
    for(const c of cells)c.classList.add('tracking');
    tracked={table,i,cells};
  }
  for(const area of [article,dialog]){
    area.addEventListener('pointerover',ev=>{
      const cell=ev.target.closest('.paper-table :is(th,td)');
      if(cell || tracked) track(cell);
    });
    area.addEventListener('pointerleave',()=>track(null));
  }

  // The menu links navigate in the paper. Inline references still open the viewer.
  const panel=$('#plate-menu'), index=$('#plate-index');
  let lastItem=null;
  if(panel && index) {
    const list=$('.plates-list',panel), input=$('#plate-query');
    const groups=[$('#figure-list'),$('#table-list')], buttons=[$('#menu-figs'),$('#menu-tabs')];
    const compact=s=>s.toLowerCase().replace(/[\s.·_–—-]/g,'');
    const rows=groups.map(group=>all('a',group).map(link=>{
      const block=document.getElementById(link.hash.slice(1));
      const section=$('h3',link.parentElement)?.textContent||'';
      const key=compact(link.textContent+section);
      return {link,block,key};
    }));
    const isOpen=()=>index.getAttribute('aria-expanded')==='true';
    let selected=rows[0].length?0:1;
    function position(){
      const edge=article.getBoundingClientRect().left;
      const margin=edge<315?10:14;
      const width=Math.max(216,Math.min(416,Math.floor(edge-margin*2)));
      const x=Math.min(index.getBoundingClientRect().left,edge-width-margin);
      panel.style.width=width+'px';
      panel.style.left=Math.max(margin,Math.round(x))+'px';
    }
    function show(n,center=false){
      selected=n;
      for(const [i,group] of groups.entries()){
        group.hidden=n!==i;
        pressed(buttons[i],n===i);
      }
      const current=rows[n].find(r=>!r.link.hidden && r.link.getAttribute('aria-current'));
      $('#plate-empty').hidden=rows[n].some(r=>!r.link.hidden);
      list.scrollTop=0;
      if(!n)for(const img of all('img[data-src]',groups[0])){
        img.loading='lazy';
        img.src=img.dataset.src;
        img.removeAttribute('data-src');
      }
      if(center && current) {
        const row=current.link;
        const y=row.getBoundingClientRect().top-list.getBoundingClientRect().top;
        if(y+row.offsetHeight>list.clientHeight)list.scrollTop=y-(list.clientHeight-row.offsetHeight)/2;
      }
    }
    function filter(){
      const query=compact(input.value);
      const number=query.match(/^(图|表|fig|tab)?(\d+)$/);
      const counts=rows.map((group,i)=>{
        let count=0;
        for(const {link,block,key} of group){
          const match=number ? (Number(block.id.split('-')[1])===Number(number[2]) &&
            (!number[1]||(i?['表','tab']:['图','fig']).includes(number[1]))) : key.includes(query);
          link.hidden=!match;
          if(match)count++;
        }
        $('span',buttons[i]).textContent=count;
        buttons[i].disabled=!count;
        return count;
      });
      for(const group of all('section',groups[1]))group.hidden=!$('a:not([hidden])',group);
      show(!counts[selected]&&counts[1-selected]?1-selected:selected);
    }
    function start(){
      index.setAttribute('aria-expanded','true');
      const at=document.elementFromPoint(innerWidth/2,Math.min(180,innerHeight*.3))?.closest('.paper-table-block,.paper-figure');
      const current=at||items.find(block=>'#'+block.id===location.hash);
      const hint=current||lastItem;
      if(hint)selected=Number(isTable(hint));
      if(location.hash==='#tables'&&rows[1].length)selected=1;
      if(location.hash==='#figures'&&rows[0].length)selected=0;
      if(input.value){input.value='';filter()}
      for(const group of rows)for(const {link,block} of group){
        if(block===current)link.setAttribute('aria-current','location');
        else link.removeAttribute('aria-current');
      }
      position();show(selected);
    }
    const native=typeof panel.showPopover==='function';
    function opened(){
      show(selected,true);
      input.focus({preventScroll:true});
    }
    function close(){
      if(native)panel.hidePopover();
      else {panel.hidden=true;index.setAttribute('aria-expanded','false')}
    }
    if(native){
      panel.addEventListener('beforetoggle',e=>{
        if(e.newState==='open')start();
        else index.setAttribute('aria-expanded','false');
      });
      panel.addEventListener('toggle',e=>{if(e.newState==='open')opened()});
    }else{
      panel.hidden=true;
      index.onclick=()=>{
        if(isOpen())close();
        else {start();panel.hidden=false;opened()}
      };
      document.addEventListener('pointerdown',e=>{
        if(isOpen()&&!panel.contains(e.target)&&!index.contains(e.target))close();
      });
    }
    buttons.forEach((btn,i)=>btn.onclick=()=>show(i));
    input.oninput=filter;
    $('#menu-close').onclick=()=>{close();index.focus({preventScroll:true})};
    panel.addEventListener('click',e=>{
      const link=e.target.closest('a');
      if(!link||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
      lastItem=document.getElementById(link.hash.slice(1));
      close();
    });
    window.addEventListener('resize',()=>{if(isOpen())position()});
    document.addEventListener('keydown',e=>{
      if(!isOpen()||e.isComposing||e.altKey||e.ctrlKey||e.metaKey)return;
      if(e.key==='Escape'){
        e.preventDefault();e.stopPropagation();close();index.focus({preventScroll:true});return;
      }
      if(!panel.contains(e.target))return;
      if(e.key==='Enter'&&e.target===input){
        e.preventDefault();$('a:not([hidden])',groups[selected])?.click();return;
      }
      if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;
      e.preventDefault();
      const matches=all('a:not([hidden])',groups[selected]);
      const i=matches.indexOf(e.target);
      const next=e.key==='ArrowDown'?matches[Math.min(i+1,matches.length-1)]:matches[i-1];
      (next||input).focus({preventScroll:true});
      next?.scrollIntoView({block:'nearest'});
    },true);
    function direct(){
      if(!['#figures','#tables'].includes(location.hash)||dialog.open)return;
      if(isOpen())show(location.hash==='#tables'&&rows[1].length?1:rows[0].length?0:1,true);
      else if(native)panel.showPopover();
      else index.click();
      history.replaceState(history.state,'',location.pathname+location.search);
    }
    window.addEventListener('hashchange',direct);
    if(location.hash==='#figures'||location.hash==='#tables')window.addEventListener('load',direct,{once:true});
  }


  // All preview content lives outside the article. Text offsets and stored annotations stay independent.
  function copy(node){
    const dup=node.cloneNode(true);
    for(const marked of all('mark.hl-mark',dup))marked.replaceWith(...marked.childNodes);
    for(const el of [dup,...all('[id],[data-note-id],[tabindex],[aria-labelledby],[aria-describedby]',dup)]){
      for(const a of ['id','data-note-id','tabindex','aria-labelledby','aria-describedby'])el.removeAttribute(a);
    }
    for (const a of all('a',dup)){
      a.removeAttribute('aria-haspopup');
      a.removeAttribute('href');
      a.removeAttribute('class');
    }
    for (const el of all('.tracking',dup))el.classList.remove('tracking');
    return dup;
  }
  let state=null;
  const on=ev=>!ev.defaultPrevented && ev.button===0 && !ev.altKey&&!ev.shiftKey&&!ev.ctrlKey&&!ev.metaKey && getSelection().isCollapsed;
  article.addEventListener('click',ev=>{
    const a=ev.target.closest('.plate-ref');
    const img=ev.target.closest('.paper-figure > img:not([data-no-preview]), .paper-figure .fig-grid > div > img:not([data-no-preview])');
    const btn=ev.target.closest('.plate-open,.plate-bars');
    if(!a&&!img&&!btn)return;
    const block=a?document.getElementById(a.hash.slice(1)):ev.target.closest('figure,.paper-table-block');
    if(!items.includes(block))return;
    if(btn?.classList.contains('plate-bars')){
      setBars(block,block.dataset.bars!=='on');
      trackSizes($('.table-scroll',block));return;
    }
    if (!on(ev) || ev.target.closest('mark.hl-mark'))return;
    ev.preventDefault();
    open(block,a||img||btn);
  });
  function contextPart(ref){return ref.closest('p,.plate-desc,.plate-title,li')||ref.parentElement}
  function showContext(){
    const {references,refIndex}=state;
    const ref=references[refIndex];
    if(!ref)return;
    window.paperNavigation?.typeset?.(ref);
    const source=contextPart(ref), dup=copy(source);
    const links=all('a',source), selected=all('a',dup)[links.indexOf(ref)];
    selected?.classList.add('focus-ref');
    $('#source-text').replaceChildren(...dup.childNodes);
    $('#source-index').textContent=`${refIndex+1} / ${references.length}`;
    $('#prev-source').disabled=refIndex===0;
    $('#next-source').disabled=refIndex===references.length-1;
    $('#source-pick').hidden=references.length<2;
    const pane=$('#source-text');
    pane.scrollTop=0;
    if(selected && selected.offsetTop>pane.clientHeight*.55) pane.scrollTop=selected.offsetTop-pane.clientHeight*.36;
    $('#jump-source').onclick=()=>backTo(ref);
  }
  function backTo(node){
    window.paperNavigation?.reveal(node);
    state.skipFocus=true;
    dialog.close();
    node.scrollIntoView({block:'center',behavior:'instant'});
    node.focus({preventScroll:true});
  }
  function side(visible) {
    dialog.classList.toggle('with-source',visible);
    $('#source-pane').hidden=!visible;
    pressed($('#view-side'),visible);
    if(visible)showContext();
  }
  function buildViewer(){
    const {block,table,photos,references}=state;
    const hasBars=$('.plate-bars',block);
    dialog.className='viewer '+(table?'v-table':'v-fig');
    dialog.dataset.bars=block.dataset.bars||'off';
    dialog.innerHTML=`<header class="view-top">
      <strong class="plate-no" id="view-label"></strong><h2 id="view-name"></h2>
      <div class="view-actions">
      ${control('view-bars','bars','显示或隐藏百分比数据条','数据条')}
      ${control('view-side','side','显示或收起引用段落','对照原文')}
      <span class="view-sep"></span>${control('close-lightbox','close','关闭（Esc）')}</div>
    </header>
    <div class="viewer-body"><section class="plate-stage" aria-label="图表">
      ${table?'<div class="table-scroll"></div>':`<div id="photo-area" tabindex="0" role="region" aria-label="图片，放大后可拖动或用方向键平移"><img id="lightbox-img" draggable="false" alt=""></div>
      <div id="photo-tools">
        <div class="photo-name"></div>
        <div id="photo-pick">${control('prev-image','prev','上一幅（←）')}<output id="photo-ix"></output>${control('next-image','next','下一幅（→）')}</div>
        <div class="zoom-set">${control('shrink','minus','缩小（−）')}<button id="zoom-read" title="原始尺寸（1）"></button>${control('grow','plus','放大（+）')}<span class="view-sep"></span>${control('fit','fit','适应窗口（0）','适应')}</div>
      </div>`}
      <div class="view-description"></div>
    </section><aside id="source-pane"><header><strong>引用段落</strong>
      <div id="source-pick">${control('prev-source','prev','上一处引用')}<output id="source-index"></output>${control('next-source','next','下一处引用')}</div></header>
      <div id="source-text" tabindex="0"></div>
      <footer>${control('jump-source','jump','定位到这段正文','定位到正文')}</footer></aside></div>`;
    $('#view-label').textContent=label(block);
    $('#view-name').textContent=title(block);
    $('#close-lightbox').onclick=()=>dialog.close();
    $('#close-lightbox').autofocus=true;
    $('#view-bars').hidden=!hasBars;
    $('#view-side').hidden=!references.length;
    $('#view-side').onclick=()=>side($('#source-pane').hidden);
    $('#prev-source').onclick=()=>{state.refIndex--;showContext()};
    $('#next-source').onclick=()=>{state.refIndex++;showContext()};
    if(hasBars){
      pressed($('#view-bars'),block.dataset.bars==='on');
      $('#view-bars').onclick=()=>{
        setBars(block,block.dataset.bars!=='on');
        trackSizes($('.table-scroll',block));
      };
    }
    if(table){
      const duplicate=copy($('table',block));
      duplicate.setAttribute('aria-labelledby','view-label view-name');
      $('.table-scroll',dialog).append(duplicate);
    }else{
      $('#photo-pick').hidden=photos.length<=1;
      if(photos.length>1){
        const strip=document.createElement('div');
        strip.className='photo-strip';
        strip.setAttribute('role','group');
        strip.setAttribute('aria-label','切换子图');
        photos.forEach((img,i)=>{
          const btn=document.createElement('button');
          btn.type='button';
          btn.title='第 '+(i+1)+' 幅';
          btn.setAttribute('aria-label',btn.title);
          const thumb=new Image();
          thumb.alt='';thumb.decoding='async';thumb.loading='lazy';thumb.fetchPriority='low';
          thumb.src=img.currentSrc||img.src;
          btn.append(thumb);
          btn.onclick=()=>photo(i-state.photoIndex);
          strip.append(btn);
        });
        $('#photo-tools').before(strip);
      }
      $('#prev-image').onclick=()=>photo(-1);
      $('#next-image').onclick=()=>photo(1);
      $('#grow').onclick=()=>zoom(1.25);
      $('#shrink').onclick=()=>zoom(.8);
      $('#fit').onclick=()=>sizePhoto(true);
      $('#zoom-read').onclick=()=>zoom(1/state.scale);
      enableDrag();
    }
    const desc=$('.plate-desc',block),note=$('.view-description',dialog);
    if(desc){
      note.append(...copy(desc).childNodes);
      if(!table)note.tabIndex=0;
    }else note.hidden=true;
  }

  const stageResize=new ResizeObserver(()=>{
    if(!dialog.open||!state)return;
    if(state.table){
      const wrap=$('.table-scroll',dialog);measure(wrap);trackSizes(wrap);
    }
    else sizePhoto(state.fit);
  });
  function open(block,trigger){
    if(dialog.open)return;
    lastItem=block;
    window.paperNavigation?.typeset?.(block);
    const references=refs.get(block.id)||[],photos=all(':scope > img:not([data-no-preview]), .fig-grid > div > img:not([data-no-preview])',block);
    const refIndex=Math.max(0,references.indexOf(trigger));
    const focus=trigger.matches('img')?$('.plate-open',block):trigger;
    state={block,table:isTable(block),trigger:focus,references,refIndex,photos,photoIndex:Math.max(0,photos.indexOf(trigger))};
    buildViewer();
    const inline=trigger.matches('a.plate-ref');
    const useSide=references.length>0 && (inline||state.table&&innerWidth>1180&&$('thead tr',block)?.cells.length<8);
    if(inline) focus.focus({preventScroll:true});
    dialog.show();
    $('#close-lightbox').focus({preventScroll:true});
    side(useSide);
    if(!state.table)photo(0);
    stageResize.observe(state.table?$('.table-scroll',dialog):$('#photo-area'));
  }
  function photo(delta){
    const {photoIndex,photos}=state;
    const pos=photoIndex+delta;
    if(pos<0||pos>=photos.length)return;
    const img=photos[pos], full=$('#lightbox-img');
    state.photoIndex=pos;
    state.w=Number(img.getAttribute('width'))||img.naturalWidth;
    state.h=Number(img.getAttribute('height'))||img.naturalHeight;
    full.alt=img.alt+' · '+(pos+1);
    full.src=img.currentSrc||img.src;
    $('#photo-ix').textContent=(pos+1)+' / '+photos.length;
    $('#prev-image').disabled=pos===0;
    $('#next-image').disabled=pos===photos.length-1;
    const grid=img.closest('.fig-grid');
    let row=grid?.previousElementSibling;
    while(row && !row.classList.contains('fig-row-label'))row=row.previousElementSibling;
    const sub=grid && $('.fig-subcap,.fig-cell-head',img.parentElement);
    const thumbs=all('.photo-strip button');
    if(thumbs.length){
      const strip=$('.photo-strip');
      const wasFocused=strip.contains(document.activeElement);
      thumbs.forEach((item,i)=>{pressed(item,i===pos);item.tabIndex=i===pos?0:-1});
      if(wasFocused)thumbs[pos].focus({preventScroll:true});
      const a=thumbs[pos].getBoundingClientRect(),b=strip.getBoundingClientRect();
      if(a.left<b.left||a.right>b.right)strip.scrollLeft+=a.left-b.left+(a.width-b.width)/2;
    }
    const name=[row,sub].filter(Boolean).map(e=>e.textContent.trim()).join(' · ');
    const heading=$('.photo-name');heading.replaceChildren();
    if(row)heading.append(row.textContent.trim());
    if(sub)heading.append(row?' · ':'',...copy(sub).childNodes);
    if(!name && grid){
      const rowNo=all('.fig-grid',state.block).indexOf(grid)+1;
      const colNo=all('img',grid).indexOf(img)+1;
      heading.textContent='第 '+rowNo+' 行 · 第 '+colNo+' 幅';
    }
    $('.photo-name').title=name;
    sizePhoto(true);
  }
  function sizePhoto(fit){
    const area=$('#photo-area');
    const {w,h}=state;
    state.fit=fit;
    state.fitted=Math.min(1.5,(area.clientWidth-8)/w,(area.clientHeight-8)/h);
    state.minimum=Math.min(1,state.fitted);
    if(fit)state.scale=state.fitted;
    state.scale=Math.max(state.minimum,Math.min(4,state.scale));
    const full=$('#lightbox-img');
    full.style.width=Math.round(w*state.scale)+'px';
    full.style.height=Math.round(h*state.scale)+'px';
    $('#zoom-read').textContent=Math.round(state.scale*100)+'%';
    $('#shrink').disabled=state.scale<=state.minimum+.0001;
    $('#grow').disabled=state.scale>=4;
    area.classList.toggle('enlarged',state.scale>state.fitted+.0001);
    if(fit){area.scrollLeft=0;area.scrollTop=0}
  }
  function zoom(factor,x,y){
    const area=$('#photo-area'),img=$('#lightbox-img'), r=img.getBoundingClientRect();
    const ar=area.getBoundingClientRect();
    x??=ar.left+area.clientWidth/2;
    y??=ar.top+area.clientHeight/2;
    const u=(x-r.left)/r.width,v=(y-r.top)/r.height;
    state.scale*=factor;
    sizePhoto(state.fitted<=1 && state.scale<=state.minimum);
    const next=img.getBoundingClientRect();
    area.scrollLeft+=next.left+u*next.width-x;
    area.scrollTop+=next.top+v*next.height-y;
  }
  function enableDrag(){
    const area=$('#photo-area');
    let drag=null;
    area.onpointerdown=e=>{
      if(e.button!==0||e.target.id!=='lightbox-img')return;
      drag={x:e.clientX,y:e.clientY,sx:area.scrollLeft,sy:area.scrollTop,moved:false};
      area.setPointerCapture(e.pointerId);
    };
    area.onpointermove=e=>{
      if(!drag)return;
      const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
      if(Math.abs(dx)+Math.abs(dy)>4)drag.moved=true;
      if(!drag.moved)return;
      area.scrollLeft=drag.sx-dx;area.scrollTop=drag.sy-dy;
    };
    area.onpointerup=e=>{
      if(drag&&!drag.moved) {
        if(state.scale>state.fitted+.0001) sizePhoto(true);
        else zoom(Math.max(1.7,1/state.scale),e.clientX,e.clientY);
      }
      drag=null;
    };
    area.onlostpointercapture=()=>{drag=null};
  }
  dialog.addEventListener('keydown',ev=>{
    if(state.table||ev.altKey||ev.ctrlKey||ev.metaKey)return;
    let key=ev.key;
    if(['ArrowLeft','ArrowRight'].includes(key) && state.photos.length>1 && (state.fit || ev.target.id!=='photo-area')) {
      ev.preventDefault();photo(key==='ArrowLeft'?-1:1);
    } else if(['+','=','-','0','1'].includes(key)) {
      ev.preventDefault();
      if(key==='0')sizePhoto(true);
      else zoom(key==='1'?1/state.scale:key==='-'?.8:1.25);
    }
  });
  // Native showModal() changes inertness throughout the entire math-heavy article.
  // Keep this fixed dialog isolated with a backdrop, scroll lock and local focus cycle.
  dialog.setAttribute('aria-modal','true');
  const shade=document.createElement('div');
  shade.className='plate-shade';
  shade.setAttribute('aria-hidden','true');
  dialog.after(shade);
  shade.addEventListener('pointerdown',ev=>ev.preventDefault());
  shade.addEventListener('click',()=>dialog.close());
  document.addEventListener('focusin',ev=>{
    if(dialog.open && !dialog.contains(ev.target))$('#close-lightbox').focus({preventScroll:true});
  },true);
  document.addEventListener('keydown',ev=>{
    if(!dialog.open)return;
    if(ev.key==='Escape'){
      ev.preventDefault();ev.stopPropagation();dialog.close();
    }else if(ev.key==='Tab'){
      const stops=all('button:not(:disabled),[tabindex="0"]',dialog)
        .filter(el=>el.tabIndex>=0&&el.getClientRects().length);
      const current=stops.indexOf(document.activeElement);
      if(current<0 || (ev.shiftKey ? current===0 : current===stops.length-1)){
        ev.preventDefault();
        (ev.shiftKey?stops.at(-1):stops[0])?.focus({preventScroll:true});
      }
    }
  },true);
  dialog.addEventListener('close',()=>{
    if(dialog.open)return;
    stageResize.disconnect();
    track(null);dialog.replaceChildren();
    if(state?.trigger && !state.skipFocus)state.trigger.focus({preventScroll:true});
    state=null;
  });
})();
