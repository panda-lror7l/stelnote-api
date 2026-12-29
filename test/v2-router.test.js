import test from "node:test";
import assert from "node:assert/strict";

import worker from "../src/index.js";
import { article, articlePayload, cafePayload, stubResponse } from "./helpers.js";
import { X_CLIPS_URL, clearClipsSourceMemo } from "../src/lib/clips.js";
import { xClipsDoc } from "./fixtures/x-clips.js";

const ORIGIN = "https://stelnote-api.stelnote.workers.dev";
const nowMs = Date.parse("2026-12-13T22:00:00+09:00");
const today = Date.parse("2026-12-13T10:00:00+09:00");

const SECURITY_NAMES = [
  "strict-transport-security",
  "x-content-type-options",
  "x-frame-options",
  "referrer-policy",
  "permissions-policy",
  "content-security-policy",
];

function assertSecurityHeaders(response) {
  for (const name of SECURITY_NAMES) assert.ok(response.headers.get(name), `${name} 헤더가 있어야 합니다`);
}

async function call(path, init = {}, env = {}) {
  const request = new Request(ORIGIN + path, init);
  return worker.fetch(request, env, { waitUntil() {} });
}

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
      return stubResponse(articlePayload({ contentHtml: "<p>오늘 휴방 공지 본문입니다</p>" }));
    }
    if (text.includes("ArticleListV2dot1")) {
      const menu = Number(new URL(text).searchParams.get("search.menuid")) || 0;
      return stubResponse(
        cafePayload([
          article({
            articleId: menu * 10 + 1,
            menuId: menu,
            subject: "오늘 휴방 공지",
            writeDateTimestamp: today,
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

test("v2 members: 200·ETag·304·HEAD·OPTIONS·405·404 와 보안 헤더", async () => {
  const res = await call("/v2/api/members");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "application/json; charset=utf-8");
  assert.equal(res.headers.get("cache-control"), "public, max-age=86400");
  assert.equal(res.headers.get("vary"), "Accept-Encoding");
  assert.equal(res.headers.get("access-control-allow-origin"), "*");
  assert.equal(res.headers.get("access-control-expose-headers"), "ETag, Retry-After, Allow");
  assertSecurityHeaders(res);
  const etag = res.headers.get("ETag");
  assert.match(etag, /^W\/"sn2-[0-9a-f]{64}"$/);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.count, 15);
  assert.equal(data.members[0].id, "yuni");

  const cached = await call("/v2/api/members", { headers: { "If-None-Match": etag } });
  assert.equal(cached.status, 304);
  assert.equal(cached.body, null);
  assert.equal(cached.headers.get("ETag"), etag);
  assert.equal(cached.headers.get("cache-control"), "public, max-age=86400");
  assertSecurityHeaders(cached);

  const strong = await call("/v2/api/members", { headers: { "If-None-Match": etag.slice(2) } });
  assert.equal(strong.status, 304, "약한 비교라 W/ 없는 태그도 일치");

  const head = await call("/v2/api/members", { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(head.body, null);
  assert.equal(head.headers.get("ETag"), etag);
  assert.equal((await call("/v2/api/members", { method: "HEAD", headers: { "If-None-Match": etag } })).status, 304);

  const options = await call("/v2/api/members", { method: "OPTIONS" });
  assert.equal(options.status, 204);
  assert.equal(options.headers.get("access-control-allow-methods"), "GET, HEAD, OPTIONS");
  assert.equal(options.headers.get("access-control-allow-headers"), "Content-Type, If-None-Match");
  assertSecurityHeaders(options);

  const post = await call("/v2/api/members", { method: "POST" });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get("content-type"), "application/problem+json");
  assert.equal(post.headers.get("allow"), "GET, HEAD, OPTIONS");
  assert.equal(post.headers.get("cache-control"), "no-store");
  assertSecurityHeaders(post);
  const postBody = await post.json();
  assert.equal(postBody.status, 405);
  assert.equal(postBody.code, "method_not_allowed");
  assert.equal(postBody.type, "https://stelnote-api.stelnote.workers.dev/v2/problems/method_not_allowed");

  const head405 = await call("/v2/api/members", { method: "DELETE" });
  assert.equal(head405.status, 405, "DELETE 도 405");
  const problemHead = await call("/v2/api/members", { method: "PUT" });
  assert.equal(problemHead.status, 405);

  for (const path of ["/v2/api/nope", "/v2/api/notices/important", "/v2/api/music/recent", "/v2/api/live-status", "/v2"]) {
    const missing = await call(path);
    assert.equal(missing.status, 404, path);
    assert.equal(missing.headers.get("content-type"), "application/problem+json");
    assert.equal(missing.headers.get("cache-control"), "no-store");
    assertSecurityHeaders(missing);
    const body = await missing.json();
    assert.equal(body.code, "not_found");
    assert.equal(body.status, 404);
  }
});

test("v2 index: maintenance 바인딩과 대표 경로 7개·pretty·ETag 304", async () => {
  const env = {
    STELNOTE_BOT: {
      async fetch() {
        return stubResponse({ ok: true, maintenance: { active: false, source: "ok" } });
      },
    },
  };
  const res = await call("/v2/api", {}, env);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.version, "2.0.0-draft.1");
  assert.equal(data.baseUrl, `${ORIGIN}/v2`);
  assert.equal(data.members, 15);
  assert.equal(data.songs, 77);
  assert.deepEqual(data.maintenance, { active: false, source: "ok" });
  assert.equal(data.endpoints.length, 7);
  assert.ok(data.endpoints.every((endpoint) => endpoint.path.startsWith("/api/")));
  assert.ok(data.endpoints.every((endpoint) => endpoint.alias === undefined));
  assert.ok(data.endpoints.some((endpoint) => endpoint.path === "/api/clips"));
  assert.ok(data.endpoints.some((endpoint) => endpoint.path === "/api/changelog"));
  assert.equal(res.headers.get("cache-control"), "public, max-age=300");

  const etag = res.headers.get("ETag");
  const cached = await call("/v2/api", { headers: { "If-None-Match": etag } }, env);
  assert.equal(cached.status, 304);

  const pretty = await call("/v2/api?pretty=1", {}, env);
  assert.equal(pretty.status, 200);
  assert.notEqual(pretty.headers.get("ETag"), etag);
  assert.match(await pretty.text(), /\n {2}"ok": true/);
});

test("v2 status: 200·ETag 304, 실패 이유에서 내부 주소를 숨긴다", async () => {
  const original = globalThis.fetch;
  const originalNow = Date.now;
  Date.now = () => nowMs;
  globalThis.fetch = async (url) => {
    const text = String(url);
    if (text.includes("live-detail")) {
      if (text.includes("a6c4ddb09cdb160478996007bff35296")) {
        throw new Error("connect failed https://internal.example/secret-path");
      }
      return stubResponse({ code: 200, content: { status: "CLOSE" } });
    }
    if (text.includes("/videos?")) return stubResponse({ code: 200, content: { data: [] } });
    if (text.includes("ArticleListV2dot1")) {
      const menu = Number(new URL(text).searchParams.get("search.menuid")) || 0;
      return stubResponse(cafePayload([article({ articleId: menu * 10 + 1, menuId: menu, subject: "오늘 휴방 공지", writeDateTimestamp: today })]));
    }
    throw new Error(`unexpected fetch ${text}`);
  };
  try {
    const res = await call("/v2/api/status");
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "public, max-age=45");
    const text = await res.text();
    assert.doesNotMatch(text, /internal\.example|connect failed/);
    const data = JSON.parse(text);
    assert.equal(data.ok, true);
    assert.equal(data.summary.total, 15);
    assert.equal(data.summary.failed, 1);
    assert.equal(data.failures.length, 1);
    assert.equal(data.failures[0].memberId, "tabi");
    assert.equal(data.failures[0].kind, "live");
    assert.equal(data.failures[0].reason, "방송 정보를 읽지 못했습니다.");

    const cached = await call("/v2/api/status", { headers: { "If-None-Match": res.headers.get("ETag") } });
    assert.equal(cached.status, 304);
  } finally {
    globalThis.fetch = original;
    Date.now = originalNow;
  }
});

test("v2 notices: 파라미터 오류는 problem+json, 성공은 ETag·304", async () => {
  const restore = installFetch();
  try {
    for (const [path, code] of [
      ["/v2/api/notices?scope=official&member=tabi", "invalid_scope"],
      ["/v2/api/notices?scope=hot", "invalid_scope"],
      ["/v2/api/notices?member=nobody", "unknown_member"],
      ["/v2/api/notices?limit=0", "invalid_limit"],
      ["/v2/api/notices?type=hot", "invalid_type"],
    ]) {
      const bad = await call(path);
      assert.equal(bad.status, 400, path);
      assert.equal(bad.headers.get("content-type"), "application/problem+json");
      assert.equal(bad.headers.get("cache-control"), "no-store");
      assertSecurityHeaders(bad);
      const body = await bad.json();
      assert.equal(body.code, code);
      assert.equal(body.status, 400);
      assert.match(body.type, /^https:\/\/stelnote-api\.stelnote\.workers\.dev\/v2\/problems\//);
    }

    const res = await call("/v2/api/notices?member=tabi&limit=3");
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "public, max-age=45");
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.scope, "members");
    assert.equal(data.member, "tabi");
    assert.equal(data.notices.length, 1);
    assert.equal(data.notices[0].preview, "오늘 휴방 공지 본문입니다");

    const cached = await call("/v2/api/notices?member=tabi&limit=3", { headers: { "If-None-Match": res.headers.get("ETag") } });
    assert.equal(cached.status, 304);
    const changed = await call("/v2/api/notices?member=tabi&limit=3&type=urgent", { headers: { "If-None-Match": res.headers.get("ETag") } });
    assert.equal(changed.status, 200);
  } finally {
    restore();
  }
});

test("v2 songs: 200·400 problem", async () => {
  const res = await call("/v2/api/songs?type=original&limit=5");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "public, max-age=3600");
  const data = await res.json();
  assert.equal(data.songs.length, 5);
  assert.ok(data.songs.every((song) => song.type === "original"));

  const bad = await call("/v2/api/songs?type=remix");
  assert.equal(bad.status, 400);
  assert.equal(bad.headers.get("content-type"), "application/problem+json");
  assert.equal((await bad.json()).code, "invalid_type");
});

test("v2 chat-stats: 503 Retry-After, 502 원문 숨김, 400 problem", async () => {
  const notReady = await call("/v2/api/live/chat-stats", {}, {});
  assert.equal(notReady.status, 503);
  assert.equal(notReady.headers.get("retry-after"), "20");
  assert.equal(notReady.headers.get("content-type"), "application/problem+json");
  assertSecurityHeaders(notReady);
  const notReadyBody = await notReady.json();
  assert.equal(notReadyBody.code, "live_stats_unavailable");
  assert.equal(notReadyBody.detail, "실시간 채팅 통계를 준비 중입니다.");

  const original = globalThis.fetch;
  globalThis.fetch = async () => {
    throw new Error("upstream 502 http://10.0.0.5:7042/live-stats secret");
  };
  try {
    const down = await call("/v2/api/live/chat-stats", {}, { CLIP_BOT_STATS_URL: "http://10.0.0.5:7042" });
    assert.equal(down.status, 502);
    assert.equal(down.headers.get("content-type"), "application/problem+json");
    const text = await down.text();
    assert.doesNotMatch(text, /10\.0\.0\.5|7042|secret/);
    assert.equal(JSON.parse(text).code, "live_stats_unavailable");
  } finally {
    globalThis.fetch = original;
  }

  const unknown = await call("/v2/api/live/chat-stats?member=nobody");
  assert.equal(unknown.status, 400);
  const unknownBody = await unknown.json();
  assert.equal(unknownBody.code, "unknown_member");
  assert.equal(unknownBody.status, 400);
});

test("v2 chat-stats: 200 응답과 ETag 304", async () => {
  const original = globalThis.fetch;
  const originalNow = Date.now;
  Date.now = () => nowMs;
  globalThis.fetch = async (url) => {
    assert.match(String(url), /\/live-stats$/);
    return stubResponse({
      ok: true,
      updatedAt: "2026-12-14T12:00:10.000Z",
      monitored: 15,
      windowSec: 10,
      sampleSec: 60,
      members: [
        {
          member: "tabi",
          name: "아라하시 타비",
          color: "#a9e5ff",
          title: "명조 공방 같이 보기 !",
          category: "talk",
          viewers: 3378,
          chatPerMin: 74,
          baselinePerMin: 31,
          ratio: 2.4,
          laughShare: 0.41,
          donations: 1,
          peaks: 2,
          fireIndex: 62,
          sampleSec: 60,
          durationMin: 60,
          startedAt: "2026-12-14T11:00:00.000Z",
        },
      ],
    });
  };
  try {
    const env = { CLIP_BOT_STATS_URL: "https://clip-bot.example" };
    const res = await call("/v2/api/live/chat-stats?member=tabi", {}, env);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "public, max-age=20");
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.member, "tabi");
    assert.equal(data.liveCount, 1);
    assert.equal(data.members[0].memberId, "tabi");
    assert.equal(data.summary.hottest.memberId, "tabi");

    const cached = await call("/v2/api/live/chat-stats?member=tabi", { headers: { "If-None-Match": res.headers.get("ETag") } }, env);
    assert.equal(cached.status, 304);
  } finally {
    globalThis.fetch = original;
    Date.now = originalNow;
  }
});

