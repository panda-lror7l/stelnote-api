// 공개 stelnote-api 엔드포인트를 불러 응답 모양이 그대로인지 확인합니다.
// 다르면 종료 코드 1로 끝나 워크플로가 실패합니다.

const BASE_URL = (process.env.STELNOTE_API_BASE_URL || "https://stelnote-api.stelnote.workers.dev").replace(/\/+$/, "");
const USER_AGENT = "stelnote-api-schema-monitor (+https://github.com/panda-lror7l/stelnote-api)";
const REQUEST_TIMEOUT_MS = 25000;
const RETRY_DELAY_MS = 1500;

const DATE_YMD = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_DAY = /^\d{2}-\d{2}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

const ENDPOINT_PATHS = ["/api/notices", "/api/status", "/api/songs", "/api/members", "/api/live/chat-stats"];
const MAINTENANCE_SOURCES = ["ok", "unavailable"];
const MEMBER_STATUSES = ["LIVE", "ENDED_TODAY", "DAY_OFF", "OFF_AIR_NOTICE", "STANDBY"];
const DAY_OFF_TAGS = ["휴방", "결방"];
const SONG_TYPES = ["original", "cover"];
const NOTICE_TYPES = ["important", "urgent"];
const NOTICE_SCOPES = ["members", "official", "all"];
const NOTICE_SOURCES = ["member", "official"];
const DAY_OFF_LABEL = /(휴방|결방)$/;
const OFFICIAL_MENU_ID = 130;
const OFFICIAL_MEMBER_ID = "official";
const OFFICIAL_MEMBER_NAME = "스텔라이브";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function show(value) {
  if (value === undefined) return "없음";
  if (value === null) return "null";
  if (typeof value === "string") return JSON.stringify(value.length > 50 ? `${value.slice(0, 47)}…` : value);
  if (Array.isArray(value)) return `배열(${value.length})`;
  if (typeof value === "object") return "객체";
  return String(value);
}

class Report {
  constructor(endpoint) {
    this.endpoint = endpoint;
    this.errors = [];
    this.notes = [];
  }

  fail(path, expected, value) {
    this.errors.push(`${path}: ${expected} (받은 값: ${show(value)})`);
  }

  note(text) {
    this.notes.push(text);
  }

  equal(path, value, expected) {
    if (value !== expected) this.fail(path, `${JSON.stringify(expected)} 이어야 함`, value);
  }

  object(path, value) {
    if (!isObject(value)) {
      this.fail(path, "객체여야 함", value);
      return null;
    }
    return value;
  }

  array(path, value, { min = null, max = null } = {}) {
    if (!Array.isArray(value)) {
      this.fail(path, "배열이어야 함", value);
      return null;
    }
    if (min !== null && value.length < min) this.fail(path, `${min}개 이상이어야 함`, `배열(${value.length})`);
    if (max !== null && value.length > max) this.fail(path, `${max}개 이하여야 함`, `배열(${value.length})`);
    return value;
  }

  string(path, value, { nullable = false, nonEmpty = false, pattern = null, oneOf = null, prefix = null, optional = false } = {}) {
    if (optional && value === undefined) return;
    if (nullable && value === null) return;
    const good =
      typeof value === "string" &&
      (!nonEmpty || value.trim().length > 0) &&
      (!pattern || pattern.test(value)) &&
      (!oneOf || oneOf.includes(value)) &&
      (!prefix || value.startsWith(prefix));
    if (good) return;
    const parts = [];
    if (optional) parts.push("없거나");
    if (nullable) parts.push("null 또는");
    parts.push("문자열");
    if (nonEmpty) parts.push("(빈 값 아님)");
    if (pattern) parts.push(`(${pattern})`);
    if (oneOf) parts.push(`(${oneOf.join(" | ")})`);
    if (prefix) parts.push(`("${prefix}"로 시작)`);
    this.fail(path, parts.join(" "), value);
  }

