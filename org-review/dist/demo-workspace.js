import {demoRows} from './demo-rows.js';
import {initialDirectory, STAGE_LABELS} from './workflow.js';

export function createDemoWorkspace() {
  const sourceName='2027년도 가상 시연 자료', importId='demo-2027-v2';
  const records=demoRows().map((row,index)=>({...row,version:1,sourceName,sourceRow:index+2}));
  const detailRows=[{n:1,cells:{A:'연번', B:'부처', C:'소관 부서', D:'본부/소속', E:'요구 내용', F:'기구 명칭',
    G:'요구 기구(개)', H:'요구 정원(명)', I:'업무 단계', J:'최근 검토 기구(개)', K:'최근 검토 정원(명)'}}];
  for(const row of records){
    const latest=row.reviews.at(-1);
    detailRows.push({n:row.sourceRow,cells:{A:row.serial ?? row.sourceRow-1,B:row.ministry,C:row.office,D:row.unit,
      E:row.title,F:row.breakdown.orgName,G:row.requestedOrg,H:row.requestedStaff,I:STAGE_LABELS[row.workflow.stage],
      J:latest?.org ?? '',K:latest?.staff ?? ''}});
  }
  const totals=[{n:1,cells:{A:'부처',B:'요구 건수',C:'요구 기구(개)',D:'요구 정원(명)'}}];
  const last=detailRows.length;
  for(const ministry of new Set(records.map(row=>row.ministry))){
    const n=totals.length+1;
    const rows=records.filter(row=>row.ministry===ministry);
    const group="'원본자료'!$B$2:$B$"+last;
    totals.push({n,cells:{A:ministry,B:rows.length,
      C:rows.reduce((sum,r)=>sum+r.requestedOrg,0),D:rows.reduce((sum,r)=>sum+r.requestedStaff,0)},
      formulas:{B:'=COUNTIF('+group+',A'+n+')',C:'=SUMIF('+group+',A'+n+",'원본자료'!$G$2:$G$"+last+')',
        D:'=SUMIF('+group+',A'+n+",'원본자료'!$H$2:$H$"+last+')'}});
  }
  const sheets=[{name:'원본자료',columns:11,rows:detailRows},{name:'부처별 총괄',columns:4,rows:totals}]
    .map((sheet,index)=>({...sheet,id:importId+'/'+index,importId,sourceName,rowCount:sheet.rows.length}));
  const batches=[{id:importId,name:sourceName,sheets:sheets.map(({rows,...meta})=>meta)}];
  return {schemaVersion:1,records,batches,sheets,directory:initialDirectory(),attachments:[]};
}
