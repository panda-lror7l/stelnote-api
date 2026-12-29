import { MEMBERS, findMember } from "./data/members.js";
import { ALL_SONGS, parseSongQuery, recentSongs } from "./lib/songs.js";
import { collectNotices, filterNotices, parseNoticeQuery, attachPreviews } from "./lib/notices.js";
import { attachScheduleHints } from "./lib/schedules.js";
import { buildStatus } from "./lib/status.js";
import { loadLiveStats, selectMember } from "./lib/livestats.js";
import { loadMaintenance } from "./lib/maintenance.js";
import { renderGuide } from "./lib/guide.js";
import { handleV2 } from "./lib/v2.js";
import {
  CORS_HEADERS,
  SECURITY_HEADERS,
  edgeCache,
  errorResponse,
  htmlResponse,
  jsonResponse,
} from "./lib/http.js";

const VERSION = "1.0.0";
const DISCLAIMER =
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
    version: VERSION,
    maintenance,
    baseUrl: origin,
    description:
      "카페 공지, 치지직 생방송 상태, 공개 곡 목록을 JSON으로 제공하는 비공식 팬 API",
    members: MEMBERS.length,
    songs: ALL_SONGS.length,
    endpoints: [
      { path: "/api/notices", description: "카페 공지 통합 (member, scope, limit, keyword, type) — scope=official 이면 스텔라이브 공지사항 게시판, 공개 글은 preview 에 본문 앞부분" },
      { path: "/api/notices/important", description: "중요 공지 (같은 파라미터)" },
      { path: "/api/status", alias: "/api/live-status", description: "오늘 방송 상태 (LIVE·ENDED_TODAY·DAY_OFF·OFF_AIR_NOTICE·STANDBY)" },
      { path: "/api/songs", alias: "/api/music/recent", description: "곡 목록 (member, type, limit)" },
      { path: "/api/live/chat-stats", description: "지금 생방 중인 멤버의 분당 채팅 수·화력 지수 (member)" },
      { path: "/api/members", description: "멤버 ID 목록" },
    ],
    docs: `${origin}/`,
    source: "https://github.com/panda-lror7l/stelnote-api",
    disclaimer: DISCLAIMER,
  };
}

async function noticesPayload(url, forcedType) {
  const parsed = parseNoticeQuery(url.searchParams);
  if (parsed.error) return errorResponse(400, parsed.error.code, parsed.error.message);

  // 전체 응답을 45초 캐시하므로 게시판별 캐시는 건너뜁니다(서브리퀘스트 한도).
  const { notices, failed } = await collectNotices({
    scope: parsed.member ? "members" : parsed.scope,
    members: parsed.member ? [parsed.member] : undefined,
    useCache: false,
  });
  const filtered = filterNotices(notices, {
    memberId: parsed.member?.id,
    keyword: parsed.keyword,
    type: forcedType || parsed.type,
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
    type: forcedType || parsed.type || null,
    failedMembers: failed,
    notices: noticesWithHints,
  };
}

async function handle(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const pretty = url.searchParams.get("pretty") === "1";

  if (path === "/") return htmlResponse(renderGuide());

  if (path === "/api") {
    const maintenance = await loadMaintenance({ env });
    return jsonResponse(indexPayload(url.origin, maintenance), { maxAge: 300, pretty });
  }

  if (path === "/api/members") {
    return edgeCache(request, ctx, 86400, () =>
      jsonResponse({ ok: true, count: MEMBERS.length, members: memberPayload() }, { maxAge: 86400, pretty })
    );
  }

  if (path === "/api/notices" || path === "/api/notices/important") {
    const forcedType = path === "/api/notices/important" ? "important" : null;
    return edgeCache(request, ctx, 45, async () => {
      const payload = await noticesPayload(url, forcedType);
      if (!payload.ok) return payload;
      return jsonResponse(payload, { maxAge: 45, pretty });
    });
  }

  if (path === "/api/status" || path === "/api/live-status") {
    return edgeCache(request, ctx, 45, async () => {
      const data = await buildStatus({});
      return jsonResponse({ ok: true, ...data }, { maxAge: 45, pretty });
    });
  }

  if (path === "/api/songs" || path === "/api/music/recent") {
    return edgeCache(request, ctx, 3600, () => {
      const parsed = parseSongQuery(url.searchParams);
      if (parsed.error) return errorResponse(400, parsed.error.code, parsed.error.message);
      const { total, songs } = recentSongs(parsed);
      return jsonResponse({ ok: true, count: songs.length, total, songs }, { maxAge: 3600, pretty });
    });
  }

  if (path === "/api/live/chat-stats") {
    const memberParam = String(url.searchParams.get("member") || "").trim();
    const member = memberParam ? findMember(memberParam) : null;
    if (memberParam && !member) {
      return errorResponse(400, "unknown_member", `알 수 없는 멤버입니다: ${memberParam}`);
    }

    const result = await loadLiveStats({ env });
    if (!result.ok) {
      const notReady = result.reason === "not_configured";
      return errorResponse(
        notReady ? 503 : 502,
        "live_stats_unavailable",
        notReady
          ? "실시간 채팅 통계를 준비 중입니다. 잠시 뒤 다시 시도해 주세요."
          : "실시간 채팅 통계를 지금 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요."
      );
    }

    return jsonResponse(selectMember(result.data, member && member.id), { maxAge: 20, pretty });
  }

  return errorResponse(404, "not_found", `없는 경로입니다: ${path}`, {
    hint: "/api 에서 엔드포인트 목록을 볼 수 있습니다.",
  });
}

export default {
  async fetch(request, env, ctx) {
    const pathname = new URL(request.url).pathname;
    if (pathname === "/v2" || pathname.startsWith("/v2/")) {
      return handleV2(request, env, ctx);
    }
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: { ...CORS_HEADERS, ...SECURITY_HEADERS } });
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return errorResponse(405, "method_not_allowed", "GET 요청만 지원합니다.");
    }
    try {
      return await handle(request, env, ctx);
    } catch {
      // 외부 오류 원문은 응답에 싣지 않습니다.
      return errorResponse(
        502,
        "upstream_error",
        "원본 데이터를 받아오지 못했습니다. 잠시 뒤 다시 시도해 주세요."
      );
    }
  },
};

export { findMember };
