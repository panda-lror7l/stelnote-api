import test from "node:test";
import assert from "node:assert/strict";

import worker from "../src/index.js";
import { article, articlePayload, cafePayload, stubResponse } from "./helpers.js";

const ORIGIN = "https://stelnote-api.stelnote.workers.dev";
const nowMs = Date.parse("2026-12-13T22:00:00+09:00");
const today = Date.parse("2026-12-13T10:00:00+09:00");

function installFetch() {
  const original = globalThis.fetch;
  const originalNow = Date.now;
  Date.now = () => nowMs;
  globalThis.fetch = async (url) => {
    const text = String(url);
    if (text.includes("live-detail")) {
      return stubResponse({ code: 200, content: { status: "CLOSE" } });
    }
    if (text.includes("/videos?")) {
      return stubResponse({ code: 200, content: { data: [] } });
    }
    if (text.includes("cafe-articleapi")) {
      return stubResponse(articlePayload({ contentHtml: "<p>\u200b</p><p>오늘 휴방 공지 본문입니다</p>" }));
    }
    if (text.includes("ArticleListV2dot1")) {
      const menu = Number(new URL(text).searchParams.get("search.menuid")) || 0;
      return stubResponse(
        cafePayload([
          article({
            articleId: menu * 10 + 1,
            menuId: menu,
            subject: "오늘 휴방 공지",
            writeDateTimestamp: menu === 130 ? today + 1000 : today,
          }),
        ])
      );
    }
    throw new Error(`unexpected fetch ${text}`);
  };
  return () => {
    globalThis.fetch = original;
    Date.now = originalNow;
  };
}

async function call(path, init = {}) {
  const request = new Request(ORIGIN + path, init);
  const response = await worker.fetch(request, {}, { waitUntil() {} });
  return response;
}

test("루트는 안내 페이지를 돌려준다", async () => {
  const response = await call("/");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /text\/html/);
  const html = await response.text();
  assert.match(html, /스텔노트 팬 API/);
  assert.match(html, /주식회사 스텔라이브와 공식적인 관련이 없습니다/);
  assert.match(html, /\/api\/notices/);
  assert.match(html, /\/api\/live\/chat-stats/);
  assert.doesNotMatch(html, /10만|무료 플랜|free plan/i);
  assert.doesNotMatch(html, /인증 없음|인증 키/);
});

test("/api 색인", async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes("/api/maintenance")) {
      return stubResponse({ ok: true, maintenance: { active: false, source: "ok" } });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  try {
    const response = await call("/api");
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.ok, true);
    assert.equal(data.endpoints.length, 6);
    assert.equal(data.members, 15);
    assert.equal(data.songs, 77);
    assert.deepEqual(data.maintenance, { active: false, source: "ok" });
  } finally {
    globalThis.fetch = original;
  }
});

test("멤버 목록 15명", async () => {
  const data = await (await call("/api/members")).json();
  assert.equal(data.count, 15);
  assert.deepEqual(data.members[0].id, "yuni");
  assert.equal(data.members.at(-1).id, "gangji");
});

test("공지 목록은 최신순으로 limit 만큼", async () => {
  const restore = installFetch();
  try {
    const response = await call("/api/notices?limit=3");
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.ok, true);
    assert.equal(data.notices.length, 3);
    assert.equal(data.count, 3);
    assert.ok(data.notices[0].timestamp >= data.notices[1].timestamp);
    assert.equal(data.notices[0].preview, "오늘 휴방 공지 본문입니다");
    assert.equal(data.notices[0].previewLocked, undefined);
    assert.equal(data.notices[0].broadcastTime, null);
    assert.equal(data.notices[0].dayOff, true);
  } finally {
    restore();
  }
});

test("중요 공지 경로는 important 만 남긴다", async () => {
  const restore = installFetch();
  try {
    const data = await (await call("/api/notices/important?limit=50")).json();
    assert.equal(data.type, "important");
    assert.ok(data.notices.length > 0);
    assert.ok(data.notices.every((notice) => notice.isImportant));
    assert.ok(data.notices.every((notice) => notice.tags.includes("휴방")));
  } finally {
    restore();
  }
});

test("기본 /api/notices 는 scope=members 이고 공식 공지가 섞이지 않는다", async () => {
  const restore = installFetch();
  try {
    const data = await (await call("/api/notices?limit=3")).json();
    assert.equal(data.scope, "members");
    assert.ok(data.notices.every((notice) => notice.memberId !== "official"));
    assert.ok(data.notices.every((notice) => notice.source === "member"));
    assert.ok(data.notices.every((notice) => notice.menuId !== 130));
  } finally {
    restore();
  }
});