  boolean(path, value, { nullable = false, optional = false } = {}) {
    if (optional && value === undefined) return;
    if (nullable && value === null) return;
    if (typeof value !== "boolean") this.fail(path, nullable ? "null 또는 boolean" : "boolean", value);
  }

  number(path, value, { integer = false, min = null, max = null, nullable = false, optional = false } = {}) {
    if (optional && value === undefined) return;
    if (nullable && value === null) return;
    const good =
      typeof value === "number" &&
      Number.isFinite(value) &&
      (!integer || Number.isInteger(value)) &&
      (min === null || value >= min) &&
      (max === null || value <= max);
    if (good) return;
    let expected = integer ? "정수" : "숫자";
    if (min !== null && max !== null) expected += ` (${min}~${max})`;
    else if (min !== null) expected += ` (${min} 이상)`;
    else if (max !== null) expected += ` (${max} 이하)`;
    this.fail(path, nullable ? `null 또는 ${expected}` : expected, value);
  }

  iso(path, value, { nullable = false } = {}) {
    if (nullable && value === null) return;
    if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
      this.fail(path, nullable ? "null 또는 ISO 날짜 문자열" : "ISO 날짜 문자열", value);
    }
  }
}

function validateIndex(body) {
  const t = new Report("/api");
  const d = t.object("응답", body);
  if (!d) return t;

  t.equal("ok", d.ok, true);
  t.string("name", d.name, { nonEmpty: true });
  t.string("nameKo", d.nameKo, { nonEmpty: true });
  t.string("version", d.version, { nonEmpty: true });
  t.string("baseUrl", d.baseUrl, { prefix: "https://" });
  t.string("description", d.description, { nonEmpty: true });
  t.string("docs", d.docs, { prefix: "https://" });
  t.string("source", d.source, { prefix: "https://" });
  t.string("disclaimer", d.disclaimer, { nonEmpty: true });
  t.number("members", d.members, { integer: true, min: 1 });
  t.number("songs", d.songs, { integer: true, min: 1 });

  const maintenance = t.object("maintenance", d.maintenance);
  if (maintenance) {
    t.boolean("maintenance.active", maintenance.active);
    t.string("maintenance.source", maintenance.source, { oneOf: MAINTENANCE_SOURCES });
    if (maintenance.active === true) {
      t.string("maintenance.message", maintenance.message, { nonEmpty: true });
      if (maintenance.updatedAt !== undefined) {
        t.number("maintenance.updatedAt", maintenance.updatedAt, { integer: true, min: 0 });
      }
      if (maintenance.bots !== undefined) {
        const bots = t.object("maintenance.bots", maintenance.bots);
        if (bots) {
          for (const [scope, bucket] of Object.entries(bots)) {
            const features = t.object(`maintenance.bots.${scope}`, bucket);
            if (!features) continue;
            for (const [feature, entry] of Object.entries(features)) {
              const item = t.object(`maintenance.bots.${scope}.${feature}`, entry);
              if (!item) continue;
              t.string(`maintenance.bots.${scope}.${feature}.message`, item.message, { nonEmpty: true });
              t.number(`maintenance.bots.${scope}.${feature}.since`, item.since, { integer: true, min: 0 });
            }
          }
        }
      }
    }
  }

  const endpoints = t.array("endpoints", d.endpoints, { min: ENDPOINT_PATHS.length });
  if (endpoints) {
    const paths = new Set();
    endpoints.forEach((entry, index) => {
      const item = t.object(`endpoints[${index}]`, entry);
      if (!item) return;
      t.string(`endpoints[${index}].path`, item.path, { nonEmpty: true });
      t.string(`endpoints[${index}].description`, item.description, { nonEmpty: true });
      if (typeof item.path === "string") paths.add(item.path);
    });
    for (const required of ENDPOINT_PATHS) {
      if (!paths.has(required)) t.fail("endpoints", `${required} 항목이 있어야 함`, [...paths].join(", "));
    }
  }

  return t;
}

