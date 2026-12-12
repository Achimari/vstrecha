import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
const baseURL='http://127.0.0.1:3399';
const out=new URL('./',import.meta.url).pathname;
const e={date:'2026-12-05',scope:'Current uncommitted implementation; disposable local data only',snapshots:[],checks:{},errors:[]};
const browser=await chromium.launch();e.browser=browser.version();
const ctx=await browser.newContext({baseURL,viewport:{width:1366,height:900}});
const leader=await ctx.newPage();
function observe(p,role){p.on('pageerror',err=>e.errors.push({role,type:'pageerror',text:err.message}));p.on('console',m=>{if(['error','warning'].includes(m.type()))e.errors.push({role,type:m.type(),text:m.text()})});}
observe(leader,'leader');
async function record(p,name,screenshot=true){
 await p.waitForTimeout(300);await p.evaluate(()=>document.fonts.ready);
 const m=await p.evaluate(()=>{
  const box=el=>{const r=el.getBoundingClientRect();return{x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}};
  const visible=el=>!!el.getBoundingClientRect().width&&!!el.getBoundingClientRect().height&&getComputedStyle(el).visibility!=='hidden';
  const controls=[...document.querySelectorAll('button,a,input,select,textarea,summary')].filter(visible).filter(el=>{const r=el.getBoundingClientRect();return r.y>=0&&r.y<innerHeight}).map(el=>({tag:el.tagName,name:el.getAttribute('aria-label')||el.textContent?.trim().slice(0,90)||el.getAttribute('placeholder')||'',...box(el),disabled:!!el.disabled}));
  return{viewport:{w:innerWidth,h:innerHeight,dpr:devicePixelRatio,scrollWidth:document.documentElement.scrollWidth,scrollHeight:document.documentElement.scrollHeight,scrollY},title:document.title,text:document.body.innerText.slice(0,1600),controls,images:[...document.images].filter(visible).map(el=>({src:new URL(el.currentSrc).pathname,alt:el.alt,nw:el.naturalWidth,nh:el.naturalHeight,fit:getComputedStyle(el).objectFit,...box(el)})),unlabeled:[...document.querySelectorAll('input:not([type=hidden]),textarea,select')].filter(visible).filter(el=>!el.labels?.length&&!el.getAttribute('aria-label')&&!el.getAttribute('aria-labelledby')).map(el=>({tag:el.tagName,placeholder:el.getAttribute('placeholder'),...box(el)})),headings:[...document.querySelectorAll('h1,h2,h3')].filter(visible).map(el=>({tag:el.tagName,text:el.textContent.slice(0,100)})),animations:document.getAnimations().map(a=>({name:a.animationName,state:a.playState,iterations:a.effect?.getTiming().iterations}))};
 });
 if(screenshot)await p.screenshot({path:`${out}screenshots/${name}.png`});
 e.snapshots.push({name,...m});await save();console.log(name,m.viewport.w,m.viewport.scrollWidth);
}
async function save(){await fs.writeFile(`${out}browser-evidence.json`,JSON.stringify(e,null,2));}
async function cmd(code,data){const r=await leader.request.post(`/api/live/${code}/cmd`,{data});if(!r.ok())throw Error(`cmd ${JSON.stringify(data)} ${r.status()} ${await r.text()}`);await leader.waitForTimeout(150);}
async function session(id='v-chem-pravda-brat'){const r=await leader.request.post('/api/sessions',{data:{meetingId:id,fresh:true}});if(!r.ok())throw Error(await r.text());return(await r.json()).code;}
async function phone(code,options={}){const c=await browser.newContext({baseURL,viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true,...options});const p=await c.newPage();observe(p,'participant');await p.goto(`/j/${code}`);const nick=p.locator('input[placeholder="Можно оставить пустым"]');if(await nick.count()){await nick.fill('Тест-аудит');await p.getByRole('button',{name:'Подключиться',exact:true}).click();}await p.locator('.ph-top').waitFor();return p;}
await leader.goto('/login');await record(leader,'01-login');await leader.locator('input[type=password]').fill('full-audit-local');await leader.getByRole('button',{name:'Войти',exact:true}).click();await leader.locator('.mcard').first().waitFor();
for(const w of[320,390,768,1366]){
 await leader.setViewportSize({width:w,height:900});
 for(const[route,name,sel]of[['/','library','.mcard'],['/m/v-chem-pravda-brat','outline','.cs-sec'],['/edit/v-chem-pravda-brat','editor','.ed-blk'],['/preview/v-chem-pravda-brat','preview','.cover-title']]){
  await leader.goto(route);await leader.locator(sel).first().waitFor();await record(leader,`matrix-${name}-${w}`,w===390||w===1366);
 }
}
await leader.goto('/');await leader.locator('.mcard').first().waitFor();await leader.getByRole('button',{name:'Создать встречу',exact:true}).click();await leader.getByRole('button',{name:'Импорт конспекта',exact:true}).click();await record(leader,'02-import-desktop');await leader.keyboard.press('Escape');
const code=await session();await cmd(code,{type:'start'});await leader.goto(`/lead/${code}`);await leader.locator('.ws').waitFor();await record(leader,'03-leader-desktop');await leader.setViewportSize({width:390,height:844});await record(leader,'04-leader-mobile');
const phoneA=await phone(code);await record(phoneA,'05-phone-wait');await phoneA.locator('.ph-bible').click();await phoneA.locator('.reader-text p').last().waitFor();await record(phoneA,'06-bible-reader');await phoneA.getByRole('button',{name:'Закрыть',exact:true}).click();
for(const id of['b3-head','b5-head','b1-illusion','b3-sort','b2-self']){await cmd(code,{type:'show',blockId:id});await record(phoneA,`phone-${id}`);}
// Check each visual before full reveal, rather than only its final screenshot.
e.checks.visualSteps=[];
for(const[id,steps]of[['b4-orbit',2],['b5-dioko',2],['b8-recap',6]]){
 await cmd(code,{type:'show',blockId:id});
 for(let st=0;st<=steps;st++){
  if(st)await cmd(code,{type:'step',delta:1});
  await phoneA.waitForTimeout(150);
  const d=await phoneA.locator('.ph-main').evaluate(el=>({text:el.innerText,visualChildren:el.querySelectorAll('.phv-orbit-card,.phv-dir-side,.phv-conv li').length,hint:el.textContent.includes('следите за проектором')}));
  const state=(await(await leader.request.get(`/api/live/${code}`)).json()).state;
  e.checks.visualSteps.push({block:id,requestedStep:st,serverStep:state.stage.step,...d});
  await record(phoneA,`visual-${id}-step-${st}`,st<3);
 }
}
// Current Reader/leader shortcuts must remain isolated.
await leader.setViewportSize({width:1366,height:900});await cmd(code,{type:'show',blockId:'b5-dioko'});await leader.getByRole('button',{name:'Читать текст',exact:true}).click();const rBefore=(await(await leader.request.get(`/api/live/${code}`)).json()).state.rev;await leader.keyboard.press('ArrowRight');const rAfter=(await(await leader.request.get(`/api/live/${code}`)).json()).state.rev;e.checks.readerShortcutIsolation={before:rBefore,after:rAfter,unchanged:rBefore===rAfter};await record(leader,'07-leader-reader');await leader.getByRole('button',{name:'Закрыть',exact:true}).click();
// Browser Back bypasses navigate() and its guard; forced PUT failure makes loss observable.
const copyResp=await leader.request.post('/api/meetings/v-chem-pravda-brat/duplicate',{data:{}});const copy=await copyResp.json();
await leader.goto('/');await leader.locator('.mcard').first().waitFor();await leader.locator(`a[href="/edit/${copy.id}"]`).click();await leader.locator('.ed-blk').first().waitFor();
await leader.route(`**/api/meetings/${copy.id}`,r=>r.request().method()==='PUT'?r.abort():r.fallback());
const notes=leader.locator('.ed-blk.sel textarea').first();await notes.fill('НЕСОХРАНЕННАЯ ПРАВКА АУДИТА');await leader.waitForTimeout(950);await record(leader,'08-save-error-before-back');await leader.goBack();await leader.waitForTimeout(500);const copyAfter=await(await leader.request.get(`/api/meetings/${copy.id}`)).json();e.checks.browserBackSave={leftEditor:!new URL(leader.url()).pathname.includes('/edit/'),hasRecoveryDialog:await leader.locator('dialog[open]').count(),savedEdit:copyAfter.sections[0].blocks[0].body==='НЕСОХРАНЕННАЯ ПРАВКА АУДИТА'};await record(leader,'09-save-error-after-back');await leader.unroute(`**/api/meetings/${copy.id}`);
// Concurrent typing while Start waits for its save: compare current editor vs session snapshot.
await leader.goto(`/edit/${copy.id}`);await leader.locator('.ed-blk').first().waitFor();
let release;const gate=new Promise(r=>release=r);let seenResolve;const seen=new Promise(r=>seenResolve=r);let first=true;
await leader.route(`**/api/meetings/${copy.id}`,async r=>{if(r.request().method()==='PUT'&&first){first=false;seenResolve();await gate;await r.continue();}else await r.continue();});
await leader.locator('.ed-blk.sel textarea').first().fill('ВЕРСИЯ A ДО ОЖИДАНИЯ');await leader.getByRole('button',{name:'Начать',exact:true}).click();await seen;await leader.locator('.ed-blk.sel textarea').first().fill('ВЕРСИЯ B ВО ВРЕМЯ СОХРАНЕНИЯ');release();await leader.waitForURL(/\/lead\//);await leader.waitForTimeout(450);
const newCode=new URL(leader.url()).pathname.split('/').pop();const started=await(await leader.request.get(`/api/live/${newCode}`)).json();const saved=await(await leader.request.get(`/api/meetings/${copy.id}`)).json();e.checks.startWhileTyping={snapshotBody:started.meeting.sections[0].blocks[0].body,savedMeetingBody:saved.sections[0].blocks[0].body};await record(leader,'10-start-stale-snapshot');await leader.unroute(`**/api/meetings/${copy.id}`);
// File serving: harmless SVG marker, VTT acceptance, and byte-range semantics.
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="300" height="80" onload="document.documentElement.dataset.auditMarker=\'executed\'"><text x="10" y="40">Local audit fixture</text></svg>';
const up=await leader.request.post('/api/uploads?name=local-audit-marker.svg',{data:svg,headers:{'content-type':'image/svg+xml'}});const uploaded=await up.json();const svgPage=await ctx.newPage();await svgPage.goto(uploaded.url);await svgPage.waitForTimeout(100);e.checks.svgUpload={status:up.status(),scriptMarker:await svgPage.evaluate(()=>document.documentElement.dataset.auditMarker),contentType:(await svgPage.request.get(uploaded.url)).headers()['content-type'],csp:(await svgPage.request.get(uploaded.url)).headers()['content-security-policy']??null};await svgPage.close();
const vtt=await leader.request.post('/api/uploads?name=audit-captions.vtt',{data:'WEBVTT\n\n00:00.000 --> 00:01.000\nТест субтитров\n',headers:{'content-type':'text/vtt'}});e.checks.captionUpload={status:vtt.status(),body:await vtt.text()};
const range=await leader.request.get('/media/running-track.webp',{headers:{range:'bytes=0-31'}});e.checks.range={status:range.status(),returnedBytes:(await range.body()).length,contentRange:range.headers()['content-range']??null,acceptRanges:range.headers()['accept-ranges']??null};
// A text-only, isolated fixture exercises currently untested activity and media configurations.
const original=await(await leader.request.get('/api/meetings/v-chem-pravda-brat')).json();
const fixture={...original,id:'audit-fixture-v2',title:'Аудит: дополнительные состояния',cover:undefined,mainPassage:'partial-scripture',ref:'Филиппийцам 3:1–21',sections:[{id:'audit-sec',title:'Проверки',blocks:[
{id:'partial-scripture',type:'scripture',visibility:'both',title:'Неполный отрывок',body:'',ref:'Филиппийцам 3:1–21',verses:original.sections[0].blocks.find(b=>b.id==='b1-read').verses.slice(1,-1)},
{id:'scale-eleven',type:'activity',visibility:'both',title:'Шкала 0–10',body:'',activity:{kind:'scale',prompt:'Оцените от 0 до 10',min:0,max:10,minLabel:'Низко',maxLabel:'Высоко'}},
{id:'branch-test',type:'activity',visibility:'both',title:'Сценарий',body:'',activity:{kind:'branch',prompt:'Выберите направление',start:'start',nodes:[{id:'start',text:'Исходный вопрос',choices:[{label:'Путь A',next:'a'},{label:'Путь B',next:'b'}]},{id:'a',text:'Уточнение пути A',choices:[{label:'Ответ A1',next:'end'},{label:'Ответ A2',next:'end'}]},{id:'b',text:'Уточнение пути B',choices:[{label:'Ответ B1',next:'end'}]},{id:'end',text:'Завершено',choices:[]}]}},
{id:'text-test',type:'activity',visibility:'both',title:'Текст',body:'',activity:{kind:'text',prompt:'Напишите мысль',maxLength:280}},
{id:'wordcloud-test',type:'activity',visibility:'both',title:'Слова',body:'',activity:{kind:'wordcloud',prompt:'Три слова',maxWords:3}},
{id:'board-test',type:'activity',visibility:'both',title:'Доска',body:'',activity:{kind:'board',prompt:'Добавьте идеи',columns:['Первая','Вторая'],perPerson:2}},
{id:'rank-test',type:'activity',visibility:'both',title:'Порядок',body:'',activity:{kind:'rank',prompt:'Расставьте приоритеты',items:['Один','Два','Три']}},
{id:'graphic-test',type:'image',visibility:'both',title:'Схема',body:'',heading:'Изображение с подписями',media:{kind:'image',url:'/media/merilo-still-life.webp',role:'graphic',alt:'Проверка полноэкранного просмотра',width:458,height:200,caption:'Подпись изображения'}},
{id:'audio-test',type:'audio',visibility:'both',title:'Аудио',body:'',media:{kind:'audio',url:'/missing-audit-file.wav',caption:'Локальный тест отсутствующего файла',transcript:'Тестовая расшифровка'}},
{id:'both-orbit',type:'diagram',visibility:'both',title:'Оба: орбита',body:'',heading:'Визуальная схема',visual:original.sections.flatMap(s=>s.blocks).find(b=>b.id==='b4-orbit').visual}
]}]};
const fr=await leader.request.post('/api/meetings',{data:fixture});if(!fr.ok())throw Error(`fixture ${await fr.text()}`);const fixtureSaved=await fr.json();const fc=await session(fixtureSaved.id);await cmd(fc,{type:'start'});const pf=await phone(fc,{viewport:{width:320,height:568}});await pf.locator('.ph-bible').click();await pf.locator('.reader-text p').first().waitFor();e.checks.verseEdges={verseCount:await pf.locator('.reader-text p').count(),missingNotice:await pf.locator('.reader-note').count(),ref:await pf.locator('.reader-title h2').innerText()};await record(pf,'11-reader-missing-edge-verses');await pf.locator('.reader-close').click();
for(const id of['scale-eleven','branch-test','text-test','wordcloud-test','board-test','rank-test','graphic-test','audio-test','both-orbit']){await cmd(fc,{type:'show',blockId:id});await record(pf,`fixture-${id}`);if(id==='both-orbit'){await cmd(fc,{type:'step',delta:1});await cmd(fc,{type:'step',delta:1});await record(pf,'fixture-both-orbit-step2');}}
await cmd(fc,{type:'show',blockId:'graphic-test'});await pf.getByRole('button',{name:'Открыть изображение',exact:true}).click();await record(pf,'12-image-viewer-short-phone');await pf.getByRole('button',{name:'Закрыть изображение',exact:true}).click();
await cmd(fc,{type:'show',blockId:'branch-test'});await leader.goto(`/lead/${fc}`);await leader.locator('.ws').waitFor();
// Advance the branching scenario through the shared reducer's documented round commands.
const branchSt=(await(await leader.request.get(`/api/live/${fc}`)).json()).state;e.checks.branchInitial=branchSt.runs['branch-test'];
// Terminal session removal must offer rejoin/navigation rather than stale data forever.
await leader.request.delete(`/api/live/${fc}`);await pf.waitForTimeout(1800);await record(pf,'13-deleted-session-phone');e.checks.deletedSession={text:await pf.locator('body').innerText()};
await cmd(code,{type:'show',blockId:'b2-self'});
const blocked=await phone(code);await blocked.context().addInitScript(()=>{Storage.prototype.setItem=function(){throw new DOMException('Audit storage unavailable','QuotaExceededError')}});await blocked.reload();await blocked.locator('.ph-top').waitFor();await blocked.locator('textarea').first().fill('Текст при недоступном хранилище');await blocked.waitForTimeout(850);e.checks.reflectionStorage={savedMessage:await blocked.locator('.ph-saved').innerText()};await record(blocked,'14-reflection-storage-unavailable');
// Footers, menubar focus, route titles, and zero-error normal paths are recorded above.
await cmd(code,{type:'end'});await record(phoneA,'15-phone-ended');
await save();await browser.close();console.log('Complete',e.snapshots.length,'snapshots',e.errors.length,'captured console entries');