test("scope=official 은 공식 공지사항 게시판만 돌려준다", async () => {
  const restore = installFetch();
  try {
    const response = await call("/api/notices?scope=official&limit=3");
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.ok, true);
    assert.equal(data.scope, "official");
    assert.equal(data.member, null);
    assert.equal(data.notices.length, 1);
    assert.equal(data.notices[0].memberId, "official");
    assert.equal(data.notices[0].memberName, "스텔라이브");
    assert.equal(data.notices[0].source, "official");
    assert.equal(data.notices[0].menuId, 130);
  } finally {
    restore();
  }
});

test("scope=all 은 멤버·공식 공지를 함께 돌려준다", async () => {
  const restore = installFetch();
  try {
    const data = await (await call("/api/notices?scope=all&limit=8")).json();
    assert.equal(data.scope, "all");
    const sources = data.notices.map((notice) => notice.source);
    assert.ok(sources.includes("official"));
    assert.ok(sources.includes("member"));
    assert.equal(data.notices[0].source, "official");
  } finally {
    restore();
  }
});

test("잘못된 scope 는 400", async () => {
  const bad = await call("/api/notices?scope=hot");
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error.code, "invalid_scope");

  const conflict = await call("/api/notices?scope=official&member=tabi");
  assert.equal(conflict.status, 400);
  assert.equal((await conflict.json()).error.code, "invalid_scope");
});

test("잘못된 파라미터는 400", async () => {
  const unknown = await call("/api/notices?member=nobody");
  assert.equal(unknown.status, 400);
  assert.equal((await unknown.json()).error.code, "unknown_member");

  const limit = await call("/api/notices?limit=0");
  assert.equal(limit.status, 400);

  const type = await call("/api/songs?type=remix");
  assert.equal(type.status, 400);
  assert.equal((await type.json()).error.code, "invalid_type");
});

test("곡 목록 필터", async () => {
  const data = await (await call("/api/songs?type=original&limit=5")).json();
  assert.equal(data.songs.length, 5);
  assert.ok(data.songs.every((song) => song.type === "original"));

  const tabi = await (await call("/api/music/recent?member=tabi")).json();
  assert.ok(tabi.songs.length > 0);
  assert.ok(tabi.songs.every((song) => song.memberIds.includes("tabi")));
});

test("방송 상태는 15명을 세어 돌려준다", async () => {
  const restore = installFetch();
  try {
    const response = await call("/api/live-status");
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.ok, true);
    assert.equal(data.summary.total, 15);
    assert.equal(data.summary.dayOff, 14);
    assert.equal(data.summary.offAirNotice, 0);
    assert.equal(data.summary.endedToday, 0);
    assert.equal(data.summary.standby, 1);
    assert.equal(data.summary.live, 0);
    assert.equal(data.day, "2026-12-13");
    assert.equal(data.members.length, 15);
  } finally {
    restore();
  }
});

test("pretty=1 은 들여쓴 JSON", async () => {
  const data = await (await call("/api/members?pretty=1")).text();
  assert.match(data, /\n {2}"ok"/);
});

test("없는 경로는 404 JSON", async () => {
  const response = await call("/api/nope");
  assert.equal(response.status, 404);
  const data = await response.json();
  assert.equal(data.error.code, "not_found");
});

test("OPTIONS 는 CORS 로 답하고 POST 는 405", async () => {
  const options = await call("/api/status", { method: "OPTIONS" });
  assert.equal(options.status, 204);
  assert.equal(options.headers.get("access-control-allow-origin"), "*");

  const post = await call("/api/status", { method: "POST" });
  assert.equal(post.status, 405);
});

test("회원 전용 오늘 공지에는 StelLight 오늘 일정 힌트가 붙는다", async () => {
  const original = globalThis.fetch;
  const originalNow = Date.now;
  const originalConsoleError = console.error;
  const now = Date.parse("2026-12-16T17:00:00+09:00");
  Date.now = () => now;
  console.error = () => {};
  globalThis.fetch = async (url) => {
    const text = String(url);
    if (text.includes("stellight.fans/api/v1/schedules")) {
      return stubResponse({
        content: [
          {
            id: 16606,
            isFixedTime: true,
            remark: "",
            startDateTime: "2026-12-16T18:20:00",
            stellarId: 5,
            stellarNameKor: "아카네 리제",
            title: "저챗 + 크랙 광고 방송 예정",
          },
        ],
      });
    }
    if (text.includes("cafe-articleapi")) {
      return stubResponse({ result: { errorCode: "0004" } }, { ok: false, status: 401 });
    }
    if (text.includes("ArticleListV2dot1")) {
      const menu = Number(new URL(text).searchParams.get("search.menuid")) || 0;
      const list =
        menu === 151
          ? [
              article({
                articleId: 1167098,
                menuId: 151,
                subject: "오노ㅜ은",
                writeDateTimestamp: Date.parse("2026-12-16T16:32:00+09:00"),
              }),
            ]
          : [];
      return stubResponse(cafePayload(list));
    }
    throw new Error(`unexpected fetch ${text}`);
  };
  try {
    const response = await call("/api/notices?limit=5");
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.notices.length, 1);
    assert.equal(data.notices[0].preview, null);
    assert.equal(data.notices[0].previewLocked, true);
    assert.equal(data.notices[0].scheduleHint, "18:20 · 저챗 + 크랙 광고 방송 예정");
    assert.equal(data.notices[0].broadcastTime, "18:20");
  } finally {
    globalThis.fetch = original;
    Date.now = originalNow;
    console.error = originalConsoleError;
  }
});

