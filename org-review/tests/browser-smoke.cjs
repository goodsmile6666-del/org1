// Requires Chromium/Edge, Playwright and the supplied workbook in ../data.
// Each scenario uses a temporary profile. No production host or database is accessed.
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const {randomUUID}=require('node:crypto');
const {once}=require('node:events');
const path=require('node:path');
const {spawn}=require('node:child_process');
const {chromium}=require('playwright');

async function startServer(file) {
  const child=spawn(process.execPath,['server.mjs'],{
    cwd:path.resolve(__dirname,'..'),env:{...process.env,PORT:'0',BIZROUTER_API_KEY:'',ORG_REVIEW_JSON_PATH:file},
    stdio:['ignore','pipe','pipe'],windowsHide:true
  });
  try {
    const url=await new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(new Error('로컬 테스트 서버 시작 시간 초과')),12000);
      let output='';
      child.stdout.on('data',chunk=>{
        output+=chunk;
        const match=/http:\/\/127\.0\.0\.1:\d+/.exec(output);
        if(match){clearTimeout(timer);resolve(match[0]);}
      });
      child.once('exit',code=>{clearTimeout(timer);reject(new Error('테스트 서버 종료 '+code));});
      child.once('error',error=>{clearTimeout(timer);reject(error);});
    });
    return {child,url};
  } catch(error) {child.kill();throw error;}
}

async function isolatedContext(browser,url,errors) {
  const context=await browser.newContext({viewport:{width:1440,height:960}});
  // Block outgoing requests even if an account or AI key is configured elsewhere.
  await context.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
  context.setDefaultTimeout(12000);
  context.on('page',page=>page.on('pageerror',err=>errors.push(err.message)));
  return context;
}
async function enter(page,role,index=0) {
  const modal=page.locator('#modal');
  if(await modal.isVisible())await modal.getByRole('button',{name:'닫기',exact:true}).first().click();
  if(await page.locator('#switch-role').isVisible())await page.click('#switch-role');
  const gate=page.locator('#role-entry');
  await gate.locator('label.role-choice').filter({has:page.locator('input[value="'+role+'"]')}).click();
  await gate.locator('select[name=account]').selectOption({index});
  await gate.locator('button[type=submit]').click();
  await page.locator(role==='admin'?'.permission-panels':'#q').waitFor();
}
async function findCase(page,title) {
  await page.fill('#q',title);
  await page.getByRole('button',{name:title,exact:true}).click();
  await page.locator('#modal .request-title').waitFor();
}
async function move(page,action,note,stageName) {
  const modal=page.locator('#modal');
  await modal.locator('[data-action="'+action+'"]').click();
  const noteField=modal.locator('#handoff [name=note]');
  if(action==='return')assert.equal(await noteField.evaluate(el=>el.checkValidity()),false);
  await noteField.fill(note);
  await modal.locator('#handoff [type=submit]').click();
  await modal.locator('[aria-current=step]').filter({hasText:stageName}).waitFor();
}
async function readCase(page,title) {
  return page.evaluate(async title=>{
    const {loadData}=await import('/json-store.js');
    const record=(await loadData()).records.find(r=>r.title===title);
    const {reviews,updatedAt,version,...demand}=record;
    return {demand,reviews};
  },title);
}