function validateMembers(body) {
  const t = new Report("/api/members");
  const d = t.object("응답", body);
  if (!d) return t;

  t.equal("ok", d.ok, true);
  const members = t.array("members", d.members, { min: 1 });
  t.number("count", d.count, { integer: true, min: 1 });
  if (!members) return t;

  if (d.count !== members.length) t.fail("count", `members.length(${members.length})와 같아야 함`, d.count);

  const seen = new Set();
  members.forEach((entry, index) => {
    const p = `members[${index}]`;
    const m = t.object(p, entry);
    if (!m) return;
    t.string(`${p}.id`, m.id, { nonEmpty: true });
    if (typeof m.id === "string") {
      if (seen.has(m.id)) t.fail(`${p}.id`, "중복되지 않는 값이어야 함", m.id);
      seen.add(m.id);
    }
    t.string(`${p}.name`, m.name, { nonEmpty: true });
    t.string(`${p}.nameEn`, m.nameEn, { nullable: true });
    t.string(`${p}.gen`, m.gen, { nonEmpty: true });
    t.string(`${p}.unit`, m.unit, { nonEmpty: true });
    t.string(`${p}.color`, m.color, { pattern: HEX_COLOR });
    t.string(`${p}.birthday`, m.birthday, { nullable: true, pattern: MONTH_DAY });
    t.string(`${p}.debut`, m.debut, { nullable: true, pattern: DATE_YMD });
    t.string(`${p}.chzzkUrl`, m.chzzkUrl, { prefix: "https://chzzk.naver.com/" });
    t.boolean(`${p}.hasCafeNotices`, m.hasCafeNotices);
  });

  return t;
}