test("v2 clips: 공개 X 클립 수집분 — 태그·필터·커서·ETag 304·HEAD", async () => {
  clearClipsSourceMemo();
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async (url) => {
    assert.equal(String(url), X_CLIPS_URL);
    fetchCalls += 1;
    return stubResponse(xClipsDoc);
  };
  try {
    const res = await call("/v2/api/clips?limit=2");
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), "application/json; charset=utf-8");
    assert.equal(res.headers.get("cache-control"), "public, max-age=45");
    assertSecurityHeaders(res);
    const etag = res.headers.get("ETag");
    assert.match(etag, /^W\/"sn2-[0-9a-f]{64}"$/);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.count, 2);
    assert.ok(data.nextCursor);
    assert.deepEqual(data.clips[0], {
      id: "x-2137365615434412183",
      memberIds: ["tabi"],
      title: "#tabiclip 노래방에서 신곡 불러봄",
      url: "https://x.com/fan_one/status/2137365615434412183",
      publishedAt: "2026-12-28T01:50:47.000Z",
      primaryTag: "노래",
      secondaryTags: [],
    });
    assert.equal(data.clips[1].id, "x-2137000000000000002");
    assert.deepEqual(data.clips[1].memberIds, ["mary", "toa", "hiyori"]);
    assert.equal(data.clips[1].primaryTag, "기타");
    assert.deepEqual(data.clips[1].secondaryTags, []);
    assert.equal(fetchCalls, 1, "원본 수집분은 한 번만 읽는다");

    const second = await call(`/v2/api/clips?limit=2&cursor=${data.nextCursor}`);
    assert.equal(second.status, 200);
    const page2 = await second.json();
    assert.deepEqual(page2.clips.map((clip) => clip.id), ["x-2137000000000000003", "x-2137000000000000004"]);
    assert.equal(page2.clips[0].primaryTag, "게임");
    assert.deepEqual(page2.clips[0].secondaryTags, ["토크"]);
    assert.equal(page2.clips[1].primaryTag, "사고/레전드");
    assert.deepEqual(page2.clips[1].secondaryTags, ["노래"]);
    assert.ok(page2.nextCursor);

    const third = await call(`/v2/api/clips?limit=2&cursor=${page2.nextCursor}`);
    const page3 = await third.json();
    assert.deepEqual(page3.clips.map((clip) => clip.id), ["x-2137000000000000005"]);
    assert.equal(page3.clips[0].primaryTag, "기타");
    assert.equal(page3.clips[0].url, "https://x.com/i/web/status/2137000000000000005");
    assert.equal(page3.nextCursor, null);

    const tag = await call("/v2/api/clips?tag=노래");
    assert.deepEqual((await tag.json()).clips.map((clip) => clip.id), ["x-2137365615434412183", "x-2137000000000000004"]);
    const secondary = await call("/v2/api/clips?tag=토크");
    assert.deepEqual((await secondary.json()).clips.map((clip) => clip.id), ["x-2137000000000000003"]);
    const memberToa = await call("/v2/api/clips?member=toa");
    assert.deepEqual((await memberToa.json()).clips.map((clip) => clip.id), ["x-2137000000000000002", "x-2137000000000000005"]);
    const both = await call("/v2/api/clips?member=tabi&tag=노래");
    assert.deepEqual((await both.json()).clips.map((clip) => clip.id), ["x-2137365615434412183", "x-2137000000000000004"]);
    const none = await call("/v2/api/clips?member=hiyori&tag=노래");
    assert.deepEqual((await none.json()).clips, []);
    assert.equal(fetchCalls, 1);

    const pretty = await call("/v2/api/clips?limit=1&pretty=1");
    assert.equal(pretty.status, 200);
    assert.match(await pretty.text(), /\n {2}"ok": true/);

    const cached = await call("/v2/api/clips?limit=2", { headers: { "If-None-Match": etag } });
    assert.equal(cached.status, 304);
    assert.equal(cached.body, null);
    assert.equal(cached.headers.get("ETag"), etag);
    assert.equal(cached.headers.get("cache-control"), "public, max-age=45");
    assertSecurityHeaders(cached);

    const head = await call("/v2/api/clips?limit=2", { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.equal(head.body, null);
    assert.equal(head.headers.get("ETag"), etag);
  } finally {
    globalThis.fetch = originalFetch;
    clearClipsSourceMemo();
  }
});

