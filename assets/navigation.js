(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const article = $('paper-content');
  const refs = $('sec-references'), refsBtn = $('refs-toggle');
  const appsBtn = $('apps-toggle'), apps = Array.from(article.querySelectorAll('.app-toggle'));
  const expanded = btn => btn.getAttribute('aria-expanded')==='true';
  const fold = (el,open) => open ? el.removeAttribute('hidden') : el.setAttribute('hidden','until-found');
  const notify = () => article.dispatchEvent(new Event('paperfold'));
  const hiddenRefs = Array.from(article.querySelectorAll('.bib-item:not([data-rank])'));
  if('onbeforematch' in document)article.classList.add('find-in-folds');
  function setRefs(open) {
    if (!refsBtn) return;
    refsBtn.setAttribute('aria-expanded', String(open));
    refsBtn.textContent = open?'收起书目':'展开全部 '+refs.dataset.count+' 篇';
    (open?refs.querySelector('h2'):refs).append(refsBtn);
    refs.classList.toggle('show-all',open);
    for (const row of hiddenRefs) fold(row,open);
  }
  if (refsBtn) refsBtn.onclick = () => {
    const was=expanded(refsBtn);
    setRefs(!was);
    notify();
    refs.scrollIntoView({block:'start'});
    refsBtn.focus({preventScroll:true});
  };
  function setApp(btn,open) {
    btn.setAttribute('aria-expanded',String(open));
    fold($(btn.getAttribute('aria-controls')),open);
    const heading=btn.closest('h2');
    heading.classList.toggle('opened',open);
    btn.setAttribute('aria-label',(open?'收起附录 ':'展开附录 ')+heading.id.slice(4));
  }
  function appStatus(){
    const open=apps.every(expanded);
    appsBtn.textContent=open?'全部收起':'全部展开';
    appsBtn.setAttribute('aria-expanded',String(open));
  }
  if (appsBtn) {
    appsBtn.onclick=()=>{
      const open=!apps.every(expanded);
      for(const btn of apps)setApp(btn,open);
      appStatus();notify();
    };
    for (const btn of apps) {
      const heading=btn.closest('h2');
      heading.addEventListener('click',ev=>{
        if(ev.target.closest('a,mark')||(!getSelection().isCollapsed && !ev.target.closest('button')))return;
        const oldY=heading.getBoundingClientRect().top;
        setApp(btn,!expanded(btn));appStatus();notify();
        const delta=heading.getBoundingClientRect().top-oldY;
        if(Math.abs(delta)>1 && oldY>60)scrollBy(0,delta);
      });
    }
  }
  function reveal(node) {
    if(!node)return;
    let changed=false;
    const group=node.closest('.app-body');
    const heading=node.closest('.app-title') || group?.previousElementSibling;
    const btn=heading?.querySelector('.app-toggle');
    if(btn&&!expanded(btn)) {
      setApp(btn,true);appStatus();changed=true;
    }
    const bib=node.closest('.bib-item');
    if(bib&&refsBtn&&!expanded(refsBtn)&&(!bib.dataset.rank||node.matches('mark'))) {
      setRefs(true);changed=true;
    }
    if(changed)notify();
    return changed;
  }
  const target=hash=>{try{return $(decodeURIComponent(hash.slice(1)))}catch{return null}};
  window.paperNavigation={reveal,target};
  document.addEventListener('beforematch',e=>reveal(e.target));
  document.addEventListener('click',ev=>{
    const link=ev.target.closest('a[href^="#"]');
    if(!link||ev.defaultPrevented||ev.ctrlKey||ev.altKey||ev.metaKey||ev.shiftKey||ev.button!==0)return;
    reveal(target(link.hash));
  });
  window.addEventListener('hashchange',()=>{
    const node=target(location.hash);
    if(reveal(node))node.scrollIntoView({block:'start'});
  });
  // Save a block and its position in the viewport. A page percentage drifts
  // when the measure changes or the reader opens a long appendix.
  const key='papers:position:v1:'+document.body.dataset.paperId;
  const blocks='#paper-content > [id],.app-body > [id],.app-title[id],.bib-item[id]';
  const line=150;
  function readingBlock() {
    const box=article.getBoundingClientRect(), x=box.left+box.width/2;
    // Probe the next line too, in case the reading line falls in a gap.
    for(const y of [line,line+44,line-40]) {
      for(const el of document.elementsFromPoint(x,y)) {
        const node=el.closest(blocks);
        if(node && node!==refs && node.id!=='appendices')return node;
      }
    }
    return null;
  }
  let lastY=0, timer;
  function savePosition() {
    clearTimeout(timer);
    if(scrollY===lastY)return;
    lastY=scrollY;
    try {
      if(scrollY<=1) {
        localStorage.removeItem(key);
        return;
      }
      const node=readingBlock(), rect=node?.getBoundingClientRect();
      const position={y:scrollY,id:node?.id,top:rect?.top,height:rect?.height,hash:location.hash};
      if(refs?.classList.contains('show-all') && refs.contains(node))position.refs=true;
      // Keep just the appendices being read, even after "expand all".
      const group=node?.closest('.app-body');
      position.apps=apps.filter(btn=>{
        if(!expanded(btn))return false;
        if(group?.id===btn.getAttribute('aria-controls'))return true;
        const r=btn.getBoundingClientRect();
        return r.bottom>0 && r.top<innerHeight;
      }).map(btn=>btn.getAttribute('aria-controls'));
      localStorage.setItem(key,JSON.stringify(position));
    } catch {} // Storage can be disabled or full. Reading still works.
  }
  function restorePosition() {
    const type=performance.getEntriesByType('navigation')[0]?.type;
    if(location.hash && type!=='reload')return;
    let position;
    try {position=JSON.parse(localStorage.getItem(key))} catch {return}
    if(!(Number.isFinite(position?.y) && position.y>0))return;
    if(location.hash && location.hash!==position.hash)return;
    const node=position.id && $(position.id);
    if(position.id && (!node?.matches(blocks) || !article.contains(node) ||
        !Number.isFinite(position.top) || !Number.isFinite(position.height)))return;
    // navigation.js runs before math and annotations. Open the relevant
    // containers now so the first layout includes their actual content.
    if(position.refs && refs?.contains(node))setRefs(true);
    for(const btn of apps) {
      const id=btn.getAttribute('aria-controls');
      if($(id).contains(node) || (Array.isArray(position.apps) && position.apps.includes(id)))setApp(btn,true);
    }
    if(appsBtn)appStatus();
    const controller=new AbortController();
    const stop=()=>controller.abort();
    const options={signal:controller.signal,passive:true,capture:true};
    for(const event of ['wheel','pointerdown','keydown','hashchange','pagehide'])addEventListener(event,stop,options);
    function align() {
      if(controller.signal.aborted)return;
      let y=position.y;
      if(node) {
        const rect=node.getBoundingClientRect();
        const offset=line-position.top;
        const scale=offset>0 && offset<position.height ? rect.height/position.height : 1;
        y=scrollY+rect.top+offset*scale-line;
      }
      if(Math.abs(scrollY-y)>0.5)scrollTo({top:y,behavior:'instant'});
      lastY=scrollY;
    }
    document.addEventListener('DOMContentLoaded',()=>{
      align();
      document.fonts.ready.then(align);
      setTimeout(stop,1800);
    },options);
    addEventListener('pageshow',e=>{if(!e.persisted)align()},options);
    return true;
  }
  const initial=restorePosition()?null:target(location.hash);
  // A fresh link bypasses the old position. Returning straight to the top
  // must clear that record even before the first debounced save.
  if(initial)lastY=null;
  if(reveal(initial))window.addEventListener('load',()=>{
    if(initial===target(location.hash))initial.scrollIntoView({block:'start'});
  },{once:true});
  // Avoid layout reads and synchronous storage writes during a scroll.
  function queueSave() {
    clearTimeout(timer);
    timer=setTimeout(savePosition,350);
  }
  addEventListener('scroll',queueSave,{passive:true});
  article.addEventListener('paperfold',()=>{
    // Closing the open chapter can change the visible text without a scroll.
    if(scrollY>1){lastY=null;queueSave()}
  });
  addEventListener('pagehide',savePosition);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)savePosition()});
})();