function validateStatus(body) {
  const t = new Report("/api/status");
  const d = t.object("응답", body);
  if (!d) return t;

  t.equal("ok", d.ok, true);
  t.iso("checkedAt", d.checkedAt);
  t.string("day", d.day, { pattern: DATE_YMD });
  t.number("dayStartHour", d.dayStartHour, { integer: true, min: 0, max: 23 });

  const failures = t.array("failures", d.failures);
  if (failures) {
    failures.forEach((entry, index) => {
      const p = `failures[${index}]`;
      const f = t.object(p, entry);
      if (!f) return;
      t.string(`${p}.memberId`, f.memberId, { nonEmpty: true });
      t.string(`${p}.kind`, f.kind, { nonEmpty: true });
      t.string(`${p}.reason`, f.reason, { nonEmpty: true });
    });
  }

  const members = t.array("members", d.members, { min: 1 });
  const summary = t.object("summary", d.summary);
  if (summary) {
    for (const key of ["total", "live", "endedToday", "dayOff", "offAirNotice", "standby", "failed"]) {
      t.number(`summary.${key}`, summary[key], { integer: true, min: 0 });
    }
    const statusKeys = ["live", "endedToday", "dayOff", "offAirNotice", "standby"];
    if (Number.isInteger(summary.total) && statusKeys.every((key) => Number.isInteger(summary[key]))) {
      const sum = statusKeys.reduce((acc, key) => acc + summary[key], 0);
      if (sum !== summary.total) t.fail("summary", `상태별 합(${sum})이 total(${summary.total})과 같아야 함`, sum);
    }
    if (failures && Number.isInteger(summary.failed) && summary.failed !== failures.length) {
      t.fail("summary.failed", `failures.length(${failures.length})와 같아야 함`, summary.failed);
    }
    if (members && Number.isInteger(summary.total) && summary.total !== members.length) {
      t.fail("summary.total", `members.length(${members.length})와 같아야 함`, summary.total);
    }
  }

  if (!members) return t;

  const seen = new Set();
  members.forEach((entry, index) => {
    const p = `members[${index}]`;
    const m = t.object(p, entry);
    if (!m) return;

    t.string(`${p}.memberId`, m.memberId, { nonEmpty: true });
    if (typeof m.memberId === "string") {
      if (seen.has(m.memberId)) t.fail(`${p}.memberId`, "중복되지 않는 값이어야 함", m.memberId);
      seen.add(m.memberId);
    }
    t.string(`${p}.memberName`, m.memberName, { nonEmpty: true });
    t.string(`${p}.gen`, m.gen, { nonEmpty: true });
    t.string(`${p}.color`, m.color, { pattern: HEX_COLOR });
    t.string(`${p}.status`, m.status, { oneOf: MEMBER_STATUSES });
    t.string(`${p}.chzzkUrl`, m.chzzkUrl, { prefix: "https://chzzk.naver.com/live/" });
    t.string(`${p}.noticeTag`, m.noticeTag, { nullable: true });

    const status = m.status;
    if (status === "LIVE") {
      const live = t.object(`${p}.live`, m.live);
      if (live) {
        t.string(`${p}.live.title`, live.title);
        t.string(`${p}.live.category`, live.category);
        t.number(`${p}.live.viewers`, live.viewers, { min: 0 });
        t.string(`${p}.live.thumbnail`, live.thumbnail, { nullable: true, nonEmpty: true });
        t.iso(`${p}.live.openedAt`, live.openedAt, { nullable: true });
        t.boolean(`${p}.live.adult`, live.adult);
      }
      t.equal(`${p}.ended`, m.ended, null);
      t.equal(`${p}.notice`, m.notice, null);
      t.equal(`${p}.noticeTag`, m.noticeTag, null);
    } else if (status === "ENDED_TODAY") {
      t.equal(`${p}.live`, m.live, null);
      const ended = t.object(`${p}.ended`, m.ended);
      if (ended) {
        t.number(`${p}.ended.videoNo`, ended.videoNo, { integer: true, min: 0, nullable: true });
        t.string(`${p}.ended.title`, ended.title);
        t.string(`${p}.ended.category`, ended.category);
        t.number(`${p}.ended.durationSec`, ended.durationSec, { integer: true, min: 0 });
        t.iso(`${p}.ended.openedAt`, ended.openedAt, { nullable: true });
        t.iso(`${p}.ended.endedAt`, ended.endedAt);
        t.number(`${p}.ended.endedMs`, ended.endedMs, { integer: true, min: 0 });
        t.string(`${p}.ended.url`, ended.url, { nullable: true, prefix: "https://chzzk.naver.com/" });
        t.string(`${p}.ended.thumbnail`, ended.thumbnail, { nullable: true, nonEmpty: true });
        t.number(`${p}.ended.readCount`, ended.readCount, { integer: true, min: 0 });
      }
      t.equal(`${p}.notice`, m.notice, null);
      t.equal(`${p}.noticeTag`, m.noticeTag, null);
    } else if (status === "DAY_OFF" || status === "OFF_AIR_NOTICE") {
      t.equal(`${p}.live`, m.live, null);
      t.equal(`${p}.ended`, m.ended, null);
      const notice = t.object(`${p}.notice`, m.notice);
      if (notice) {
        t.string(`${p}.notice.title`, notice.title, { nonEmpty: true });
        t.string(`${p}.notice.url`, notice.url, { prefix: "https://cafe.naver.com/" });
        t.iso(`${p}.notice.timestamp`, notice.timestamp, { nullable: true });
        const tags = t.array(`${p}.notice.tags`, notice.tags);
        if (tags) tags.forEach((tag, i) => t.string(`${p}.notice.tags[${i}]`, tag, { nonEmpty: true }));
      }
      if (status === "DAY_OFF") t.string(`${p}.noticeTag`, m.noticeTag, { oneOf: DAY_OFF_TAGS });
      else t.equal(`${p}.noticeTag`, m.noticeTag, null);
    } else if (status === "STANDBY") {
      t.equal(`${p}.live`, m.live, null);
      t.equal(`${p}.ended`, m.ended, null);
      t.equal(`${p}.notice`, m.notice, null);
      t.equal(`${p}.noticeTag`, m.noticeTag, null);
    }
  });

  return t;
}

