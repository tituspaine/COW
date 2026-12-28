// Optional loopback-only browser test. World messages must never be posted to a live service by this test.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const endpoint = new URL(process.argv[2] || 'http://127.0.0.1:8787');
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname), 'Only run against the isolated local test worker');
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined, headless:true, args:['--no-sandbox']
});
const contextErrors=[];
const room='CH'+crypto.randomUUID().slice(0,5).toUpperCase();
async function player(name,code=room) {
  const page=await browser.newPage({viewport:{width:667,height:320},isMobile:true,hasTouch:true});
  page.setDefaultTimeout(5000);
  page.on('pageerror', e=>contextErrors.push(e.message));
  for (const filename of ['voice.mjs','radio.mjs','chat.mjs']) {
    await page.route(endpoint.origin+'/'+filename,r=>r.fulfill({path:new URL('../src/'+filename,import.meta.url).pathname,contentType:'application/javascript'}));
  }
  await page.goto(endpoint.origin+'/api/health');
  await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/chat.css"><button id="chatButton">Chat</button><button id="mic">Mic</button><div id="label"></div>');
  await page.evaluate(async ({name,code})=>{
    const {createTransport}=await import('/voice.mjs');
    window.transport=createTransport({
      onWelcome:m=>window.pid=m.id,onState:()=>{},onPing:()=>{},onNetwork:()=>{},onLeave:()=>{},
      onChat:open=>window.chatting=open,
      voiceButton:document.querySelector('#mic'),voiceStatus:document.querySelector('#label')
    });
    window.transport.start({room:code,name,map:'harbor',rule:'confirmed',weapon:'VELA'});
  },{name,code});
  await page.locator('#chatButton').tap();
  await page.waitForFunction(()=>window.chatting);
  return page;
}
const tap=(p,label)=>p.getByRole('button',{name:label,exact:true}).tap();
const type=async(p,text)=>{
  await p.locator('#matchChat input').fill(text);
  await tap(p,'Send');
};
const log=(p,text)=>p.locator('.chat-line').getByText(text,{exact:true}).waitFor();
try {
  const [a,b,c]=await Promise.all([player('Echo'),player('Nova'),player('Atlas',room+'Q')]);
  for (const page of [a,b]) await tap(page,'Direct');
  const aid=await a.evaluate(()=>window.pid),bid=await b.evaluate(()=>window.pid);
  await a.locator('#matchChat select').selectOption(bid);
  await b.locator('#matchChat select').selectOption(aid);
  await type(a,'<img src=x>');
  await log(b,'<img src=x>');
  assert.equal(await b.locator('#matchChat img').count(),0);
  await b.locator('.chat-line button').tap();
  assert.equal(await b.locator('#matchChat select').inputValue(),'');
  assert.equal(await b.locator('#matchChat input').isVisible(),false);
  await type(a,'Muted');
  await a.getByText('Player unavailable.').waitFor();
  await tap(b,'Manage');
  await tap(b,'Unmute');
  await tap(b,'Back');
  await tap(b,'Match');
  await tap(a,'Match');
  await type(a,'Hello there');
  await log(b,'Hello there');
  for(const page of [a,c]) {
    await tap(page,'World');
    assert.equal(await page.locator('#matchChat input').isVisible(),false);
    await tap(page,'Join World');
    await page.getByRole('button',{name:'Leave',exact:true}).waitFor();
  }
  await type(c,'Cross-room check');
  await log(a,'Cross-room check');
  await a.locator('.chat-line button').tap();
  await type(c,'Blocked');
  await log(c,'Blocked');
  assert.equal(await a.locator('.chat-line').count(),0);
  await tap(a,'Leave');
  await tap(a,'Manage');
  await tap(a,'Turn off');
  await a.getByText('Text chat is off on this device.').waitFor();
  await tap(a,'Close chat');
  await a.waitForFunction(()=>window.chatting===false);
  for (const p of [a,b,c]) {
    assert.equal(await p.evaluate(()=>JSON.stringify(localStorage).includes('Cross-room check')),false);
    await p.evaluate(()=>window.transport.stop());
    assert.equal(await p.locator('.chat-line').count(),0);
  }
  assert.deepEqual(contextErrors,[]);
  console.log('Three phone-size browser contexts verified direct chat, escaping, mute, match chat, World opt-in, cross-room blocking, opt-out and cleanup.');
} catch (e) {
  console.error(contextErrors);
  for (const ctx of browser.contexts()) for (const p of ctx.pages()) console.error(await p.locator('body').innerText());
  throw e;
} finally {await browser.close();}