test("v2 clips: 파라미터 오류는 원본 조회 전에 400, 원본 실패는 502 problem+json", async () => {
  clearClipsSourceMemo();
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = async (url) => {
    fetchCalls += 1;
    throw new Error(`connect failed ${url}?secret=1`);
  };
  try {
    for (const [path, code] of [
      ["/v2/api/clips?member=nobody", "unknown_member"],
      ["/v2/api/clips?tag=음악", "invalid_tag"],
      ["/v2/api/clips?limit=51", "invalid_limit"],
      ["/v2/api/clips?limit=0", "invalid_limit"],
      ["/v2/api/clips?cursor=AAAA", "invalid_cursor"],
    ]) {
      const bad = await call(path);
      assert.equal(bad.status, 400, path);
      assert.equal(bad.headers.get("content-type"), "application/problem+json");
      assert.equal(bad.headers.get("cache-control"), "no-store");
      assertSecurityHeaders(bad);
      assert.equal((await bad.json()).code, code);
    }
    assert.equal(fetchCalls, 0, "잘못된 요청은 원본 수집분을 읽지 않는다");

    const failed = await call("/v2/api/clips");
    assert.equal(failed.status, 502);
    assert.equal(failed.headers.get("content-type"), "application/problem+json");
    assert.equal(failed.headers.get("cache-control"), "no-store");
    assertSecurityHeaders(failed);
    const text = await failed.text();
    assert.doesNotMatch(text, /connect failed|secret|internal\.example/);
    const body = JSON.parse(text);
    assert.equal(body.status, 502);
    assert.equal(body.code, "upstream_error");
    assert.equal(body.title, "원본 데이터 조회 실패");
    assert.equal(body.type, "https://stelnote-api.stelnote.workers.dev/v2/problems/upstream_error");
    assert.match(body.instance, /^\/v2\/occurrences\//);
    assert.equal(fetchCalls, 1);

    // 커서 검증은 원본이 죽어 있어도 먼저 400 으로 끝난다.
    const badCursor = await call("/v2/api/clips?cursor=AAAA");
    assert.equal(badCursor.status, 400);
    assert.equal((await badCursor.json()).code, "invalid_cursor");
    assert.equal(fetchCalls, 1);

    // 원본이 200 이 아닌 응답을 주어도 같은 502 problem+json 이다.
    clearClipsSourceMemo();
    globalThis.fetch = async () => ({ ok: false, status: 503, async json() { return {}; }, async text() { return "upstream down"; } });
    const down = await call("/v2/api/clips");
    assert.equal(down.status, 502);
    assert.equal((await down.json()).code, "upstream_error");
  } finally {
    globalThis.fetch = originalFetch;
    clearClipsSourceMemo();
  }
});

test("v2 changelog: 변경 이력 페이지네이션·파라미터 오류", async () => {
  for (const [path, code] of [
    ["/v2/api/changelog?limit=51", "invalid_limit"],
    ["/v2/api/changelog?cursor=AAAA", "invalid_cursor"],
  ]) {
    const bad = await call(path);
    assert.equal(bad.status, 400, path);
    assert.equal(bad.headers.get("content-type"), "application/problem+json");
    assertSecurityHeaders(bad);
    assert.equal((await bad.json()).code, code);
  }

  const res = await call("/v2/api/changelog?limit=2");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "public, max-age=3600");
  const first = await res.json();
  assert.equal(first.ok, true);
  assert.equal(first.count, 2);
  assert.ok(first.nextCursor);
  assert.equal(first.changes[0].id, "v2-draft-1-clips-data");
  for (const key of ["id", "version", "publishedAt", "kind", "breaking", "paths", "summary"]) {
    assert.ok(key in first.changes[0], key);
  }
  assert.equal(first.changes[0].ms, undefined);

  const next = await call(`/v2/api/changelog?limit=2&cursor=${first.nextCursor}`);
  assert.equal(next.status, 200);
  const second = await next.json();
  assert.equal(second.count, 2);
  assert.notEqual(second.changes[0].id, first.changes[0].id);

  const stale = await call(`/v2/api/changelog?limit=2&cursor=${first.nextCursor}&pretty=1`);
  assert.equal(stale.status, 200, "pretty 는 커서 필터가 아니다");

  const res2 = await call("/v2/api/changelog?limit=50");
  const all = await res2.json();
  assert.equal(all.count, 7);
  assert.equal(all.nextCursor, null);
  assert.ok(all.changes.every((change) => change.version === "2.0.0-draft.1"));
});