function validateSongs(body) {
  const t = new Report("/api/songs?limit=5");
  const d = t.object("응답", body);
  if (!d) return t;

  t.equal("ok", d.ok, true);
  const songs = t.array("songs", d.songs, { min: 1, max: 5 });
  t.number("count", d.count, { integer: true, min: 1 });
  t.number("total", d.total, { integer: true, min: 1 });
  if (!songs) return t;

  if (d.count !== songs.length) t.fail("count", `songs.length(${songs.length})와 같아야 함`, d.count);
  if (Number.isInteger(d.total) && d.total < songs.length) t.fail("total", `songs.length(${songs.length}) 이상이어야 함`, d.total);

  songs.forEach((entry, index) => {
    const p = `songs[${index}]`;
    const s = t.object(p, entry);
    if (!s) return;
    t.string(`${p}.id`, s.id, { nonEmpty: true });
    t.string(`${p}.title`, s.title, { nonEmpty: true });
    t.string(`${p}.artist`, s.artist, { nonEmpty: true });
    t.string(`${p}.type`, s.type, { oneOf: SONG_TYPES });
    const memberIds = t.array(`${p}.memberIds`, s.memberIds);
    if (memberIds) memberIds.forEach((id, i) => t.string(`${p}.memberIds[${i}]`, id, { nonEmpty: true }));
    t.boolean(`${p}.group`, s.group);
    t.string(`${p}.releaseDate`, s.releaseDate, { nullable: true, pattern: DATE_YMD });
    const themes = t.array(`${p}.themes`, s.themes);
    if (themes) themes.forEach((theme, i) => t.string(`${p}.themes[${i}]`, theme, { nonEmpty: true }));
    t.string(`${p}.youtubeUrl`, s.youtubeUrl, { prefix: "https://www.youtube.com/watch?v=" });
    t.string(`${p}.thumbnail`, s.thumbnail, { prefix: "https://" });
  });

  return t;
}

