// Isolated browser fixture: no cloud service and no real provider calls.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const {crc32}=require('node:zlib');
const root=path.resolve(__dirname,'../dist');
const origin='http://localhost:49447';

function zipPart(name,xml) {
  const label=Buffer.from(name), data=Buffer.from(xml), crc=crc32(data);
  const header=Buffer.alloc(30),directory=Buffer.alloc(46),end=Buffer.alloc(22);
  header.writeUInt32LE(0x04034b50);header.writeUInt16LE(20,4);header.writeUInt32LE(crc,14);
  header.writeUInt32LE(data.length,18);header.writeUInt32LE(data.length,22);header.writeUInt16LE(label.length,26);
  directory.writeUInt32LE(0x02014b50);directory.writeUInt16LE(20,4);directory.writeUInt16LE(20,6);
  directory.writeUInt32LE(crc,16);directory.writeUInt32LE(data.length,20);directory.writeUInt32LE(data.length,24);directory.writeUInt16LE(label.length,28);
  end.writeUInt32LE(0x06054b50);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);
  end.writeUInt32LE(directory.length+label.length,12);end.writeUInt32LE(header.length+label.length+data.length,16);
  return Buffer.concat([header,label,data,directory,label,end]).toString('base64');
}
function pdfBytes() {
  const content='BT /F1 12 Tf 20 100 Td (request 12 staff) Tj ET';
  const items=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    '<< /Length '+content.length+' >>\nstream\n'+content+'\nendstream','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let source='%PDF-1.4\n';const offsets=[];
  items.forEach((item,i)=>{offsets.push(source.length);source+=(i+1)+' 0 obj\n'+item+'\nendobj\n';});
  const start=source.length;
  source+='xref\n0 6\n0000000000 65535 f \n'+offsets.map(i=>String(i).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF';
  return Buffer.from(source).toString('base64');
}
(async()=>{
  const browser=await chromium.launch({channel:'msedge',headless:true,args:['--no-proxy-server']});
  try {
    const page=await browser.newPage();
    let fail=true,calls=0,workspace=null,revision=0;
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      assert.equal(url.origin,origin);
      if (url.pathname==='/') return route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><meta charset="utf-8"><main></main>'});
      if (url.pathname==='/api/workspace') {
        if (route.request().method()==='GET') return workspace ?
          route.fulfill({json:workspace,headers:{etag:'"'+revision+'"'}}) : route.fulfill({status:204});
        const headers=route.request().headers();
        assert.equal(workspace?headers['if-match']:headers['if-none-match'],workspace?'"'+revision+'"':'*');
        workspace=route.request().postDataJSON();revision++;
        return route.fulfill({status:204,headers:{etag:'"'+revision+'"'}});
      }
      if (url.pathname==='/api/bizrouter-summary') {
        calls++;
        const input=route.request().postDataJSON();
        assert.match(input.text,/정원 2명/);
        return route.fulfill({status:fail?503:200,json:fail?{error:'키 미설정'}:{summary:'정원 2명을 요청함.',model:'mock',summarizedAt:'2026-01-01'}});
      }
      const file=path.resolve(root,'.'+url.pathname);
      assert.ok(file.startsWith(root+path.sep));
      return route.fulfill({contentType:/\.m?js$/.test(file)?'text/javascript; charset=utf-8':'application/octet-stream',body:await fs.readFile(file)});
    });
    await page.goto(origin);
    const texts=await page.evaluate(async fixtures=>{
      const {extractEvidence}=await import('/attachments.js');
      const out={};
      for (const [name,b64] of Object.entries(fixtures)) {
        const f=new File([Uint8Array.from(atob(b64),c=>c.charCodeAt(0))],name);
        out[name]=(await extractEvidence(f,{})).text;
      }
      return out;
    },{
      'paper.pdf':pdfBytes(),
      'source.docx':zipPart('word/document.xml','<w:document xmlns:w="urn:test"><w:body><w:p><w:r><w:t>직제 </w:t></w:r><w:r><w:t>요구</w:t></w:r></w:p></w:body></w:document>'),
      'source.hwpx':zipPart('Contents/section0.xml','<hs:sec xmlns:hs="urn:section" xmlns:hp="urn:p"><hp:p><hp:run><hp:t>인력 증원</hp:t></hp:run></hp:p></hs:sec>')
    });
    assert.deepEqual(texts,{'paper.pdf':'request 12 staff','source.docx':'직제 요구','source.hwpx':'인력 증원'});
    await page.evaluate(async()=>{
      const {mountAttachments}=await import('/attachments.js');
      const {initWorkspace,loadData,saveRecord}=await import('/json-store.js');
      await initWorkspace();
      window.record=(await loadData()).records.find(r=>r.workflow.stage==='draft');
      mountAttachments(document.querySelector('main'),window.record,{editable:true,
        onSave:async (r,attachment)=>window.record=await saveRecord(r,r.version,undefined,attachment),
        initialFile:new File(['정원 2명'],'자료.txt')});
    });
    await page.getByText('키 미설정').waitFor();
    assert.equal(await page.evaluate(()=>window.record.attachments.length),1);
    assert.equal(await page.evaluate(()=>window.record.attachments[0].summary),undefined);
    fail=false;
    await page.getByRole('button',{name:'BizRouter로 다시 요약'}).click();
    await page.getByText('원본과 AI 요약을 저장했습니다.').waitFor();
    assert.equal(await page.evaluate(()=>window.record.attachments[0].model),'mock');
    const promise=page.waitForEvent('download');
    await page.getByRole('button',{name:'원본 내려받기'}).click();
    const download=await promise;
    assert.equal(download.suggestedFilename(),'자료.txt');
    assert.equal(await fs.readFile(await download.path(),'utf8'),'정원 2명');
    assert.equal(Buffer.from(workspace.attachments[0].data,'base64').toString('utf8'),'정원 2명');
    assert.equal(calls,2);
    console.log('PASS TXT, DOCX, HWPX, PDF; failed summary retains file; retry; per-row original download.');
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
