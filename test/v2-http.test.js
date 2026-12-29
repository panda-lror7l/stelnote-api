import assert from "node:assert/strict";
import test from "node:test";
import { success, problem, preflight, ttlByPath, etagMatches } from "../src/lib/httpV2.js";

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

test("v2 success: 경로별 TTL·ETag·조건부 304·HEAD", async () => {
  for (const [path, ttl] of Object.entries(ttlByPath)) {
    const url = "https://example.org/v2" + path;
    const query = (tag, method = "GET", suffix = "", data = { ok: true }) =>
      success(new Request(url + suffix, { method, headers: tag ? { "If-None-Match": tag } : {} }), path, data);

    const res = await query();
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Cache-Control"), `public, max-age=${ttl}`);
    assert.equal(res.headers.get("Vary"), "Accept-Encoding");
    assert.match(res.headers.get("ETag"), /^W\/"sn2-[0-9a-f]{64}"$/);
    assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*");
    assert.equal(res.headers.get("Access-Control-Expose-Headers"), "ETag, Retry-After, Allow");
    assertSecurityHeaders(res);
    assert.deepEqual(await res.json(), { ok: true });

    const tag = res.headers.get("ETag");
    for (const candidate of [tag, tag.slice(2), "*", `"x,y", ${tag}`]) {
      const cached = await query(candidate);
      assert.equal(cached.status, 304);
      assert.equal(cached.body, null);
      assertSecurityHeaders(cached);
      for (const name of ["ETag", "Cache-Control", "Vary"]) assert.equal(cached.headers.get(name), res.headers.get(name));
    }
    assert.equal((await query('"other"')).status, 200);
    assert.equal((await query(tag, "GET", "?pretty=1")).status, 200);
    assert.equal((await query(tag, "GET", "", { ok: true, count: 1 })).status, 200);

    const head = await query(null, "HEAD");
    assert.equal(head.status, 200);
    assert.equal(head.body, null);
    assert.equal(head.headers.get("ETag"), tag);
    assertSecurityHeaders(head);
    const headCached = await query(tag, "HEAD");
    assert.equal(headCached.status, 304);
    assert.equal(headCached.body, null);
  }
});

test("v2 problem: RFC 9457 problem+json, no-store, Retry-After, Allow", async () => {
  for (const status of [502, 503]) {
    const res = problem(new Request("https://example.org/", { headers: { "If-None-Match": "*" } }), {
      status,
      code: "live_stats_unavailable",
      title: "실시간 채팅 통계 이용 불가",
      detail: "잠시 후 다시 시도해 주세요.",
      retryAfter: 20,
    });
    assert.equal(res.status, status);
    assert.equal(res.headers.get("Content-Type"), "application/problem+json");
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    assert.equal(res.headers.get("Retry-After"), status === 503 ? "20" : null);
    assertSecurityHeaders(res);
    const body = await res.json();
    assert.equal(body.status, status);
    assert.equal(body.code, "live_stats_unavailable");
    assert.equal(body.type, "https://stelnote-api.stelnote.workers.dev/v2/problems/live_stats_unavailable");
    assert.match(body.instance, /^\/v2\/occurrences\//);
  }

  const method = problem(new Request("https://example.org/v2/api", { method: "HEAD" }), {
    status: 405,
    code: "method_not_allowed",
    title: "지원하지 않는 메서드",
    detail: "GET 또는 HEAD로 조회해 주세요.",
  });
  assert.equal(method.status, 405);
  assert.equal(method.headers.get("Allow"), "GET, HEAD, OPTIONS");
  assert.equal(method.body, null);
});

test("v2 preflight: 204 CORS + 보안 헤더", () => {
  const res = preflight();
  assert.equal(res.status, 204);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "*");
  assert.equal(res.headers.get("Access-Control-Allow-Methods"), "GET, HEAD, OPTIONS");
  assert.equal(res.headers.get("Access-Control-Allow-Headers"), "Content-Type, If-None-Match");
  assertSecurityHeaders(res);
});

test("etagMatches: 약한 비교와 목록 처리", () => {
  const etag = 'W/"sn2-abc"';
  assert.equal(etagMatches(null, etag), false);
  assert.equal(etagMatches('"sn2-abc"', etag), true);
  assert.equal(etagMatches('W/"sn2-abc"', etag), true);
  assert.equal(etagMatches('"a,b", W/"sn2-abc"', etag), true);
  assert.equal(etagMatches('"a,b"', etag), false);
  assert.equal(etagMatches(" * ", etag), true);
});
