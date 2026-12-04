// Verifies camera/library/video inputs in Messages + Social (demo mode). Needs `node tools/serve.mjs` on :4173.
import puppeteer from 'puppeteer-core';
const BASE='http://localhost:4173/hybrd/'; const OUT='/workspace/hybrd-previews/';
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms)); const errors=[]; let fails=0;
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--disable-gpu']});
async function run(kind){
  const phone=kind==='mobile'; const ctx=await browser.createBrowserContext(); const page=await ctx.newPage();
  await page.setBypassServiceWorker(true);
  await page.setViewport(phone?{width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true}:{width:1280,height:800});
  page.on('console',m=>{if(m.type()==='error')errors.push(`[${kind}] console.error ${m.text()}`)}); page.on('pageerror',e=>errors.push(`[${kind}] pageerror ${e.message}`));
  const check=(c,m)=>{console.log(c?'ok  ':'FAIL',kind,m); if(!c)fails++;};
  const clickText=async(t)=>{const ok=await page.evaluate(t=>{const e=[...document.querySelectorAll('button,a')].find(e=>e.textContent.trim().includes(t)&&e.offsetParent);if(e){e.click();return true}return false},t);if(!ok)throw new Error('no '+t);await sleep(400)};
  const click=async(s)=>{const ok=await page.evaluate(s=>{const e=document.querySelector(s);if(e){e.click();return true}return false},s);if(!ok)throw new Error('no '+s);await sleep(450)};
  const setVal=async(s,v)=>{await page.evaluate((s,v)=>{const i=document.querySelector(s);Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,v);i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}))},s,v);await sleep(250)};
  const go=async(p,w=1400)=>{await page.evaluate(p=>{history.pushState({},'',p);dispatchEvent(new PopStateEvent('popstate'))},'/hybrd'+p);await sleep(w)};
  const attrs=(s)=>page.$eval(s,e=>`${e.accept}|${e.getAttribute('capture')}`);
  await page.setRequestInterception(true); page.on('request',r=>/\/config\.js(\?|$)/.test(r.url())?r.respond({status:200,contentType:'application/javascript',body:'window.HYBRD_CONFIG = {};'}):r.continue());
  await page.goto(BASE+'?invite=HYBRD-BETA-26',{waitUntil:'networkidle0'}); await sleep(800);
  if (await page.$('[data-testid="beta-code"]')) { await setVal('[data-testid="beta-code"]','HYBRD-BETA-26'); await click('[data-testid="beta-enter"]'); await sleep(800); }
  await page.evaluate(()=>['agree-terms','consent-location','consent-health'].forEach(t=>{const el=document.querySelector(`[data-testid="${t}"]`);if(el&&!el.checked)el.click()}));
  const started = await page.waitForSelector('[data-testid="get-started"]',{timeout:10000}).catch(()=>null);
  if (!started) {
    console.log('DEBUG', await page.evaluate(()=>document.body.innerText.slice(0,500)+' | '+location.href));
    throw new Error('no Get started');
  }
  await page.evaluate(()=>['agree-terms','consent-location','consent-health'].forEach(t=>{const el=document.querySelector(`[data-testid="${t}"]`);if(el&&!el.checked)el.click()}));
  await sleep(200);
  await page.click('[data-testid="get-started"]'); await sleep(400);
  await page.type('input[autocomplete="given-name"]','José Cruz');
  await clickText('Continue');await clickText('Continue');await clickText('Continue');await clickText('HYROX');await clickText('Running');await clickText('Continue');await clickText('Explore with sample data first');await sleep(1500);
  await go('/messages'); await click('[data-testid="enter-demo"]'); await sleep(1200);
  await setVal('[data-testid="setup-dob"]','1994-06-12'); await setVal('[data-testid="setup-handle"]','jose.cruz'); await clickText('I agree to the community rules'); await click('[data-testid="setup-save"]'); await sleep(1600);
  await go('/messages/chat?c=c-maya',1800);
  const lib=await attrs('[data-testid="dm-lib-input"]'), cam=await attrs('[data-testid="dm-cam-input"]'), rec=await attrs('[data-testid="dm-rec-input"]');
  console.log(kind,'DM inputs:',lib,'||',cam,'||',rec);
  check(/image\/\*/.test(lib)&&/video\/\*/.test(lib)&&/\.mov/.test(lib)&&/\.heic/.test(lib)&&lib.endsWith('|null'),'DM library input: image/*,video/*,.mov,.heic and NO capture');
  check(cam==='image/*|environment','DM Take photo: accept=image/* capture=environment');
  check(rec==='video/*|environment','DM Record video: accept=video/* capture=environment');
  await click('[data-testid="dm-attach"]');
  check(!!(await page.$('[data-testid="dm-opt-library"]'))&&!!(await page.$('[data-testid="dm-opt-photo"]'))&&!!(await page.$('[data-testid="dm-opt-video"]')),'DM menu shows Library / Take photo / Record video');
  if(phone) await page.screenshot({path:OUT+'media-messages-mobile-menu.png'});
  // .mov with real quicktime type via library, then via record input with EMPTY type (iOS quirk) using DataTransfer
  const li=await page.$('[data-testid="dm-lib-input"]'); await li.uploadFile('/tmp/mv/IMG_0001.MOV'); await sleep(2500);
  let t=await page.evaluate(()=>document.querySelector('[data-testid="dm-attachment"]')?.innerText||'');
  check(/Video/.test(t),'DM .mov (video/quicktime) attached: "'+t.replace(/\n/g,' ')+'"');
  await click('[aria-label="Remove attachment"]');
  const bytes=(await import('node:fs')).readFileSync('/tmp/mv/NOTYPE.MOV').toString('base64');
  await page.evaluate((b64)=>{const u=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));const f=new File([u],'IMG_9999.MOV',{type:''});const dt=new DataTransfer();dt.items.add(f);const i=document.querySelector('[data-testid="dm-rec-input"]');i.files=dt.files;i.dispatchEvent(new Event('change',{bubbles:true}));},bytes); await sleep(2500);
  t=await page.evaluate(()=>document.querySelector('[data-testid="dm-attachment"]')?.innerText||'');
  check(/Video ready to send/.test(t),'DM .MOV with EMPTY file.type attached as "Video ready to send": "'+t.replace(/\n/g,' ')+'"');
  // Failure path: upload/send error shows a toast and keeps the attachment
  await page.evaluate(()=>{window.__HYBRD_TEST_FAIL_SEND='That video is too large to send (50 MB max). Trim it in your Photos app first.';});
  await click('[data-testid="dm-send"]'); await sleep(1200);
  const toast=await page.evaluate(()=>document.querySelector('.toast')?.textContent||'');
  const still=await page.evaluate(()=>document.querySelector('[data-testid="dm-attachment"]')?.innerText||'');
  check(/too large|50 MB|Couldn’t send|Couldn.t send|Trim it/i.test(toast),'Send failure shows user-facing toast: "'+toast+'"');
  check(/Video ready to send/.test(still),'Failed send keeps the attachment in the composer');
  await sleep(2000);
  await page.evaluate(()=>{delete window.__HYBRD_TEST_FAIL_SEND; window.__HYBRD_TEST_SEND_DELAY=1600;});
  await click('[data-testid="dm-send"]');
  try { await page.waitForSelector('[data-testid="dm-uploading"]',{timeout:2000}); } catch {}
  const up=await page.evaluate(()=>document.querySelector('[data-testid="dm-uploading"]')?.innerText||'');
  check(/Uploading video/.test(up),'Send button path shows "Uploading video…" while sending: "'+up+'"');
  if(phone) await page.screenshot({path:OUT+'media-messages-mobile.png'});
  await page.waitForFunction(()=>!!document.querySelector('.dm-bubble video, .dm-media video, video'),{timeout:8000});
  check(await page.evaluate(()=>!!document.querySelector('.dm-bubble video, .dm-media video, video')),'DM video message appears in thread with <video> after successful send');
  check(!(await page.$('[data-testid="dm-attachment"]')),'Composer attachment clears after a successful send');
  await click('[data-testid="dm-attach"]');
  // Social
  await go('/social/new',1600);
  const sl=await attrs('[data-testid="photo-input"]'), sc=await attrs('[data-testid="cam-input"]');
  console.log(kind,'Social inputs:',sl,'||',sc);
  check(/image\/\*/.test(sl)&&sl.endsWith('|null'),'Social library input: image/*, no capture');
  check(sc==='image/*|environment','Social Take photo: accept=image/* capture=environment');
  check(!!(await page.$('[data-testid="opt-library"]'))&&!!(await page.$('[data-testid="opt-photo"]')),'Social Library + Take photo buttons present');
  await (await page.$('[data-testid="cam-input"]')).uploadFile('/tmp/mv/p.jpg'); await sleep(1800);
  check((await page.$$('.s-prev')).length===1,'Social photo selected via camera input (1 preview)');
  await (await page.$('[data-testid="photo-input"]')).uploadFile('/tmp/mv/p.jpg'); await sleep(1800);
  check((await page.$$('.s-prev')).length===2,'Social photo selected via library input (2 previews)');
  if(phone) await page.screenshot({path:OUT+'media-social-mobile.png'});
  await ctx.close();
}
await run('mobile'); await run('desktop'); await browser.close();
console.log('ERRORS:',errors.length?errors:'none'); console.log('FAILS:',fails); process.exit(fails||errors.length?1:0);
