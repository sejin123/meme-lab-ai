# MEME LAB AI

**일상을 밈으로, 순간을 짤로.** 사진이나 상황 한 줄로 SNS 밈을 만들고 자막·사진·스티커를 직접 편집하는 한국어 웹앱입니다. 회원가입 없이 사용할 수 있습니다.

[공개 웹앱 열기](https://sejin123.github.io/meme-lab-ai/) · [과제 제출문](SUBMISSION.md)

## 바로 실행

Node.js 22.12 이상이 설치된 환경에서 압축을 푼 프로젝트 폴더를 열고 다음 명령을 실행합니다. 로컬 프런트엔드 실행에는 패키지 설치나 API 키가 필요하지 않습니다.

```sh
node scripts/serve.mjs
```

브라우저에서 [로컬 밈 스튜디오](http://127.0.0.1:4173/)를 엽니다. 다른 포트는 `node scripts/serve.mjs 4174`처럼 지정합니다. ES 모듈·IndexedDB·서비스 워커를 사용하므로 HTTP 서버에서 실행하세요. Chrome에서 데스크톱 및 모바일 폭으로 검증했습니다.

공개 앱에서 상황을 한 줄 적고 이미지 준비 방식을 고른 뒤 **밈 시안 생성하기**를 누르세요. 두 방식 모두 자막 시안 다섯 개를 만듭니다.

- **AI가 문구에 맞는 그림을 그려 짤 만들기**는 상황을 바탕으로 새 그림을 그립니다. ‘수채화로’나 ‘사진처럼’ 같은 표현도 쓸 수 있습니다.
- **AI가 인터넷에서 문구에 맞는 사진을 찾아 짤 만들기**는 Wikimedia Commons에서 상황과 어울리는 이미지를 찾아 자막을 붙입니다. 결과의 출처 링크로 원본을 열 수 있습니다. 일치하는 이미지가 없으면 검색을 다시 하거나 그리기 방식으로 바꿀 수 있습니다.

사진을 직접 올리면 그 사진을 사용합니다. 편집기에서 자막만 바꿀 때는 같은 이미지를 유지합니다.

## 기능

| 영역 | 구현 내용 |
|---|---|
| 이미지와 자막 | PNG·JPEG 다중 업로드와 드롭, 파일 내용과 디코딩 검사, 교체·이동·회전·자르기, 여러 자막의 색·글꼴·크기·정렬·외곽선·자간·행간, 터치 드래그와 자동 줄바꿈 |
| 밈 스타일 | 클래식 상·하단 자막, 한국 예능 프리셋 10종, 말풍선·속마음, 좌우·상하 비교와 장면별 자막 |
| 효과 | 강도를 조절하는 필터 14종, 원·화살표와 실제 픽셀을 확대하는 확대경 등 강조 도구 8종, 이모지·검열 바·모자이크 등 스티커 20종 |
| 특수 레이아웃 | 메시지·프로필·시간을 편집하는 가상 대화와 보호된 패러디 표시, 장면별 사진·자막과 제목이 있는 4컷 만화 |
| 추천 자료 | 상황 12개 카테고리, 기본 템플릿 63개, 자체 캐릭터 12개. 기기 내 추천은 키워드, 선택한 분위기, 사진 수와 색상 통계를 사용 |
| SNS와 내보내기 | 1:1, 4:5, 9:16, 16:9, 가이드·선택선을 제외한 PNG·JPEG, JPEG 품질·파일명, SNS 모의 미리보기, 게시글·해시태그 추천 및 복사 |
| 내 작업 | 템플릿 생성·열기·이름 및 속성 수정·삭제, 즐겨찾기, 임시저장, 이미지까지 포함한 JSON 백업·복원. 편집기 상단의 **작업 메뉴**에서 JSON과 초기화 사용 |
| 편집 이력 | 실행 취소·재실행, 요소 복제·삭제·정렬·순서, 키보드 단축키. Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl/Cmd+D, Delete, 방향키 지원 |

## 실제 Gemini 연결

**Windows에서 로컬로 먼저 연결하기** — Google AI Studio에서 무료 프로젝트와 해당 모델의 일일 한도를 확인합니다. `worker` 의존성이 설치된 상태에서 프로젝트 루트의 두 터미널로 `pwsh -NoProfile -File ./scripts/connect-gemini.ps1`와 `node scripts/serve.mjs --local-ai`를 각각 실행합니다. 첫 번째 터미널은 API 키를 숨겨서 입력받고 로컬 Worker를 시작합니다. 새 설정에서는 첫 확인용 한도가 하루 1회입니다. [로컬 설정 안내](worker/README.md)

백엔드는 Cloudflare Workers에서 실행합니다. `GET /api/status`가 준비 상태를 반환하고, `POST /api/generate`가 Gemini 멀티모달 모델에 문구와 축소 이미지를 보내 구조화된 시안 5개를 한 번에 요청합니다. 시안 미리보기와 원클릭 다운로드는 현재 편집 중인 초안을 유지합니다.

1. Google AI Studio에서 **결제 미연결 무료 프로젝트**를 선택하고 해당 계정의 현재 무료 모델과 한도를 확인합니다. 개발 시점 공식 문서에서 확인한 모델 ID는 `gemini-3.1-flash-lite`입니다. [API 키 관리](https://aistudio.google.com/apikey) · [모델 사양](https://ai.google.dev/gemini-api/docs/models/gemini-3.1-flash-lite) · [요금표](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.1-flash-lite)
2. `worker/wrangler.toml`의 `env.production.vars`에서 모델, 허용할 사이트, 사용 한도를 확인합니다. 공개 환경에서는 `https://sejin123.github.io`의 요청을 허용합니다. 2026년 12월 8일 확인한 프로젝트의 무료 한도는 하루 500회이며, 이 중 450회를 공개 앱에 배정했습니다. [프로젝트별 한도](https://aistudio.google.com/rate-limit)
3. `worker` 폴더에서 의존성을 설치하고 Cloudflare에 로그인합니다. 다음 명령은 Worker 배포 및 Secret 등록까지 포함합니다. 키는 Wrangler의 숨겨진 입력창에 입력합니다.

```sh
cd worker
npm ci
npx wrangler login
npx wrangler deploy --env production --dry-run
npm run deploy
npx wrangler secret put GEMINI_API_KEY --env production
```

4. 배포 출력의 Worker HTTPS 주소를 루트 `js/config.js`의 `WORKER_URL`에 넣고 프런트엔드를 배포합니다. 실제 프런트엔드의 Origin을 Worker의 허용 목록에 등록합니다. Pages 프로젝트 하위 경로는 Origin에서 제외합니다.
5. 브라우저에서 첫 AI 전송 안내에 동의하고, 문구만·사진만·둘 다인 입력을 각각 실행합니다. 모드 표시가 **Gemini 생성**인지 확인하고 편집·재생성·다운로드를 검사합니다.

공개 앱은 같은 접속 IP에서 하루 30회까지 생성할 수 있습니다. 학교나 회사에서 공인 IP를 공유하면 이 한도도 함께 사용합니다. 서비스 전체에서 분당 2회까지 요청하며 같은 연결의 최소 간격은 5초입니다. FLUX 그림은 서비스 전체 하루 100회까지 요청합니다. 같은 그림에서 문구나 스타일만 바꿀 때에는 이미지 한도를 쓰지 않습니다. [Worker 운영 안내](worker/README.md)

## GitHub Pages 공개 배포

1. 본인 GitHub 계정에 과제 전용 공개 저장소를 만들고 프로젝트 소스를 `main` 브랜치에 올립니다. `.gitignore`는 실제 키 파일, 패키지 설치 폴더, 개발용 결과물을 제외합니다.
2. 저장소의 **Settings → Pages → Build and deployment → Source**에서 **GitHub Actions**를 선택합니다. [GitHub Pages 공식 설정 안내](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
3. **Actions → Publish MEME LAB AI → Run workflow**를 실행하거나 `main`에 변경을 푸시합니다. 워크플로는 `node scripts/build.mjs`로 웹 공개에 필요한 파일을 `dist/`에 준비하여 배포합니다.
4. Actions가 반환한 실제 Pages URL을 로그아웃 창에서 확인합니다. Worker를 연결했다면 AI와 기기 내 추천을 각각 확인합니다. 계정 인증과 실제 운영 주소 확보 전에는 로컬 URL을 공개 제출 주소로 사용하지 않습니다.

## 데이터와 개인정보

- 편집 상태는 스키마 버전 1의 프로젝트로 관리합니다. 각 사진·요소에 고유 ID와 상대 좌표가 있습니다. `elements`의 유형과 배열 순서로 자막·도형·스티커·말풍선 및 앞뒤 순서를 함께 보관합니다. 초기 스키마 이외의 버전은 안내 후 거부합니다.
- 이미지와 사용자 작업은 IndexedDB에, 유머 스타일 등 소규모 환경 설정은 localStorage에 저장합니다. 브라우저 데이터 삭제 또는 다른 기기로의 이동 전에는 JSON을 내보내세요. 가져올 때 전체 구조와 사진 디코딩이 성공한 후에만 작업을 바꿉니다.
- 가입·로그 수집·SNS 자동 게시는 없습니다. 일반 편집은 기기 안에서 처리합니다. 첫 AI 요청에 동의하면 필요한 문구와 첫 번째 사진의 긴 변 1,024px 이하, 최대 2MiB 분석본을 전송합니다. 다시 인코딩하여 위치 메타데이터를 제거합니다. 무료 Gemini의 입력·출력은 Google의 정책에 따라 제품 개선과 사람의 검토에 사용될 수 있습니다. [Gemini API 약관](https://ai.google.dev/gemini-api/terms)
- 제공 일러스트·글꼴의 출처와 사용자 이미지의 이용 조건은 [리소스 이용 안내](LICENSES.md)에 있습니다.
- AI 그리기는 Gemini의 영문 장면 설명을 Cloudflare Workers AI로 보내고, 인터넷 검색은 시각적인 특징을 요약한 검색어를 Wikimedia Commons로 보냅니다. 가져온 이미지와 출처는 자막과 별도로 프로젝트에 저장됩니다. [이미지 모델](https://developers.cloudflare.com/workers-ai/models/flux-1-schnell/) · [Wikimedia Commons 이용 안내](https://commons.wikimedia.org/wiki/Commons:Reusing_content_outside_Wikimedia)

## 폴더

| 경로 | 역할 |
|---|---|
| `index.html`, `css/`, `js/app.js` | 한국어 제작 화면, 내 작업, 편집기 연결 |
| `js/project.js`, `render.js`, `image-io.js` | 스키마·검증, Canvas 공용 렌더링, 실제 이미지 형식 확인 |
| `js/editor*.js` | 편집 도구·속성·SNS 미리보기·다운로드 |
| `js/catalog.js`, `rules.js`, `storage.js` | 템플릿, 기기 내 추천, IndexedDB 및 JSON |
| `assets/` | 자체 일러스트·아이콘, 번들 글꼴과 라이선스 |
| `worker/` | Gemini 호출, 입력·출력 검증, CORS, 중앙 사용량 제한 |
| `tests/`, `worker/test/`, `examples/` | 실행 가능한 테스트, 결함 기록, 실제 출력한 제출 이미지 |

## 검증과 제한 사항

브라우저·저장소·Worker 검사 방법은 [테스트 안내](tests/test-cases.md), 각 입력과 실제 결과는 [브라우저 통합](tests/test-results.md), [편집기](tests/editor-results.md), [저장소](tests/data-results.md), [AI 연동](tests/ai-tests.md)에 있습니다. 발견한 결함과 재검사 결과는 [수정 기록](tests/bug-fixes.md)에 정리했습니다.

- 입력 사진은 1장당 12MiB, 최대 12장, 4천만 화소, 한 변 20,000px 이하입니다. 편집용 이미지는 긴 변 3,072px 이내로 재인코딩하며 적용한 필터는 이 편집 원본을 보존합니다.
- AI 분석은 첫 번째 사진 한 장을 사용합니다. 비교·4컷용 추가 사진은 기기에 보관합니다. 익명 접속 제한은 공유망에서 합산될 수 있습니다.
- 실제 기종별 터치감과 OS별 이모지 모양에는 차이가 있을 수 있습니다. 검사 환경에서는 각 이미지의 미리보기와 다운로드 픽셀이 일치했습니다. 첫 정상 로딩 및 캐시 설치 후 오프라인에서 다시 열 수 있습니다.
- 일일 생성 한도는 미국 태평양 시간 자정에 갱신됩니다. 같은 Google 프로젝트를 쓰는 다른 앱의 사용량에 따라 무료 한도에 먼저 도달할 수 있습니다. [Worker 상태](https://meme-lab-ai.meme-lab-ai-worker.workers.dev/api/status) · [AI 검증 기록](tests/ai-tests.md)

## 예제

[새벽에 빈 밥그릇을 들고 온 고양이 · 실제 AI 시안 보기](examples/ai-scene.jpg) — 수채화를 요청한 공개 앱에서 받은 다섯 장 중 한 장입니다. 자막은 “여기 사장님, 어제 시킨 게 안 왔는데요? / 환불 말고 식사로 주시죠.”입니다.

| 대학생 클래식 · 1:1 | 직장인 예능 · 4:5 | Gemini POV · 9:16 |
|---|---|---|
| [PNG 열기](examples/meme-01.png) | [PNG 열기](examples/meme-02.png) | [PNG 열기](examples/meme-03.png) |

세 파일의 해상도, 메타데이터 및 픽셀 비교 결과는 [예제 검증 기록](examples/README.md)에 있습니다.
