// v2 응답 공통 처리 — 약한 ETag 조건부 GET, RFC 9457 문제 응답, CORS.
import { SECURITY_HEADERS } from "./http.js";

export const V2_ORIGIN = "https://stelnote-api.stelnote.workers.dev";

// 초 단위 캐시 TTL. v2 대표 경로만 둡니다.
export const ttlByPath = Object.freeze({
  "/api": 300,
  "/api/members": 86400,
  "/api/status": 45,
  "/api/live/chat-stats": 20,
  "/api/notices": 45,
  "/api/songs": 3600,
  "/api/clips": 45,
  "/api/changelog": 3600,
});

export const V2_CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Expose-Headers": "ETag, Retry-After, Allow",
};

export const V2_BASE_HEADERS = {
  ...V2_CORS,
  ...SECURITY_HEADERS,
};

export function preflight() {
  return new Response(null, {
    status: 204,
    headers: {
      ...V2_BASE_HEADERS,
      "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, If-None-Match",
      "Access-Control-Max-Age": "86400",
    },
  });
}

// GET/HEAD의 약한 비교. opaque-tag 내부에도 쉼표가 들어갈 수 있습니다.
export function etagMatches(headerValue, etag) {
  if (headerValue === null) return false;
  if (headerValue.trim() === "*") return true;
  const token = /[ \t]*(?:W\/)?("[!\x23-\x7e\x80-\xff]*")[ \t]*(?:,|$)/y;
  const target = String(etag).replace(/^W\//, "");
  let found = false;
  while (token.lastIndex < headerValue.length) {
    const match = token.exec(headerValue);
    if (!match) return false;
    if (match[1] === target) found = true;
  }
  return found;
}

export async function computeEtag(body) {
  const bytes = new TextEncoder().encode(body);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hex = Array.from(digest, (n) => n.toString(16).padStart(2, "0")).join("");
  return `W/"sn2-${hex}"`;
}

// path는 /v2를 뺀 대표 경로입니다. payload의 시각은 해당 스냅샷 생성 시각을 씁니다.
export async function success(request, path, payload) {
  if (!Object.hasOwn(ttlByPath, path)) throw new TypeError("알 수 없는 경로");
  if (!["GET", "HEAD"].includes(request.method)) throw new TypeError("조회 요청만 처리합니다.");
  const pretty = new URL(request.url).searchParams.get("pretty") === "1";
  const body = JSON.stringify(payload, null, pretty ? 2 : 0);
  const etag = await computeEtag(body);
  const headers = {
    ...V2_BASE_HEADERS,
    ETag: etag,
    "Cache-Control": `public, max-age=${ttlByPath[path]}`,
    Vary: "Accept-Encoding",
  };
  if (etagMatches(request.headers.get("If-None-Match"), etag)) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(request.method === "HEAD" ? null : body, {
    status: 200,
    headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
  });
}

// title은 문제 종류별 고정 문구, detail은 해당 요청에 공개 가능한 안내문을 씁니다.
export function problem(request, { status, code, title, detail, errors, retryAfter }) {
  const headers = {
    ...V2_BASE_HEADERS,
    "Content-Type": "application/problem+json",
    "Cache-Control": "no-store",
  };
  if (status === 405) headers.Allow = "GET, HEAD, OPTIONS";
  if (status === 503 && Number.isInteger(retryAfter) && retryAfter >= 0) {
    headers["Retry-After"] = String(retryAfter);
  }
  const body = {
    type: `${V2_ORIGIN}/v2/problems/${code}`,
    title,
    status,
    detail,
    code,
    instance: `/v2/occurrences/${crypto.randomUUID()}`,
  };
  if (Array.isArray(errors) && errors.length) body.errors = errors;
  return new Response(request.method === "HEAD" ? null : JSON.stringify(body), { status, headers });
}
