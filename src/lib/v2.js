// v2 라우터 — 기존 v1 경로(/api…)와 병행 운영합니다.
import { MEMBERS, findMember } from "../data/members.js";
import { ALL_SONGS, parseSongQuery, recentSongs } from "./songs.js";
import { collectNotices, filterNotices, parseNoticeQuery, attachPreviews } from "./notices.js";
import { attachScheduleHints } from "./schedules.js";
import { buildStatus } from "./status.js";
import { loadLiveStats, selectMember } from "./livestats.js";
import { loadMaintenance } from "./maintenance.js";
import { SECURITY_HEADERS } from "./http.js";
import { CHANGELOG } from "../data/changelog.js";
import { loadClipsSource } from "./clips.js";
import { ttlByPath, success, problem, preflight, etagMatches, V2_CORS } from "./httpV2.js";
import { parseClipsQuery, parseChangelogQuery, listClips, listChanges } from "./listsV2.js";

export const V2_VERSION = "2.0.0-draft.1";
const V2_DISCLAIMER =
  "스텔노트(StelNote) 팬 커뮤니티 도구에서 제공하는 비공식 공개 API이며, 주식회사 스텔라이브와 공식적인 관련이 없습니다.";

function memberPayload() {
  return MEMBERS.map((member) => ({
    id: member.id,
    name: member.name,
    nameEn: member.nameEn,
    gen: member.gen,
    unit: member.unit,
    color: member.color,
    birthday: member.birthday,
    debut: member.debut,
    chzzkUrl: `https://chzzk.naver.com/${member.chzzkId}`,
    hasCafeNotices: Boolean(member.cafeMenuId),
  }));
}

function indexPayload(origin, maintenance) {
  return {
    ok: true,
    name: "StelNote Fan API",
    nameKo: "스텔노트 팬 API",
    version: V2_VERSION,
    maintenance,
    baseUrl: `${origin}/v2`,
    description: "카페 공지, 치지직 생방송 상태, 공개 곡, 클립 목록을 JSON으로 제공하는 비공식 팬 API",
    members: MEMBERS.length,
    songs: ALL_SONGS.length,
    endpoints: [
      { path: "/api/notices", description: "카페 공지 통합 (scope, member, limit, keyword, type)" },
      { path: "/api/status", description: "오늘 방송 상태 (LIVE·ENDED_TODAY·DAY_OFF·OFF_AIR_NOTICE·STANDBY)" },
      { path: "/api/songs", description: "곡 목록 (member, type, limit)" },
      { path: "/api/live/chat-stats", description: "지금 생방 중인 멤버의 분당 채팅 수·화력 지수 (member)" },
      { path: "/api/members", description: "멤버 ID 목록" },
      { path: "/api/clips", description: "자동 분류 태그가 붙은 클립 목록 (member, tag, limit, cursor)" },
      { path: "/api/changelog", description: "API 변경 이력 (limit, cursor)" },
    ],
    docs: `${origin}/`,
    source: "https://github.com/panda-lror7l/stelnote-api",
    disclaimer: V2_DISCLAIMER,
  };
}

function errorTitle(status) {
  if (status === 400) return "잘못된 요청";
  if (status === 404) return "경로를 찾을 수 없음";
  if (status === 405) return "지원하지 않는 메서드";
  if (status === 502) return "원본 데이터 조회 실패";
  if (status === 503) return "일시적으로 이용 불가";
  return "요청 처리 실패";
}

function badRequest(request, error) {
  return problem(request, {
    status: 400,
    code: error.code,
    title: errorTitle(400),
    detail: error.message,
  });
}

// 상태 응답의 실패 요약에서 외부 주소·원문을 빼고 공개용 문구만 남깁니다.
function publicFailureReason(kind, raw) {
  const text = String(raw || "");
  if (/timeout|abort|시간/i.test(text)) return "응답 시간이 길어졌습니다.";
  if (/upstream\s+\d+|^http:\d+/i.test(text)) return "원본 서비스가 응답하지 않았습니다.";
  if (/^body:/.test(text)) return "원본 응답 형식이 달랐습니다.";
  return kind === "videos" ? "다시보기 정보를 읽지 못했습니다." : "방송 정보를 읽지 못했습니다.";
}

function sanitizeStatus(status) {
  const failures = (Array.isArray(status.failures) ? status.failures : []).map((failure) => ({
    memberId: failure.memberId,
    kind: failure.kind,
    reason: publicFailureReason(failure.kind, failure.reason),
  }));
  return { ...status, failures, summary: { ...status.summary, failed: failures.length } };
}

function edgeStore() {
  return typeof caches !== "undefined" && caches.default ? caches.default : null;
}

function canonicalCacheUrl(path, params) {
  const entries = Object.entries(params || {})
    .filter(([, value]) => value !== undefined && value !== null && value !== "")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const query = entries.map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`).join("&");
  return `https://stelnote-api.invalid/v2-cache/${V2_VERSION}${path}${query ? `?${query}` : ""}`;
}

