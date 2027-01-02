# StelNote Fan API

스텔노트(StelNote) 팬 도구에서 쓰는 공개 API입니다. 카페 공지, 치지직 생방송 상태, 곡 목록을 JSON으로 돌려줍니다.

> 스텔노트(StelNote) 팬 커뮤니티 도구에서 제공하는 비공식 공개 API이며, 주식회사 스텔라이브와 공식적인 관련이 없습니다.

- 주소: `https://stelnote-api.stelnote.workers.dev`
- 안내 페이지: 위 주소의 `/` (엔드포인트 설명과 바로 호출해 보는 데모)
- API 색인: `/api`
- v2 (병행 운영): `https://stelnote-api.stelnote.workers.dev/v2` · OpenAPI 3.1 명세 [`openapi.yaml`](openapi.yaml)

## 엔드포인트

| 경로 | 설명 |
| --- | --- |
| `GET /api/notices` | 카페 게시판의 최근 글을 최신 순으로 (기본은 15명 멤버 게시판만, `scope=official` 이면 스텔라이브 공식 공지사항 게시판. 공개 글은 `preview` 에 본문 앞부분, 회원 전용 글은 `null` + 오늘 일정 `scheduleHint`, 방송 시각 `broadcastTime`) |
| `GET /api/notices/important` | 중요 공지만 (`/api/notices?type=important` 와 같음) |
| `GET /api/status` | 오늘 방송 상태 (`/api/live-status` 와 같음) |
| `GET /api/live/chat-stats` | 지금 생방 중인 멤버의 분당 채팅 수·화력 지수 |
| `GET /api/songs` | 곡 목록 (`/api/music/recent` 와 같음) |
| `GET /api/members` | 멤버 ID 목록 |
| `GET /api` | 엔드포인트 색인 (+ 현재 점검 상태 `maintenance`) |

### 점검 상태 (`maintenance`)

`GET /api` 색인 응답에는 공개 서비스의 점검 상태를 요약한 `maintenance` 필드가 함께 들어갑니다.

- 정상: `{ "active": false, "source": "ok" }`
- 점검 중: `{ "active": true, "source": "ok", "message": "공지 기능을 점검 중이에요", "bots": { "all": { "공지": { "message": "…", "since": 1735000000000 } }, "stelnote": { "봇 공지받기": { "message": "…", "since": … } }, "clip": { "하이라이트": { "message": "…", "since": … } } }, "updatedAt": … }`
- `bots` 에는 공개 범위만 담습니다 — `all`(모든 공개 봇), `stelnote`(스텔노트 알림 봇), `clip`(자동클립 수집 봇). 각 항목은 잠긴 기능 이름과 안내문구(`message`), 시작 시각(`since`, ms)입니다.
- 점검 상태를 읽지 못하면 나머지 응답은 그대로 200 이고 `maintenance` 는 `{ "active": false, "source": "unavailable" }` 가 됩니다 — 점검 중으로 잘못 표시하지 않습니다.

### 공지

```bash
curl -s "https://stelnote-api.stelnote.workers.dev/api/notices?member=tabi&limit=5"
curl -s "https://stelnote-api.stelnote.workers.dev/api/notices?scope=official&limit=5"
```

| 파라미터 | 기본 | 설명 |
| --- | --- | --- |
| `scope` | `members` | `members`(15명 멤버 게시판만) · `official`(스텔라이브 공식 공지사항 게시판만) · `all`(둘 다) |
| `member` | 전체 | 멤버 ID (`tabi`, `hina`, `yuni`, …). `scope=official` 과는 같이 쓸 수 없습니다 |
| `limit` | 20 | 1~50 |
| `keyword` | | 제목에 포함된 낱말 |
| `type` | | `important` · `urgent` |
| `pretty` | | `1`이면 들여쓴 JSON |

