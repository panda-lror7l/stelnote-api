// 루트 안내 페이지.
import { MEMBERS } from "../data/members.js";

const memberRows = MEMBERS.map(
  (m) => `          <tr>
            <td><code>${m.id}</code></td>
            <td>${m.name}</td>
            <td>${m.gen}</td>
            <td><a href="https://chzzk.naver.com/${m.chzzkId}" target="_blank" rel="noopener">치지직</a></td>
            <td>${m.cafeMenuId ? "카페 공지" : "—"}</td>
          </tr>`
).join("\n");

export function renderGuide() {
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>StelNote Fan API — 스텔노트 팬 API</title>
<meta name="description" content="스텔노트 팬 커뮤니티 도구에서 운영하는 비공식 공개 API. 카페 공지, 치지직 방송 상태, 곡 목록을 JSON으로 제공합니다.">
<style>
  :root {
    color-scheme: dark;
    --bg: #0a0b0d;
    --panel: #111317;
    --panel-2: #15181d;
    --line: #232830;
    --line-soft: #1a1e24;
    --text: #e7e9ee;
    --muted: #8d95a3;
    --accent: #7dd3fc;
    --accent-soft: #0d2a36;
    --ok: #86efac;
    --warn: #fcd34d;
    --code: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
  }
  * { box-sizing: border-box; }
  html { scroll-behavior: smooth; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font-family: system-ui, -apple-system, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif;
    line-height: 1.65;
    -webkit-font-smoothing: antialiased;
  }
  a { color: var(--accent); text-decoration: none; }
  a:hover { text-decoration: underline; }
  .wrap { max-width: 1020px; margin: 0 auto; padding: 0 22px; }
  header {
    position: sticky; top: 0; z-index: 10;
    background: rgba(10, 11, 13, 0.82);
    backdrop-filter: blur(10px);
    border-bottom: 1px solid var(--line-soft);
  }
  .bar { display: flex; align-items: center; gap: 14px; height: 58px; }
  .brand { display: flex; align-items: center; gap: 9px; font-weight: 650; letter-spacing: -0.01em; }
  .brand .dot { width: 9px; height: 9px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 12px rgba(125, 211, 252, 0.7); }
  .tag {
    font-family: var(--code); font-size: 11px; color: var(--muted);
    border: 1px solid var(--line); border-radius: 999px; padding: 2px 8px;
  }
  .bar nav { margin-left: auto; display: flex; gap: 18px; font-size: 14px; color: var(--muted); }
  .bar nav a { color: var(--muted); }
  .bar nav a:hover { color: var(--text); text-decoration: none; }
  .hero { padding: 74px 0 40px; }
  .hero h1 { font-size: clamp(30px, 5vw, 44px); line-height: 1.2; margin: 0 0 14px; letter-spacing: -0.03em; }
  .hero p.lead { font-size: 17px; color: #c3c9d4; max-width: 640px; margin: 0 0 26px; }
  .notice-line { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; color: var(--warn); border: 1px solid #3a3020; background: #1a1610; border-radius: 8px; padding: 6px 11px; }
  .base {
    display: flex; flex-wrap: wrap; align-items: center; gap: 10px;
    background: var(--panel); border: 1px solid var(--line); border-radius: 12px;
    padding: 12px 14px; margin: 22px 0 16px; font-family: var(--code); font-size: 14px;
  }
  .base .label { color: var(--muted); font-family: system-ui, sans-serif; font-size: 12px; }
  .base code { color: var(--accent); }
  .copy {
    margin-left: auto; background: var(--panel-2); color: var(--muted); border: 1px solid var(--line);
    border-radius: 7px; padding: 5px 10px; font-size: 12px; cursor: pointer;
  }
  .copy:hover { color: var(--text); border-color: #333a45; }
  .chips { display: flex; flex-wrap: wrap; gap: 8px; }
  .chip { font-size: 12.5px; color: #b9c1cd; background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 5px 10px; }
  section { padding: 38px 0; border-top: 1px solid var(--line-soft); scroll-margin-top: 70px; }
  h2 { font-size: 22px; margin: 0 0 6px; letter-spacing: -0.02em; }
  h2 .num { color: var(--muted); font-family: var(--code); font-size: 14px; margin-right: 8px; }
  .sub { color: var(--muted); font-size: 14.5px; margin: 0 0 20px; }
  pre {
    background: var(--panel); border: 1px solid var(--line); border-radius: 12px;
    padding: 16px 18px; overflow: auto; font-family: var(--code); font-size: 13px; line-height: 1.6;
    margin: 0;
  }
  pre.small { font-size: 12.3px; max-height: 340px; }
  pre { scrollbar-width: thin; scrollbar-color: #2c333d transparent; }
  pre::-webkit-scrollbar { width: 10px; height: 10px; }
  pre::-webkit-scrollbar-thumb { background: #2c333d; border-radius: 6px; }
  pre::-webkit-scrollbar-track { background: transparent; }
  .k { color: #7dd3fc; } .s { color: #a7f3d0; } .c { color: #6f7887; } .n { color: #fcd34d; }
  #demo-out { white-space: pre-wrap; word-break: break-word; }
  .endpoint {
    background: var(--panel); border: 1px solid var(--line); border-radius: 14px;
    padding: 20px 20px 6px; margin: 18px 0;
  }
  .endpoint h3 { margin: 0 0 4px; font-size: 16.5px; }
  .path { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin: 8px 0 12px; }
  .method { font-family: var(--code); font-size: 11.5px; color: #04121a; background: var(--accent); border-radius: 6px; padding: 2px 7px; font-weight: 700; }
  .path code { font-family: var(--code); font-size: 14px; color: var(--text); }
  .path .alias { font-size: 12px; color: var(--muted); }
  table { width: 100%; border-collapse: collapse; font-size: 13.5px; margin: 6px 0 16px; }
  th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--line-soft); vertical-align: top; }
  th { color: var(--muted); font-weight: 500; font-size: 12.5px; }
  td code { font-family: var(--code); font-size: 12.5px; color: var(--accent); }
  .desc { color: var(--muted); font-size: 13px; margin: 0 0 10px; }
  .demo { background: var(--panel); border: 1px solid var(--line); border-radius: 14px; padding: 18px; }
  .demo .row { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
  .demo button {
    background: var(--panel-2); color: var(--text); border: 1px solid var(--line); border-radius: 8px;
    padding: 7px 12px; font-size: 13px; cursor: pointer;
  }
  .demo button:hover { border-color: #3a4250; }
  .demo .meta { font-family: var(--code); font-size: 12px; color: var(--muted); margin-bottom: 10px; }
  .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
  @media (max-width: 760px) {
    .grid2 { grid-template-columns: 1fr; }
    .bar nav { display: none; }
    .hero { padding-top: 46px; }
    table.members { display: block; overflow-x: auto; white-space: nowrap; }
  }
  footer { border-top: 1px solid var(--line-soft); padding: 34px 0 60px; color: var(--muted); font-size: 13px; }
  footer .disclaimer { color: #c2c8d2; margin-bottom: 10px; }
  .foot-links { display: flex; flex-wrap: wrap; gap: 16px; }
</style>
</head>
<body>
<header>
  <div class="wrap bar">
    <div class="brand"><span class="dot"></span>StelNote Fan API <span class="tag">v1</span></div>
    <nav>
      <a href="#start">시작하기</a>
      <a href="#endpoints">엔드포인트</a>
      <a href="#members">멤버</a>
      <a href="#notes">유의사항</a>
    </nav>
  </div>
</header>

<main class="wrap">
  <div class="hero">
    <h1>스텔노트 팬 API</h1>
    <p class="lead">
      카페 공지, 치지직 생방송 상태, 공개 곡 목록을 한 번에 JSON으로 받아 쓰는 API입니다.
      응답은 Cloudflare 엣지에서 짧게 캐시됩니다.
    </p>
    <div class="notice-line">비공식 팬 프로젝트 · 스텔라이브와 공식적인 관련이 없습니다</div>
    <div class="base">
      <span class="label">BASE URL</span>
      <code id="base-url">https://stelnote-api.stelnote.workers.dev</code>
      <button class="copy" data-copy="https://stelnote-api.stelnote.workers.dev">복사</button>
    </div>
    <div class="chips">
      <span class="chip">CORS 허용</span>
      <span class="chip">캐시 20~300초</span>
    </div>
  </div>

  <section id="start">
    <h2><span class="num">01</span>시작하기</h2>
    <p class="sub">터미널에서 바로 확인해 보세요.</p>
    <pre><span class="c"># 15명 중 지금 방송 중인 멤버와 오늘 휴방 공지</span>
curl -s https://stelnote-api.stelnote.workers.dev/api/status

<span class="c"># 타비 최근 공지 5건</span>
curl -s "https://stelnote-api.stelnote.workers.dev/api/notices?member=tabi&limit=5"

<span class="c"># 스텔라이브 공식 공지사항 게시판 5건 (scope=official)</span>
curl -s "https://stelnote-api.stelnote.workers.dev/api/notices?scope=official&limit=5"

<span class="c"># 중요 공지만 (휴방·시간변경·지각·결방 등)</span>
curl -s "https://stelnote-api.stelnote.workers.dev/api/notices?type=important&limit=10"

<span class="c"># 지금 생방 중인 멤버의 분당 채팅 수·화력 지수</span>
curl -s https://stelnote-api.stelnote.workers.dev/api/live/chat-stats</pre>
    <p class="sub" style="margin-top:18px">브라우저에서 바로 호출해 보기</p>
    <div class="demo">
      <div class="row">
        <button data-demo="/api/status">/api/status</button>
        <button data-demo="/api/notices?limit=5">/api/notices?limit=5</button>
        <button data-demo="/api/notices?scope=official&limit=5">/api/notices?scope=official</button>
        <button data-demo="/api/notices?type=important&limit=5">/api/notices?type=important</button>
        <button data-demo="/api/songs?member=tabi&limit=5">/api/songs?member=tabi</button>
        <button data-demo="/api/live/chat-stats">/api/live/chat-stats</button>
      </div>
      <div class="meta" id="demo-meta">버튼을 누르면 실제 응답이 여기에 표시됩니다.</div>
      <pre class="small" id="demo-out">// 대기 중</pre>
      <div style="height:8px"></div>
    </div>
  </section>

  <section id="endpoints">
    <h2><span class="num">02</span>엔드포인트</h2>
    <p class="sub">모든 응답은 UTF-8 JSON이고, 실패하면 <code>ok: false</code>와 <code>error.code</code>를 돌려줍니다.</p>

    <div class="endpoint">
      <h3>카페 공지</h3>
      <div class="path"><span class="method">GET</span><code>/api/notices</code></div>
      <p class="desc">기본으로는 15명 멤버의 카페 게시판에서 최근 글을 모아 최신 순으로 돌려줍니다. <code>scope=official</code> 이면 스텔라이브 공식 공지사항 게시판(menuId <code>130</code>)만, <code>scope=all</code> 이면 둘을 함께 돌려줍니다. 한 번에 최대 50건입니다. 공개 글은 본문 앞부분을 <code>preview</code>에 함께 담고, 회원 전용 글은 <code>null</code>로 둘니다. 제목·본문·오늘 일정에서 읽은 방송 예정 시각은 <code>broadcastTime</code>(24시간제 <code>HH:MM</code>, 없으면 <code>null</code>)에, 오늘 휴방·결방 여부는 <code>dayOff</code>에, 휴방 날짜 문구는 <code>dayOffLabel</code>(예: <code>18~20일 휴방</code>, <code>내일 휴방</code>, 없으면 <code>null</code>)에 담습니다. 날짜가 붙은 휴방이 오늘이 아니면 <code>dayOff</code>는 <code>false</code>이고 <code>dayOffLabel</code>에 그 날짜가 남습니다. 제목·본문에 <code>오늘 방송</code>·<code>오후 9시에 옵니다</code> 같은 오늘 방송 확정 신호가 있고 휴방이 다른 날·향후(<code>4,5일</code>, <code>내일</code>, <code>다음 주</code>, <code>추후</code> 등)를 가리키면 <code>dayOff</code>는 <code>false</code>, <code>dayOffLabel</code>은 <code>4,5일 휴방</code>·<code>추후 휴방</code>처럼 담고 제목 태그는 <code>예정 휴방</code>이 됩니다.</p>
      <table>
        <tr><th>파라미터</th><th>설명</th></tr>
        <tr><td><code>scope</code></td><td><code>members</code>(기본, 멤버 게시판만) · <code>official</code>(스텔라이브 공지사항 게시판만) · <code>all</code>(둘 다)</td></tr>
        <tr><td><code>member</code></td><td>멤버 ID로 거르기 (<code>tabi</code>, <code>hina</code> …). <code>scope=official</code> 과는 함께 쓸 수 없습니다</td></tr>
        <tr><td><code>limit</code></td><td>개수. 기본 20, 최대 50</td></tr>
        <tr><td><code>keyword</code></td><td>제목에 포함된 낱말로 거르기</td></tr>
        <tr><td><code>type</code></td><td><code>important</code> 또는 <code>urgent</code></td></tr>
        <tr><td><code>pretty</code></td><td><code>1</code>이면 들여쓴 JSON</td></tr>
      </table>
      <p class="desc">공식 공지사항 게시판 글은 같은 공지 모양에 <code>memberId: "official"</code>, <code>memberName: "스텔라이브"</code>, <code>source: "official"</code>, <code>menuId: 130</code> 으로 붙습니다. 멤버 게시판 글은 <code>source: "member"</code> 와 그 멤버의 <code>menuId</code> 입니다.</p>
      <pre class="small"><span class="c">// GET /api/notices?member=tabi&limit=2</span>
{
  <span class="k">"ok"</span>: <span class="n">true</span>,
  <span class="k">"count"</span>: <span class="n">2</span>,
  <span class="k">"scope"</span>: <span class="s">"members"</span>,
  <span class="k">"notices"</span>: [
    {
      <span class="k">"id"</span>: <span class="s">"1164636"</span>,
      <span class="k">"memberId"</span>: <span class="s">"tabi"</span>,
      <span class="k">"memberName"</span>: <span class="s">"아라하시 타비"</span>,
      <span class="k">"source"</span>: <span class="s">"member"</span>,
      <span class="k">"menuId"</span>: <span class="n">152</span>,
      <span class="k">"title"</span>: <span class="s">"냐 카페공지 어디가써ㅡㅡ"</span>,
      <span class="k">"url"</span>: <span class="s">"https://cafe.naver.com/tteokbokk1/1164636"</span>,
      <span class="k">"menuName"</span>: <span class="s">"⭐│타비"</span>,
      <span class="k">"timestamp"</span>: <span class="s">"2026-12-13T03:14:22.000Z"</span>,
      <span class="k">"isImportant"</span>: <span class="n">false</span>,
      <span class="k">"tags"</span>: [],
      <span class="k">"broadcastTime"</span>: <span class="s">"21:00"</span>,
      <span class="k">"dayOff"</span>: <span class="n">false</span>,
      <span class="k">"dayOffLabel"</span>: <span class="n">null</span>,
      <span class="k">"preview"</span>: <span class="s">"오늘 방송은 9시에 켠니다!"</span>
    }
  ]
}</pre>
    </div>

    <div class="endpoint">
      <h3>중요 공지</h3>
      <div class="path"><span class="method">GET</span><code>/api/notices/important</code><span class="alias">= /api/notices?type=important</span></div>
      <p class="desc">제목에서 휴방·결방·시간 변경·지각·조기종료·합방·공지·일정·뱅온 표현을 찾아 태그를 붙이고, 그중 중요한 글만 남깁니다. <code>?type=urgent</code>는 일정이 흔들리는 글(휴방·결방·예정 휴방·예정 결방·시간변경·지각·조기종료)만 남깁니다. <code>scope</code> 도 같이 쓸 수 있습니다.</p>
      <table>
        <tr><th>태그</th><th>읽는 표현</th></tr>
        <tr><td><code>휴방</code></td><td>휴방, 휴뱅, 류방, 쉬는 날</td></tr>
        <tr><td><code>결방</code></td><td>결방</td></tr>
        <tr><td><code>예정 휴방</code></td><td>오늘 방송과 다른 날·향후 휴방이 섞인 제목</td></tr>
        <tr><td><code>예정 결방</code></td><td>오늘 방송과 다른 날·향후 결방이 섞인 제목</td></tr>
        <tr><td><code>시간변경</code></td><td>시간 변경, 시간병경, 늦방, 당겨서</td></tr>
        <tr><td><code>지각</code></td><td>지각</td></tr>
        <tr><td><code>조기종료</code></td><td>조기 종료, 일찍 종료</td></tr>
        <tr><td><code>합방</code></td><td>합방, 합동방송</td></tr>
        <tr><td><code>뱅온</code></td><td>뱅온, 켰습니다</td></tr>
        <tr><td><code>일정</code></td><td>일정, 스케줄, 시간표</td></tr>
        <tr><td><code>공지</code></td><td>공지, 알림, 안내</td></tr>
      </table>
    </div>

    <div class="endpoint">
      <h3>오늘 방송 상태</h3>
      <div class="path"><span class="method">GET</span><code>/api/status</code><span class="alias">= /api/live-status</span></div>
      <p class="desc">치지직 생방송 여부와 오늘자 카페 공지, 오늘 방송 기록을 함께 봅니다. 방송일은 06:00 KST 에 시작해 다음날 05:59 에 끝나며, 생방송·다시보기 조회는 45초 캐시라서 여러 번 불러도 원본 호출이 늘지 않습니다.</p>
      <table>
        <tr><th>status</th><th>뜻</th></tr>
        <tr><td><code>LIVE</code></td><td>지금 방송 중. <code>live</code>에 방제·카테고리·시청자 수</td></tr>
        <tr><td><code>ENDED_TODAY</code></td><td>지금은 꺼져 있지만 오늘 방송을 켠 기록이 있음. <code>ended</code>에 방제·시작·종료·길이</td></tr>
        <tr><td><code>DAY_OFF</code></td><td>오늘 휴방·결방 공지가 있음. <code>notice</code>와 <code>noticeTag</code></td></tr>
        <tr><td><code>OFF_AIR_NOTICE</code></td><td>휴방이 아닌 지각·시간변경 같은 일정 공지가 있음</td></tr>
        <tr><td><code>STANDBY</code></td><td>오늘 방송 기록도, 일정 공지도 아직 없음</td></tr>
      </table>
      <p class="desc">응답의 <code>day</code>가 지금 방송일이고, <code>summary</code>는 <code>live</code>·<code>endedToday</code>·<code>dayOff</code>·<code>offAirNotice</code>·<code>standby</code> 를 셉니다.</p>
      <pre class="small"><span class="c">// GET /api/status</span>
{
  <span class="k">"ok"</span>: <span class="n">true</span>,
  <span class="k">"checkedAt"</span>: <span class="s">"2026-12-13T13:05:00.000Z"</span>,
  <span class="k">"day"</span>: <span class="s">"2026-12-13"</span>,
  <span class="k">"summary"</span>: { <span class="k">"total"</span>: <span class="n">15</span>, <span class="k">"live"</span>: <span class="n">11</span>, <span class="k">"endedToday"</span>: <span class="n">2</span>, <span class="k">"dayOff"</span>: <span class="n">1</span>, <span class="k">"offAirNotice"</span>: <span class="n">0</span>, <span class="k">"standby"</span>: <span class="n">1</span> },
  <span class="k">"members"</span>: [
    {
      <span class="k">"memberId"</span>: <span class="s">"tabi"</span>,
      <span class="k">"memberName"</span>: <span class="s">"아라하시 타비"</span>,
      <span class="k">"status"</span>: <span class="s">"LIVE"</span>,
      <span class="k">"chzzkUrl"</span>: <span class="s">"https://chzzk.naver.com/live/a6c4ddb09cdb160478996007bff35296"</span>,
      <span class="k">"live"</span>: {
        <span class="k">"title"</span>: <span class="s">"명조 공방 같이 보기 !"</span>,
        <span class="k">"category"</span>: <span class="s">"talk"</span>,
        <span class="k">"viewers"</span>: <span class="n">3378</span>,
        <span class="k">"openedAt"</span>: <span class="s">"2026-12-13T11:39:05.000Z"</span>
      },
      <span class="k">"notice"</span>: <span class="n">null</span>
    }
  ]
}</pre>
    </div>

    <div class="endpoint">
      <h3>실시간 채팅 화력</h3>
      <div class="path"><span class="method">GET</span><code>/api/live/chat-stats</code></div>
      <p class="desc">지금 생방 중인 멤버만 골라 분당 채팅 수·평소 대비 배수·ㅋㅋ 비율·화력 지수를 돌려줍니다. 15명 방송을 지켜보는 쪽이 10초마다 센 숫자를 20초 캐시로 받아 화력 지수가 높은 순으로 정리합니다. 아무도 방송하지 않으면 <code>liveCount: 0</code>, <code>members: []</code> 입니다.</p>
      <table>
        <tr><th>필드</th><th>설명</th></tr>
        <tr><td><code>monitored</code></td><td>감시 중인 멤버 수(15)</td></tr>
        <tr><td><code>liveCount</code></td><td>지금 방송 중인 멤버 수</td></tr>
        <tr><td><code>chatPerMin</code></td><td>최근 1분 채팅을 분당으로 환산한 값</td></tr>
        <tr><td><code>baselinePerMin</code></td><td>그 앞 2분의 평소 채팅(분당)</td></tr>
        <tr><td><code>ratio</code></td><td>지금이 평소의 몇 배인지. 방송을 켠 지 1분이 안 됐으면 <code>null</code></td></tr>
        <tr><td><code>laughShare</code></td><td>최근 1분 채팅 중 ㅋ·ㅎ·ㅠ 등이 들어간 비율(0~1)</td></tr>
        <tr><td><code>donations</code></td><td>최근 1분 후원 건수</td></tr>
        <tr><td><code>fireIndex</code></td><td>화력 지수 0~100 — 평소 대비·분당 채팅·ㅋㅋ 비율·후원을 합친 값</td></tr>
      </table>
      <table>
        <tr><th>파라미터</th><th>설명</th></tr>
        <tr><td><code>member</code></td><td>멤버 ID로 한 명만 보기 (<code>tabi</code>, <code>nana</code> …)</td></tr>
        <tr><td><code>pretty</code></td><td><code>1</code>이면 들여쓴 JSON</td></tr>
      </table>
      <p class="desc">화력 지수는 평소 대비 3배·분당 150건·ㅋㅋ 50%·후원 3건이면 100 이 되도록 담았습니다. 방송이 끝나면 그 멤버는 목록에서 빠지고, 한 번도 방송하지 않은 시간대에는 0명으로 나옵니다.</p>
      <pre class="small"><span class="c">// GET /api/live/chat-stats</span>
{
  <span class="k">"ok"</span>: <span class="n">true</span>,
  <span class="k">"updatedAt"</span>: <span class="s">"2026-12-14T12:00:10.000Z"</span>,
  <span class="k">"liveCount"</span>: <span class="n">2</span>,
  <span class="k">"monitored"</span>: <span class="n">15</span>,
  <span class="k">"summary"</span>: { <span class="k">"liveCount"</span>: <span class="n">2</span>, <span class="k">"totalChatPerMin"</span>: <span class="n">94</span>, <span class="k">"hottest"</span>: { <span class="k">"memberId"</span>: <span class="s">"tabi"</span>, <span class="k">"memberName"</span>: <span class="s">"아라하시 타비"</span>, <span class="k">"fireIndex"</span>: <span class="n">62</span> } },
  <span class="k">"members"</span>: [
    {
      <span class="k">"memberId"</span>: <span class="s">"tabi"</span>,
      <span class="k">"memberName"</span>: <span class="s">"아라하시 타비"</span>,
      <span class="k">"color"</span>: <span class="s">"#a9e5ff"</span>,
      <span class="k">"title"</span>: <span class="s">"명조 공방 같이 보기 !"</span>,
      <span class="k">"viewers"</span>: <span class="n">3378</span>,
      <span class="k">"chatPerMin"</span>: <span class="n">74</span>,
      <span class="k">"baselinePerMin"</span>: <span class="n">31</span>,
      <span class="k">"ratio"</span>: <span class="n">2.4</span>,
      <span class="k">"laughShare"</span>: <span class="n">0.41</span>,
      <span class="k">"donations"</span>: <span class="n">1</span>,
      <span class="k">"fireIndex"</span>: <span class="n">62</span>,
      <span class="k">"chzzkUrl"</span>: <span class="s">"https://chzzk.naver.com/live/a6c4ddb09cdb160478996007bff35296"</span>
    }
  ]
}</pre>
    </div>

    <div class="endpoint">
      <h3>곡 목록</h3>
      <div class="path"><span class="method">GET</span><code>/api/songs</code><span class="alias">= /api/music/recent</span></div>
      <p class="desc">원곡 20곡과 커버 57곡, 모두 77곡입니다. 발매일이 있는 원곡을 먼저 최신 순으로 두고, 날짜가 없는 커버는 원본 목록 순서를 지킵니다.</p>
      <table>
        <tr><th>파라미터</th><th>설명</th></tr>
        <tr><td><code>member</code></td><td>멤버 ID. 합방·단체곡은 각 멤버에게 모두 들어갑니다</td></tr>
        <tr><td><code>type</code></td><td><code>original</code> 또는 <code>cover</code></td></tr>
        <tr><td><code>limit</code></td><td>개수. 기본 20, 최대 77</td></tr>
      </table>
      <pre class="small"><span class="c">// GET /api/songs?member=tabi&type=original</span>
{
  <span class="k">"ok"</span>: <span class="n">true</span>,
  <span class="k">"total"</span>: <span class="n">1</span>,
  <span class="k">"songs"</span>: [
    {
      <span class="k">"id"</span>: <span class="s">"G5tTozKJRD4"</span>,
      <span class="k">"title"</span>: <span class="s">"여로"</span>,
      <span class="k">"artist"</span>: <span class="s">"아라하시 타비"</span>,
      <span class="k">"type"</span>: <span class="s">"original"</span>,
      <span class="k">"releaseDate"</span>: <span class="s">"2024-12-11"</span>,
      <span class="k">"youtubeUrl"</span>: <span class="s">"https://www.youtube.com/watch?v=G5tTozKJRD4"</span>
    }
  ]
}</pre>
    </div>

    <div class="endpoint">
      <h3>멤버 목록</h3>
      <div class="path"><span class="method">GET</span><code>/api/members</code></div>
      <p class="desc">아래 표의 ID를 <code>member</code> 파라미터로 그대로 쓰면 됩니다.</p>
    </div>
  </section>

  <section id="members">
    <h2><span class="num">03</span>멤버</h2>
    <p class="sub">활동 14명과 설립자 강지, 모두 15명입니다. 스텔라이브 공식 공지사항 게시판(menuId <code>130</code>)은 멤버 밖의 게시판이라 <code>/api/notices?scope=official</code> 로 따로 받습니다.</p>
    <table class="members">
      <tr><th>ID</th><th>이름</th><th>기수</th><th>치지직</th><th>공지 출처</th></tr>
${memberRows}
    </table>
  </section>

  <section id="notes">
    <h2><span class="num">04</span>유의사항</h2>
    <div class="grid2">
      <div>
        <p class="desc"><strong style="color:var(--text)">비공식 데이터입니다.</strong><br>
        네이버 카페 공개 글과 치지직 공개 API를 읽어 정리한 값이라, 멤버가 글을 고치거나 지우면 늦게 반영되거나 빠질 수 있습니다.</p>
        <p class="desc"><strong style="color:var(--text)">원본 서비스에 부담을 주지 마세요.</strong><br>
        응답은 20~300초 캐시됩니다. 같은 요청을 몇 초 간격으로 반복하기보다 캐시된 응답을 쓰는 편이 좋습니다.</p>
      </div>
      <div>
        <p class="desc"><strong style="color:var(--text)">상업적 이용은 하지 않습니다.</strong><br>
        이 API는 팬 도구끼리 데이터를 나누기 위해 열어 둔 것이고, 광고·유료 서비스에 붙이지 않습니다.</p>
        <p class="desc"><strong style="color:var(--text)">치는 대로 고칩니다.</strong><br>
        응답 형태가 바뀌면 이 페이지에 먼저 적습니다. 필요한 값이 있으면 저장소 이슈로 알려 주세요.</p>
      </div>
    </div>
  </section>
</main>

<footer>
  <div class="wrap">
    <p class="disclaimer">
      스텔노트(StelNote) 팬 커뮤니티 도구에서 제공하는 비공식 공개 API이며, 주식회사 스텔라이브와 공식적인 관련이 없습니다.
    </p>
    <div class="foot-links">
      <a href="https://github.com/panda-lror7l/stelnote-api" target="_blank" rel="noopener">GitHub 저장소</a>
      <a href="https://panda-lror7l.github.io/stelnote/" target="_blank" rel="noopener">스텔 노트</a>
      <a href="/api">API 색인</a>
    </div>
  </div>
</footer>

<script>
  const base = location.origin;
  document.querySelectorAll("[data-copy]").forEach((button) => {
    button.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(button.dataset.copy);
        button.textContent = "복사됨";
        setTimeout(() => (button.textContent = "복사"), 1400);
      } catch {
        button.textContent = "복사 실패";
      }
    });
  });

  const out = document.getElementById("demo-out");
  const meta = document.getElementById("demo-meta");
  document.querySelectorAll("[data-demo]").forEach((button) => {
    button.addEventListener("click", async () => {
      const path = button.dataset.demo;
      meta.textContent = "불러오는 중… " + path;
      out.textContent = "";
      const started = performance.now();
      try {
        const response = await fetch(path);
        const text = await response.text();
        const ms = Math.round(performance.now() - started);
        meta.textContent = path + " · HTTP " + response.status + " · " + ms + "ms";
        let pretty = text;
        try { pretty = JSON.stringify(JSON.parse(text), null, 2); } catch {}
        out.textContent = pretty.length > 4000 ? pretty.slice(0, 4000) + "\\n… (이하 생략)" : pretty;
      } catch (error) {
        meta.textContent = path + " · 요청 실패";
        out.textContent = String(error);
      }
    });
  });
</script>
</body>
</html>`;
}
