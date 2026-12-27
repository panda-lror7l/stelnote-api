import { extractBroadcastInfo } from "./broadcastTime.js";

// StelLight(https://stellight.fans, MIT 라이선스) 공개 API에서 오늘(KST) 방송 일정을 읽어
// 본문을 못 읽는 카페 공지에 곁들일 한 줄 힌트로 정리합니다.
export const STELLIGHT = {
  baseUrl: "https://stellight.fans",
  ttl: 120,
  timeoutMs: 2500,
};

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** KST 기준 날짜(YYYY-MM-DD). */
export function kstDate(ms = Date.now()) {
  if (!ms) return null;
  return new Date(ms + KST_OFFSET_MS).toISOString().slice(0, 10);
}

export function schedulesUrl(date) {
  const query = new URLSearchParams({
    startDateTimeAfter: `${date}T00:00:00`,
    startDateTimeBefore: `${date}T23:59:59`,
    size: "100",
  });
  return `${STELLIGHT.baseUrl}/api/v1/schedules?${query.toString()}`;
}

function scheduleCacheKey(date) {
  return new Request(`https://stelnote-api.invalid/cache/stellight/schedules/${date}`);
}

function cacheStore() {
  return typeof caches !== "undefined" && caches.default ? caches.default : null;
}

function timeoutSignal(ms) {
  const builder = globalThis.AbortSignal;
  if (!builder || typeof builder.timeout !== "function") return undefined;
  return builder.timeout(ms);
}

function normalizeItems(content) {
  if (!Array.isArray(content)) return [];
  const items = [];
  for (const entry of content) {
    if (!entry || typeof entry !== "object") continue;
    const memberName = String(entry.stellarNameKor || "").replace(/\s+/g, " ").trim();
    const title = String(entry.title || "").replace(/\s+/g, " ").trim();
    if (!memberName || !title) continue;
    items.push({
      memberName,
      title,
      isFixedTime: entry.isFixedTime === true,
      startDateTime: String(entry.startDateTime || ""),
    });
  }
  return items;
}

function groupByMember(items) {
  const map = new Map();
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || !item.memberName) continue;
    const list = map.get(item.memberName) || [];
    list.push(item);
    map.set(item.memberName, list);
  }
  return map;
}

/**
 * 오늘(KST) StelLight 일정을 멤버 이름별 목록(맵)으로 돌려줍니다.
 * 2분 정도 캐시하고, 어떤 이유로 실패해도 예외 없이 빈 맵을 돌려줍니다.
 */
export async function fetchTodaySchedules({
  now = Date.now(),
  fetchImpl = fetch,
  ttl = STELLIGHT.ttl,
  timeoutMs = STELLIGHT.timeoutMs,
} = {}) {
  const date = kstDate(now);
  const store = cacheStore();
  const key = scheduleCacheKey(date);

  if (store) {
    try {
      const hit = await store.match(key);
      if (hit) {
        const saved = await hit.json();
        return groupByMember(saved && saved.items);
      }
    } catch {
      // 깨진 캐시는 무시하고 새로 읽습니다.
    }
  }

  try {
    const response = await fetchImpl(schedulesUrl(date), {
      headers: { "user-agent": "Mozilla/5.0", accept: "application/json" },
      signal: timeoutSignal(timeoutMs),
    });
    if (!response || !response.ok) return new Map();
    const data = await response.json();
    if (!data || !Array.isArray(data.content)) return new Map();
    const items = normalizeItems(data.content);

    if (store) {
      const stored = new Response(JSON.stringify({ items }), {
        headers: { "content-type": "application/json", "cache-control": `public, max-age=${ttl}` },
      });
      try {
        await store.put(key, stored);
      } catch {
        // 캐시 저장 실패는 응답에 영향을 주지 않습니다.
      }
    }
    return groupByMember(items);
  } catch {
    return new Map();
  }
}

function startTime(item) {
  const match = String(item && item.startDateTime).match(/T(\d{2}):(\d{2})/);
  return match ? `${match[1]}:${match[2]}` : "";
}

/** 멤버의 오늘 일정 목록을 알림에 짧게 붙일 한 줄로 바꿉니다. 없으면 null. */
export function formatScheduleHint(items) {
  const list = Array.isArray(items) ? items.filter(Boolean) : [];
  if (!list.length) return null;

  const active = list.filter((item) => item.title !== "휴방");
  if (!active.length) return "오늘 휴방";

  const fixed = [];
  let hasUntimed = false;
  for (const item of active) {
    const time = startTime(item);
    if (item.isFixedTime === true && time && item.title) {
      fixed.push({ time, label: `${time} · ${item.title}` });
    } else {
      hasUntimed = true;
    }
  }
  fixed.sort((a, b) => a.time.localeCompare(b.time));

  const labels = [];
  for (const entry of fixed) {
    if (!labels.includes(entry.label)) labels.push(entry.label);
  }
  if (hasUntimed && !labels.includes("오늘 방송 예정 (시간 미정)")) {
    labels.push("오늘 방송 예정 (시간 미정)");
  }
  if (!labels.length) return null;
  return labels.slice(0, 2).join(" / ");
}

function noticeMs(notice) {
  if (Number.isFinite(notice && notice.timestampMs)) return notice.timestampMs;
  const parsed = Date.parse(notice && notice.timestamp);
  return Number.isNaN(parsed) ? null : parsed;
}

/**
 * 오늘(KST) 작성됐고 preview 가 없는 공지에만 scheduleHint 를 붙입니다.
 * 멤버 이름(stellarNameKor)으로 맞춰 오늘 일정이 있으면 문자열, 없으면 null.
 */
export async function attachScheduleHints(
  notices,
  { now = Date.now(), fetchImpl = fetch, ttl = STELLIGHT.ttl, timeoutMs = STELLIGHT.timeoutMs } = {}
) {
  const list = Array.isArray(notices) ? notices : [];
  const today = kstDate(now);
  const targets = new Set(
    list.filter(
      (notice) =>
        notice && notice.source !== "official" && !notice.preview && noticeMs(notice) && kstDate(noticeMs(notice)) === today
    )
  );
  if (!targets.size) return list;

  const schedules = await fetchTodaySchedules({ now, fetchImpl, ttl, timeoutMs });
  return list.map((notice) => {
    if (!targets.has(notice)) return notice;
    const items = schedules.get(String(notice.memberName || "").trim()) || [];
    const scheduleHint = formatScheduleHint(items);
    const next = { ...notice, scheduleHint };
    // 알림 제목 옆 표시에 쓰려고 일정 힌트에서도 시각·휴방을 읽습니다.
    if (scheduleHint) {
      const info = extractBroadcastInfo(scheduleHint, { now });
      if (!next.broadcastTime && info.broadcastTime) next.broadcastTime = info.broadcastTime;
      if (info.dayOff) {
        next.dayOff = true;
        if (!next.dayOffLabel) next.dayOffLabel = info.dayOffLabel;
      } else if (!next.dayOffLabel && info.dayOffLabel) {
        next.dayOffLabel = info.dayOffLabel;
      }
    }
    return next;
  });
}

