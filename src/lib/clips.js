// /v2/api/clips 데이터 — X(트위터) 멤버 클립 해시태그 수집분(공개)을 읽어
// { id, memberIds, title, url, publishedAt } 목록으로 다듬습니다.
// 수집분은 공개 저장소 panda-lror7l/chzzk-vod-worker 의 x-clips-data 브랜치 clips.json 이고,
// 하루 한 번 갱신되며 최근 30일 클립만 남습니다.
import { MEMBER_IDS } from "../data/members.js";
import { USER_AGENT } from "./http.js";

export const X_CLIPS_URL =
  "https://raw.githubusercontent.com/panda-lror7l/chzzk-vod-worker/x-clips-data/clips.json";

export const CLIPS_FETCH_TIMEOUT_MS = 8000;
// 원본 수집분은 하루에 한 번 바뀌므로 5분만 신선하게 보고, 응답 자체는 경로 TTL(45초)에 맡깁니다.
export const CLIPS_SOURCE_TTL_SEC = 300;
// 같은 격리 환경 안에서 여러 쿼리가 원본을 다시 파싱하지 않게 짧게 들고 있습니다.
export const CLIPS_MEMO_MS = 45_000;
// 원본이 잠시 안 될 때는 하루 안의 마지막 수집분까지 씁니다.
export const CLIPS_STALE_MS = 24 * 60 * 60 * 1000;

const SOURCE_CACHE_URL = "https://stelnote-api.invalid/v2-source/x-clips";
const TWEET_ID = /^\d{5,25}$/;
const HANDLE = /^[A-Za-z0-9_]{1,15}$/;
const HASHTAG = /#[\p{L}\p{N}_]+/gu;

let sourceMemo = null;

function edgeStore() {
  return typeof caches !== "undefined" && caches.default ? caches.default : null;
}

function timeoutSignal(ms) {
  const builder = globalThis.AbortSignal;
  if (!builder || typeof builder.timeout !== "function") return undefined;
  return builder.timeout(ms);
}

export function clearClipsSourceMemo() {
  sourceMemo = null;
}

