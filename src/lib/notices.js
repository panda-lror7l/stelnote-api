// 네이버 카페 멤버 게시판에서 최근 글을 모아 공지 형태로 정리합니다.
import { MEMBERS, findMember } from "../data/members.js";
import { USER_AGENT, cachedJson, fetchJson } from "./http.js";
import { extractBroadcastInfo, hasTodayBroadcastSignal } from "./broadcastTime.js";

export const CAFE = {
  clubId: "29424353",
  urlName: "tteokbokk1",
  listApi: "https://apis.naver.com/cafe-web/cafe2/ArticleListV2dot1.json",
  articleApi: "https://apis.naver.com/cafe-web/cafe-articleapi/v2.1/cafes/29424353/articles/{articleId}?useCafeId=true&requestFrom=A",
};

// 스텔라이브 공식 공지사항 게시판(menuId 130, 작성자 "스텔라이브").
// 기본 응답(scope=members)에는 넣지 않고 scope=official·all 일 때만 함께 읽습니다.
export const OFFICIAL_BOARD = {
  id: "official",
  name: "스텔라이브",
  cafeMenuId: 130,
  source: "official",
};

export const NOTICE_SCOPES = ["members", "official", "all"];

// 본문 미리보기는 응답 지연과 외부 호출을 아끼려고 앞쪽 몇 건만 읽습니다.
export const PREVIEW = {
  max: 8,
  length: 3500,
  ttl: 600,
  timeoutMs: 2500,
  concurrency: 5,
};

// 제목에 자주 나오는 표현을 표준 태그로 묶습니다. 오타 표기도 같이 잡습니다.
const TAG_RULES = [
  { tag: "휴방", words: ["휴방", "휴뱅", "류방", "쉬는 날", "쉽니다"] },
  { tag: "결방", words: ["결방"] },
  { tag: "시간변경", words: ["시간 변경", "시간변경", "시간병경", "시간 바뀜", "시간바뀜", "늦방", "늦게 켤", "늦게켤", "당겨서"] },
  { tag: "지각", words: ["지각"] },
  { tag: "조기종료", words: ["조기 종료", "조기종료", "일찍 종료", "일찍종료", "일찍 끌"] },
  { tag: "합방", words: ["합방", "합동방송"] },
  { tag: "뱅온", words: ["뱅온", "방온", "켰습니다", "켰어요"] },
  { tag: "일정", words: ["일정", "스케줄", "시간표"] },
  { tag: "공지", words: ["공지", "알림", "안내"] },
];

export const URGENT_TAGS = ["휴방", "결방", "예정 휴방", "예정 결방", "시간변경", "지각", "조기종료"];

const ENTITIES = {
  "&quot;": '"',
  "&apos;": "'",
  "&#39;": "'",
  "&lt;": "<",
  "&gt;": ">",
  "&nbsp;": " ",
  "&amp;": "&",
};

export function decodeEntities(text) {
  return String(text || "")
    .replace(/&(quot|apos|lt|gt|nbsp|amp|#39);/g, (m) => ENTITIES[m] || m)
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)));
}

export function tagsFor(title, { now = Date.now(), info = null } = {}) {
  const text = String(title || "").toLowerCase();
  const tags = [];
  for (const rule of TAG_RULES) {
    if (rule.words.some((word) => text.includes(word.toLowerCase()))) tags.push(rule.tag);
  }
  // "오늘 방송! + 휴방 공지" 처럼 오늘 방송과 다른 날 휴방이 섞인 제목은
  // 오늘 휴방 배지(휴방) 대신 예정 휴방 배지로 붙입니다.
  const hasDayOffTag = tags.includes("휴방") || tags.includes("결방");
  if (hasDayOffTag) {
    const dayInfo = info || extractBroadcastInfo(title, { now });
    if (dayInfo.dayOff === false && hasTodayBroadcastSignal(title)) {
      return tags.map((tag) => (tag === "휴방" ? "예정 휴방" : tag === "결방" ? "예정 결방" : tag));
    }
  }
  return tags;
}

const ZERO_WIDTH = /[\u200b\u200c\u200d\ufeff\u00ad]/g;