function remainingSeconds(cached, ttl) {
  const storedAt = Number(cached.headers.get("x-sn-stored"));
  if (Number.isFinite(storedAt) && storedAt > 0) {
    const age = Math.floor((Date.now() - storedAt) / 1000);
    return ttl - Math.max(0, age);
  }
  const age = Number(cached.headers.get("age"));
  return ttl - (Number.isFinite(age) && age > 0 ? Math.floor(age) : 0);
}

async function responseFromCache(request, cached, ttl) {
  const remaining = remainingSeconds(cached, ttl);
  if (remaining <= 0) return null;
  const etag = cached.headers.get("etag");
  if (!etag) return null;
  const headers = {
    ...V2_CORS,
    ...SECURITY_HEADERS,
    ETag: etag,
    "Cache-Control": `public, max-age=${remaining}`,
    Vary: "Accept-Encoding",
  };
  if (etagMatches(request.headers.get("If-None-Match"), etag)) {
    return new Response(null, { status: 304, headers });
  }
  const body = await cached.text();
  return new Response(request.method === "HEAD" ? null : body, {
    status: 200,
    headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
  });
}

// 온전한 200 표현만 캐시에 보관하고, 캐시 히트·미스 모두 조건부 요청을 평가합니다.
async function cachedSuccess(request, ctx, { path, cacheParams, produce }) {
  const ttl = ttlByPath[path];
  const store = edgeStore();
  if (!store) return produce(request);
  const key = new Request(canonicalCacheUrl(path, cacheParams), { method: "GET" });
  try {
    const hit = await store.match(key);
    if (hit) {
      const response = await responseFromCache(request, hit, ttl);
      if (response) return response;
    }
  } catch {
    // 캐시 조회 실패는 새 응답 생성으로 이어집니다.
  }
  // 조건부 요청·HEAD 여도 온전한 200 표현을 만들어 캐시에 넣은 뒤 조건을 평가합니다.
  const plainRequest = new Request(request.url, { method: "GET" });
  const representation = await produce(plainRequest);
  if (representation.status !== 200) return representation;
  try {
    const storedHeaders = new Headers(representation.headers);
    storedHeaders.set("x-sn-stored", String(Date.now()));
    const stored = new Response(await representation.clone().text(), { status: 200, headers: storedHeaders });
    const put = Promise.resolve(store.put(key, stored));
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(put);
    else await put;
  } catch {
    // 캐시 저장 실패는 응답에 영향을 주지 않습니다.
  }
  if (request.method === "GET" && !request.headers.get("If-None-Match")) return representation;
  return responseFromCache(request, representation, ttl) || representation;
}

async function noticesPayload(url, parsed) {
  // 전체 응답을 45초 캐시하므로 게시판별 캐시는 건너뜁니다(서브리퀘스트 한도).
  const { notices, failed } = await collectNotices({
    scope: parsed.member ? "members" : parsed.scope,
    members: parsed.member ? [parsed.member] : undefined,
    useCache: false,
  });
  const filtered = filterNotices(notices, {
    memberId: parsed.member?.id,
    keyword: parsed.keyword,
    type: parsed.type,
  });
  const page = filtered.slice(0, parsed.limit);
  const withPreviews = await attachPreviews(page);
  const noticesWithHints = await attachScheduleHints(withPreviews);
  return {
    ok: true,
    count: Math.min(filtered.length, parsed.limit),
    total: filtered.length,
    updatedAt: new Date(Date.now()).toISOString(),
    scope: parsed.scope,
    member: parsed.member?.id || null,
    type: parsed.type || null,
    failedMembers: failed,
    notices: noticesWithHints,
  };
}