응답의 각 공지는 `id`, `memberId`, `memberName`, `source`, `menuId`, `title`, `url`, `menuName`, `timestamp`, `isImportant`, `tags`, `broadcastTime`, `dayOff`, `dayOffLabel` 를 갖습니다. 태그는 휴방, 결방, 예정 휴방, 예정 결방, 시간변경, 지각, 조기종료, 합방, 뱅온, 일정, 공지 열한 가지이고, `urgent` 는 이 중 일정이 흔들리는 일곱 가지(휴방·결방·예정 휴방·예정 결방·시간변경·지각·조기종료)만 남깁니다. 응답 맨 위의 `scope` 는 이번 응답이 어느 범위인지(`members`·`official`·`all`) 알려 줍니다.

**공식 공지사항 게시판 (`scope=official`)** — 스텔라이브 카페의 `공지사항` 게시판(menuId `130`, 작성자 `스텔라이브`)입니다. 멤버 개인 게시판이 아니라서 기본 응답(`scope=members`)에는 섞이지 않고, `scope=official`(그 게시판만) 또는 `scope=all`(멤버 게시판과 함께)로 받습니다. 같은 공지 모양에 `memberId: "official"`, `memberName: "스텔라이브"`, `source: "official"`, `menuId: 130` 이 붙습니다. 멤버 게시판 글은 `source: "member"` 와 그 멤버의 `menuId` 입니다. 공식 공지도 전체공개 글이면 `preview` 가 붙고, 회원 전용 글이면 `preview: null` 과 `previewLocked: true` 입니다.

`broadcastTime` 은 제목·본문(전체)·오늘 일정에서 읽은 방송 예정 시각을 24시간제 `HH:MM` 으로 담습니다(찾지 못하면 `null`). `08:30`·`오후 8시`·`저녁 9시 반` 같은 표현을 읽으며, 기준 없는 `8시`는 저녁 방송으로 보아 `20:00` 으로 적습니다. 정정·변경·취소 문맥(`7시 예정이 정정되어서 ... 오후 8시`, `7시 -> 8시`, `7시에서 8시로 변경`, `원래 7시였는데 8시`, `7시 취소하고 8시`)이 있으면 바뀐 뒤 시각을 쓰고, 그런 문맥이 없으면 첫 번째로 나온 시각을 씁니다. `dayOff` 는 제목·본문·일정이 오늘 휴방이나 결방을 말할 때 `true` 이고, 날짜·요일이 붙은 휴방(`18~20일`, `4,5일`, `12/18`, `내일`, `모레`, `금요일` 등)이 오늘이 아니면 `false` 입니다. 이때 날짜 문구는 `dayOffLabel` 에 예: `18~20일 휴방`, `4,5일 휴방`, `12/18 휴방`, `내일 휴방` 처럼 담고(항상 `휴방` 또는 `결방` 으로 끝납니다), 오늘 휴방이면 `오늘 휴방` 처럼 담습니다(휴방 이야기가 없으면 `null`). 제목·본문에 `오늘 방송`·`오후 9시에 옵니다`·`좀 이따 봐요` 같은 오늘 방송 확정 신호가 있고 휴방이 다른 날·향후(`4,5일`, `내일`, `다음 주`, `추후`, 요일 등)를 가리키면 `dayOff` 는 `false` 이고 `dayOffLabel` 에는 그 날짜를 `4,5일 휴방`·`추후 휴방` 처럼 담습니다. 이때 제목의 휴방 태그는 `휴방` 대신 `예정 휴방` 이라서 `/api/status` 가 오늘 휴방(`DAY_OFF`)으로 세지 않습니다.

