# Gemini 무료 AI 연결

프런트엔드만 실행해도 편집, 다운로드, 규칙 기반 추천을 사용할 수 있습니다. AI 추천은 한 번의 Gemini 요청으로 자막 시안 다섯 개를 받습니다. **AI가 문구에 맞는 그림을 그려 짤 만들기**는 Gemini의 영문 장면 설명으로 FLUX.1 schnell에 그림 한 장을 요청합니다. **AI가 인터넷에서 문구에 맞는 사진을 찾아 짤 만들기**는 Gemini가 만든 검색어로 Wikimedia Commons를 검색하고, 이용 조건과 파일 형식을 확인한 이미지 및 출처를 반환합니다. 검색 모드는 FLUX 이미지 한도를 소비하지 않습니다. 직접 올린 사진은 두 모드보다 우선하며 분석용 축소본을 Gemini에만 보냅니다.

## 모델과 무료 계정 확인

1. Google AI Studio의 API Keys 화면에서 **결제를 연결하지 않은 프로젝트**를 선택해 키를 발급합니다. 키를 복사할 곳은 로컬의 비공개 설정 또는 Wrangler의 숨겨진 Secret 입력창입니다. [API 키 관리](https://aistudio.google.com/apikey)
2. 해당 프로젝트의 요금 등급이 Free인지 확인합니다. 2026년 12월 7일 확인한 `gemini-3.1-flash-lite`는 표준 텍스트·이미지 입력과 텍스트 출력에 무료 티어를 제공하며 구조화된 응답을 지원합니다. 계정에서 모델이 보이지 않거나 무료 이용이 불가능하면 규칙 기반 모드를 유지합니다. [모델 사양](https://ai.google.dev/gemini-api/docs/models/gemini-3.1-flash-lite) · [공식 가격표](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.1-flash-lite)
3. AI Studio에서 프로젝트의 현재 RPD, RPM, TPM과 같은 프로젝트에서 쓰는 다른 앱의 사용량을 확인합니다. 무료 한도는 모델·프로젝트마다 달라지며 RPD는 미국 태평양 시간 자정에 갱신됩니다. [활성 한도](https://aistudio.google.com/rate-limit) · [한도 설명](https://ai.google.dev/gemini-api/docs/rate-limits)

## 설치와 로컬 실행

Node.js 24 LTS와 npm이 있는 환경에서 실행합니다. 테스트는 Node 내장 SQLite를 사용합니다.

```powershell
cd worker
npm ci
npm test
node test/browser.mjs
```

브라우저 검사는 로컬 Chrome 또는 Edge가 필요합니다. 자동 검색이 안 되면 `BROWSER_EXECUTABLE`에 실행 파일 경로를 지정합니다. 테스트의 외부 공급자 응답은 고정된 시험 데이터이며 Gemini 사용량을 소비하지 않습니다.

로컬에서 실제 모델을 연결하려면 `worker/.dev.vars`에 `GEMINI_API_KEY`와 계정 무료 한도보다 낮은 `GLOBAL_DAILY_LIMIT`를 설정합니다. 이 파일은 Git에서 제외합니다. 로컬 Worker를 `127.0.0.1:8787`에서 실행하고 프로젝트 루트에서 `node scripts/serve.mjs --local-ai`를 실행하면 프런트엔드가 해당 Worker에 연결됩니다. Cloudflare 대시보드의 요금제는 Workers Free를 사용합니다. 무료 플랜에서 SQLite 기반 Durable Object를 사용할 수 있습니다. [Cloudflare 공식 요금 안내](https://developers.cloudflare.com/durable-objects/platform/pricing/)

| wrangler.toml 변수 | 설정 방법 |
|---|---|
| `GEMINI_MODEL` | 검토한 모델 ID는 `gemini-3.1-flash-lite`입니다. 모델 교체 시 무료 가격·기능을 다시 확인하고 `src/index.js`의 허용 목록 및 호환성을 함께 갱신합니다. |
| `ALLOWED_ORIGINS` | 로컬 기본값은 localhost 및 127.0.0.1의 4173 포트입니다. `production` 환경은 공개 Pages의 Origin인 `https://sejin123.github.io`만 허용합니다. |
| `GLOBAL_DAILY_LIMIT` | 로컬 기본값 0은 AI 호출을 끕니다. 2026년 12월 8일 AI Studio에서 이 모델의 프로젝트 무료 한도(하루 500회, 분당 15회, 분당 입력 토큰 250,000개)를 확인해 공개 앱에 하루 450회를 배정했습니다. [현재 한도 확인](https://aistudio.google.com/rate-limit) |
| `CLIENT_DAILY_LIMIT` | 운영은 하루 30회, 로컬 기본값은 5회입니다. Cloudflare가 확인한 접속 IP를 HMAC으로 변환해 횟수를 집계합니다. 같은 공인 IP를 사용하는 사람은 한도를 공유합니다. |
| `SCENE_DAILY_LIMIT` | 운영 환경의 Workers AI 바인딩은 `SCENE_AI`입니다. 새 장면당 FLUX.1 schnell을 4단계로 한 번 호출하며, 서비스 전체에서 UTC 기준 하루 최대 100회로 제한합니다. 무료 계정의 Workers AI 할당량(하루 10,000 Neurons)은 다른 앱과 공유합니다. 계정 또는 앱 한도, 모델 오류, 시간 초과 시 같은 Gemini 응답에 담긴 벡터 삽화를 사용합니다. [Cloudflare 요금 및 모델별 사용량](https://developers.cloudflare.com/workers-ai/platform/pricing/) |
| `GLOBAL_MINUTE_LIMIT` | 기본 2회로, 최근 60초를 집계합니다. 계정의 RPM과 입력 토큰 예산 중 작은 쪽을 기준으로 낮춰 설정합니다. |
| `MIN_INTERVAL_SECONDS` | 동일 연결에서 최소 5초입니다. |
| `TURNSTILE_SITE_KEY` | 무료 Turnstile 위젯을 사용하는 경우 실제 프런트엔드 호스트를 등록하고 공개 사이트 키를 설정합니다. 비공개 키는 `TURNSTILE_SECRET_KEY` Secret으로 등록합니다. 두 값 중 하나만 있으면 AI가 비활성화됩니다. [Turnstile 설정](https://developers.cloudflare.com/turnstile/get-started/) |

```powershell
npm run dev
```

Windows에서는 프로젝트 루트에서 `pwsh -NoProfile -File ./scripts/connect-gemini.ps1`로 키 등록과 Worker 시작을 함께 할 수 있습니다. 새 설정은 무료 프로젝트 확인 후 첫 검사용으로 일일 1회를 사용합니다. 기존 `worker/.dev.vars`가 있으면 그대로 사용합니다. 다른 터미널에서 `node scripts/serve.mjs --local-ai`를 실행하고 [로컬 앱](http://127.0.0.1:4173/)을 여세요. 공개 배포용 Worker 주소는 아래 배포 절차에서 설정합니다.

## Worker 배포와 Pages 연결

1. `worker` 폴더에서 `npx wrangler login`으로 자신의 Cloudflare 계정을 인증합니다.
2. `npx wrangler deploy --env production --dry-run`으로 대상 설정과 번들을 확인합니다. `npm run deploy`는 `wrangler deploy --env production`을 실행해 기존 이름 `meme-lab-ai`로 배포합니다. 운영 환경은 `QUOTA` 바인딩을 명시하고 최상위 `v1` 마이그레이션에서 SQLite 클래스 `Quota`를 상속합니다.
3. `npx wrangler secret put GEMINI_API_KEY --env production`을 실행한 뒤 숨김 입력창에 키를 입력합니다. Turnstile을 활성화할 때는 `env.production.vars.TURNSTILE_SITE_KEY`를 설정하고 `npx wrangler secret put TURNSTILE_SECRET_KEY --env production`으로 비공개 키를 등록합니다.
4. 배포가 반환한 실제 HTTPS Origin을 `js/config.js`의 `WORKER_URL`에 입력하고 Pages 프런트엔드를 다시 배포합니다. Origin에는 `/api`를 붙이지 않습니다.
5. Worker의 `/api/status`에서 `available: true`를 확인합니다. 이 응답은 설정 준비 상태입니다. 실제 모델 권한은 동의 후 생성한 결과 카드의 **Gemini** 표시와 캡션을 확인해야 검증됩니다.
6. 공개 앱에서 문구를 입력하고 **동의하고 생성**을 눌러 **Gemini 생성** 표시와 시안 5개를 확인합니다. 개인·서비스 전체 한도와 시간 경계는 `npm test`로 재현할 수 있습니다.

## 요청 및 보관 정책

- 텍스트로 새 장면을 만들 때 Gemini의 내부 필드 `imageBrief`는 이미지 모델에 전달할 영문 장면 설명입니다. 180~650자를 목표로 주체의 행동과 소품의 위치를 묘사하고, 사진을 지정하면 촬영 장면을, 기본값으로는 글자 없는 삽화를 묘사합니다. 유효한 설명은 벡터 경로가 손상되어도 연결된 이미지 모델에 전달할 수 있습니다. 설명이 없는 기존 응답은 검증된 벡터로 그림을 만듭니다.
- `GET /api/status`는 사용 가능 여부, 안내 문구, 공개 Turnstile 사이트 키만 반환합니다. `POST /api/generate`는 허용 Origin의 JSON 요청만 받습니다. 입력 필드는 `js/ai-client.js`와 `worker/src/validation.js`에 정의합니다.
- 무료 운영에서는 유료 모델 대체나 자동 재시도를 수행하지 않습니다. 시안 하나당 별도 요청을 보내지 않습니다. 유효한 단일 요청을 보낼 때 중앙 SQLite 트랜잭션에서 먼저 사용량을 예약합니다. 공급자 오류·취소도 사용량을 회복시키지 않아 중복 사용을 막습니다.
- 전송 크기는 문구 1,000자, 사진 긴 변 1,024px 및 2MiB입니다. 사진을 새 Canvas에 그려 JPEG로 인코딩한 후 부가 메타데이터를 제거합니다. 서버는 프레임 크기와 파일 구조를 다시 검사합니다. 편집기에 보관된 원본에는 이 분석 축소본을 덮어쓰지 않습니다.
- 서비스가 API에 전달한 분석 입력과 응답을 서버 로그나 데이터베이스에 보관하는 기능은 없습니다. 제한 데이터에는 IP 원문 대신 키가 있는 해시, 불투명한 요청 ID, 시간과 한도 날짜만 들어갑니다. 26시간이 지난 예약 기록은 Durable Object 알람이 제거합니다.
- Google의 무료 서비스 약관에 따라 입력과 결과가 제품·모델 개선에 사용되고 사람이 검토할 수 있습니다. 개인정보, 민감하거나 기밀인 자료를 보내지 마세요. 운영자는 제공 지역·연령·서비스 조건도 확인합니다. 무료 서비스 제공에 제한이 있는 지역에서는 로컬 편집과 규칙 추천을 사용할 수 있습니다. [Gemini API 약관](https://ai.google.dev/gemini-api/terms)
- Gemini 제한 시간은 새 장면을 그릴 때 43초, 사진 분석이나 기존 장면의 자막을 만들 때 30초입니다. 모두 한 번의 요청에서 최소 사고 수준으로 시안 다섯 개를 만듭니다. 이미지 모델을 사용할 때 Gemini는 예비 도형만 간단히 그리고, 이미지 모델은 영문 장면 설명을 받아 최대 18초 동안 그림을 만듭니다. 호출 중 취소해도 공급자에서 이미 처리한 요청은 집계될 수 있습니다.
- Worker는 받은 그림의 파일 형식과 크기를 검사합니다. 브라우저는 디코딩한 그림을 다섯 자막 시안에 적용합니다. 대체 삽화를 사용할 때에는 Worker와 브라우저가 색상과 경로를 검사한 후 Canvas에서 PNG로 만듭니다. 결과 이미지는 프로젝트에 포함되어 JSON으로 백업하거나 오프라인에서 다시 열 수 있습니다. 업로드한 사진이나 이미 그린 그림으로 문구만 다시 만들 때에는 새 그림을 요청하지 않습니다.

2026년 12월 8일 운영 Worker를 배포하고 Gemini 키를 Cloudflare Secret으로 등록했습니다. GitHub Pages Origin에서 상태 조회가 `available: true`를 반환했고, 생성 전 사전 요청(OPTIONS)은 HTTP 204를 반환했습니다. [운영 상태](https://meme-lab-ai.meme-lab-ai-worker.workers.dev/api/status) · [검증 기록](../tests/ai-tests.md)
