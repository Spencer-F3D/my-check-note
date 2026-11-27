const {spawn}=require('child_process');
const fs=require('fs'),os=require('os'),path=require('path');
const CHROME='C:/Users/user/AppData/Local/ms-playwright/chromium-1254/chrome-win64/chrome.exe';
const PAGE='file:///'+path.resolve(__dirname,'..','..','index.html').replace(/\\/g,'/');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
  const ud=fs.mkdtempSync(path.join(os.tmpdir(),'cdp-'));
  const c=spawn(CHROME,['--headless=new','--remote-debugging-port=9363',`--user-data-dir=${ud}`,'--no-first-run','--disable-gpu','about:blank'],{stdio:'ignore'});
  let t=null;
  for(let i=0;i<60;i++){try{const l=await fetch('http://127.0.0.1:9363/json/list').then(r=>r.json());t=l.find(x=>x.type==='page');if(t)break;}catch(e){}await sleep(250);}
  const ws=new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res,rej)=>{ws.onopen=res;ws.onerror=()=>rej(new Error('ws'))});
  let id=0;const pend=new Map();
  ws.onmessage=ev=>{const m=JSON.parse(ev.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);}};
  const send=(m,p={})=>new Promise((res,rej)=>{const mid=++id;pend.set(mid,{res,rej});ws.send(JSON.stringify({id:mid,method:m,params:p}));setTimeout(()=>{if(pend.has(mid)){pend.delete(mid);rej(new Error('TIMEOUT '+m))}},20000)});
  const ev=async e=>{const r=await send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
  await send('Page.enable');await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await send('Page.addScriptToEvaluateOnNewDocument',{source:`window.alert=()=>{};window.confirm=()=>true;`});
  await send('Page.navigate',{url:PAGE});await sleep(1200);

  // ---- contrast: walk text nodes, compute effective fg/bg, ratio
  const contrast=await ev(`
    (()=>{
      const lum=c=>{const f=v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)};
        return 0.2126*f(c[0])+0.7152*f(c[1])+0.0722*f(c[2])};
      const parse=s=>{const m=s.match(/rgba?\\(([^)]+)\\)/);if(!m)return null;
        const p=m[1].split(',').map(x=>parseFloat(x));return {c:[p[0],p[1],p[2]],a:p.length>3?p[3]:1}};
      const bgOf=el=>{let n=el;while(n&&n!==document.documentElement){const b=parse(getComputedStyle(n).backgroundColor);
        if(b&&b.a>0.5)return b.c;n=n.parentElement}return [255,255,255]};
      const out=[];
      const els=document.querySelectorAll('body *');
      for(const el of els){
        const own=Array.from(el.childNodes).some(n=>n.nodeType===3&&n.textContent.trim());
        if(!own)continue;
        const cs=getComputedStyle(el);
        if(cs.visibility==='hidden'||cs.display==='none')continue;
        if(parseFloat(cs.opacity)===0)continue;
        const r=el.getBoundingClientRect();
        if(r.width===0||r.height===0)continue;
        const fg=parse(cs.color); if(!fg)continue;
        // skip sr-only
        if(r.width<=1&&r.height<=1)continue;
        const bg=bgOf(el);
        const L1=lum(fg.c),L2=lum(bg);
        const ratio=(Math.max(L1,L2)+0.05)/(Math.min(L1,L2)+0.05);
        const size=parseFloat(cs.fontSize);
        const bold=parseInt(cs.fontWeight,10)>=700;
        const large=(size>=24)||(size>=18.66&&bold);
        const need=large?3:4.5;
        if(ratio<need) out.push({txt:el.textContent.trim().slice(0,24),
          cls:el.className||el.tagName,ratio:+ratio.toFixed(2),need,size,fg:cs.color,bg:'rgb('+bg.join(',')+')'});
      }
      return out;
    })()`);
  let fails=0;
  console.log((contrast.length===0?'PASS  ':'FAIL  ')+'WCAG AA contrast on all visible text  [violations='+contrast.length+']');
  if(contrast.length){fails++;console.log(JSON.stringify(contrast.slice(0,10),null,1));}

  // ---- drag latency with 60 cards
  await ev(`
    (()=>{
      const st=['todo','inProgress','done'],pr=['high','medium','low'];
      const cards=[];
      for(let i=0;i<60;i++)cards.push({id:'p'+i,title:'效能任務 '+i,dueDate:'2026-11-2'+(i%9+1),
        priority:pr[i%3],tags:['標籤'+(i%5)],notes:'備註 '+i,status:st[i%3],
        createdAt:Date.now(),updatedAt:Date.now()});
      localStorage.setItem('weeklyTaskBoard',JSON.stringify({cards,wipLimit:25,initialized:true,version:2}));
    })()`);
  await send('Page.navigate',{url:PAGE});await sleep(1500);
  const loaded=await ev(`APP_STATE.cards.length`);
  console.log((loaded===60?'PASS  ':'FAIL  ')+'60 cards seeded  [n='+loaded+']');
  if(loaded!==60)fails++;

  const drag=await ev(`
    (()=>{
      const card=document.querySelector('#list-todo .card');
      const list=document.getElementById('list-inProgress');
      const dt=new DataTransfer();
      const t0=performance.now();
      card.dispatchEvent(new DragEvent('dragstart',{bubbles:true,cancelable:true,dataTransfer:dt}));
      const t1=performance.now();
      list.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:dt}));
      const t2=performance.now();
      list.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));
      const t3=performance.now();
      return {dragstart:+(t1-t0).toFixed(2),dragover:+(t2-t1).toFixed(2),drop:+(t3-t2).toFixed(2)};
    })()`);
  console.log((drag.drop<50?'PASS  ':'FAIL  ')+'drag latency under 50ms with 60 cards  [drop='+drag.drop+'ms]');
  if(drag.drop>=50)fails++;

  // keyboard flow with 60 cards
  const kb=await ev(`
    (()=>{
      const card=document.querySelector('#list-todo .card');
      card.focus();
      const t0=performance.now();
      document.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));
      const t1=performance.now();
      return {ms:+(t1-t0).toFixed(2),status:APP_STATE.cards.find(c=>c.id===card.dataset.cardId).status};
    })()`);
  console.log((kb.ms<50?'PASS  ':'FAIL  ')+'keyboard move under 50ms with 60 cards  [ms='+kb.ms+']');
  if(kb.ms>=50)fails++;

  // aria sanity
  const aria=await ev(`
    (()=>{
      const r={};
      r.liveRegion=!!document.getElementById('liveRegion');
      r.live=(document.getElementById('liveRegion')||{}).getAttribute&&document.getElementById('liveRegion').getAttribute('aria-live');
      r.cardsHaveRole=document.querySelectorAll('[role="listitem"], .card[role]').length;
      r.cardTabIndex=document.querySelector('.card')?document.querySelector('.card').tabIndex:null;
      r.cardAriaLabel=document.querySelector('.card')?document.querySelector('.card').getAttribute('aria-label'):null;
      r.listsRole=Array.from(document.querySelectorAll('.card-list')).map(l=>l.getAttribute('role'));
      r.columns=Array.from(document.querySelectorAll('.column')).map(c=>c.getAttribute('aria-labelledby')||c.getAttribute('aria-label'));
      r.inputsLabelled=Array.from(document.querySelectorAll('input,select,textarea')).filter(i=>{
        return !!(i.getAttribute('aria-label')||i.getAttribute('aria-labelledby')||i.labels&&i.labels.length)}).length;
      r.inputsTotal=document.querySelectorAll('input,select,textarea').length;
      return r;
    })()`);
  console.log((aria.liveRegion&&aria.live==='polite'?'PASS  ':'FAIL  ')+'live region polite  [live='+aria.live+']');
  if(!(aria.liveRegion&&aria.live==='polite'))fails++;
  console.log((aria.cardsHaveRole===60?'PASS  ':'FAIL  ')+'every card exposed as list item  [n='+aria.cardsHaveRole+']');
  if(aria.cardsHaveRole!==60)fails++;
  console.log((aria.listsRole.every(r=>r==='list')?'PASS  ':'FAIL  ')+'columns expose role=list  ['+aria.listsRole.join(',')+']');
  if(!aria.listsRole.every(r=>r==='list'))fails++;
  const named=aria.columns.filter(Boolean).length;
  console.log((named===3?'PASS  ':'FAIL  ')+'every column has an accessible name  [named='+named+'/3]');
  if(named!==3)fails++;
  console.log((aria.inputsLabelled===aria.inputsTotal-1?'PASS  ':'FAIL  ')+'all controls labelled (hidden field exempt)  ['+aria.inputsLabelled+'/'+(aria.inputsTotal-1)+']');
  if(aria.inputsLabelled!==aria.inputsTotal-1)fails++;

  console.log('');
  console.log('TOTAL failures: '+fails);
  ws.close();c.kill();process.exit(fails===0?0:1);
})().catch(e=>{console.log('HARNESS ERROR:',e.message);process.exit(2)});