test("v2 엣지 캐시 히트: 조건부 304와 남은 TTL, 만료 뒤 갱신", async () => {
  const originalNow = Date.now;
  const originalCaches = globalThis.caches;
  let now = nowMs;
  Date.now = () => now;
  const store = new Map();
  globalThis.caches = {
    default: {
      async match(key) {
        const hit = store.get(key.url);
        return hit ? hit.clone() : undefined;
      },
      async put(key, response) {
        store.set(key.url, response.clone());
      },
    },
  };
  try {
    const first = await call("/v2/api/members");
    assert.equal(first.status, 200);
    assert.equal(store.size, 1);
    const etag = first.headers.get("ETag");

    now = nowMs + 5000;
    const hit = await call("/v2/api/members", { headers: { "If-None-Match": etag } });
    assert.equal(hit.status, 304);
    assert.equal(hit.headers.get("ETag"), etag);
    assert.equal(hit.headers.get("cache-control"), "public, max-age=86395");
    assert.equal(hit.headers.get("x-sn-stored"), null);
    assertSecurityHeaders(hit);

    const fresh = await call("/v2/api/members");
    assert.equal(fresh.status, 200);
    assert.equal(fresh.headers.get("x-sn-stored"), null);
    assert.equal(await fresh.json().then((body) => body.count), 15);

    // 만료된 캐시는 새로 만든다.
    for (const [key, stored] of store.entries()) {
      const headers = new Headers(stored.headers);
      headers.set("x-sn-stored", String(now - 90000_000));
      store.set(key, new Response(await stored.text(), { status: 200, headers }));
    }
    const refreshed = await call("/v2/api/members");
    assert.equal(refreshed.status, 200);
    assert.equal(refreshed.headers.get("cache-control"), "public, max-age=86400");

    // 캐시가 비었을 때 조건부 요청이 와도 온전한 200 표현을 캐시에 넣고 304 로 답한다.
    store.clear();
    const cold = await call("/v2/api/members", { headers: { "If-None-Match": etag } });
    assert.equal(cold.status, 304);
    assert.equal(store.size, 1);
  } finally {
    Date.now = originalNow;
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  }
});