async function testReviewRounds(page,title) {
  const modal=page.locator('#modal'), field=name=>modal.locator('[name="'+name+'"]');
  const demand=(await readCase(page,title)).demand;
  await modal.locator('[data-action=review]').click();
  const ranks=Array.from({length:9},(_,i)=>'rank_'+(i+1));
  const ordered=['org','staff','orgName',...ranks,'rank_other','unit'];
  await field('org').focus();
  for(const key of ordered.slice(1)) {
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement.name),key);
  }
  assert.deepEqual(await modal.locator('.grade-grid label').allTextContents(),
    ['고위가','고위나','3급','4급','5급','6급','7급','8급','9급','기타 일반직']);
  assert.equal(await field('unit').inputValue(),'본부');
  await field('org').fill('2');
  await field('orgName').fill('현장지원과');
  await field('unit').fill('소속');
  for(const [rank,n] of [[7,3],[8,3],[9,4]])await field('rank_'+rank).fill(String(n));
  assert.equal(await field('staff').inputValue(),'10');
  assert.equal(await field('staff').isEditable(),false);
  await field('rank_other').fill('2');
  await modal.locator('details summary').click();
  await field('bd_staff').fill('연구지도직 = 3');
  await field('bd_grades').fill('연구지도직 · 연구사 = 3');
  await field('bd_org').fill('과 = 2');
  await field('bd_changes').fill('재배치 = 1');
  assert.equal(await field('staff').inputValue(),'15');
  await field('note').fill('세부 수량 검토');
  await modal.locator('[type=submit]').click();
  const firstCard=modal.locator('.review-card').filter({hasText:'세부 수량 검토'});
  await firstCard.waitFor();
  assert.match(await firstCard.innerText(),/현장지원과/);
  assert.match(await firstCard.innerText(),/소속/);

  const [first]=(await readCase(page,title)).reviews;
  assert.equal(first.unit,'소속');
  assert.equal(first.staff,15);
  assert.equal(first.org,2);
  assert.deepEqual(first.breakdown.staff,{'일반직':12,'연구지도직':3});
  assert.deepEqual(first.breakdown.grades,{'일반직 · 7급':3,'일반직 · 8급':3,'일반직 · 9급':4,'연구지도직 · 연구사':3});
  assert.deepEqual(first.breakdown.org,{'과':2});
  assert.deepEqual(first.breakdown.changes,{'재배치':1});
  assert.equal(first.breakdown.orgName,'현장지원과');

  await modal.locator('[data-action=review]').click();
  for(const k of [...ranks,'rank_other'])assert.equal(await field(k).inputValue(),'');
  assert.equal(await field('staff').isEditable(),true);
  await field('org').fill('0');await field('staff').fill('0');
  await field('note').fill('추가 배정 없음');
  await modal.locator('[type=submit]').click();
  await modal.locator('.review-note').filter({hasText:'추가 배정 없음'}).waitFor();
  await page.reload(); await enter(page,'reviewer');
  const stored=await readCase(page,title);
  assert.deepEqual(stored.demand,demand);
  assert.deepEqual(stored.reviews[0],first);
  assert.equal(stored.reviews.length,2);
  assert.equal(stored.reviews[1].staff,0);
  assert.equal(stored.reviews[1].org,0);

  await page.click('[data-view=analysis]');
  const select=(key,value)=>page.selectOption('[data-analysis='+key+']',value);
  await select('first','1');await select('second','2');
  const cells=page.locator('.analysis-total td');
  for(const [measure,detail,a,b] of [
    ['staffTotal','',15,0],['orgTotal','',2,0],['staff','연구지도직',3,0],
    ['grades','일반직 · 7급',3,0],['grades','연구지도직 · 연구사',3,0],['org','과',2,0],['changes','재배치',1,0]
  ]) {
    await select('measure',measure);
    if(detail)await select('detail',detail);
    assert.match(await cells.nth(1).innerText(),new RegExp('^'+a+'\\b'));
    assert.match(await cells.nth(2).innerText(),new RegExp('^'+b+'\\b'));
  }
  await page.click('[data-view=requests]');await findCase(page,title);
}
async function importFile(page) {
  await page.click('#import-btn');
  await page.locator('.file-choice').first().click();
  const confirm=page.locator('[data-action=confirm-import]');
  await confirm.waitFor({timeout:60000});
  const preview=await page.locator('#modal .form-context').innerText();
  await confirm.click();
  await page.locator('#modal').waitFor({state:'hidden',timeout:60000});
  return preview;
}
async function screenshot(page,file) {
  if(process.env.SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,file)});
}
async function runCases(context,url) {
  const page=await context.newPage(), title='부처별 건 이관 검증';
  await page.goto(url);
  await page.locator('.gate-enter').waitFor();
  await screenshot(page,'org-entry-desktop.png');
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await screenshot(page,'org-entry-mobile.png');
  await enter(page,'ministry');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.setViewportSize({width:1440,height:960});
  assert.equal(await page.locator('[data-view=sheets]').isVisible(),false);
  await page.click('[data-action=new]');
  const modal=page.locator('#modal');
  assert.equal(await modal.locator('[name=ministry]').inputValue(),'교육부');
  await modal.locator('[name=year]').fill('2030');
  await modal.locator('[name=title]').fill(title);
  await modal.locator('[name=unit]').fill('본부');
  const total=modal.locator('[name=requestedStaff]');
  assert.equal(await modal.locator('.grade-grid input[name^="rank_"]:not([name=rank_other])').count(),9);
  assert.deepEqual((await modal.locator('.grade-grid label').allTextContents()).slice(0,3),['고위가','고위나','3급']);
  for(const [rank,n] of [[7,3],[8,3],[9,4]])await modal.locator('[name=rank_'+rank+']').fill(String(n));
  assert.equal(await total.inputValue(),'10');
  assert.equal(await total.isEditable(),false);
  await modal.getByLabel('고위가',{exact:true}).fill('1');
  await modal.getByLabel('고위나',{exact:true}).fill('2');
  assert.equal(await total.inputValue(),'13');
  const expectedDetails=['고위가 1명','고위나 2명','7급 3명','8급 3명','9급 4명'];
  await modal.locator('[type=submit]').click();
  await modal.locator('[data-action=advance]').waitFor();
  assert.deepEqual(await modal.locator('.grade-summary span').allTextContents(),expectedDetails);
  for(const [eight,expected] of [[2,12],[3,13]]) {
    await modal.locator('[data-action=edit]').click();
    assert.equal(await modal.getByLabel('고위가',{exact:true}).inputValue(),'1');
    assert.equal(await modal.getByLabel('고위나',{exact:true}).inputValue(),'2');
    assert.equal(await modal.locator('[name=rank_7]').inputValue(),'3');
    assert.equal(await modal.locator('[name=rank_9]').inputValue(),'4');
    await modal.locator('[name=rank_8]').fill(String(eight));
    assert.equal(await total.inputValue(),String(expected));
    await modal.locator('[type=submit]').click();
    await modal.locator('[data-action=advance]').waitFor();
    assert.ok((await modal.locator('.grade-summary').innerText()).includes('8급 '+eight+'명'));
  }
  await modal.getByRole('button',{name:'닫기',exact:true}).first().click();
  await page.reload();
  await enter(page,'ministry');
  await page.click('[data-view=analysis]');
  const reportTotal=page.locator('.analysis-total td').nth(1);
  assert.match(await reportTotal.innerText(),/^13\b/);
  await page.selectOption('[data-analysis=measure]','grades');
  for(const [rank,n] of [['고위가',1],['고위나',2],['7급',3],['8급',3],['9급',4]]) {
    await page.selectOption('[data-analysis=detail]','일반직 · '+rank);
    assert.match(await reportTotal.innerText(),new RegExp('^'+n+'\\b'));
  }
  await page.click('[data-view=requests]');
  await findCase(page,title);
  assert.deepEqual(await modal.locator('.grade-summary span').allTextContents(),expectedDetails);
  await move(page,'advance','검토 요청','소관 검토');
  await enter(page,'reviewer',1);
  await page.fill('#q',title);
  assert.equal(await page.locator('.row-link').count(),0);
  await enter(page,'reviewer');
  await page.selectOption('#year','2027');
  await page.fill('#q',title);
  assert.equal(await page.locator('.row-link').count(),0);
  await page.selectOption('#year','2030');
  await findCase(page,title);
  assert.equal(await modal.locator('[data-action=advance]').count(),0);
  await move(page,'return','법령 근거 보완','요구 작성');
  await enter(page,'ministry');
  await findCase(page,title);
  assert.match(await modal.locator('.history-section').innerText(),/법령 근거 보완/);
  await move(page,'advance','보완 자료 제출','소관 검토');
  await enter(page,'reviewer');
  await findCase(page,title);
  await testReviewRounds(page,title);
  await move(page,'advance','검토 마침','부서 취합');

  await enter(page,'admin');
  await page.click('[data-route="교육부"]');
  const permission=page.locator('.permission-dialog');
  await permission.locator('[name=department]').fill('행정조직과');
  await permission.locator('[type=submit]').click();
  await permission.waitFor({state:'hidden'});
  await page.locator('.permission-panels tr').filter({hasText:'교육부'}).filter({hasText:'행정조직과'}).first().waitFor();
  await enter(page,'collector',1); // 경제조직과: its historical 재경부 cases only.
  assert.match(await page.locator('#active-identity').innerText(),/경제조직과/);
  await page.fill('#q',title);
  assert.equal(await page.locator('.row-link').count(),0);
  await enter(page,'collector',0); // 행정조직과 now collects both 교육부 and 외교부.
  assert.match(await page.locator('#active-identity').innerText(),/행정조직과/);
  await findCase(page,title);
  await move(page,'advance','부서 확인','총괄 취합');
  await enter(page,'lead');
  await findCase(page,title);
  await move(page,'advance','총괄 확정','취합 완료');
  assert.equal(await modal.locator('.history-section li').count(),6);
  assert.equal(await modal.locator('[data-action=return],[data-action=advance]').count(),0);
  await page.reload();
  await enter(page,'lead');
  await findCase(page,title);
  assert.match(await modal.innerText(),/총괄 확정/);
  await modal.getByRole('button',{name:'닫기',exact:true}).first().click();
  const preview=await importFile(page);
  assert.match(preview,/199건/);
  assert.match(preview,/4,726명/);
  await importFile(page);
  assert.match(await page.locator('#toast').innerText(),/이미 가져온/);
  await page.click('[data-view=sheets]');
  const importedSheets=page.locator('#sheet-select option').filter({hasNotText:'가상 시연 자료'});
  assert.equal(await importedSheets.count(),8);
  await page.selectOption('#sheet-select',await importedSheets.nth(5).getAttribute('value'));
  await page.selectOption('#sheet-mode','formula');
  await page.locator('.sheet-table .formula-cell').first().waitFor();
  assert.match(await page.locator('.sheet-table').innerText(),/=/);
}

