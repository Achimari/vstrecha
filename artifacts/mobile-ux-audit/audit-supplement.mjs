import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';
const out = new URL('./',import.meta.url).pathname;
const e = { date:'2026-12-05', matrix:[], checks:{}, errors:[] };
const browser=await chromium.launch();
const ctx=await browser.newContext({baseURL:'http://127.0.0.1:3299',viewport:{width:390,height:844}});
const page=await ctx.newPage();
await page.request.post('/api/login',{data:{password:'ux-audit-local'}});
async function record(p,name,screenshot=true){
 await p.waitForTimeout(300);
 const d=await p.evaluate(()=>({viewport:innerWidth,scrollWidth:document.documentElement.scrollWidth,scrollY,scrollHeight:document.documentElement.scrollHeight,text:document.body.innerText.slice(0,350),animations:document.getAnimations().map(a=>({name:a.animationName,state:a.playState,iterations:a.effect?.getTiming().iterations})),unlabeled:[...document.querySelectorAll('input:not([type=hidden]),textarea,select')].filter(el=>el.getBoundingClientRect().width&&!el.labels?.length&&!el.getAttribute('aria-label')&&!el.getAttribute('aria-labelledby')).length}));
 e.matrix.push({name,...d});if(screenshot)await p.screenshot({path:`${out}screenshots/${name}.png`});
 console.log(name,d.viewport,d.scrollWidth);await fs.writeFile(`${out}supplement-evidence.json`,JSON.stringify(e,null,2));
}
for(const width of [320,430,768,1024]){
 await page.setViewportSize({width,height:900});
 for(const [route,name,sel]of [['/','library','.mcard'],['/m/v-chem-pravda-brat','outline','.cs-sec'],['/edit/v-chem-pravda-brat','editor','.ed-blk']]){
  await page.goto(route);await page.locator(sel).first().waitFor();await record(page,`matrix-${name}-${width}`,width===320||width===768);
 }
}
await page.setViewportSize({width:390,height:844});
await page.goto('/');await page.locator('.mcard').waitFor();
await page.getByRole('button',{name:'Ещё действия',exact:true}).focus();await page.keyboard.press('Enter');
e.checks.menu={opened:await page.locator('.menu').count(),focusBefore:await page.evaluate(()=>({tag:document.activeElement?.tagName,label:document.activeElement?.getAttribute('aria-label')}))};
await page.keyboard.press('ArrowDown');e.checks.menu.focusAfter=await page.evaluate(()=>({tag:document.activeElement?.tagName,label:document.activeElement?.getAttribute('aria-label')}));await page.keyboard.press('Escape');
// An internal Link transition during the autosave delay.
const original=await(await page.request.get('/api/meetings/v-chem-pravda-brat')).json();
await page.goto('/edit/v-chem-pravda-brat');await page.locator('.ed-blk').first().waitFor();
await page.getByRole('button',{name:'Сведения и оформление',exact:true}).click();
const title=page.locator('label').filter({has:page.locator('input')}).filter({hasText:'Название встречи'}).locator('input');
const labelNames=await page.locator('label').allTextContents();
e.checks.metaLabels=labelNames.slice(0,8);
// Use the label associated with the current title rather than relying on exact copy.
const input=page.locator('input').filter({visible:true});
const current=await page.locator('input').evaluateAll(els=>els.map((el,i)=>({i,value:el.value})));
const ti=current.find(x=>x.value===original.title)?.i;
if(ti!==undefined){
 await page.locator('input').nth(ti).fill('Проверка автосохранения UX');
 await page.locator('.brand').click();await page.waitForTimeout(1100);
 const after=await(await page.request.get('/api/meetings/v-chem-pravda-brat')).json();
 e.checks.internalNavigation={changedTitle:'Проверка автосохранения UX',savedTitle:after.title,lost:after.title===original.title};
}
const r=await page.request.post('/api/sessions',{data:{meetingId:original.id,fresh:true}});const{code}=await r.json();
async function cmd(data){const r=await page.request.post(`/api/live/${code}/cmd`,{data});if(!r.ok())throw Error(await r.text());await page.waitForTimeout(130);}
await cmd({type:'start'});
const pctx=await browser.newContext({baseURL:'http://127.0.0.1:3299',viewport:{width:390,height:844},isMobile:true,hasTouch:true});
const ph=await pctx.newPage();await ph.goto(`/j/${code}`);await ph.getByRole('button',{name:'Подключиться',exact:true}).click();await ph.locator('.ph-main').waitFor();
await ph.emulateMedia({reducedMotion:'reduce'});await record(ph,'extra-reduced-motion-wait');
await cmd({type:'show',blockId:'b1-read'});await ph.locator('.ph-scripture').waitFor();
await ph.evaluate(()=>window.scrollTo(0,1500));e.checks.scrollBefore=await ph.evaluate(()=>scrollY);
await cmd({type:'show',blockId:'b3-sort'});await ph.locator('.ph-card').first().waitFor();await record(ph,'extra-live-transition-scroll');e.checks.scrollAfter=await ph.evaluate(()=>scrollY);
await ph.evaluate(()=>window.scrollTo(0,0));
await ph.locator('.ph-card').first().locator('button').first().click();
const st=await(await page.request.get(`/api/live/${code}`)).json();
// Complete one local answer to inspect whether the stated anonymity matches the leader payload.
for(let i=1;i<8;i++)await ph.locator('.ph-card').nth(i).locator('button').first().click();
await ph.getByRole('button',{name:'Отправить ответ',exact:true}).click();await ph.waitForTimeout(250);
const st2=await(await page.request.get(`/api/live/${code}`)).json();
const ls=st2.state;const response=ls?.runs?.['b3-sort']?.rounds?.[0]?.responses?.[0];
e.checks.anonymity={leaderReceivesAnswerPid:typeof response?.pid==='string',leaderReceivesNickMap:!!ls?.nicks,answerPidCanJoinNickMap:response?.pid?Object.hasOwn(ls.nicks,response.pid):false};
await cmd({type:'show',blockId:'b3-head'});await ph.locator('.ph-mini-stage').waitFor();
e.checks.miniLabels=await ph.locator('.ph-mini-stage .map-index,.ph-mini-stage .map-ref').evaluateAll(els=>els.map(el=>{let scale=1;for(let p=el;p;p=p.parentElement){const t=getComputedStyle(p).transform;if(t!=='none')scale*=new DOMMatrix(t).a;}return{text:el.textContent,effectivePx:parseFloat(getComputedStyle(el).fontSize)*scale}}));
// Missing media: route one local asset to 404 and confirm current fallback.
await ph.route('**/media/gain-loss-ledger.webp',r=>r.fulfill({status:404,body:''}));await ph.reload();await ph.locator('.ph-main').waitFor();await record(ph,'extra-broken-section-image');
// Late join after several reveals: inspect current/history availability.
await cmd({type:'show',blockId:'b4-orbit'});for(let i=0;i<5;i++)await cmd({type:'step',delta:1});
await ph.unroute('**/media/gain-loss-ledger.webp');
for(const width of [320,430,768]){await ph.setViewportSize({width,height:844});await record(ph,`matrix-phone-orbit-${width}`);}
// Network failure for initial SSE request with otherwise accessible info endpoint.
await ph.route('**/api/live/*/stream?role=participant*',r=>r.abort('failed'));await ph.reload();await ph.waitForTimeout(1700);await record(ph,'extra-stream-failure');
await cmd({type:'end'});
await fs.writeFile(`${out}supplement-evidence.json`,JSON.stringify(e,null,2));
console.log('Checks',JSON.stringify(e.checks));await browser.close();