/** 글 본문 HTML을 줄바꿈을 살린 평문으로 바꿉니다(길이 제한 없음). */
export function htmlToText(html) {
  const text = decodeEntities(
    String(html || "")
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|h[1-6]|tr|blockquote)>/gi, "\n")
      .replace(/<[^>]*>/g, "")
  )
    .replace(ZERO_WIDTH, "")
    .replace(/\r\n?/g, "\n");
  return text
    .split("\n")
    .map((line) => line.replace(/[^\S\n]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** 글 본문 HTML을 알림에 넣을 줄바꿈 유지 평문으로 바꿉니다. */
export function htmlToPreview(html, max = PREVIEW.length) {
  const plain = htmlToText(html);
  if (plain.length <= max) return plain;
  return `${plain.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

function previewCacheKey(articleId) {
  // 미리보기 3,500자·줄바꿈 유지와 휴방·방송 분류 패치 전에 캐시된 응답을 피하려고 키를 올렸습니다.
  return new Request(`https://stelnote-api.invalid/cache/article/${articleId}/preview-v6`);
}

function cacheStore() {
  return typeof caches !== "undefined" && caches.default ? caches.default : null;
}

function timeoutSignal(ms) {
  const builder = globalThis.AbortSignal;
  if (!builder || typeof builder.timeout !== "function") return undefined;
  return builder.timeout(ms);
}

/**
 * 글 한 건의 본문 미리보기. 공개 글이면 평문 앞부분, 회원 전용 글이면 null 입니다.
 * 어떤 이유로 실패해도 예외를 던지지 않습니다 — 목록 응답이 깨지지 않게 하려는 것입니다.
 */
export async function fetchArticlePreview(
  articleId,
  { fetchImpl = fetch, ttl = PREVIEW.ttl, timeoutMs = PREVIEW.timeoutMs, now = Date.now() } = {}
) {
  const store = cacheStore();
  const key = previewCacheKey(articleId);
  if (store) {
    try {
      const hit = await store.match(key);
      if (hit) {
        const saved = await hit.json();
        return {
          preview: saved.preview || null,
          locked: Boolean(saved.locked),
          broadcastTime: saved.broadcastTime || null,
          dayOff: Boolean(saved.dayOff),
          dayOffLabel: saved.dayOffLabel || null,
        };
      }
    } catch {
      // 깨진 캐시는 무시하고 새로 읽습니다.
    }
  }

  let result = {
    preview: null,
    locked: false,
    broadcastTime: null,
    dayOff: false,
    dayOffLabel: null,
    cacheable: false,
  };
  try {
    const response = await fetchImpl(CAFE.articleApi.replace("{articleId}", encodeURIComponent(articleId)), {
      headers: {
        accept: "application/json",
        "accept-language": "ko-KR,ko;q=0.9",
        "user-agent": "Mozilla/5.0",
        referer: "https://cafe.naver.com/",
      },
      signal: timeoutSignal(timeoutMs),
    });
    if (response.status === 401 || response.status === 403) {
      result = {
        preview: null,
        locked: true,
        broadcastTime: null,
        dayOff: false,
        dayOffLabel: null,
        cacheable: true,
      };
    } else if (response.ok) {
      const data = await response.json();
      const article = data?.result?.article;
      if (article && article.isReadable !== false) {
        // 시각·휴방은 미리보기에서 잘리기 전 본문 전체에서 찾습니다.
        // 제목도 함께 넣어 "오늘 방송! + 휴방 공지" 같은 제목과 본문의 휴방을 함께 읽습니다.
        const titleText = decodeEntities(article.subject || "").replace(/\s+/g, " ").trim();
        const full = [titleText, htmlToText(article.contentHtml)].filter(Boolean).join("\n");
        const info = extractBroadcastInfo(full, { now });
        result = {
          preview: htmlToPreview(article.contentHtml) || null,
          locked: false,
          broadcastTime: info.broadcastTime,
          dayOff: info.dayOff,
          dayOffLabel: info.dayOffLabel,
          cacheable: true,
        };
      } else {
        result = {
          preview: null,
          locked: data?.result?.errorCode === "0004",
          broadcastTime: null,
          dayOff: false,
          dayOffLabel: null,
          cacheable: true,
        };
      }
    } else {
      console.error(`preview ${articleId} 응답 ${response.status}`);
    }
  } catch (error) {
    // 타임아웃·네트워크 오류는 캐시하지 않고 다음 요청에서 다시 시도합니다.
    console.error(`preview ${articleId} 실패: ${String(error && error.message ? error.message : error)}`);
    result = {
      preview: null,
      locked: false,
      broadcastTime: null,
      dayOff: false,
      dayOffLabel: null,
      cacheable: false,
    };
  }

  if (store && result.cacheable) {
    const stored = new Response(
      JSON.stringify({
        preview: result.preview,
        locked: result.locked,
        broadcastTime: result.broadcastTime,
        dayOff: result.dayOff,
        dayOffLabel: result.dayOffLabel,
      }),
      {
        headers: { "content-type": "application/json", "cache-control": `public, max-age=${ttl}` },
      }
    );
    try {
      await store.put(key, stored);
    } catch {
      // 캐시 저장 실패는 응답에 영향을 주지 않습니다.
    }
  }
  return {
    preview: result.preview,
    locked: result.locked,
    broadcastTime: result.broadcastTime,
    dayOff: result.dayOff,
    dayOffLabel: result.dayOffLabel,
  };
}

/**
 * 목록 앞쪽 몇 건에 preview 를 붙입니다. 범위 밖 글은 필드를 그대로 둡니다.
 * 회원 전용 글은 preview: null + previewLocked: true 로 알려 줍니다.
 */
export async function attachPreviews(notices, { fetchImpl = fetch, max = PREVIEW.max, concurrency = PREVIEW.concurrency, ...options } = {}) {
  const list = Array.isArray(notices) ? notices : [];
  const targets = list.slice(0, Math.max(0, max));
  const previews = new Map();

  for (let i = 0; i < targets.length; i += concurrency) {
    const chunk = targets.slice(i, i + concurrency);
    await Promise.all(
      chunk.map(async (notice) => {
        const result = await fetchArticlePreview(notice.id, { fetchImpl, ...options });
        previews.set(notice.id, result);
      })
    );
  }

  return list.map((notice) => {
    const result = previews.get(notice.id);
    if (!result) return notice;
    const next = { ...notice, preview: result.preview };
    if (result.preview == null && result.locked) next.previewLocked = true;
    // 제목에 시각이 없으면 본문 전체에서 찾은 시각을 씁니다.
    if (!next.broadcastTime && result.broadcastTime) next.broadcastTime = result.broadcastTime;
    // 제목만 읽은 값보다 제목·본문을 합쳐 다시 읽은 값이 정확합니다. (예: 제목의 "휴방 공지"가 본문의 "4,5일 휴방"으로)
    // 다만 회원 전용 글이거나 읽지 못한 응답은 읽은 내용이 없으니 제목에서 읽은 값을 그대로 둡니다.
    const read =
      result.preview != null || result.broadcastTime != null || result.dayOff === true || result.dayOffLabel != null;
    if (read) {
      next.dayOff = result.dayOff;
      next.dayOffLabel = result.dayOffLabel || (result.dayOff ? next.dayOffLabel || null : null);
    } else {
      next.dayOff = Boolean(next.dayOff);
      next.dayOffLabel = next.dayOffLabel || null;
    }
    return next;
  });
}

export function isUrgent(notice) {
  return Array.isArray(notice.tags) && notice.tags.some((tag) => URGENT_TAGS.includes(tag));
}

function toNotice(article, member, { now = Date.now() } = {}) {
  const ms = Number(article.writeDateTimestamp) || null;
  const title = decodeEntities(article.subject || "").replace(/\s+/g, " ").trim();
  const info = extractBroadcastInfo(title, { now });
  const tags = tagsFor(title, { now, info });
  return {
    id: String(article.articleId),
    memberId: member.id,
    memberName: member.name,
    source: member.source === "official" ? "official" : "member",
    menuId: Number(article.menuId) || Number(member.cafeMenuId) || null,
    title: title || "(제목 없음)",
    url: `https://cafe.naver.com/${CAFE.urlName}/${article.articleId}`,
    menuName: decodeEntities(article.menuName || "").trim(),
    timestamp: ms ? new Date(ms).toISOString() : null,
    timestampMs: ms,
    isImportant: tags.length > 0,
    tags,
    broadcastTime: info.broadcastTime,
    dayOff: info.dayOff,
    dayOffLabel: info.dayOffLabel,
  };
}

export async function fetchMemberNotices(member, { fetchImpl = fetch, perMember = 20, useCache = true, now = Date.now() } = {}) {
  if (!member || !member.cafeMenuId) return [];
  const query = new URLSearchParams({
    "search.clubid": CAFE.clubId,
    "search.queryType": "lastArticle",
    "search.menuid": String(member.cafeMenuId),
    "search.page": "1",
    "search.perPage": String(perMember),
  });
  const url = `${CAFE.listApi}?${query}`;
  const headers = {
    accept: "application/json",
    "accept-language": "ko-KR,ko;q=0.9",
    "user-agent": USER_AGENT,
  };
  // useCache=false 면 캐시 조회·저장 없이 바로 부릅니다(서브리퀘스트 한도 절약).
  const data = useCache
    ? await cachedJson(`cafe/${member.cafeMenuId}/${perMember}`, 45, fetchImpl, url, { headers })
    : await fetchJson(fetchImpl, url, { headers });
  const list = data?.message?.result?.articleList;
  if (!Array.isArray(list)) throw new Error("articleList missing");
  return list
    .filter((article) => article && article.articleId && article.blindArticle !== true)
    .map((article) => ({
      ...toNotice(article, member, { now }),
      // 목록 상단 고정글이 섞여도 정렬이 어긋나지 않게 시각으로 다시 세웁니다.
    }));
}

export async function collectNotices({
  scope = "members",
  members = MEMBERS,
  fetchImpl = fetch,
  perMember = 20,
  useCache = true,
  now = Date.now(),
} = {}) {
  const boardScope = NOTICE_SCOPES.includes(scope) ? scope : "members";
  const boards = [];
  if (boardScope !== "official") boards.push(...members.filter((member) => member.cafeMenuId));
  if (boardScope !== "members") boards.push(OFFICIAL_BOARD);

  const notices = [];
  const failed = [];

  for (let i = 0; i < boards.length; i += 5) {
    const chunk = boards.slice(i, i + 5);
    const results = await Promise.all(
      chunk.map(async (board) => {
        try {
          return await fetchMemberNotices(board, { fetchImpl, perMember, useCache, now });
        } catch {
          failed.push(board.id);
          return [];
        }
      })
    );
    for (const list of results) notices.push(...list);
  }

  const seen = new Set();
  const unique = [];
  for (const notice of notices) {
    if (seen.has(notice.id)) continue;
    seen.add(notice.id);
    unique.push(notice);
  }
  unique.sort((a, b) => (b.timestampMs || 0) - (a.timestampMs || 0));
  return { notices: unique, failed };
}

export function filterNotices(notices, { memberId, keyword, type } = {}) {
  const needle = String(keyword || "").trim().toLowerCase();
  return notices.filter((notice) => {
    if (memberId && notice.memberId !== memberId) return false;
    if (needle && !String(notice.title).toLowerCase().includes(needle)) return false;
    if (type === "important" && !notice.isImportant) return false;
    if (type === "urgent" && !isUrgent(notice)) return false;
    return true;
  });
}

// 쿼리에서 scope/member/limit/keyword/type 을 읽고 검증합니다.
export function parseNoticeQuery(params) {
  const scopeParam = (params.get("scope") || "").trim().toLowerCase();
  const scope = scopeParam || "members";
  if (!NOTICE_SCOPES.includes(scope)) {
    return { error: { code: "invalid_scope", message: "scope 는 members, official, all 중 하나만 쓸 수 있습니다." } };
  }

  const memberParam = (params.get("member") || "").trim().toLowerCase();
  const member = memberParam ? findMember(memberParam) : null;
  if (memberParam && !member) {
    return { error: { code: "unknown_member", message: `알 수 없는 멤버입니다: ${memberParam}` } };
  }
  if (scope === "official" && member) {
    return { error: { code: "invalid_scope", message: "scope=official 에서는 member 를 쓸 수 없습니다." } };
  }

  const type = (params.get("type") || "").trim().toLowerCase();
  if (type && !["important", "urgent"].includes(type)) {
    return { error: { code: "invalid_type", message: "type 은 important 또는 urgent 만 쓸 수 있습니다." } };
  }

  const rawLimit = params.get("limit");
  let limit = 20;
  if (rawLimit !== null && rawLimit !== "") {
    const parsed = Number(rawLimit);
    if (!Number.isInteger(parsed) || parsed < 1) {
      return { error: { code: "invalid_limit", message: "limit 은 1 이상의 정수여야 합니다." } };
    }
    limit = Math.min(parsed, 50);
  }

  return { scope, member, type, limit, keyword: params.get("keyword") || "" };
}
