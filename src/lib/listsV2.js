// v2 신규 목록 — 클립 자동 분류와 변경 이력의 커서 페이지네이션.
import { findMember } from "../data/members.js";
import { classifyClip } from "./classifyClip.js";

export const CLIP_TAGS = ["노래", "게임", "토크", "합방", "사고/레전드", "방종/인사", "더빙/상황극", "이벤트/기념일", "기타"];
export const CHANGE_KINDS = ["added", "changed", "deprecated", "removed", "fixed"];
export const LIST_MAX_LIMIT = 50;
export const LIST_DEFAULT_LIMIT = 20;

function encodeCursor(data) {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function decodeCursor(token) {
  const raw = String(token || "");
  if (!/^[A-Za-z0-9_-]{4,512}$/.test(raw)) return null;
  try {
    const padded = raw.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (raw.length % 4)) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
    const data = JSON.parse(new TextDecoder().decode(bytes));
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    if (data.v !== 1 || typeof data.p !== "string" || typeof data.s !== "string" || typeof data.i !== "string" || !data.i) return null;
    if (!Number.isFinite(Date.parse(data.s))) return null;
    return data;
  } catch {
    return null;
  }
}

function parseLimit(params) {
  const raw = params.get("limit");
  if (raw === null || raw === "") return { limit: LIST_DEFAULT_LIMIT };
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > LIST_MAX_LIMIT) {
    return { error: { code: "invalid_limit", message: `limit 은 1 이상 ${LIST_MAX_LIMIT} 이하의 정수여야 합니다.` } };
  }
  return { limit: parsed };
}

export function parseClipsQuery(params) {
  const memberParam = (params.get("member") || "").trim().toLowerCase();
  const member = memberParam ? findMember(memberParam) : null;
  if (memberParam && !member) {
    return { error: { code: "unknown_member", message: `알 수 없는 멤버입니다: ${memberParam}` } };
  }

  const tag = (params.get("tag") || "").trim();
  if (tag && !CLIP_TAGS.includes(tag)) {
    return { error: { code: "invalid_tag", message: "tag 는 노래, 게임, 토크, 합방, 사고/레전드, 방종/인사, 더빙/상황극, 이벤트/기념일, 기타 중 하나만 쓸 수 있습니다." } };
  }

  const limit = parseLimit(params);
  if (limit.error) return limit;

  const cursor = (params.get("cursor") || "").trim();
  return { member: member ? member.id : null, tag: tag || null, limit: limit.limit, cursor: cursor || null };
}

export function parseChangelogQuery(params) {
  const limit = parseLimit(params);
  if (limit.error) return limit;
  const cursor = (params.get("cursor") || "").trim();
  return { limit: limit.limit, cursor: cursor || null };
}