function cleanTitle(text) {
  return String(text == null ? "" : text)
    .replace(/[\u200B-\u200D\uFEFF]/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
}

/** 수집분의 members 목록에서 클립 해시태그 → 멤버 id 표를 만듭니다. */
export function clipHashtagMap(doc) {
  const map = new Map();
  const members = Array.isArray(doc && doc.members) ? doc.members : [];
  for (const member of members) {
    if (!member || typeof member !== "object") continue;
    const id = String(member.id || "").trim().toLowerCase();
    const rawTag = Array.isArray(member.tags) ? member.tags[0] : member.tag;
    const tag = String(rawTag || "").trim().replace(/^#/, "").toLowerCase();
    if (id && tag && MEMBER_IDS.includes(id) && !map.has(tag)) map.set(tag, id);
  }
  return map;
}

/** X 수집분 한 건 -> /v2/api/clips 항목. 모양이 맞지 않으면 null. */
export function mapXClip(raw, hashtagMap = new Map()) {
  if (!raw || typeof raw !== "object") return null;
  const tweetId = String(raw.id == null ? "" : raw.id).trim();
  if (!TWEET_ID.test(tweetId)) return null;
  const text = typeof raw.text === "string" ? raw.text : "";
  const title = cleanTitle(text);
  if (!title) return null;
  const publishedMs = Number(raw.t);
  if (!Number.isFinite(publishedMs) || publishedMs <= 0) return null;
  const published = new Date(publishedMs);
  if (Number.isNaN(published.getTime())) return null;

  // 수집 때 붙은 멤버가 먼저, 본문에 다른 멤버의 클립 해시태그가 있으면(합방·콜라보) 함께 넣습니다.
  const primary = String(raw.member || "").trim().toLowerCase();
  const found = new Set();
  for (const match of text.matchAll(HASHTAG)) {
    const id = hashtagMap.get(match[0].slice(1).toLowerCase());
    if (id) found.add(id);
  }
  const memberIds = [];
  if (MEMBER_IDS.includes(primary)) memberIds.push(primary);
  for (const id of MEMBER_IDS) {
    if (found.has(id) && !memberIds.includes(id)) memberIds.push(id);
  }
  if (!memberIds.length) return null;

  const handle = String(raw.handle || "").trim().replace(/^@/, "");
  const url = HANDLE.test(handle)
    ? `https://x.com/${handle}/status/${tweetId}`
    : `https://x.com/i/web/status/${tweetId}`;
  return {
    id: `x-${tweetId}`,
    memberIds,
    title,
    url,
    publishedAt: published.toISOString(),
  };
}

/** X 수집분 문서 전체 -> 클립 목록. 잘못된 항목과 겹치는 id 는 건너뜁니다. */
export function clipsFromX(doc) {
  if (!doc || typeof doc !== "object" || !Array.isArray(doc.clips)) return [];
  const hashtagMap = clipHashtagMap(doc);
  const seen = new Set();
  const clips = [];
  for (const raw of doc.clips) {
    const clip = mapXClip(raw, hashtagMap);
    if (!clip || seen.has(clip.id)) continue;
    seen.add(clip.id);
    clips.push(clip);
  }
  return clips;
}

async function cachedClips(store) {
  if (!store) return null;
  try {
    const hit = await store.match(new Request(SOURCE_CACHE_URL));
    if (!hit) return null;
    const storedAt = Number(hit.headers.get("x-sn-stored")) || 0;
    const saved = await hit.json();
    const clips = Array.isArray(saved && saved.clips) ? saved.clips : [];
    return clips.length ? { storedAt, clips } : null;
  } catch {
    // 깨진 캐시는 버리고 새로 받습니다.
    return null;
  }
}

/**
 * 클립 수집분을 읽어 반환합니다. 실패하면 { ok:false } 이고 원인 원문은 담지 않습니다.
 * 성공하면 { ok:true, clips, source } (source: memo | cache | upstream | stale).
 */
export async function loadClipsSource({ fetchImpl = fetch, store = edgeStore(), now = Date.now } = {}) {
  if (sourceMemo && now() - sourceMemo.at < CLIPS_MEMO_MS) {
    return { ok: true, clips: sourceMemo.clips, source: "memo" };
  }

  const cached = await cachedClips(store);
  let stale = null;
  if (cached) {
    const age = cached.storedAt ? now() - cached.storedAt : Infinity;
    if (age >= 0 && age < CLIPS_SOURCE_TTL_SEC * 1000) {
      sourceMemo = { at: now(), clips: cached.clips };
      return { ok: true, clips: cached.clips, source: "cache" };
    }
    if (age >= 0 && age < CLIPS_STALE_MS) stale = cached.clips;
  }

  try {
    const response = await fetchImpl(X_CLIPS_URL, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: timeoutSignal(CLIPS_FETCH_TIMEOUT_MS),
    });
    if (!response || !response.ok) throw new Error("upstream status");
    const doc = await response.json();
    const clips = clipsFromX(doc);
    if (!clips.length) throw new Error("empty source");
    sourceMemo = { at: now(), clips };
    if (store) {
      try {
        await store.put(
          new Request(SOURCE_CACHE_URL),
          new Response(JSON.stringify({ v: 1, clips }), {
            status: 200,
            headers: {
              "content-type": "application/json; charset=utf-8",
              "cache-control": `public, max-age=${Math.floor(CLIPS_STALE_MS / 1000)}`,
              "x-sn-stored": String(now()),
            },
          })
        );
      } catch {
        // 캐시 저장 실패는 응답에 영향을 주지 않습니다.
      }
    }
    return { ok: true, clips, source: "upstream" };
  } catch {
    if (stale) {
      // 원본이 안 되는 동안에는 다음 요청도 잠시 이 수집분을 쓰게 해 둡니다.
      sourceMemo = { at: now(), clips: stale };
      return { ok: true, clips: stale, source: "stale" };
    }
    return { ok: false };
  }
}
