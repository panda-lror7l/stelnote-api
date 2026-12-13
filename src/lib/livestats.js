// 실시간 채팅 화력 — 클립봇이 모은 스냅샷을 공개 응답으로 다듬습니다.
import { MEMBERS, findMember } from "../data/members.js";
import { USER_AGENT } from "./http.js";

// 클립봇은 10초마다 칸을 세므로, 20초면 화면에 보이는 숫자와 크게 어긋나지 않습니다.
export const CACHE_SEC = 20;
export const FETCH_TIMEOUT_MS = 8000;

function cacheStore() {
  return typeof caches !== "undefined" && caches.default ? caches.default : null;
}

/** 클립봇 스냅샷을 짧게 보관했다가 받아옵니다. 응답이 200 이 아니면 이유를 들고 실패합니다. */
async function fetchSnapshot(url, init, cacheName) {
  const store = cacheStore();
  const key = new Request(`https://stelnote-api.invalid/live-stats/${encodeURIComponent(cacheName)}`);
  if (store) {
    const hit = await store.match(key);
    if (hit) {
      try {
        return await hit.json();
      } catch {
        // 깨진 캐시는 버리고 다시 받습니다.
      }
    }
  }

  const response = await fetch(url, init);
  if (!response.ok) {
    let snippet = "";
    try {
      snippet = String(await response.text()).slice(0, 200);
    } catch {
      // 본문을 못 읽어도 상태 코드로 판단합니다.
    }
    throw new Error(`upstream ${response.status} ${snippet}`);
  }

  const data = await response.json();
  if (store) {
    try {
      await store.put(
        key,
        new Response(JSON.stringify(data), {
          headers: { "cache-control": `public, max-age=${CACHE_SEC}`, "content-type": "application/json" },
        })
      );
    } catch {
      // 캐시 저장 실패는 응답에 영향을 주지 않습니다.
    }
  }
  return data;
}

function toInt(value) {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) ? n : 0;
}

function toRatio(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * 10) / 10 : null;
}

function toShare(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, Math.round(n * 100) / 100));
}

function toIso(value) {
  if (!value) return null;
  const ms = Date.parse(String(value));
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function memberOf(row) {
  return findMember(row.member || row.memberId || row.id || row.name || "");
}

/** 클립봇 응답 -> 공개 응답. 모르는 필드는 버리고, 멤버 정보는 이쪽 표준으로 맞춥니다. */
export function normalizeLiveStats(raw, { now = Date.now() } = {}) {
  const rows = Array.isArray(raw && raw.members) ? raw.members : [];

  const members = rows
    .filter((row) => row && typeof row === "object")
    .map((row) => {
      const member = memberOf(row);
      const title = String(row.title == null ? "" : row.title).trim();
      return {
        memberId: member ? member.id : String(row.member || row.memberId || "").trim() || null,
        memberName: member ? member.name : String(row.name || "").trim() || "이름 없음",
        color: (member && member.color) || String(row.color || "").trim() || null,
        title: title || null,
        category: String(row.category || "").trim() || null,
        viewers: toInt(row.viewers),
        chatPerMin: toInt(row.chatPerMin),
        baselinePerMin: toInt(row.baselinePerMin),
        ratio: toRatio(row.ratio),
        laughShare: toShare(row.laughShare),
        donations: toInt(row.donations),
        fireIndex: Math.min(100, Math.max(0, toInt(row.fireIndex))),
        peaks: toInt(row.peaks),
        sampleSec: toInt(row.sampleSec),
        durationMin: toInt(row.durationMin),
        startedAt: toIso(row.startedAt),
        chzzkUrl: member ? `https://chzzk.naver.com/live/${member.chzzkId}` : null,
      };
    })
    .filter((row) => row.memberId || row.title)
    .sort((a, b) => b.fireIndex - a.fireIndex || b.chatPerMin - a.chatPerMin || a.memberName.localeCompare(b.memberName));

  return {
    ok: true,
    updatedAt: toIso(raw && raw.updatedAt) || new Date(now).toISOString(),
    liveCount: members.length,
    monitored: toInt(raw && raw.monitored) || MEMBERS.length,
    windowSec: toInt(raw && raw.windowSec) || 10,
    sampleSec: toInt(raw && raw.sampleSec) || 60,
    summary: {
      liveCount: members.length,
      totalChatPerMin: members.reduce((sum, row) => sum + row.chatPerMin, 0),
      hottest: members[0]
        ? { memberId: members[0].memberId, memberName: members[0].memberName, fireIndex: members[0].fireIndex }
        : null,
    },
    members,
  };
}

/** 한 멤버만 남긴 응답. liveCount·변이 지표도 다시 셉니다. */
export function selectMember(payload, memberId) {
  if (!memberId) return payload;
  const members = payload.members.filter((row) => row.memberId === memberId);
  return {
    ...payload,
    member: memberId,
    liveCount: members.length,
    summary: {
      liveCount: members.length,
      totalChatPerMin: members.reduce((sum, row) => sum + row.chatPerMin, 0),
      hottest: members[0]
        ? { memberId: members[0].memberId, memberName: members[0].memberName, fireIndex: members[0].fireIndex }
        : null,
    },
    members,
  };
}

/**
 * 클립봇의 /live-stats 를 짧게 캐시해 받아옵니다.
 * 주소는 CLIP_BOT_STATS_URL 하나로 받고, 두 번째 주소(CLIP_BOT_STATS_URL_ALT)가 있으면
 * 첫 주소가 실패할 때만 그쪽으로 한 번 더 시도합니다(도메인 조회가 막힐 때를 대비).
 * @returns {{ ok: true, data: object } | { ok: false, reason: "not_configured" | "unavailable" }}
 */
export async function loadLiveStats({ env, now = Date.now() } = {}) {
  const bases = [env && env.CLIP_BOT_STATS_URL, env && env.CLIP_BOT_STATS_URL_ALT]
    .map((value) => String(value || "").trim())
    .filter(Boolean);
  if (!bases.length) return { ok: false, reason: "not_configured" };

  const init = { headers: { accept: "application/json", "user-agent": USER_AGENT } };
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    try {
      init.signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
    } catch {
      // 신호를 못 걸어도 요청은 그대로 보냅니다.
    }
  }

  let lastError = null;
  for (const base of bases) {
    const url = `${base.replace(/\/+$/, "")}/live-stats`;
    try {
      const raw = await fetchSnapshot(url, init, base);
      return { ok: true, data: normalizeLiveStats(raw, { now }) };
    } catch (error) {
      lastError = { error, base };
    }
  }

  const text = String((lastError && lastError.error && lastError.error.message) || "fetch 실패")
    .split(lastError ? lastError.base : "")
    .join("<upstream>");
  console.log(`[live-stats] ${text.slice(0, 240)}`);
  return { ok: false, reason: "unavailable" };
}