function validateNotices(body, { scope = "members" } = {}) {
  const endpoint =
    scope === "members" ? "/api/notices?limit=3" : `/api/notices?scope=${scope}&limit=3`;
  const t = new Report(endpoint);
  const d = t.object("응답", body);
  if (!d) return t;

  t.equal("ok", d.ok, true);
  const notices = t.array("notices", d.notices, { min: 1, max: 3 });
  t.number("count", d.count, { integer: true, min: 1, max: 3 });
  t.number("total", d.total, { integer: true, min: 1 });
  t.iso("updatedAt", d.updatedAt);
  if (scope === "members") {
    // scope 필드는 나중에 붙은 필드라 모니터링 도중 옛 캐시를 받아도 실패하지 않게 선택으로 봅니다.
    if (d.scope !== undefined) t.equal("scope", d.scope, "members");
    t.string("member", d.member, { nullable: true });
    t.string("type", d.type, { nullable: true, oneOf: NOTICE_TYPES });
  } else {
    t.equal("scope", d.scope, scope);
    t.equal("member", d.member, null);
    t.equal("type", d.type, null);
  }

  const failed = t.array("failedMembers", d.failedMembers);
  if (failed) {
    failed.forEach((id, i) => t.string(`failedMembers[${i}]`, id, { nonEmpty: true }));
    if (scope === "official" && failed.includes("official")) {
      t.fail("failedMembers", "공식 게시판 조회 실패", failed);
    }
    if (failed.length > 0) t.note(`failedMembers ${failed.length}명: ${failed.join(", ")}`);
  }
  if (!notices) return t;

  if (d.count !== notices.length) t.fail("count", `notices.length(${notices.length})와 같아야 함`, d.count);
  if (Number.isInteger(d.total) && d.total < notices.length) t.fail("total", `notices.length(${notices.length}) 이상이어야 함`, d.total);

  notices.forEach((entry, index) => {
    const p = `notices[${index}]`;
    const n = t.object(p, entry);
    if (!n) return;
    t.string(`${p}.id`, n.id, { nonEmpty: true });
    t.string(`${p}.memberId`, n.memberId, { nonEmpty: true });
    t.string(`${p}.memberName`, n.memberName, { nonEmpty: true });
    if (n.source !== undefined) t.string(`${p}.source`, n.source, { oneOf: NOTICE_SOURCES });
    if (n.menuId !== undefined) t.number(`${p}.menuId`, n.menuId, { integer: true, min: 1 });
    if (scope === "official") {
      t.equal(`${p}.memberId`, n.memberId, OFFICIAL_MEMBER_ID);
      t.equal(`${p}.memberName`, n.memberName, OFFICIAL_MEMBER_NAME);
      t.equal(`${p}.source`, n.source, "official");
      t.equal(`${p}.menuId`, n.menuId, OFFICIAL_MENU_ID);
    }
    if (scope === "members" && (n.memberId === OFFICIAL_MEMBER_ID || n.source === "official")) {
      t.fail(p, "기본 scope(members)에는 공식 공지가 섞이면 안 됨", `${n.memberId}/${n.source}`);
    }
    t.string(`${p}.title`, n.title, { nonEmpty: true });
    t.string(`${p}.url`, n.url, { prefix: "https://cafe.naver.com/" });
    t.string(`${p}.menuName`, n.menuName);
    t.iso(`${p}.timestamp`, n.timestamp, { nullable: true });
    t.number(`${p}.timestampMs`, n.timestampMs, { integer: true, min: 0, nullable: true });
    t.boolean(`${p}.isImportant`, n.isImportant);
    const tags = t.array(`${p}.tags`, n.tags);
    if (tags) tags.forEach((tag, i) => t.string(`${p}.tags[${i}]`, tag, { nonEmpty: true }));
    // 방송 시각은 없으면 null, 필드가 빠진 옛 응답이면 undefined 까지 허용합니다.
    t.string(`${p}.broadcastTime`, n.broadcastTime, { nullable: true, optional: true, pattern: HHMM });
    t.boolean(`${p}.dayOff`, n.dayOff);
    // 휴방 문구는 null 이거나 "오늘 휴방"·"18~20일 휴방" 처럼 휴방·결방으로 끝나야 합니다.
    t.string(`${p}.dayOffLabel`, n.dayOffLabel, { nullable: true, optional: true, pattern: DAY_OFF_LABEL });
    if (n.dayOff === true && (n.dayOffLabel === null || n.dayOffLabel === undefined)) {
      t.fail(`${p}.dayOffLabel`, "dayOff 가 true 면 휴방·결방 라벨이 있어야 함", n.dayOffLabel);
    }
    if (!("preview" in n)) t.fail(`${p}.preview`, "필드가 있어야 함", undefined);
    else t.string(`${p}.preview`, n.preview, { nullable: true });
    if (n.previewLocked !== undefined) {
      t.boolean(`${p}.previewLocked`, n.previewLocked);
      if (n.previewLocked === true && n.preview !== null) t.fail(`${p}.preview`, "previewLocked 가 true 면 null 이어야 함", n.preview);
    }
    if (n.scheduleHint !== undefined) t.string(`${p}.scheduleHint`, n.scheduleHint, { nullable: true });
  });

  return t;
}

