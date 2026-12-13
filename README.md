# StelNote Fan API

스텔노트(StelNote) 팬 도구에서 쓰는 공개 API입니다. 카페 공지, 치지직 생방송 상태, 곡 목록을 JSON으로 돌려줍니다.

> 스텔노트(StelNote) 팬 커뮤니티 도구에서 제공하는 비공식 공개 API이며, 주식회사 스텔라이브와 공식적인 관련이 없습니다.

- 주소: `https://stelnote-api.stelnote.workers.dev`
- 안내 페이지: 위 주소의 `/` (엔드포인트 설명과 바로 호출해 보는 데모)
- API 색인: `/api`

## 엔드포인트

| 경로 | 설명 |
| --- | --- |
| `GET /api/notices` | 15명 카페 게시판의 최근 글을 최신 순으로 |
| `GET /api/notices/important` | 중요 공지만 (`/api/notices?type=important` 와 같음) |
| `GET /api/status` | 오늘 방송 상태 (`/api/live-status` 와 같음) |
| `GET /api/songs` | 곡 목록 (`/api/music/recent` 와 같음) |
| `GET /api/members` | 멤버 ID 목록 |
| `GET /api` | 엔드포인트 색인 |

### 공지

```bash
curl -s "https://stelnote-api.stelnote.workers.dev/api/notices?member=tabi&limit=5"
```

| 파라미터 | 기본 | 설명 |
| --- | --- | --- |
| `member` | 전체 | 멤버 ID (`tabi`, `hina`, `yuni`, …) |
| `limit` | 20 | 1~50 |
| `keyword` | | 제목에 포함된 낱말 |
| `type` | | `important` · `urgent` |
| `pretty` | | `1`이면 들여쓴 JSON |

응답의 각 공지는 `id`, `memberId`, `memberName`, `title`, `url`, `menuName`, `timestamp`, `isImportant`, `tags` 를 갖습니다. 태그는 휴방, 결방, 시간변경, 지각, 조기종료, 합방, 뱅온, 일정, 공지 아홉 가지이고, `urgent` 는 이 중 일정이 흔들리는 다섯 가지(휴방·결방·시간변경·지각·조기종료)만 남깁니다.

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

### 곡

```bash
curl -s "https://stelnote-api.stelnote.workers.dev/api/songs?member=tabi&type=original"
```

원곡 20곡과 커버 57곡, 모두 77곡입니다. `member`, `type`(`original`·`cover`), `limit`(기본 20, 최대 77)을 받습니다. 합방곡과 단체곡은 참여한 멤버 모두에게 들어갑니다.

## 캐시

원본 서비스 호출을 줄이려고 응답과 외부 조회를 나눠 캐시합니다.

| 대상 | TTL |
| --- | --- |
| `/api/status` | 45초 |
| `/api/notices*` | 120초 |
| `/api/songs` | 1시간 |
| `/api/members` | 1일 |
| 치지직 생방송 조회 | 45초 |
| 카페 게시판 조회 | 120초 |

## 데이터

- 카페: 네이버 카페 스텔라이브 공개 게시글 중 멤버 게시판(`⭐│…`) 14곳. 설립자 강지 게시판은 카페에 없어 공지 대상에서 빠집니다.
- 치지직: `api.chzzk.naver.com` 공개 채널 API의 생방송 상세.
- 곡: [스텔 노트](https://panda-lror7l.github.io/stelnote/)의 공개 곡 데이터.
- 카페 글이 지워지거나 비공개로 바뀌면 목록에서 빠지고, 고친 제목은 다음 조회에 반영됩니다.

## 개발

```bash
npm install
npm test          # node:test, 34개
npx wrangler dev  # 로컬 실행
npx wrangler deploy
```

## 라이선스

MIT
