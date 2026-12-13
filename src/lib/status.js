// 치지직 생방송 상태와 오늘자 카페 공지를 합쳐 멤버별 상태를 판별합니다.
import { MEMBERS } from "../data/members.js";
import { collectNotices, isUrgent } from "./notices.js";
import { USER_AGENT, cachedJson, fetchJson } from "./http.js";

export const CHZZK_API = "https://api.chzzk.naver.com/service/v3/channels";
export const CHZZK_VIDEOS_API = "https://api.chzzk.naver.com/service/v1/channels";

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

// 방송일 경계(KST). 새벽 방송이 자정에 끊기지 않도록 06:00 을 하루의 시작으로 봅니다.
export const DAY_START_HOUR = 6;

// 이 태그가 붙은 공지는 '휴방'으로 셉니다.
export const DAY_OFF_TAGS = ["휴방", "결방"];

export function kstDate(ms) {
  if (!ms) return null;
  return new Date(ms + KST_OFFSET_MS).toISOString().slice(0, 10);
}

/** 방송일(YYYY-MM-DD). 기본은 06:00 KST 부터 다음날 05:59 까지를 하루로 봅니다. */
export function broadcastDay(ms, { dayStartHour = DAY_START_HOUR } = {}) {
  if (!ms) return null;
  return new Date(ms + KST_OFFSET_MS - dayStartHour * HOUR_MS).toISOString().slice(0, 10);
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

/** 다시보기 목록. 최신순 5건을 45초 캐시로 둡니다. */
export async function fetchRecentVideos(member, { fetchImpl = fetch } = {}) {
  const url = `${CHZZK_VIDEOS_API}/${member.chzzkId}/videos?size=5&sortType=LATEST`;
  try {
    const data = await cachedJson(`chzzk-videos/${member.chzzkId}`, 45, fetchImpl, url, {
      headers: { accept: "application/json", "user-agent": USER_AGENT },
    });
    return Array.isArray(data?.content?.data) ? data.content.data : [];
  } catch {
    return [];
  }
}

// 한꺼번에 너무 많이 부르면 원본 쪽에서 막히므로 조금씩 나눠 부릅니다.
async function mapLimit(items, limit, task) {
  const out = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      out[index] = await task(items[index], index);
    }
  });
  await Promise.all(runners);
  return out;
}

/**
 * 진단용: 생방송을 조회하고 실패하면 이유를 같이 돌려줍니다.
 * 이유 형식은 `http:429`, `body:404`, `empty` 처럼 짧게 둡니다.
 */
async function probeLive(member, { fetchImpl = fetch } = {}) {
  const url = `${CHZZK_API}/${member.chzzkId}/live-detail`;
  try {
    const data = await fetchJson(fetchImpl, url, {
      headers: { accept: "application/json", "user-agent": USER_AGENT },
    });
    if (!data) return { content: null, error: "body:empty" };
    if (!data.content && data.code && Number(data.code) !== 200) return { content: null, error: `body:${data.code}` };
    return { content: data.content || null, error: null };
  } catch (error) {
    return { content: null, error: String(error && error.message ? error.message : error).slice(0, 80) };
  }
}

async function probeVideos(member, { fetchImpl = fetch } = {}) {
  const url = `${CHZZK_VIDEOS_API}/${member.chzzkId}/videos?size=5&sortType=LATEST`;
  try {
    const data = await fetchJson(fetchImpl, url, {
      headers: { accept: "application/json", "user-agent": USER_AGENT },
    });
    if (!data) return { videos: [], error: "body:empty" };
    if (!Array.isArray(data?.content?.data)) return { videos: [], error: `body:${data.code ?? "no-data"}` };
    return { videos: data.content.data, error: null };
  } catch (error) {
    return { videos: [], error: String(error && error.message ? error.message : error).slice(0, 80) };
  }
}

/** 다시보기 한 건에서 방송 시각·길이를 뽑습니다. 다시보기(REPLAY)가 아니면 null. */
export function replayInfo(video) {
  if (!video || video.videoType !== "REPLAY") return null;
  const publishIso = openDateToIso(video.publishDate);
  const endedMs = Number(video.publishDateAt) || (publishIso ? Date.parse(publishIso) : null);
  if (!endedMs) return null;
  const durationSec = Number(video.duration) || 0;
  const openedMs = durationSec ? endedMs - durationSec * 1000 : null;
  return {
    videoNo: video.videoNo || null,
    title: video.videoTitle || "",
    category: video.videoCategoryValue || video.videoCategory || "",
    durationSec,
    openedAt: openedMs ? new Date(openedMs).toISOString() : null,
    endedAt: new Date(endedMs).toISOString(),
    endedMs,
    url: video.videoNo ? `https://chzzk.naver.com/video/${video.videoNo}` : null,
    thumbnail: video.thumbnailImageUrl || null,
    readCount: Number(video.readCount) || 0,
  };
}

/** 그 방송일에 끝난 가장 최근 다시보기. 없으면 null. */
export function latestReplayOnDay(videos, nowMs, { dayStartHour = DAY_START_HOUR } = {}) {
  const day = broadcastDay(nowMs, { dayStartHour });
  const replays = (Array.isArray(videos) ? videos : [])
    .map(replayInfo)
    .filter(Boolean)
    .sort((a, b) => b.endedMs - a.endedMs);
  return replays.find((replay) => broadcastDay(replay.endedMs, { dayStartHour }) === day) || null;
}