test("v1 응답 형식은 그대로다 (회귀)", async () => {
  const env = {
    STELNOTE_BOT: {
      async fetch() {
        return stubResponse({ ok: true, maintenance: { active: false, source: "ok" } });
      },
    },
  };
  const index = await call("/api", {}, env);
  assert.equal(index.status, 200);
  const indexData = await index.json();
  assert.equal(indexData.endpoints.length, 6);
  assert.equal(indexData.endpoints.find((endpoint) => endpoint.path === "/api/status").alias, "/api/live-status", "v1 색인의 alias 유지");
  assert.match(index.headers.get("content-type"), /application\/json/);
  assert.equal(index.headers.get("ETag"), null, "v1 에는 ETag 를 붙이지 않는다");

  const missing = await call("/api/nope");
  assert.equal(missing.status, 404);
  const missingBody = await missing.json();
  assert.equal(missingBody.ok, false);
  assert.equal(missingBody.error.code, "not_found");
  assert.equal(missing.headers.get("content-type"), "application/json; charset=utf-8");

  const bad = await call("/api/notices?scope=hot");
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error.code, "invalid_scope");

  const options = await call("/api/members", { method: "OPTIONS" });
  assert.equal(options.status, 204);
  assert.equal(options.headers.get("access-control-allow-origin"), "*");
});
