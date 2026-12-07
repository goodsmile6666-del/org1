import {initialDirectory, STAGE_LABELS} from './workflow.js';
import {rankKey} from './request-grades.js';
import {roundLabel} from './ui.js';

// These cases, offices and workload assumptions are fictional.
const examples = [
  {ministry: '교육부', code: 'edu', cases: {
    draft: {
      title: '학교 학습자료 접근성 점검 인력 보강', office: '학습자료지원센터', unit: '소속', theme: '학습 접근성',
      note: '시범학교에서 제출하는 전자 교재의 자막과 대체 텍스트를 점검할 인력을 요청합니다.',
      ranks: {7: 3, 8: 3, 9: 4}
    },
    review: {
      title: '교원 연수 신청 상담 인력 보강', office: '교원연수지원과', unit: '본부', theme: '교원 연수',
      note: '연수 접수가 겹치는 기간에 문의 접수와 수강 일정 조정을 분담하려는 요구입니다.',
      ranks: {6: 1, 7: 2, 8: 1}
    },
    collect: {
      title: '학교시설 점검자료 표준화팀 신설', office: '학교환경기획과', unit: '본부', theme: '학교 시설',
      note: '학교별로 다른 시설 점검표를 공통 양식으로 바꾸고 누락 항목을 확인할 팀을 요청합니다.',
      orgName: '시설자료표준화팀', ranks: {5: 1, 6: 1, 7: 2, 8: 1},
      reviews: [{decision: '조정수용', ranks: {5: 1, 6: 1, 7: 2}, note: '표준화팀 신설을 반영합니다. 자료 접수는 기존 창구와 통합하여 8급 1명을 제외합니다.'}]
    },
    final: {
      title: '권역 학습교구 공동 대여 인력 보강', office: '교구공유지원센터', unit: '소속', theme: '교육 자원 공유',
      note: '교구 발송·회수 일정과 수리 요청을 함께 관리할 인력을 요청합니다.',
      ranks: {6: 1, 7: 2, 8: 3},
      reviews: [
        {decision: '조정수용', ranks: {7: 2, 8: 1}, note: '발송과 회수 업무를 기준으로 운영 인력 3명을 반영합니다.'},
        {decision: '조정수용', ranks: {6: 1, 7: 2, 8: 1}, note: '권역 간 배차 조정 업무를 추가로 확인하여 6급 1명을 더 반영합니다.'}
      ]
    },
    done: {
      title: '교육통계 오류 정정 접수팀 신설', office: '교육통계운영과', unit: '본부', theme: '통계 품질',
      note: '학교의 통계 정정 요청을 접수하고 처리 결과를 안내할 별도 팀을 요청합니다.',
      orgName: '통계정정지원팀', ranks: {5: 1, 7: 2, 8: 2},
      reviews: [{decision: '불수용', ranks: {}, orgName: '', note: '기존 통계 상담창구에서 정정 접수까지 맡을 수 있어 별도 기구와 증원을 반영하지 않습니다.'}]
    }
  }},
  {ministry: '외교부', code: 'mfa', cases: {
    draft: {
      title: '공관 공동구매 정산 인력 보강', office: '공관조달지원과', unit: '본부', theme: '공관 운영',
      note: '여러 공관이 함께 구매한 물품의 비용 배분과 증빙 대조를 맡을 인력을 요청합니다.',
      ranks: {6: 1, 7: 2}
    },
    review: {
      title: '공관 통번역 용어 관리팀 신설', office: '언어서비스기획과', unit: '본부', theme: '언어 서비스',
      note: '공관에서 쓰는 안내문의 용어를 정리하고 언어별 번역본을 관리할 팀을 요청합니다.',
      orgName: '공관용어지원팀', ranks: {5: 1, 7: 2, 8: 1},
      reviews: [{decision: '보류', ranks: {}, orgName: '', note: '공관별 번역 요청 건수와 기존 검수 인력의 업무량을 보완한 뒤 재검토합니다.'}]
    },
    collect: {
      title: '순회 영사민원 예약 안내 인력 보강', office: '순회민원지원실', unit: '소속', theme: '영사 민원',
      note: '이동 민원창구의 방문 일정을 조정하고 예약 변경을 안내할 인력을 요청합니다.',
      ranks: {7: 1, 8: 2, 9: 1},
      reviews: [{decision: '수용', note: '접수·예약 변경·현장 안내의 교대 운영을 위해 요구한 4명을 모두 반영합니다.'}]
    },
    final: {
      title: '공관 기록물 이관 목록 정비 인력 보강', office: '공관기록지원실', unit: '소속', theme: '기록 관리',
      note: '이관 대상 기록물의 목록을 대조하고 보존 상자별 식별 정보를 정비할 인력을 요청합니다.',
      ranks: {6: 1, 7: 2, 8: 1},
      reviews: [{decision: '조정수용', ranks: {7: 2, 8: 1}, note: '목록 대조와 상자 표기 담당 3명을 반영합니다. 일정 관리는 기존 책임자가 맡습니다.'}]
    },
    done: {
      title: '공관 야간 문의 연계팀 신설', office: '영사연락지원과', unit: '본부', theme: '영사 민원',
      note: '시차로 생기는 야간 문의를 해당 공관의 주간 담당자에게 인계할 팀을 요청합니다.',
      orgName: '야간문의연계팀', ranks: {5: 1, 6: 1, 7: 2},
      reviews: [
        {decision: '조정수용', ranks: {7: 2}, orgName: '', note: '기존 연락반에서 인계를 맡는 조건으로 7급 2명을 우선 반영합니다.'},
        {decision: '수용', note: '권역별 교대 시간표를 확인하여 전담팀 1개와 팀장을 포함한 4명을 반영합니다.'}
      ]
    }
  }},
  {ministry: '재경부', code: 'fin', cases: {
    draft: {
      title: '지역 재정 비교자료 검증 인력 보강', office: '지역재정자료과', unit: '본부', theme: '재정 통계',
      note: '지역별 비교표에서 회계 기간과 지표 단위가 일치하는지 확인할 인력을 요청합니다.',
      ranks: {6: 1, 7: 3, 8: 1}
    },
    review: {
      title: '회계 서식 질의 분류 인력 보강', office: '회계서식지원센터', unit: '소속', theme: '회계 상담',
      note: '서식 작성 문의를 지출·정산·결산으로 분류하여 담당자에게 배정할 인력을 요청합니다.',
      ranks: {6: 1, 7: 2, 8: 1}
    },
    collect: {
      title: '재정통계 공표 일정 조정팀 신설', office: '재정통계기획과', unit: '본부', theme: '재정 통계',
      note: '부서별 통계 공표 일정을 대조하고 겹치는 발표를 조정할 팀을 요청합니다.',
      orgName: '공표일정조정팀', ranks: {5: 1, 6: 1, 7: 1},
      reviews: [{decision: '조정수용', ranks: {6: 1, 7: 1}, orgName: '', note: '기존 통계기획 부서에서 일정을 조정하도록 하고 실무 인력 2명만 반영합니다.'}]
    },
    final: {
      title: '예산 분류코드 정비 인력 보강', office: '예산분류지원과', unit: '본부', theme: '예산 분류',
      note: '새 분류코드와 이전 코드의 대응표를 작성하고 중복 항목을 확인할 인력을 요청합니다.',
      ranks: {6: 1, 7: 2, 8: 2},
      reviews: [
        {decision: '조정수용', ranks: {6: 1, 7: 1, 8: 1}, note: '대응표 작성과 중복 점검에 필요한 정원 3명을 반영합니다.'},
        {decision: '조정수용', ranks: {6: 1, 7: 2, 8: 1}, note: '과거 사업의 코드 대조 물량을 재산정해 7급 1명을 추가 반영합니다.'}
      ]
    },
    done: {
      title: '지역 회계 순회교육 운영 인력 보강', office: '지역회계교육센터', unit: '소속', theme: '회계 교육',
      note: '순회교육의 강의 일정, 교육 물품 배송, 수강 신청을 나누어 맡을 인력을 요청합니다.',
      ranks: {7: 2, 8: 1, 9: 1},
      reviews: [{decision: '수용', note: '현장 운영 일정에 따라 강의 지원 2명과 물품·접수 담당 각 1명을 반영합니다.'}]
    }
  }}
];

