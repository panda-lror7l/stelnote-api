// 공개 점검 상태(maintenance) — 스텔노트 공개 서비스의 점검 여부를 `/api` 색인에 싣습니다.
//   공개 봇(stelnote-bot) Worker 의 공개 요약(`GET /api/maintenance`)만 읽고,
//   공개 범위(all·stelnote·clip) 밖의 항목은 응답에 싣지 않습니다.
//   조회에 실패하면 점검이 아닌 것으로(fail-open) 두고 source: "unavailable" 로 표시합니다.
import { USER_AGENT } from "./http.js";

export const MAINTENANCE_FETCH_TIMEOUT_MS = 1500;
export const MAINTENANCE_MESSAGE_MAX = 200;
export const MAINTENANCE_FEATURE_MAX = 40;
export const MAINTENANCE_MAX_FEATURES = 20;
export const PUBLIC_MAINTENANCE_SCOPES = ["all", "stelnote", "clip"];
export const DEFAULT_MAINTENANCE_MESSAGE = "지금은 점검 중이에요. 잠시 뒤 다시 이용해 주세요.";

// 같은 계정 Worker 는 workers.dev 주소로 직접 부르면 1042 로 막혀서 서비스 바인딩(STELNOTE_BOT)으로 부릅니다.
export const MAINTENANCE_BINDING_URL = "https://stelnote-bot/api/maintenance";
export const DEFAULT_MAINTENANCE_URL = "https://stelnote-bot.stelnote.workers.dev/api/maintenance";

export function unavailableMaintenance() {
  return { active: false, source: "unavailable" };
}

function cleanText(value, max) {
  return String(value == null ? "" : value)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/**
 * 중계가 돌려준 maintenance 요약을 공개 응답에 실을 모양으로만 추립니다.
 * 모르는 필드와 공개 범위(all·stelnote·clip) 밖의 범위는 버립니다.
 */
export function sanitizeMaintenance(raw) {
  let value = raw;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      value = null;
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return unavailableMaintenance();
  if (value.active !== true) {
    return { active: false, source: value.source === "unavailable" ? "unavailable" : "ok" };
  }

  const botsIn = value.bots && typeof value.bots === "object" && !Array.isArray(value.bots) ? value.bots : {};
  const bots = {};
  let count = 0;
  for (const scope of PUBLIC_MAINTENANCE_SCOPES) {
    bots[scope] = {};
    const bucket = botsIn[scope];
    if (!bucket || typeof bucket !== "object" || Array.isArray(bucket)) continue;
    for (const [rawName, entry] of Object.entries(bucket)) {
      if (count >= MAINTENANCE_MAX_FEATURES) break;
      const name = cleanText(rawName, MAINTENANCE_FEATURE_MAX);
      if (!name) continue;
      const item = entry && typeof entry === "object" ? entry : {};
      const since = Number(item.since);
      bots[scope][name] = {
        message: cleanText(item.message, MAINTENANCE_MESSAGE_MAX) || DEFAULT_MAINTENANCE_MESSAGE,
        since: Number.isFinite(since) && since > 0 ? Math.floor(since) : 0,
      };
      count++;
    }
  }

  const out = {
    active: true,
    source: "ok",
    message: cleanText(value.message, MAINTENANCE_MESSAGE_MAX) || DEFAULT_MAINTENANCE_MESSAGE,
  };
  if (count) out.bots = bots;
  const updatedAt = Number(value.updatedAt);
  if (Number.isFinite(updatedAt) && updatedAt > 0) out.updatedAt = Math.floor(updatedAt);
  return out;
}

function timeoutSignal(ms) {
  if (typeof AbortController === "undefined") return { signal: undefined, clear: () => {} };
  const controller = new AbortController();
  const timer = setTimeout(() => {
    try {
      controller.abort(new Error("maintenance timeout"));
    } catch {
      controller.abort();
    }
  }, Math.max(1, Number(ms) || MAINTENANCE_FETCH_TIMEOUT_MS));
  return { signal: controller.signal, clear: () => clearTimeout(timer) };
}

/**
 * 공개 점검 요약을 stelnote-bot 에서 읽어 옵니다.
 * 실패·시간 초과·이상한 응답은 모두 { active: false, source: "unavailable" } (가짜 점검 배너 금지).
 */
export async function loadMaintenance({ env, fetchImpl = fetch, timeoutMs = MAINTENANCE_FETCH_TIMEOUT_MS } = {}) {
  const binding = env && env.STELNOTE_BOT && typeof env.STELNOTE_BOT.fetch === "function" ? env.STELNOTE_BOT : null;
  const url = binding ? MAINTENANCE_BINDING_URL : String((env && env.MAINTENANCE_URL) || DEFAULT_MAINTENANCE_URL);
  const timeout = timeoutSignal(timeoutMs);
  try {
    const init = { headers: { accept: "application/json", "user-agent": USER_AGENT }, signal: timeout.signal };
    const response = binding ? await binding.fetch(url, init) : await fetchImpl(url, init);
    if (!response || !response.ok) return unavailableMaintenance();
    const body = await response.json();
    if (!body || typeof body !== "object" || body.ok === false) return unavailableMaintenance();
    const raw = body.maintenance !== undefined ? body.maintenance : body;
    return sanitizeMaintenance(raw);
  } catch {
    return unavailableMaintenance();
  } finally {
    timeout.clear();
  }
}