async function runMinistryImport(context,url) {
  const page=await context.newPage(); await page.goto(url); await enter(page,'ministry');
  const preview=await importFile(page);
  assert.match(preview,/교육부/);
  const count=Number(/요구 (\d+)건/.exec(preview)?.[1]);
  assert.ok(count>0 && count<199);
  await page.fill('#q','');
  const rows=page.locator('.request-table tbody tr');
  for(const row of await rows.all()) {
    assert.match(await row.locator('td').first().innerText(),/^교육부/);
    assert.equal(await row.locator('.step-badge').innerText(),'요구 작성');
  }
  await enter(page,'lead');await page.click('[data-view=sheets]');
  assert.equal(await page.locator('#sheet-select option').filter({hasNotText:'가상 시연 자료'}).count(),0);
  await page.close();
}

async function runLegacyGradeAnalysis(context,url) {
  const page=await context.newPage();
  await page.goto(url);
  // Simulate the persisted document shape of earlier web and Excel imports.
  await page.evaluate(async()=>{
    const {initWorkspace,saveRecord}=await import('/json-store.js');
    await initWorkspace();
    await saveRecord({
      id:'legacy-rank-fixture',title:'종전 직급 표기',ministry:'교육부',year:2031,requestedStaff:12,requestedOrg:0,
      breakdown:{staff:{'일반직':8,'경찰 및 소방':4},
        grades:{'1급':1,'일반직 · 고위 (가)':2,'2급':2,'일반직 · 고위 (나)':3,'경찰 및 소방 · 1급':4}},
      reviews:[{round:1,label:'1차 검토',org:0,staff:7,
        breakdown:{grades:{'일반직 · 1급':1,'일반직 · 고위나':2,'경찰 및 소방 · 1급':4}}}]
    });
  });
  await enter(page,'lead');
  await page.click('[data-view=analysis]');
  await page.selectOption('[data-analysis=measure]','grades');
  const values=await page.locator('[data-analysis=detail] option').evaluateAll(opts=>opts.map(o=>o.value).sort());
  assert.deepEqual(values,['일반직 · 고위가','일반직 · 고위나','경찰 및 소방 · 1급'].sort());
  for(const [key,first,second] of [['일반직 · 고위가',3,1],['일반직 · 고위나',5,2],['경찰 및 소방 · 1급',4,4]]) {
    await page.selectOption('[data-analysis=detail]',key);
    const cells=page.locator('.analysis-total td');
    assert.match(await cells.nth(1).innerText(),new RegExp('^'+first+'\\b'));
    assert.match(await cells.nth(2).innerText(),new RegExp('^'+second+'\\b'));
  }
}