function allocation(ranks, orgName) {
  const staff = Object.values(ranks).reduce((sum, n) => sum + n, 0);
  const grades = Object.fromEntries(Object.entries(ranks).map(([rank, n]) => [rankKey(Number(rank)), n]));
  return {
    staff, org: orgName ? 1 : 0,
    breakdown: {orgName, staff: {'일반직': staff}, grades, org: orgName ? {'5급': 1} : {}, changes: {}}
  };
}

const handoffs = [
  {role: 'ministry', day: 1, note: '소관 검토를 위해 요구를 제출합니다.'},
  {role: 'reviewer', day: 4, note: '검토 결과를 부서 취합으로 보냅니다.'},
  {role: 'collector', day: 5, note: '소관 부서의 검토 결과를 확인하고 총괄 취합으로 보냅니다.'},
  {role: 'lead', day: 6, note: '이번 요구 건의 총괄 취합을 확정합니다.'}
];

export function demoRows() {
  const {accounts, routes} = initialDirectory();
  const stages = Object.keys(STAGE_LABELS);
  return examples.flatMap(({ministry, code, cases}, ministryIndex) => {
    const {department} = routes.find(route => route.ministry === ministry);
    const actors = accounts.filter(a => a.ministry === ministry || a.department === department || a.role === 'lead');
    return stages.map((stage, index) => {
      const request = cases[stage];
      const requested = allocation(request.ranks, request.orgName ?? '');
      const at = offset => new Date(Date.UTC(2026, 10, 2 + ministryIndex * 5 + index + offset)).toISOString();
      const history = handoffs.slice(0, index).map(({role, day, note}, i) => ({
        from: stages[i], to: stages[i + 1], at: at(day), role, actor: actors.find(a => a.role === role).name, note
      }));
      const reviews = (request.reviews ?? []).map((review, i) => ({
        round: i + 1, label: roundLabel(i + 1), decision: review.decision, note: review.note,
        unit: request.unit, createdAt: at(i + 2),
        ...allocation(review.ranks ?? request.ranks, review.orgName ?? requested.breakdown.orgName)
      }));
      const createdAt = at(0);
      const updatedAt = [createdAt, ...history.map(e => e.at), ...reviews.map(r => r.createdAt)].sort().at(-1);
      return {
        id: 'demo-workflow-v2-' + code + '-0' + (index + 1), demo: true, version: 1,
        year: 2027, ministry, title: request.title, office: request.office, unit: request.unit,
        type: request.orgName ? '기구 신설 및 인력 보강' : '인력 보강', theme: request.theme,
        note: '가상 시연 자료. ' + request.note, requestedStaff: requested.staff, requestedOrg: requested.org,
        breakdown: requested.breakdown, reviews, workflow: {stage, history}, createdAt, updatedAt
      };
    });
  });
}