function validateChatStats(body) {
  const t = new Report("/api/live/chat-stats");
  const d = t.object("응답", body);
  if (!d) return t;

  t.equal("ok", d.ok, true);
  t.iso("updatedAt", d.updatedAt);
  t.number("liveCount", d.liveCount, { integer: true, min: 0 });
  t.number("monitored", d.monitored, { integer: true, min: 1 });
  t.number("windowSec", d.windowSec, { integer: true, min: 1 });
  t.number("sampleSec", d.sampleSec, { integer: true, min: 1 });

  const members = t.array("members", d.members);
  if (members && Number.isInteger(d.liveCount) && d.liveCount !== members.length) {
    t.fail("liveCount", `members.length(${members.length})와 같아야 함`, d.liveCount);
  }

  const summary = t.object("summary", d.summary);
  if (summary) {
    t.number("summary.liveCount", summary.liveCount, { integer: true, min: 0 });
    t.number("summary.totalChatPerMin", summary.totalChatPerMin, { min: 0 });
    if (Number.isInteger(summary.liveCount) && Number.isInteger(d.liveCount) && summary.liveCount !== d.liveCount) {
      t.fail("summary.liveCount", `liveCount(${d.liveCount})와 같아야 함`, summary.liveCount);
    }
    if (summary.hottest === null) {
      if (members && members.length > 0) t.fail("summary.hottest", "members 가 있으면 객체여야 함", summary.hottest);
    } else {
      const hottest = t.object("summary.hottest", summary.hottest);
      if (hottest) {
        t.string("summary.hottest.memberId", hottest.memberId, { nonEmpty: true });
        t.string("summary.hottest.memberName", hottest.memberName, { nonEmpty: true });
        t.number("summary.hottest.fireIndex", hottest.fireIndex, { min: 0, max: 100 });
        if (members && members.length > 0 && isObject(members[0]) && hottest.memberId !== members[0].memberId) {
          t.fail("summary.hottest.memberId", `members[0].memberId(${members[0].memberId})와 같아야 함`, hottest.memberId);
        }
      }
    }
  }

  if (!members) return t;

  members.forEach((entry, index) => {
    const p = `members[${index}]`;
    const m = t.object(p, entry);
    if (!m) return;
    t.string(`${p}.memberId`, m.memberId, { nonEmpty: true });
    t.string(`${p}.memberName`, m.memberName, { nonEmpty: true });
    t.string(`${p}.color`, m.color, { nullable: true, pattern: HEX_COLOR });
    t.string(`${p}.title`, m.title, { nullable: true });
    t.string(`${p}.category`, m.category, { nullable: true });
    t.number(`${p}.viewers`, m.viewers, { integer: true, min: 0 });
    t.number(`${p}.chatPerMin`, m.chatPerMin, { integer: true, min: 0 });
    t.number(`${p}.baselinePerMin`, m.baselinePerMin, { integer: true, min: 0 });
    t.number(`${p}.ratio`, m.ratio, { min: 0, nullable: true });
    t.number(`${p}.laughShare`, m.laughShare, { min: 0, max: 1 });
    t.number(`${p}.donations`, m.donations, { integer: true, min: 0 });
    t.number(`${p}.fireIndex`, m.fireIndex, { min: 0, max: 100 });
    t.number(`${p}.peaks`, m.peaks, { integer: true, min: 0 });
    t.number(`${p}.sampleSec`, m.sampleSec, { integer: true, min: 1 });
    t.number(`${p}.durationMin`, m.durationMin, { integer: true, min: 0 });
    t.iso(`${p}.startedAt`, m.startedAt, { nullable: true });
    t.string(`${p}.chzzkUrl`, m.chzzkUrl, { nullable: true, prefix: "https://chzzk.naver.com/live/" });
  });

  return t;
}

function validateChatStatsUnavailable(body, status) {
  const t = new Report("/api/live/chat-stats");
  const d = t.object("응답", body);
  if (!d) return t;
  t.equal("ok", d.ok, false);
  const error = t.object("error", d.error);
  if (error) {
    t.string("error.code", error.code, { oneOf: ["live_stats_unavailable"] });
    t.string("error.message", error.message, { nonEmpty: true });
  }
  t.note(`HTTP ${status} — 지금은 통계를 볼 수 없는 상태(문서화된 응답)`);
  return t;
}

const CHECKS = [
  { path: "/api", validate: validateIndex },
  { path: "/api/members", validate: validateMembers },
  { path: "/api/status", validate: validateStatus },
  { path: "/api/songs?limit=5", validate: validateSongs },
  { path: "/api/notices?limit=3", validate: validateNotices },
  {
    path: "/api/notices?scope=official&limit=3",
    validate: (body) => validateNotices(body, { scope: "official" }),
  },
  {
    path: "/api/notices?scope=all&limit=3",
    validate: (body) => validateNotices(body, { scope: "all" }),
  },
  { path: "/api/live/chat-stats", validate: validateChatStats, allowUnavailable: true },
];

