# 과제 카드 검증 방법

Node.js 22.12 이상과 데스크톱 Chrome을 사용합니다. 재현 테스트는 독립 브라우저 프로필을 사용합니다. 프런트엔드는 빌드 도구 없이 실행되며 브라우저 자동화에만 루트 개발 의존성이 필요합니다.

```sh
npm install
node scripts/serve.mjs
```

서버를 실행한 상태에서 다른 터미널로 아래 명령을 실행합니다.

```sh
node --test tests/data.test.mjs
node tests/browser.mjs
node tests/editor-browser.mjs
node tests/data-browser.mjs
node tests/examples.mjs
node scripts/build.mjs
node tests/pages-build.mjs
```

Worker 통합 테스트는 [AI 검증 기록](ai-tests.md)의 명령을 따릅니다. 앱의 AI 결과 적용 경로는 루트에서 `node tests/ai-browser.mjs`로 검사합니다. 실제 모델 테스트에는 무료 계정 및 Secret이 필요합니다.

| 카드 | 재현 동작과 확인 대상 | 실행 기록 |
|---|---|---|
| 이미지 편집 | PNG·JPEG 등록, 위조 확장자·손상 파일 거부, 선택 후 마우스 드래그, 색과 크기 조정, 현재 작업 유지 | [편집기](editor-results.md), [통합](test-results.md) |
| SNS 비율과 다운로드 | 네 비율의 PNG를 디코딩하고 편집 Canvas와 RGBA 전체 비교, JPEG 품질과 실제 파일 다운로드, 가이드 제외 확인 | [편집기](editor-results.md), [예제 3장](../examples/README.md) |
| 극단 입력 | 공백·초과 길이·혼합 문자, 극단 비율과 용량, 잘못된 값·파일·JSON, 동시 인코딩·저장 실패 검사 | [입력·기대·실제 결과](test-results.md), [수정한 결함](bug-fixes.md) |
| 템플릿 관리 | 실제 IndexedDB에 사용자 작업 세 개 생성, 조회·변경·삭제, 프로필 내 페이지 새로고침, 공간 부족 시 이전 데이터 비교 | [저장소](data-results.md), [화면 통합](test-results.md) |
| 제출과 배포 | 예제 생성·메타데이터 및 실제 PNG 픽셀 비교, 출처와 Secret 점검, 정적 빌드와 Worker dry run | [예제](../examples/README.md), [AI 검증](ai-tests.md), [출처](../LICENSES.md) |

GitHub Pages 편집기와 공개 저장소의 비로그인 접속을 확인했습니다. 운영 Worker의 상태 및 실제 생성 검사는 AI 검증 기록에서 확인할 수 있습니다. [AI 검증 기록](ai-tests.md) · [공개 결과물 및 소스](../SUBMISSION.md)