앞쪽 몇 건에는 `preview` 가 붙습니다. 공개 글은 본문 앞부분(3,500자, 문단·줄바꿈 유지), 회원 전용 글은 `preview: null` 과 `previewLocked: true` 입니다. 오늘(KST) 작성된 글에 `preview` 가 없으면 오늘 StelLight 일정을 한 줄로 정리한 `scheduleHint` 가 붙습니다(일정이 없으면 `null`). 예: `18:20 · 저챗 + 크랙 광고 방송 예정`, `오늘 휴방`, `오늘 방송 예정 (시간 미정)`. 일정은 [StelLight](https://stellight.fans)(MIT 라이선스) 공개 API에서 받아 2분 캐시하고, 실패하면 조용히 `null` 로 둡니다.

### 방송 상태

```bash
curl -s https://stelnote-api.stelnote.workers.dev/api/status
```

`members[].status` 는 다음 다섯 중 하나입니다.

- `LIVE` — 치지직 생방송 중. `live` 에 방제, 카테고리, 시청자 수, 시작 시각
- `ENDED_TODAY` — 지금은 꺼져 있지만 오늘 방송을 켠 기록이 있음. `ended` 에 방제, 시작·종료 시각, 길이, 다시보기 주소
- `DAY_OFF` — 오늘 휴방·결방 공지가 올라옴. `notice` 와 `noticeTag`
- `OFF_AIR_NOTICE` — 휴방이 아닌 지각·시간변경 같은 일정 공지가 있음
- `STANDBY` — 오늘 방송 기록도, 일정 공지도 아직 없음

하루는 06:00 KST 에 시작해 다음날 05:59 에 끝나므로 새벽에 끝난 방송도 그 방송일의 방종으로 들어갑니다. 응답의 `day` 가 지금 방송일이고, `summary` 는 `live`·`endedToday`·`dayOff`·`offAirNotice`·`standby` 를 셉니다.

### 실시간 채팅 화력

```bash
curl -s https://stelnote-api.stelnote.workers.dev/api/live/chat-stats
curl -s "https://stelnote-api.stelnote.workers.dev/api/live/chat-stats?member=tabi"
```

지금 생방 중인 멤버만, 지금 이 순간의 채팅 화력을 돌려줍니다. 15명 방송을 지켜보는 수집기가 10초마다 센 숫자를 20초 캐시로 받아 화력 지수 높은 순으로 정렬합니다. 아무도 방송하지 않으면 `liveCount: 0`, `members: []` 입니다.

| 필드 | 설명 |
| --- | --- |
| `monitored` | 감시 중인 멤버 수(15) |
| `liveCount` | 지금 방송 중인 멤버 수 |
| `updatedAt` | 이 숫자를 만든 시각(ISO) |
| `chatPerMin` | 최근 1분 채팅을 분당으로 환산한 값 |
| `baselinePerMin` | 그 앞 2분의 평소 채팅(분당) |
| `ratio` | 지금이 평소의 몇 배인지. 방송을 켠 지 1분이 안 됐으면 `null` |
| `laughShare` | 최근 1분 채팅 중 ㅋ·ㅎ·ㅠ 등이 들어간 비율(0~1) |
| `donations` | 최근 1분 후원 건수 |
| `fireIndex` | 화력 지수 0~100 — 평소 대비·분당 채팅·ㅋㅋ 비율·후원을 합친 값 |
| `summary` | `liveCount`·`totalChatPerMin`·`hottest` |

화력 지수는 평소 대비 3배·분당 150건·ㅋㅋ 50%·후원 3건이면 100 이 됩니다. 방송이 끝나면 그 멤버는 목록에서 빠집니다.

이 경로는 수집기가 켜져 있어야 답합니다. 수집기가 꺼져 있으면 `502` 와 `live_stats_unavailable` 을 돌려주므로, 위젯에서는 이 에러를 "지금은 볼 수 없음"으로 표시하면 됩니다.

### 곡

```bash
curl -s "https://stelnote-api.stelnote.workers.dev/api/songs?member=tabi&type=original"
```

원곡 20곡과 커버 57곡, 모두 77곡입니다. `member`, `type`(`original`·`cover`), `limit`(기본 20, 최대 77)을 받습니다. 합방곡과 단체곡은 참여한 멤버 모두에게 들어갑니다.

## v2 (병행 운영)

기존 v1 주소와 응답 형식은 그대로 두고, `/v2` 아래에 v2 를 함께 제공합니다. 명세는 [OpenAPI 3.1 `openapi.yaml`](openapi.yaml) 에 있습니다.

- 기본 주소: `https://stelnote-api.stelnote.workers.dev/v2` (예: `/v2/api/clips`)
- 모든 성공 JSON 에 `ok: true` 가 있고, `pretty=1` 이면 들여쓴 JSON 으로 내려줍니다.
- `GET` 외에 `HEAD`(본문 없이 같은 헤더)와 `OPTIONS`(CORS 사전 요청, 204)를 지원합니다.

| 경로 (기본 주소 뒤) | 설명 | TTL |
| --- | --- | ---: |
| `GET /api` | 엔드포인트 색인과 점검 상태 | 300초 |
| `GET /api/members` | 멤버 ID 와 프로필 | 1일 |
| `GET /api/status` | 방송일(06:00 KST 기준) 멤버 상태 | 45초 |
| `GET /api/live/chat-stats` | 생방송 채팅 통계 (`member`) | 20초 |
| `GET /api/notices` | 카페 공지 (`scope`, `member`, `keyword`, `type`, `limit`) | 45초 |
| `GET /api/songs` | 공개 곡 목록 (`member`, `type`, `limit`) | 1시간 |
| `GET /api/clips` | 자동 분류 태그가 붙은 클립 목록 (`member`, `tag`, `limit`, `cursor`) | 45초 |
| `GET /api/changelog` | API 변경 이력 (`limit`, `cursor`) | 1시간 |

### ETag 와 조건부 GET

v2 성공 응답에는 최종 JSON 바이트의 SHA-256 으로 만든 약한 `ETag`(`W/"sn2-…"`), `Cache-Control: public, max-age=…`, `Vary: Accept-Encoding` 이 붙습니다. 받은 `ETag` 를 `If-None-Match` 로 보내 표현이 그대로면 본문 없이 `304` 와 같은 `ETag`·`Cache-Control` 이 돌아옵니다.

```bash
curl -s -D - -o /dev/null "https://stelnote-api.stelnote.workers.dev/v2/api/notices?member=tabi"
curl -s -o /dev/null -w "%{http_code}\n" -H 'If-None-Match: W/"sn2-…"' "https://stelnote-api.stelnote.workers.dev/v2/api/notices?member=tabi"
```

엣지 캐시에는 온전한 200 응답만 보관하고, 캐시 히트에서도 조건부 요청을 평가하며 `Cache-Control` 의 남은 유효 시간을 다시 계산해 내려줍니다. 오류 응답은 `304` 로 바꾸지 않습니다.

### 오류 (RFC 9457)

v2 오류는 모두 `Content-Type: application/problem+json` 과 `Cache-Control: no-store` 로 내려줍니다. HTTP 상태와 `status` 가 같고, `type` 은 오류 종류의 고정 URI, `code` 는 분기용 확장 필드입니다. 외부 오류 원문과 스택은 응답에 싣지 않습니다.

```json
{
  "type": "https://stelnote-api.stelnote.workers.dev/v2/problems/invalid_limit",
  "title": "잘못된 요청",
  "status": 400,
  "detail": "limit 은 1 이상 50 이하의 정수여야 합니다.",
  "code": "invalid_limit",
  "instance": "/v2/occurrences/…"
}
```

- `400` — `unknown_member`, `invalid_scope`, `invalid_type`, `invalid_limit`, `invalid_tag`, `invalid_cursor`
- `404` — `not_found` (v2 에는 v1 별칭 경로가 없고 대표 경로만 있습니다)
- `405` — `method_not_allowed` (`Allow: GET, HEAD, OPTIONS` 포함)
- `500` — `internal_error`
- `502` / `503` — `upstream_error`, 채팅 통계는 `live_stats_unavailable` (503 에는 `Retry-After` 포함)

### 클립과 변경 이력

- `GET /v2/api/clips` — `tag` 는 `노래`, `게임`, `토크`, `합방`, `사고/레전드`, `방종/인사`, `더빙/상황극`, `이벤트/기념일`, `기타` 중 하나이고 주 태그 또는 보조 태그에 있으면 걸립니다. `member` 와 함께 쓰면 둘 다 맞아야 합니다. `publishedAt` 내림차순, 같은 시각이면 `id` 오름차순이며 `limit` 은 1~50(기본 20)입니다. `limit+1` 개를 확인해 다음 항목이 있으면 마지막으로 반환한 항목 기준의 불투명한 `nextCursor` 를 주고, 다음 요청에 그대로 전달하면 이어서 조회합니다. 커서는 경로와 정규화한 필터에 묶여 있어 다른 필터에 쓰면 `400 invalid_cursor` 입니다.
- 클립 목록은 공개 저장소 `panda-lror7l/chzzk-vod-worker` 의 `x-clips-data` 브랜치 `clips.json`(X 멤버 클립 해시태그 수집분, 최근 30일·하루 한 번 갱신)을 읽어 만듭니다. `src/lib/clips.js` 가 수집분을 `{ id, memberIds, title, url, publishedAt }` 로 다듬고(수집 때 붙은 멤버가 `memberIds` 맨 앞, 본문에 다른 멤버의 클립 해시태그가 있으면 함께 넣음), 제목은 `classifyClip(title)` 로 분류해 `primaryTag`·`secondaryTags` 를 붙입니다. 수집분은 엣지 캐시에 5분 보관하고 같은 격리 환경에서는 45초 동안 메모로 재사용하며, 원본을 읽지 못하면 하루 안의 마지막 수집분을 대신 쓰고 그것도 없으면 `502 upstream_error` problem+json 으로 답합니다.
- `GET /v2/api/changelog` — `{ id, version, publishedAt, kind, breaking, paths, summary }` 목록을 같은 커서 방식으로 내려줍니다. `kind` 는 `added`, `changed`, `deprecated`, `removed`, `fixed` 중 하나이고 `paths: []` 는 전체 경로에 적용됩니다.

### 제목 분류기 (`classifyClip`)

`src/lib/classifyClip.js` 의 `classifyClip(title)` 은 제목 문자열만으로 주 태그와 보조 태그(최대 2개)를 돌려주는 순수 ES 모듈입니다. 브라우저·Cloudflare Workers·Node.js 에서 외부 호출이나 별도 패키지 없이 동작합니다.

```js
import { classifyClip, scoreClip } from "./src/lib/classifyClip.js";

classifyClip("노래하다가 터진 방송사고"); // { primaryTag: "사고/레전드", secondaryTags: ["노래"] }
scoreClip("노래하다가 터진 방송사고");    // { "사고/레전드": 12, 합방: 0, 노래: 9, 게임: 0, 토크: 0, "방종/인사": 0, "더빙/상황극": 0, "이벤트/기념일": 0 }
```

제목은 NFKC 정규화·소문자화 뒤 보이지 않는 구분 문자를 지우고 밑줄과 연속 공백을 공백 하나로 바꿉니다. 범주별 가중치 합이 4점 이상인 것만 태그가 되고, 동점은 `사고/레전드 → 합방 → 노래 → 게임 → 토크 → 방종/인사 → 더빙/상황극 → 이벤트/기념일` 순이며, `기타` 의 보조 태그는 항상 빈 배열입니다. '노래방', '리그 오브 레전드', '종합방송', '게임 끝', '사고 싶다' 처럼 오탐이 나기 쉬운 표현은 범주별로 가려 냅니다.

- 화자 표기는 이름 뒤 `:` 또는 `)` 하나에 2점이고 서로 다른 두 이름이면 총 4점입니다. 괄호 안 단어나 `좌`·`우`·`왼쪽`·`오른쪽`, 이미지·음원 같은 표기는 화자로 세지 않습니다.
- 선곡은 `가수 - 곡명` 한 쌍을 보며 앞쪽 이모지·기호와 뒤쪽 클립 메모(하이라이트·소장용 등)는 걷어 냅니다. 날짜나 문장이 대시로 나뉜 경우는 제외합니다.
- `메이플` 은 시럽·나무·라떼를 뺀 나머지 언급을 게임으로 봅니다. 생일·크리스마스 파티는 게임에서 제외합니다.
- 회귀 테스트는 `test/classifyClip.test.js` 에 있습니다.

## 캐시

원본 서비스 호출을 줄이려고 응답과 외부 조회를 나눠 캐시합니다.

| 대상 | TTL |
| --- | --- |
| `/api/status` | 45초 |
| `/api/live/chat-stats` | 20초 |
| `/api/notices*` | 45초 |
| `/api/songs` | 1시간 |
| `/api/members` | 1일 |
| 치지직 생방송 조회 | 45초 |
| 카페 게시판 조회 | 45초 |
| StelLight 오늘 일정 조회 | 2분 |

## 데이터

- 카페: 네이버 카페 스텔라이브 공개 게시글 중 멤버 게시판(`⭐│…`) 14곳과 공식 공지사항 게시판(menuId `130`, `scope=official`). 설립자 강지 게시판은 카페에 없어 공지 대상에서 빠집니다.
- StelLight: [stellight.fans](https://stellight.fans) 공개 일정 API. MIT 라이선스 오픈소스 팬 프로젝트([doras/stellight-api](https://github.com/doras/stellight-api))의 데이터를 오늘(KST) 일정에 한해 씁니다.
- 치지직: `api.chzzk.naver.com` 공개 채널 API의 생방송 상세.
- 곡: [스텔 노트](https://panda-lror7l.github.io/stelnote/)의 공개 곡 데이터.
- 카페 글이 지워지거나 비공개로 바뀌면 목록에서 빠지고, 고친 제목은 다음 조회에 반영됩니다.

## 개발

```bash
npm install
npm test          # node:test (v1·v2·분류기)
npx wrangler dev  # 로컬 실행
npx wrangler deploy

# OpenAPI 3.1 명세·예시·분류기 검증
python -m pip install PyYAML jsonschema openapi-spec-validator
python scripts/validate-openapi.py
```

`.github/workflows/test.yml` 은 `main` 에 푸시하거나 PR 을 열 때 `npm test` 와 `scripts/validate-openapi.py` 를 실행합니다.

`/api/live/chat-stats` 는 채팅 화력을 모으는 수집기 주소를 `CLIP_BOT_STATS_URL` 시크릿으로 받습니다. 저장소에는 주소를 두지 않고, `wrangler secret put CLIP_BOT_STATS_URL` 로 넣습니다. 그 시크릿이 없으면 이 경로만 503 으로 답하고 나머지는 그대로 동작합니다.

6시간마다 도는 API 스키마 감시(`scripts/check-schema.mjs`, `.github/workflows/api-schema-monitor.yml`)는 `/api/notices` 의 `broadcastTime`(24시간제 `HH:MM` 또는 `null`)·`dayOff`(boolean)·`dayOffLabel`(휴방·결방 라벨 또는 `null`)과 `scope=official`·`scope=all` 응답, 기본 응답에 공식 공지가 섞이지 않는 것까지 확인합니다.

## 문의

버그·건의는 GitHub 이슈로 남겨 주세요. 보안 문제는 **stelnote@yongji.is-a.dev** 로 알려 주시면 됩니다.

## 라이선스

MIT