async function runBrowserMigration(context,url) {
  const page=await context.newPage();
  await page.route('**/previous-prototype',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8">'}));
  await page.goto(url+'/previous-prototype');
  await page.evaluate(async()=>{
    const {initialDirectory}=await import('/workflow.js');
    const directory=initialDirectory();
    directory.accounts.find(a=>a.role==='admin').name='이전 시연 관리자';
    localStorage.setItem('org-review.prototype-directory.v1',JSON.stringify(directory));
    const record={id:'legacy-file',title:'기존 브라우저 요구',ministry:'교육부',year:2032,requestedStaff:2,requestedOrg:1,
      reviews:[{round:1,staff:1,org:1}],workflow:{stage:'review',history:[]},attachments:[{
        id:'source',storageKey:'legacy-file/source',name:'원문.txt',size:6
      }]};
    const make=(name,create)=>new Promise((resolve,reject)=>{
      const req=indexedDB.open(name,1);
      req.onupgradeneeded=()=>create(req.result);
      req.onsuccess=()=>{req.result.close();resolve();};
      req.onerror=()=>reject(req.error);
    });
    await make('org-review-workspace-v1',db=>{
      const rows=db.createObjectStore('records',{keyPath:'id'});rows.add(record);
      db.createObjectStore('batches',{keyPath:'id'});
      db.createObjectStore('sheets',{keyPath:'id'});
    });
    await make('org-review-evidence-v1',db=>db.createObjectStore('files').add(new Blob(['원문']),'legacy-file/source'));
  });
  await page.goto(url);
  await enter(page,'admin');
  const sharedDownload=page.waitForEvent('download');
  await page.locator('[data-action=json-download]').click();
  const shared=JSON.parse(await fs.readFile(await (await sharedDownload).path(),'utf8'));
  assert.equal(shared.records.length,15);
  assert.ok(shared.records.every(r=>r.demo));
  const legacyDownload=page.waitForEvent('download');
  await page.locator('[data-action=json-legacy]').click();
  const legacyFile=await (await legacyDownload).path();
  const legacyBytes=await fs.readFile(legacyFile);
  const restore=()=>page.locator('#workspace-file').setInputFiles({name:'이전 자료.json',mimeType:'application/json',buffer:legacyBytes});
  await restore();
  await page.locator('[data-action=confirm-json-restore]').waitFor();
  await page.locator('#modal [data-action=close]').last().click();
  assert.equal((await (await context.request.get(url+'/api/workspace')).json()).records.length,15);
  await restore();
  await page.locator('[data-action=confirm-json-restore]').click();
  await page.locator('.gate-enter').waitFor();
  await enter(page,'reviewer');
  await findCase(page,'기존 브라우저 요구');
  const download=page.waitForEvent('download');
  await page.getByRole('button',{name:'원본 내려받기'}).click();
  assert.equal(await fs.readFile(await (await download).path(),'utf8'),'원문');
  const response=await context.request.get(url+'/api/workspace');
  const saved=await response.json();
  assert.equal(saved.records.length,1);
  assert.equal(saved.directory.accounts.find(a=>a.role==='admin').name,'이전 시연 관리자');
  assert.equal(saved.records[0].reviews[0].staff,1);
  assert.equal(Buffer.from(saved.attachments[0].data,'base64').toString('utf8'),'원문');
}

(async()=>{
  const browser=await chromium.launch({channel:'msedge',headless:true,args:['--no-proxy-server']});
  try {
    const errors=[];
    for (const scenario of [runCases,runMinistryImport,runLegacyGradeAnalysis,runBrowserMigration]) {
      const file=path.join(os.tmpdir(),'org-review-smoke-'+randomUUID()+'.json');
      const {child,url}=await startServer(file);
      const context=await isolatedContext(browser,url,errors);
      try {
        await scenario(context,url);
        const saved=JSON.parse(await fs.readFile(file,'utf8'));
        assert.equal(saved.schemaVersion,1);
        assert.ok(saved.records.length);
        if(scenario===runCases){
          const handoff=saved.records.find(r=>r.title==='부처별 건 이관 검증');
          assert.equal(handoff.workflow.stage,'done');
          assert.equal(handoff.reviews.length,2);
          assert.equal(saved.sheets.filter(s=>s.importId!=='demo-2027-v2').length,8);
        }
      } finally {
        await context.close();
        const stopped=once(child,'exit');child.kill();await stopped;
        await fs.rm(file,{force:true});
      }
    }
    assert.deepEqual(errors,[]);
    console.log('PASS 고위가/고위나 and grades 3–9, grade totals, edits, reload, per-grade analysis; roles, scoped case, review rounds, required return reason, department reassignment, full approval history, year filters, 199-row/8-sheet import, duplicate blocking, ministry-only drafts, phone layout');
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