async function route(request, env, ctx) {
  const url = new URL(request.url);
  const rest = url.pathname.slice(3).replace(/\/+$/, "") || "/";
  const prettyKey = url.searchParams.get("pretty") === "1" ? { pretty: "1" } : {};

  if (rest === "/api") {
    return cachedSuccess(request, ctx, {
      path: "/api",
      cacheParams: prettyKey,
      produce: async (req) => {
        const maintenance = await loadMaintenance({ env });
        return success(req, "/api", indexPayload(url.origin, maintenance));
      },
    });
  }

  if (rest === "/api/members") {
    return cachedSuccess(request, ctx, {
      path: "/api/members",
      cacheParams: prettyKey,
      produce: (req) => success(req, "/api/members", { ok: true, count: MEMBERS.length, members: memberPayload() }),
    });
  }

  if (rest === "/api/status") {
    return cachedSuccess(request, ctx, {
      path: "/api/status",
      cacheParams: prettyKey,
      produce: async (req) => {
        const status = await buildStatus({});
        return success(req, "/api/status", { ok: true, ...sanitizeStatus(status) });
      },
    });
  }

  if (rest === "/api/live/chat-stats") {
    const memberParam = String(url.searchParams.get("member") || "").trim();
    const member = memberParam ? findMember(memberParam) : null;
    if (memberParam && !member) {
      return badRequest(request, { code: "unknown_member", message: `알 수 없는 멤버입니다: ${memberParam.slice(0, 40)}` });
    }
    return cachedSuccess(request, ctx, {
      path: "/api/live/chat-stats",
      cacheParams: { ...(member ? { member: member.id } : {}), ...prettyKey },
      produce: async (req) => {
        const result = await loadLiveStats({ env });
        if (!result.ok) {
          const notReady = result.reason === "not_configured";
          return problem(req, {
            status: notReady ? 503 : 502,
            code: "live_stats_unavailable",
            title: "실시간 채팅 통계 이용 불가",
            detail: notReady
              ? "실시간 채팅 통계를 준비 중입니다."
              : "실시간 채팅 통계를 지금 불러오지 못했습니다.",
            retryAfter: notReady ? 20 : undefined,
          });
        }
        return success(req, "/api/live/chat-stats", selectMember(result.data, member && member.id));
      },
    });
  }

  if (rest === "/api/notices") {
    const parsed = parseNoticeQuery(url.searchParams);
    if (parsed.error) return badRequest(request, parsed.error);
    const keyword = String(parsed.keyword || "").trim();
    return cachedSuccess(request, ctx, {
      path: "/api/notices",
      cacheParams: {
        scope: parsed.scope,
        member: parsed.member?.id || undefined,
        limit: parsed.limit,
        keyword: keyword || undefined,
        type: parsed.type || undefined,
        ...prettyKey,
      },
      produce: async (req) => success(req, "/api/notices", await noticesPayload(url, parsed)),
    });
  }

  if (rest === "/api/songs") {
    const parsed = parseSongQuery(url.searchParams);
    if (parsed.error) return badRequest(request, parsed.error);
    return cachedSuccess(request, ctx, {
      path: "/api/songs",
      cacheParams: {
        member: parsed.member?.id || undefined,
        type: parsed.type || undefined,
        limit: parsed.limit,
        ...prettyKey,
      },
      produce: (req) => {
        const { total, songs } = recentSongs(parsed);
        return success(req, "/api/songs", { ok: true, count: songs.length, total, songs });
      },
    });
  }

  if (rest === "/api/clips") {
    const parsed = parseClipsQuery(url.searchParams);
    if (parsed.error) return badRequest(request, parsed.error);
    // 커서 오류는 원본 수집분을 읽기 전에 400 으로 알려 줍니다.
    if (parsed.cursor) {
      const cursorCheck = listClips([], parsed);
      if (cursorCheck.error) return badRequest(request, cursorCheck.error);
    }
    return cachedSuccess(request, ctx, {
      path: "/api/clips",
      cacheParams: {
        member: parsed.member || undefined,
        tag: parsed.tag || undefined,
        limit: parsed.limit,
        cursor: parsed.cursor || undefined,
        ...prettyKey,
      },
      produce: async (req) => {
        const source = await loadClipsSource();
        if (!source.ok) {
          return problem(req, {
            status: 502,
            code: "upstream_error",
            title: errorTitle(502),
            detail: "클립 목록을 지금 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.",
          });
        }
        const listed = listClips(source.clips, parsed);
        if (listed.error) return badRequest(req, listed.error);
        return success(req, "/api/clips", {
          ok: true,
          count: listed.clips.length,
          nextCursor: listed.nextCursor,
          clips: listed.clips,
        });
      },
    });
  }

  if (rest === "/api/changelog") {
    const parsed = parseChangelogQuery(url.searchParams);
    if (parsed.error) return badRequest(request, parsed.error);
    const listed = listChanges(CHANGELOG, parsed);
    if (listed.error) return badRequest(request, listed.error);
    const payload = { ok: true, count: listed.changes.length, nextCursor: listed.nextCursor, changes: listed.changes };
    return cachedSuccess(request, ctx, {
      path: "/api/changelog",
      cacheParams: { limit: parsed.limit, cursor: parsed.cursor || undefined, ...prettyKey },
      produce: (req) => success(req, "/api/changelog", payload),
    });
  }

  return problem(request, {
    status: 404,
    code: "not_found",
    title: errorTitle(404),
    detail: "색인에서 요청 경로를 확인해 주세요.",
  });
}

export async function handleV2(request, env, ctx) {
  if (request.method === "OPTIONS") return preflight();
  if (request.method !== "GET" && request.method !== "HEAD") {
    return problem(request, {
      status: 405,
      code: "method_not_allowed",
      title: errorTitle(405),
      detail: "GET 또는 HEAD로 조회해 주세요.",
    });
  }
  try {
    return await route(request, env, ctx);
  } catch {
    // 최상위 예외 원문·스택은 응답에 싣지 않습니다.
    return problem(request, {
      status: 500,
      code: "internal_error",
      title: errorTitle(500),
      detail: "잠시 후 다시 시도해 주세요.",
    });
  }
}
