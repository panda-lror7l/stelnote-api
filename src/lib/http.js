// 응답과 캐시 공통 처리.

export const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, HEAD, OPTIONS",
  "access-control-allow-headers": "content-type",
  "access-control-max-age": "86400",
};

// 모든 응답에 붙는 보안 응답 헤더.
export const SECURITY_HEADERS = {
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
};

// 안내 HTML 페이지용 — 인라인 스타일·스크립트와 같은 출처 API 미리보기 요청만 허용합니다.
export const HTML_SECURITY_HEADERS = {
  ...SECURITY_HEADERS,
  "content-security-policy":
    "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

export const USER_AGENT =
  "stelnote-api/1.0 (+https://github.com/panda-lror7l/stelnote-api)";

function edgeStore() {
  return typeof caches !== "undefined" && caches.default ? caches.default : null;
}

export function jsonResponse(data, { status = 200, maxAge = 60, pretty = false } = {}) {
  const body = JSON.stringify(data, null, pretty ? 2 : 0);
  const headers = {
    ...CORS_HEADERS,
    ...SECURITY_HEADERS,
    "content-type": "application/json; charset=utf-8",
    "cache-control": `public, max-age=${maxAge}`,
  };
  return new Response(body, { status, headers });
}

export function errorResponse(status, code, message, extra = {}) {
  return jsonResponse(
    { ok: false, error: { code, message, ...extra } },
    { status, maxAge: 0 }
  );
}

// 요청 URL 단위로 엣지 캐시를 적용합니다. 캐시가 없는 환경(테스트)에서는 그대로 실행합니다.
export async function edgeCache(request, ctx, ttl, producer) {
  const store = edgeStore();
  if (!store || request.method !== "GET") return producer();

  const cached = await store.match(request);
  if (cached) {
    const hit = new Response(cached.body, cached);
    hit.headers.set("x-edge-cache", "HIT");
    // 보안 헤더가 붙기 전에 저장된 캐시도 그대로 안전하게 내려보냅니다.
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) hit.headers.set(name, value);
    return hit;
  }

  const response = await producer();
  if (response.status === 200) {
    const copy = response.clone();
    copy.headers.set("cache-control", `public, max-age=${ttl}`);
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(store.put(request, copy));
    else await store.put(request, copy);
  }
  return response;
}

// 캐시를 거치지 않고 바로 받습니다. 한 Worker 실행에서 부르는 횟수가 많은 경로는
// 캐시 조회·저장도 서브리퀘스트로 잡혀 한도를 넘기 쉬워서 이쪽을 씁니다.
export async function fetchJson(fetchImpl, url, init) {
  const response = await fetchImpl(url, init);
  if (!response.ok) {
    throw new Error(`upstream ${response.status} ${url}`);
  }
  return await response.json();
}

// 외부 API 응답을 짧게 보관해 원본 서비스 호출 수를 줄입니다.
export async function cachedJson(key, ttl, fetchImpl, url, init) {
  const store = edgeStore();
  const cacheKey = new Request(`https://stelnote-api.invalid/cache/${key}`);
  if (store) {
    const hit = await store.match(cacheKey);
    if (hit) {
      try {
        return await hit.json();
      } catch {
        // 깨진 캐시는 버리고 다시 받습니다.
      }
    }
  }

  const response = await fetchImpl(url, init);
  if (!response.ok) {
    throw new Error(`upstream ${response.status} ${url}`);
  }
  const data = await response.json();
  if (store && ttl > 0) {
    const stored = new Response(JSON.stringify(data), {
      headers: { "cache-control": `public, max-age=${ttl}`, "content-type": "application/json" },
    });
    if (store.put) {
      try {
        await store.put(cacheKey, stored);
      } catch {
        // 캐시 저장 실패는 응답에 영향을 주지 않습니다.
      }
    }
  }
  return data;
}

export function htmlResponse(html) {
  return new Response(html, {
    headers: {
      ...HTML_SECURITY_HEADERS,
      "content-type": "text/html; charset=utf-8",
      "cache-control": "public, max-age=300",
    },
  });
}
