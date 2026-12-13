// 치지직 생방송 상태와 오늘자 카페 공지를 합쳐 멤버별 상태를 판별합니다.
import { MEMBERS } from "../data/members.js";
import { collectNotices, isUrgent } from "./notices.js";
import { USER_AGENT, cachedJson } from "./http.js";

export const CHZZK_API = "https://api.chzzk.naver.com/service/v3/channels";
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

export function kstDate(ms) {
  if (!ms) return null;
  return new Date(ms + KST_OFFSET_MS).toISOString().slice(0, 10);
}

function openDateToIso(value) {
  if (!value) return null;
  const text = String(value).trim().replace(" ", "T");
  const parsed = new Date(`${text}+09:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export function liveInfo(content) {
  if (!content || content.status !== "OPEN") return null;
  const thumbnail = (content.liveImageUrl || "").replace("{type}", "480");
  return {
    title: content.liveTitle || "",
    category: content.liveCategoryValue || content.liveCategory || "",
    viewers: Number(content.concurrentUserCount) || 0,
    thumbnail: thumbnail || content.defaultThumbnailImageUrl || null,
    openedAt: openDateToIso(content.openDate),
    adult: content.adult === true,
  };
}

export async function fetchLive(member, { fetchImpl = fetch } = {}) {
  const url = `${CHZZK_API}/${member.chzzkId}/live-detail`;
  try {
    const data = await cachedJson(`chzzk/${member.chzzkId}`, 45, fetchImpl, url, {
      headers: { accept: "application/json", "user-agent": USER_AGENT },
    });
    return data?.content || null;
  } catch {
    return null;
  }
}

export function deriveStatus(member, live, notices, nowMs) {
  const today = kstDate(nowMs);
  const todayNotice = notices
    .filter(
      (notice) =>
        notice.memberId === member.id &&
        isUrgent(notice) &&
        notice.timestampMs &&
        kstDate(notice.timestampMs) === today
    )
    .sort((a, b) => b.timestampMs - a.timestampMs)[0];

  const onAir = liveInfo(live);
  const status = onAir ? "LIVE" : todayNotice ? "OFF_AIR_NOTICE" : "STANDBY";

  return {
    memberId: member.id,
    memberName: member.name,
    gen: member.gen,
    color: member.color,
    status,
    chzzkUrl: `https://chzzk.naver.com/live/${member.chzzkId}`,
    live: onAir,
    notice: todayNotice
      ? {
          title: todayNotice.title,
          url: todayNotice.url,
          timestamp: todayNotice.timestamp,
          tags: todayNotice.tags,
        }
      : null,
  };
}

export async function buildStatus({ fetchImpl = fetch, now = Date.now(), members = MEMBERS } = {}) {
  const [noticeResult, lives] = await Promise.all([
    collectNotices({ members, fetchImpl, perMember: 10 }),
    Promise.all(members.map((member) => fetchLive(member, { fetchImpl }))),
  ]);

  const rows = members.map((member, index) => deriveStatus(member, lives[index], noticeResult.notices, now));
  const summary = {
    total: rows.length,
    live: rows.filter((row) => row.status === "LIVE").length,
    offAirNotice: rows.filter((row) => row.status === "OFF_AIR_NOTICE").length,
    standby: rows.filter((row) => row.status === "STANDBY").length,
  };

  return { checkedAt: new Date(now).toISOString(), summary, members: rows };
}
