# 직제검토 프로토타입

부처가 제출한 조직·정원 요구를 한 건씩 검토하고 취합하는 웹 앱입니다. 교육부·외교부·재경부의 가상 요구 15건으로 역할별 업무를 시연할 수 있습니다.

## 실행

Node.js 20 이상에서 저장소를 복제한 뒤 저장소 최상위 폴더에서 실행합니다.

```sh
node org-review/server.mjs
```

[로컬 앱 열기](http://127.0.0.1:4174)

첫 화면에서 부처와 역할을 선택합니다. **총괄담당자 → 건별 업무함**에서 전체 15건을 볼 수 있습니다. 변경 사항은 [data/org-review.json](data/org-review.json)에 저장됩니다.

[업무 단계와 엑셀 가져오기 안내](org-review/README.md) · [첨부 자료와 BizRouter 설정](org-review/BIZROUTER.md)