function compareTimeDescIdAsc(a, b) {
  if (a.ms !== b.ms) return b.ms - a.ms;
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

/** 클립 모양을 맞추고 id 기준 중복을 제거해 최신순으로 정렬합니다. 태그는 아직 붙이지 않습니다. */
function prepareClips(rawClips = []) {
  const seen = new Set();
  const rows = [];
  for (const item of Array.isArray(rawClips) ? rawClips : []) {
    if (!item || typeof item !== "object") continue;
    const id = String(item.id == null ? "" : item.id).trim();
    const title = typeof item.title === "string" ? item.title : "";
    const url = String(item.url == null ? "" : item.url).trim();
    const ms = Date.parse(String(item.publishedAt || ""));
    if (!id || !title || !url || !Number.isFinite(ms)) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    const memberIds = [...new Set((Array.isArray(item.memberIds) ? item.memberIds : []).map((value) => String(value || "").trim()).filter(Boolean))];
    rows.push({ id, memberIds, title, url, publishedAt: new Date(ms).toISOString(), ms });
  }
  rows.sort(compareTimeDescIdAsc);
  return rows;
}

/** 원본 클립에 classifyClip(title) 결과를 붙이고 id 기준 중복을 제거합니다. */
export function normalizeClips(rawClips = []) {
  return prepareClips(rawClips).map((row) => ({
    id: row.id,
    memberIds: row.memberIds,
    title: row.title,
    url: row.url,
    publishedAt: row.publishedAt,
    ...classifyClip(row.title),
    ms: row.ms,
  }));
}

export function listClips(rawClips, query) {
  const rows = prepareClips(rawClips);
  const base = {
    v: 1,
    p: "/api/clips",
    m: query.member ?? null,
    t: query.tag ?? null,
  };

  let afterMs = null;
  let afterId = null;
  if (query.cursor) {
    const data = decodeCursor(query.cursor);
    if (!data || data.p !== base.p || (data.m ?? null) !== base.m || (data.t ?? null) !== base.t || typeof data.i !== "string") {
      return { error: { code: "invalid_cursor", message: "cursor 가 올바르지 않거나 현재 필터와 맞지 않습니다." } };
    }
    afterMs = Date.parse(data.s);
    afterId = data.i;
  }

  const candidates = rows.filter((row) => {
    if (query.member && !row.memberIds.includes(query.member)) return false;
    if (afterMs !== null) {
      if (row.ms > afterMs) return false;
      if (row.ms === afterMs && !(row.id > afterId)) return false;
    }
    return true;
  });

  // 분류는 실제로 필요한 항목만 합니다(태그 필터는 걸리는 만큼, 필터가 없으면 한 쪽 분량만).
  const page = [];
  let hasMore = false;
  for (const row of candidates) {
    let tags = null;
    if (query.tag) {
      tags = classifyClip(row.title);
      if (tags.primaryTag !== query.tag && !tags.secondaryTags.includes(query.tag)) continue;
    }
    if (page.length >= query.limit) {
      hasMore = true;
      break;
    }
    page.push({ ...row, ...(tags || classifyClip(row.title)) });
  }

  const last = page[page.length - 1];
  const nextCursor = hasMore && last ? encodeCursor({ ...base, s: last.publishedAt, i: last.id }) : null;
  const clips = page.map(({ ms, ...clip }) => clip);
  return { clips, nextCursor };
}

export function normalizeChanges(rawChanges = []) {
  const seen = new Set();
  const rows = [];
  for (const item of Array.isArray(rawChanges) ? rawChanges : []) {
    if (!item || typeof item !== "object") continue;
    const id = String(item.id == null ? "" : item.id).trim();
    const ms = Date.parse(String(item.publishedAt || ""));
    if (!id || !Number.isFinite(ms) || seen.has(id)) continue;
    if (!CHANGE_KINDS.includes(item.kind)) continue;
    if (typeof item.version !== "string" || typeof item.summary !== "string" || !item.summary.trim()) continue;
    if (!Array.isArray(item.paths) || item.paths.some((path) => typeof path !== "string" || !/^\/api(\/|$)/.test(path))) continue;
    seen.add(id);
    rows.push({
      id,
      version: item.version,
      publishedAt: new Date(ms).toISOString(),
      kind: item.kind,
      breaking: item.breaking === true,
      paths: [...new Set(item.paths)],
      summary: item.summary,
      ms,
    });
  }
  rows.sort(compareTimeDescIdAsc);
  return rows;
}

export function listChanges(rawChanges, query) {
  const rows = normalizeChanges(rawChanges);
  let afterMs = null;
  let afterId = null;
  if (query.cursor) {
    const data = decodeCursor(query.cursor);
    if (!data || data.p !== "/api/changelog") {
      return { error: { code: "invalid_cursor", message: "cursor 가 올바르지 않거나 현재 필터와 맞지 않습니다." } };
    }
    afterMs = Date.parse(data.s);
    afterId = data.i;
  }

  const filtered = rows.filter((row) => {
    if (afterMs === null) return true;
    if (row.ms > afterMs) return false;
    if (row.ms === afterMs && !(row.id > afterId)) return false;
    return true;
  });

  const page = filtered.slice(0, query.limit);
  const hasMore = filtered.length > query.limit;
  const last = page[page.length - 1];
  const nextCursor = hasMore && last ? encodeCursor({ v: 1, p: "/api/changelog", s: last.publishedAt, i: last.id }) : null;
  const changes = page.map(({ ms, ...change }) => change);
  return { changes, nextCursor };
}