async function fetchEndpoint(path, { retryServerError = true } = {}) {
  const url = `${BASE_URL}${path}`;
  let lastError = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { accept: "application/json", "user-agent": USER_AGENT },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      const text = await response.text();
      if (retryServerError && response.status >= 500 && attempt === 1) {
        await sleep(RETRY_DELAY_MS);
        continue;
      }
      let body = null;
      let parseError = null;
      try {
        body = JSON.parse(text);
      } catch (error) {
        parseError = error;
      }
      return { status: response.status, contentType: response.headers.get("content-type") || "", body, parseError };
    } catch (error) {
      lastError = error;
      if (attempt === 1) await sleep(RETRY_DELAY_MS);
    }
  }
  return { status: 0, networkError: lastError };
}

async function runCheck(check) {
  const response = await fetchEndpoint(check.path, { retryServerError: !check.allowUnavailable });
  if (response.networkError) {
    const message = String((response.networkError && response.networkError.message) || response.networkError);
    return { errors: [`요청 실패: ${message}`], notes: [], summary: "요청 실패" };
  }

  const { status, contentType, body, parseError } = response;

  if (check.allowUnavailable && (status === 502 || status === 503)) {
    if (parseError) return { errors: [`본문 JSON 파싱 실패: ${parseError.message}`], notes: [], summary: `HTTP ${status}` };
    const t = validateChatStatsUnavailable(body, status);
    return { errors: t.errors, notes: t.notes, summary: t.errors.length > 0 ? "스키마 불일치" : `HTTP ${status} (문서화된 상태)` };
  }

  if (status !== 200) {
    const errors = [`상태 코드: HTTP 200 이어야 함 (받은 값: ${status})`];
    if (parseError) errors.push(`본문 JSON 파싱 실패: ${parseError.message}`);
    else if (isObject(body) && isObject(body.error)) {
      const code = body.error.code;
      const message = body.error.message;
      errors.push(`오류 응답: ${code ? String(code) : "(code 없음)"}${message ? ` — ${String(message).slice(0, 160)}` : ""}`);
    }
    return { errors, notes: [], summary: `HTTP ${status}` };
  }

  const errors = [];
  if (!/application\/json/i.test(contentType)) errors.push(`content-type: application/json 이어야 함 (받은 값: ${JSON.stringify(contentType)})`);
  if (parseError) {
    errors.push(`본문 JSON 파싱 실패: ${parseError.message}`);
    return { errors, notes: [], summary: "JSON 파싱 실패" };
  }

  const t = check.validate(body);
  return {
    errors: errors.concat(t.errors),
    notes: t.notes,
    summary: errors.length + t.errors.length > 0 ? "스키마 불일치" : "정상",
  };
}

async function main() {
  if (typeof fetch !== "function" || typeof AbortSignal === "undefined" || typeof AbortSignal.timeout !== "function") {
    console.error("Node.js 20 이상이 필요합니다.");
    process.exit(1);
  }

  console.log(`stelnote-api 스키마 확인 (${BASE_URL})`);
  const results = [];
  for (const check of CHECKS) {
    const result = await runCheck(check);
    results.push(result);
    console.log(`[${result.errors.length === 0 ? "PASS" : "FAIL"}] GET ${check.path} — ${result.summary}`);
    for (const note of result.notes) console.log(`       · ${note}`);
    for (const error of result.errors) console.log(`       ✗ ${error}`);
  }

  const failed = results.filter((result) => result.errors.length > 0).length;
  console.log(`\n결과: ${results.length - failed}/${results.length} 통과, 실패 ${failed}건 (${new Date().toISOString()})`);
  if (failed > 0) {
    console.error("API 응답 스키마가 기대와 다릅니다. 위 실패 항목을 확인하세요.");
    process.exitCode = 1;
  }
}

await main();
