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
  const initial=target(location.hash);
  if(reveal(initial))window.addEventListener('load',()=>{
    if(initial===target(location.hash))initial.scrollIntoView({block:'start'});
  },{once:true});
})();
