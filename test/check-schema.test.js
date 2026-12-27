import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(ROOT, "scripts", "check-schema.mjs");

function indexBody() {
  return {
    ok: true,
    name: "StelNote Fan API",
    nameKo: "스텔노트 팬 API",
    version: "1.0.0",
    maintenance: { active: false, source: "ok" },
    baseUrl: "https://stelnote-api.stelnote.workers.dev",
    description: "테스트용 색인",
    members: 15,
    songs: 77,
    endpoints: [
      { path: "/api/notices", description: "카페 공지" },
      { path: "/api/status", description: "방송 상태" },
      { path: "/api/songs", description: "곡 목록" },
      { path: "/api/members", description: "멤버 목록" },
      { path: "/api/live/chat-stats", description: "채팅 통계" },
    ],
    docs: "https://stelnote-api.stelnote.workers.dev/",
    source: "https://github.com/panda-lror7l/stelnote-api",
    disclaimer: "비공식 팬 API",
  };
}

function membersBody() {
  return {
    ok: true,
    count: 1,
    members: [
      {
        id: "tabi",
        name: "아라하시 타비",
        nameEn: "Arahashi Tabi",
        gen: "2기",
        unit: "유니버스",
        color: "#a9e5ff",
        birthday: "09-07",
        debut: "2023-06-11",
        chzzkUrl: "https://chzzk.naver.com/a6c4ddb09cdb160478996007bff35296",
        hasCafeNotices: true,
      },
    ],
  };
}

function statusBody() {
  return {
    ok: true,
    checkedAt: "2026-12-27T12:00:00.000Z",
    day: "2026-12-27",
    dayStartHour: 5,
    failures: [],
    members: [
      {
        memberId: "tabi",
        memberName: "아라하시 타비",
        gen: "2기",
        color: "#a9e5ff",
        status: "STANDBY",
        chzzkUrl: "https://chzzk.naver.com/live/a6c4ddb09cdb160478996007bff35296",
        noticeTag: null,
        live: null,
        ended: null,
        notice: null,
      },
    ],
    summary: { total: 1, live: 0, endedToday: 0, dayOff: 0, offAirNotice: 0, standby: 1, failed: 0 },
  };
}

function songsBody() {
  return {
    ok: true,
    count: 1,
    total: 1,
    songs: [
      {
        id: "song-1",
        title: "테스트 곡",
        artist: "아라하시 타비",
        type: "original",
        memberIds: ["tabi"],
        group: false,
        releaseDate: "2024-01-01",
        themes: ["기본"],
        youtubeUrl: "https://www.youtube.com/watch?v=abc123",
        thumbnail: "https://example.com/thumb.jpg",
      },
    ],
  };
}

function noticeEntry(scope) {
  if (scope === "official") {
    return {
      id: "1178342",
      memberId: "official",
      memberName: "스텔라이브",
      source: "official",
      menuId: 130,
      title: "스텔라이브 공지",
      url: "https://cafe.naver.com/tteokbokk1/1178342",
      menuName: "공지사항",
      timestamp: "2026-12-27T01:00:00.000Z",
      timestampMs: 1798339200000,
      isImportant: true,
      tags: ["공지"],
      broadcastTime: null,
      dayOff: false,
      dayOffLabel: null,
      preview: null,
      previewLocked: true,
    };
  }
  return {
    id: "2001",
    memberId: "tabi",
    memberName: "아라하시 타비",
    source: "member",
    menuId: 152,
    title: "오늘 휴방",
    url: "https://cafe.naver.com/tteokbokk1/2001",
    menuName: "⭐│타비",
    timestamp: "2026-12-27T01:00:00.000Z",
    timestampMs: 1798339200000,
    isImportant: true,
    tags: ["휴방"],
    broadcastTime: null,
    dayOff: true,
    dayOffLabel: "오늘 휴방",
    preview: null,
    previewLocked: true,
  };
}

function noticesBody(scope, failedMembers) {
  return {
    ok: true,
    count: 1,
    total: 1,
    updatedAt: "2026-12-27T12:00:00.000Z",
    scope,
    member: null,
    type: null,
    failedMembers,
    notices: [noticeEntry(scope)],
  };
}

function runScript(baseUrl) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT], {
      cwd: ROOT,
      env: { ...process.env, STELNOTE_API_BASE_URL: baseUrl },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

async function runWithOfficialFailed(officialFailed) {
  const responses = new Map([
    ["/api", indexBody()],
    ["/api/members", membersBody()],
    ["/api/status", statusBody()],
    ["/api/songs", songsBody()],
    ["/api/notices?scope=members", noticesBody("members", [])],
    ["/api/notices?scope=official", noticesBody("official", officialFailed ? ["official"] : [])],
    ["/api/notices?scope=all", noticesBody("all", [])],
  ]);
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (url.pathname === "/api/live/chat-stats") {
      res.writeHead(503, { "content-type": "application/json; charset=utf-8" });
      res.end(
        JSON.stringify({
          ok: false,
          error: { code: "live_stats_unavailable", message: "실시간 채팅 통계를 준비 중입니다." },
        })
      );
      return;
    }
    let key = url.pathname;
    if (key === "/api/notices") key += `?scope=${url.searchParams.get("scope") || "members"}`;
    const body = responses.get(key);
    if (!body) {
      res.writeHead(500, { "content-type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ ok: false, error: { code: "unexpected", message: key } }));
      return;
    }
    res.writeHead(200, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(body));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    return await runScript(`http://127.0.0.1:${port}`);
  } finally {
    if (typeof server.closeAllConnections === "function") server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test("check-schema 는 scope=official 응답의 failedMembers 에 official 이 있으면 실패한다", async () => {
  const result = await runWithOfficialFailed(true);
  assert.equal(result.code, 1);
  assert.match(result.stdout, /\[PASS\] GET \/api\/notices\?limit=3/);
  assert.match(result.stdout, /\[FAIL\] GET \/api\/notices\?scope=official&limit=3 — 스키마 불일치/);
  assert.match(result.stdout, /failedMembers: 공식 게시판 조회 실패/);
  assert.match(result.stdout, /결과: 7\/8 통과, 실패 1건/);
  assert.match(result.stderr, /API 응답 스키마가 기대와 다릅니다/);
});

test("check-schema 는 공식 게시판이 정상이면 8/8 통과한다", async () => {
  const result = await runWithOfficialFailed(false);
  assert.equal(result.code, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /결과: 8\/8 통과, 실패 0건/);
});