export function isDayOffNotice(notice) {
  const tags = Array.isArray(notice?.tags) ? notice.tags : [];
  return tags.some((tag) => DAY_OFF_TAGS.includes(tag));
}

/**
 * 오늘 공지인지. 공지는 글에 적힌 날짜대로 세므로 방송일 대신 달력 날짜(KST)로 봅니다.
 * 새벽 5시에 올린 '오늘 휴방' 글도 그 날짜의 공지이고, 자정을 넘겨도 방송일이 바뀌기 전(06:00)까지는
 * 그날 공지를 그대로 보여 주며, 전날 밤에 올린 '내일 휴방' 글은 오늘 것으로 봅니다.
 */
function isNoticeForDay(notice, { today, yesterday, day }) {
  const noticeDay = kstDate(notice.timestampMs);
  if (noticeDay === today) return true;
  if (noticeDay === day) return true;
  if (yesterday && noticeDay === yesterday && /내일|익일|명일/.test(String(notice.title || ""))) return true;
  return false;
}

function noticeRow(notice) {
  return {
    title: notice.title,
    url: notice.url,
    timestamp: notice.timestamp,
    tags: notice.tags,
  };
}

export function deriveStatus(member, live, notices, nowMs, videos = [], { dayStartHour = DAY_START_HOUR } = {}) {
  const day = broadcastDay(nowMs, { dayStartHour });
  const todayDate = kstDate(nowMs);
  const yesterdayDate = kstDate(nowMs - DAY_MS);

  const todays = (Array.isArray(notices) ? notices : [])
    .filter(
      (notice) =>
        notice &&
        notice.memberId === member.id &&
        notice.timestampMs &&
        isUrgent(notice) &&
        isNoticeForDay(notice, { today: todayDate, yesterday: yesterdayDate, day })
    )
    .sort((a, b) => b.timestampMs - a.timestampMs);

  const dayOffNotice = todays.find((notice) => isDayOffNotice(notice)) || null;
  const scheduleNotice = todays.find((notice) => !isDayOffNotice(notice)) || null;

  const onAir = liveInfo(live);
  const ended = onAir ? null : latestReplayOnDay(videos, nowMs, { dayStartHour });

  let status = "STANDBY";
  if (onAir) status = "LIVE";
  else if (ended) status = "ENDED_TODAY";
  else if (dayOffNotice) status = "DAY_OFF";
  else if (scheduleNotice) status = "OFF_AIR_NOTICE";

  const notice = status === "DAY_OFF" || status === "OFF_AIR_NOTICE" ? dayOffNotice || scheduleNotice : null;

  return {
    memberId: member.id,
    memberName: member.name,
    gen: member.gen,
    color: member.color,
    status,
    chzzkUrl: `https://chzzk.naver.com/live/${member.chzzkId}`,
    live: onAir,
    ended,
    notice: notice ? noticeRow(notice) : null,
    noticeTag: notice ? (dayOffNotice ? dayOffNotice.tags.find((tag) => DAY_OFF_TAGS.includes(tag)) || null : null) : null,
  };
}

export async function buildStatus({
  fetchImpl = fetch,
  now = Date.now(),
  members = MEMBERS,
  dayStartHour = DAY_START_HOUR,
  concurrency = 4,
} = {}) {
  // 한 Worker 실행의 서브리퀘스트 한도(무료 50)를 지키려고 캐시 조회·저장 없이 바로 부릅니다.
  const noticeResult = await collectNotices({ members, fetchImpl, perMember: 10, useCache: false });

  // 생방송을 먼저 보고, 꺼져 있는 멤버만 다시보기를 확인합니다.
  const liveProbes = await mapLimit(members, concurrency, (member) => probeLive(member, { fetchImpl }));
  const lives = liveProbes.map((probe) => probe.content);

  const needVideos = members.map((member, index) => ({ member, index })).filter(({ index }) => !liveInfo(lives[index]));
  const videoProbes = new Array(members.length).fill(null);
  const probes = await mapLimit(needVideos, concurrency, ({ member }) => probeVideos(member, { fetchImpl }));
  needVideos.forEach(({ index }, position) => {
    videoProbes[index] = probes[position];
  });

  const failures = [];
  members.forEach((member, index) => {
    if (liveProbes[index] && liveProbes[index].error) {
      failures.push({ memberId: member.id, kind: "live", reason: liveProbes[index].error });
    }
    const videoProbe = videoProbes[index];
    if (videoProbe && videoProbe.error) {
      failures.push({ memberId: member.id, kind: "videos", reason: videoProbe.error });
    }
  });

  const rows = members.map((member, index) =>
    deriveStatus(member, lives[index], noticeResult.notices, now, (videoProbes[index] && videoProbes[index].videos) || [], {
      dayStartHour,
    })
  );

  const count = (status) => rows.filter((row) => row.status === status).length;
  const summary = {
    total: rows.length,
    live: count("LIVE"),
    endedToday: count("ENDED_TODAY"),
    dayOff: count("DAY_OFF"),
    offAirNotice: count("OFF_AIR_NOTICE"),
    standby: count("STANDBY"),
    failed: failures.length,
  };

  return {
    checkedAt: new Date(now).toISOString(),
    day: broadcastDay(now, { dayStartHour }),
    dayStartHour,
    summary,
    failures,
    members: rows,
  };
}
