/* Run: HALACHA_TEST_CHROMIUM=/path/to/chromium node --test tests/halacha-studio.browser.cjs
   Isolated browser: account/gate scripts are stubbed (the real Word Bank scripts are served: the page needs window.FTTHalachaVocabulary
   to draw its lessons); no real student or cloud writes.
   The 11 old scrapbook tests (drawing, stickers, text boxes) were removed: since the Oct 2026 redesign Siman Aleph shows the
   teacher-led classroom layout and hides the old scrapbook on purpose. This is the one simple check that remains. */
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(require.resolve('playwright',{paths:[process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES||process.cwd()]}));
const {blockLiveNetwork}=require('./helpers/block-live-network.cjs');
const root=path.resolve(__dirname,'..');let browser;
test.before(async()=>{browser=await chromium.launch({headless:true,executablePath:process.env.HALACHA_TEST_CHROMIUM||undefined,args:['--no-sandbox','--disable-gpu']});});
test.after(async()=>browser?.close());
test('Halacha Studio loads with no page errors and shows the Siman buttons',async()=>{
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];await blockLiveNetwork(page);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>{let u=new URL(route.request().url());if(u.origin==='http://studio.test'&&u.pathname.startsWith('/halacha/')&&!u.pathname.endsWith('gallery.js')){const file=path.join(root,u.pathname.endsWith('/')?u.pathname+'index.html':u.pathname);return route.fulfill({body:fs.readFileSync(file),contentType:file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':'application/javascript'});}if(u.origin==='http://studio.test'&&['/word-bank/bank-core.js','/word-bank/halacha-vocabulary.js'].includes(u.pathname))return route.fulfill({body:fs.readFileSync(path.join(root,u.pathname)),contentType:'application/javascript'});return route.fulfill({body:'',contentType:'application/javascript'});});
 await page.goto('http://studio.test/halacha/');
 const siman=page.getByRole('button',{name:/סימן/});
 await siman.first().waitFor({state:'visible',timeout:10000});
 assert.ok(await siman.count()>=2,'several Siman buttons are shown');
 await page.getByRole('button',{name:/סימן א/}).click();
 await page.locator('#a .ha-classroom').first().waitFor({state:'attached',timeout:10000});
 assert.deepEqual(errors,[]);await page.close();
});
