# 첨부 자료와 BizRouter 연결

부처담당자는 작성 중인 요구 건을 열어 **파일 첨부·AI 요약**을 선택합니다. 앱은 원본을 해당 건에 저장하고 본문을 추출한 뒤 BizRouter에 요약을 요청합니다. 담당자는 원본을 내려받아 요약과 대조할 수 있습니다. 요청이 실패하면 원본 옆의 **BizRouter로 다시 요약** 버튼으로 재시도합니다. 요약문에는 응답 모델을 함께 표시합니다.

지원 형식은 텍스트(TXT·MD·CSV), DOCX, HWPX, 텍스트가 포함된 PDF, 정기직제 XLSX입니다. 한 파일은 8MB까지, 요약 본문은 48,000자까지 처리합니다. PDF는 기기에 포함된 PDF.js로 읽습니다. 스캔본은 OCR 처리한 문서를, 기존 HWP는 HWPX로 변환한 파일을 사용하세요. XLSX 첨부는 요구 건과 같은 연도·부처의 해당 행만 요약합니다. 부처가 섞인 통합 엑셀은 총괄 자료 가져오기에서 사용합니다.

## 로컬 앱

서버 프로세스에 `BIZROUTER_API_KEY`와 `BIZROUTER_MODEL` 환경 변수를 설정하고 `node server.mjs`를 시작합니다. 모델명은 해당 API 키에 허용된 ID를 사용하세요. 첨부 원본과 요약 결과는 요구 건과 함께 작업 공간의 JSON 파일에 보관합니다. API 키는 서버 환경에만 둡니다.

## 비공개 Sites 프로토타입

비공개 시연 사이트의 런타임 비밀 변수에도 `BIZROUTER_API_KEY`와 `BIZROUTER_MODEL`을 설정할 수 있습니다. 서버가 사이트 방문자와 요청 출처를 확인한 뒤 BizRouter를 호출합니다. 키나 모델을 설정하기 전에도 원본을 저장하고 내려받을 수 있습니다.

BizRouter는 서버에서 [공식 Chat Completions API](https://bizrouter.ai/docs/chat-completions)를 호출합니다. 서버 키는 [BizRouter 인증 문서](https://bizrouter.ai/docs/authentication), 모델 ID는 [지원 모델 조회](https://bizrouter.ai/docs/models)를 참고하세요.