test("모든 응답에 보안 헤더가 붙고 CORS 는 그대로다", async () => {
  const html = await call("/");
  assert.equal(html.headers.get("strict-transport-security"), "max-age=31536000; includeSubDomains");
  assert.equal(html.headers.get("x-content-type-options"), "nosniff");
  assert.equal(html.headers.get("x-frame-options"), "DENY");
  assert.equal(html.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  assert.equal(html.headers.get("permissions-policy"), "camera=(), microphone=(), geolocation=()");
  const htmlCsp = html.headers.get("content-security-policy");
  assert.match(htmlCsp, /default-src 'none'/);
  assert.match(htmlCsp, /style-src 'unsafe-inline'/);
  assert.match(htmlCsp, /script-src 'unsafe-inline'/);
  assert.match(htmlCsp, /connect-src 'self'/);
  assert.match(htmlCsp, /frame-ancestors 'none'/);

  const json = await call("/api/nope");
  assert.equal(json.status, 404);
  assert.equal(json.headers.get("access-control-allow-origin"), "*");
  assert.equal(json.headers.get("content-security-policy"), "default-src 'none'; frame-ancestors 'none'");
  assert.equal(json.headers.get("x-content-type-options"), "nosniff");
  assert.equal(json.headers.get("referrer-policy"), "strict-origin-when-cross-origin");

  const options = await call("/api/members", { method: "OPTIONS" });
  assert.equal(options.status, 204);
  assert.equal(options.headers.get("access-control-allow-origin"), "*");
  assert.equal(options.headers.get("strict-transport-security"), "max-age=31536000; includeSubDomains");
  assert.equal(options.headers.get("content-security-policy"), "default-src 'none'; frame-ancestors 'none'");
});

test("/api/notices?member=tabi 는 타비 게시판만 불러온다", async () => {
  const original = globalThis.fetch;
  const originalNow = Date.now;
  const originalConsoleError = console.error;
  Date.now = () => nowMs;
  console.error = () => {};
  const menus = [];
  globalThis.fetch = async (url) => {
    const text = String(url);
    if (text.includes("cafe-articleapi")) {
      return stubResponse(articlePayload({ contentHtml: "<p>오늘 휴방 공지 본문입니다</p>" }));
    }
    if (text.includes("ArticleListV2dot1")) {
      const menu = Number(new URL(text).searchParams.get("search.menuid")) || 0;
      menus.push(menu);
      return stubResponse(
        cafePayload([
          article({
            articleId: 9000 + menu,
            menuId: menu,
            subject: "오늘 휴방 공지",
            writeDateTimestamp: today,
          }),
        ])
      );
    }
    throw new Error(`unexpected fetch ${text}`);
  };
  try {
    const response = await call("/api/notices?member=tabi&limit=3");
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.deepEqual(menus, [152], "타비(menuId 152) 게시판만 부른다");
    assert.equal(data.scope, "members");
    assert.equal(data.member, "tabi");
    assert.deepEqual(data.failedMembers, []);
    assert.equal(data.notices.length, 1);
    assert.equal(data.notices[0].memberId, "tabi");
    assert.equal(data.notices[0].menuId, 152);
  } finally {
    globalThis.fetch = original;
    Date.now = originalNow;
    console.error = originalConsoleError;
  }
});

test("/api/notices?member=tabi 는 타비 게시판 응답이 깨지면 failedMembers 에 tabi 만 남긴다", async () => {
  const original = globalThis.fetch;
  const originalNow = Date.now;
  const originalConsoleError = console.error;
  Date.now = () => nowMs;
  console.error = () => {};
  const menus = [];
  globalThis.fetch = async (url) => {
    const text = String(url);
    if (text.includes("ArticleListV2dot1")) {
      const menu = Number(new URL(text).searchParams.get("search.menuid")) || 0;
      menus.push(menu);
      return stubResponse({ message: { result: {} } });
    }
    throw new Error(`unexpected fetch ${text}`);
  };
  try {
    const response = await call("/api/notices?member=tabi");
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.deepEqual(menus, [152], "타비 게시판만 부른다");
    assert.equal(data.ok, true);
    assert.equal(data.member, "tabi");
    assert.deepEqual(data.failedMembers, ["tabi"]);
    assert.equal(data.notices.length, 0);
    assert.equal(data.count, 0);
    assert.equal(data.total, 0);
  } finally {
    globalThis.fetch = original;
    Date.now = originalNow;
    console.error = originalConsoleError;
  }
});
