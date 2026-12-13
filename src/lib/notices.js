// 네이버 카페 멤버 게시판에서 최근 글을 모아 공지 형태로 정리합니다.
import { MEMBERS, findMember } from "../data/members.js";
import { USER_AGENT, cachedJson, fetchJson } from "./http.js";

export const CAFE = {
  clubId: "29424353",
  urlName: "tteokbokk1",
  listApi: "https://apis.naver.com/cafe-web/cafe2/ArticleListV2dot1.json",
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

export const URGENT_TAGS = ["휴방", "결방", "시간변경", "지각", "조기종료"];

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

export function tagsFor(title) {
  const text = String(title || "").toLowerCase();
  const tags = [];
  for (const rule of TAG_RULES) {
    if (rule.words.some((word) => text.includes(word.toLowerCase()))) tags.push(rule.tag);
  }
  return tags;
}

export function isUrgent(notice) {
  return Array.isArray(notice.tags) && notice.tags.some((tag) => URGENT_TAGS.includes(tag));
}

function toNotice(article, member) {
  const ms = Number(article.writeDateTimestamp) || null;
  const title = decodeEntities(article.subject || "").replace(/\s+/g, " ").trim();
  const tags = tagsFor(title);
  return {
    id: String(article.articleId),
    memberId: member.id,
    memberName: member.name,
    title: title || "(제목 없음)",
    url: `https://cafe.naver.com/${CAFE.urlName}/${article.articleId}`,
    menuName: decodeEntities(article.menuName || "").trim(),
    timestamp: ms ? new Date(ms).toISOString() : null,
    timestampMs: ms,
    isImportant: tags.length > 0,
    tags,
  };
}

export async function fetchMemberNotices(member, { fetchImpl = fetch, perMember = 20, useCache = true } = {}) {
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
    ? await cachedJson(`cafe/${member.cafeMenuId}/${perMember}`, 120, fetchImpl, url, { headers })
    : await fetchJson(fetchImpl, url, { headers });
  const list = data?.message?.result?.articleList;
  if (!Array.isArray(list)) return [];
  return list
    .filter((article) => article && article.articleId && article.blindArticle !== true)
    .map((article) => ({
      ...toNotice(article, member),
      // 목록 상단 고정글이 섞여도 정렬이 어긋나지 않게 시각으로 다시 세웁니다.
    }));
}

export async function collectNotices({ members = MEMBERS, fetchImpl = fetch, perMember = 20, useCache = true } = {}) {
  const targets = members.filter((member) => member.cafeMenuId);
  const notices = [];
  const failed = [];

  for (let i = 0; i < targets.length; i += 5) {
    const chunk = targets.slice(i, i + 5);
    const results = await Promise.all(
      chunk.map(async (member) => {
        try {
          return await fetchMemberNotices(member, { fetchImpl, perMember, useCache });
        } catch {
          failed.push(member.id);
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

// 쿼리에서 member/limit/keyword/type 을 읽고 검증합니다.
export function parseNoticeQuery(params) {
  const memberParam = (params.get("member") || "").trim().toLowerCase();
  const member = memberParam ? findMember(memberParam) : null;
  if (memberParam && !member) {
    return { error: { code: "unknown_member", message: `알 수 없는 멤버입니다: ${memberParam}` } };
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

  return { member, type, limit, keyword: params.get("keyword") || "" };
}
