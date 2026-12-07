// Run against the built static demo, or pass its deployed URL as the first argument.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const fixture='http://localhost:49326';
const origin=process.argv[2] ? new URL(process.argv[2]).origin : fixture;

async function startContext(browser,errors){
  const context=await browser.newContext();
  context.setDefaultTimeout(12000);
  await context.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname.startsWith('/api/') || url.pathname.startsWith('/local-workbooks')){
      errors.push(url.pathname);return route.abort();
    }
    if(origin!==fixture)return route.continue();
    const root=path.resolve(__dirname,'../vercel-public');
    const file=path.resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));
    assert.ok(file.startsWith(root+path.sep));
    const types={'.html':'text/html','.js':'text/javascript','.css':'text/css'};
    return route.fulfill({contentType:types[path.extname(file)],body:await fs.readFile(file)});
  });
  return context;
}

async function open(context,role){
  const page=await context.newPage();
  const response=await page.goto(origin);
  assert.equal(response.status(),200);
  await page.getByText('개별 시연 · 이 브라우저에 저장',{exact:true}).waitFor();
  await page.locator('label.role-choice').filter({has:page.locator('input[value="'+role+'"]')}).click();
  await page.getByRole('button',{name:'업무 공간 입장'}).click();
  await page.locator('#q').waitFor();
  return page;
}

async function snapshot(page){
  return page.evaluate(async()=>{const {exportWorkspace}=await import('/json-store.js');return exportWorkspace();});
}

(async()=>{
  const browser=await chromium.launch({channel:'msedge',headless:true,args:['--no-proxy-server']});
  try {
    const errors=[];
    const first=await startContext(browser,errors),second=await startContext(browser,errors);
    const page=await open(first,'ministry');
    assert.equal((await snapshot(page)).records.length,15);
    await page.click('[data-action=new]');
    const form=page.locator('#modal form');
    await form.locator('[name=title]').fill('개별 심사 브라우저 확인용');
    await form.locator('[name=rank_7]').fill('3');
    await form.locator('[type=submit]').click();
    await page.locator('#modal .request-title').waitFor();
    await page.locator('#row-evidence input[type=file]').setInputFiles({
      name:'시연.txt',mimeType:'text/plain',buffer:Buffer.from('가상 자료')
    });
    await page.getByText('첨부 원본을 이 브라우저에 저장했습니다.').waitFor();
    await page.reload();
    await page.locator('.gate-enter').waitFor();
    const saved=await snapshot(page), added=saved.records.find(r=>r.title==='개별 심사 브라우저 확인용');
    assert.equal(saved.records.length,16);
    assert.equal(added.requestedStaff,3);
    assert.equal(Buffer.from(saved.attachments[0].data,'base64').toString(),'가상 자료');
    const other=await open(second,'lead');
    assert.equal((await snapshot(other)).records.length,15);
    const peer=await open(first,'lead');
    const race=target=>target.evaluate(async r=>{
      const {saveRecord}=await import('/json-store.js');
      try { await saveRecord({...r,note:'같은 버전 수정'},r.version);return true; }
      catch(e){if(!e.message.includes('변경했습니다'))throw e;return false;}
    },added);
    const outcomes=await Promise.all([race(page),race(peer)]);
    assert.equal(outcomes.filter(Boolean).length,1);
    assert.deepEqual(errors,[]);
    console.log('PASS static demo: 15 seeded rows, persisted request and attachment, isolated browsers, concurrent tab conflict, zero API calls');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
