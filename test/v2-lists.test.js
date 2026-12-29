import assert from "node:assert/strict";
import test from "node:test";
import {
  parseClipsQuery,
  parseChangelogQuery,
  listClips,
  listChanges,
  normalizeClips,
} from "../src/lib/listsV2.js";

const params = (query) => new URLSearchParams(query);

const CLIPS = [
  { id: "clip_003", memberIds: ["tabi"], title: "노래하다가 터진 방송사고", url: "https://example.org/clips/003", publishedAt: "2026-01-03T00:00:00Z" },
  { id: "clip_001", memberIds: ["tabi", "hina"], title: "듀엣 커버곡", url: "https://example.org/clips/001", publishedAt: "2026-01-02T00:00:00Z" },
  { id: "clip_002", memberIds: ["hina"], title: "마인크래프트 저챗", url: "https://example.org/clips/002", publishedAt: "2026-01-02T00:00:00Z" },
  { id: "clip_001", memberIds: ["tabi"], title: "중복 항목", url: "https://example.org/clips/dup", publishedAt: "2026-01-04T00:00:00Z" },
  { id: "clip_004", memberIds: ["yuni"], title: "게임 끝", url: "https://example.org/clips/004", publishedAt: "2026-01-01T00:00:00Z" },
  { id: "bad", memberIds: ["yuni"], title: "날짜 없음", url: "https://example.org/clips/bad", publishedAt: "not-a-date" },
];

test("normalizeClips: classifyClip 태그 부착·중복 제거·정렬", () => {
  const rows = normalizeClips(CLIPS);
  assert.deepEqual(rows.map((row) => row.id), ["clip_003", "clip_001", "clip_002", "clip_004"]);
  assert.equal(rows[0].primaryTag, "사고/레전드");
  assert.deepEqual(rows[0].secondaryTags, ["노래"]);
  assert.equal(rows[1].primaryTag, "합방");
  assert.deepEqual(rows[1].secondaryTags, ["노래"]);
  assert.equal(rows[2].primaryTag, "게임");
  assert.deepEqual(rows[2].secondaryTags, ["토크"]);
  assert.equal(rows[3].primaryTag, "기타");
  assert.deepEqual(rows[3].secondaryTags, []);
  assert.equal(rows[1].title, "듀엣 커버곡", "먼저 나온 항목을 남긴다");
});

test("listClips: member·tag 필터와 커서 페이지네이션", () => {
  const first = listClips(CLIPS, parseClipsQuery(params("limit=2")));
  assert.deepEqual(first.clips.map((clip) => clip.id), ["clip_003", "clip_001"]);
  assert.ok(first.nextCursor);
  assert.deepEqual(Object.keys(first.clips[0]).sort(), ["id", "memberIds", "primaryTag", "publishedAt", "secondaryTags", "title", "url"]);

  const second = listClips(CLIPS, parseClipsQuery(params(`limit=2&cursor=${first.nextCursor}`)));
  assert.deepEqual(second.clips.map((clip) => clip.id), ["clip_002", "clip_004"]);
  assert.equal(second.nextCursor, null);

  const tag = listClips(CLIPS, parseClipsQuery(params("tag=노래")));
  assert.deepEqual(tag.clips.map((clip) => clip.id), ["clip_003", "clip_001"]);
  const accident = listClips(CLIPS, parseClipsQuery(params("tag=사고/레전드")));
  assert.deepEqual(accident.clips.map((clip) => clip.id), ["clip_003"]);
  const tabi = listClips(CLIPS, parseClipsQuery(params("member=tabi&tag=노래")));
  assert.deepEqual(tabi.clips.map((clip) => clip.id), ["clip_003", "clip_001"]);
});

test("listClips: 다른 필터의 커서·깨진 커서는 invalid_cursor", () => {
  const first = listClips(CLIPS, parseClipsQuery(params("limit=2")));
  const changed = listClips(CLIPS, parseClipsQuery(params(`limit=2&tag=노래&cursor=${first.nextCursor}`)));
  assert.equal(changed.error.code, "invalid_cursor");
  const broken = listClips(CLIPS, parseClipsQuery(params("cursor=AAAA")));
  assert.equal(broken.error.code, "invalid_cursor");
  const garbage = listClips(CLIPS, parseClipsQuery(params("cursor=not*base64")));
  assert.equal(garbage.error.code, "invalid_cursor");
});

test("parseClipsQuery: 잘못된 파라미터", () => {
  assert.equal(parseClipsQuery(params("member=nobody")).error.code, "unknown_member");
  assert.equal(parseClipsQuery(params("tag=음악")).error.code, "invalid_tag");
  assert.equal(parseClipsQuery(params("limit=0")).error.code, "invalid_limit");
  assert.equal(parseClipsQuery(params("limit=51")).error.code, "invalid_limit");
  assert.equal(parseClipsQuery(params("limit=abc")).error.code, "invalid_limit");
  assert.deepEqual(parseClipsQuery(params("member=TABI&tag=노래&limit=50")), {
    member: "tabi",
    tag: "노래",
    limit: 50,
    cursor: null,
  });
});

test("parseClipsQuery: 새 태그(방종/인사·더빙/상황극·이벤트/기념일) 필터", () => {
  for (const tag of ["방종/인사", "더빙/상황극", "이벤트/기념일"]) {
    assert.equal(parseClipsQuery(params(`tag=${tag}`)).tag, tag);
  }
});

test("normalizeClips: 새 태그 분류", () => {
  const rows = normalizeClips([
    { id: "new_001", memberIds: ["tabi"], title: "26.12.28 방종 뽀뽀", url: "https://example.org/clips/new1", publishedAt: "2026-01-05T00:00:00Z" },
    { id: "new_002", memberIds: ["tabi"], title: "라이브 더빙", url: "https://example.org/clips/new2", publishedAt: "2026-01-05T00:00:00Z" },
    { id: "new_003", memberIds: ["tabi"], title: "데뷔 3주년", url: "https://example.org/clips/new3", publishedAt: "2026-01-05T00:00:00Z" },
  ]);
  assert.deepEqual(rows.map((row) => row.primaryTag), ["방종/인사", "더빙/상황극", "이벤트/기념일"]);
});

test("listChanges: 정렬·필터·커서와 경로 불일치", () => {
  const changes = [
    { id: "c1", version: "2.0.0", publishedAt: "2026-01-01T00:00:00Z", kind: "added", breaking: false, paths: ["/api/clips"], summary: "하나" },
    { id: "c2", version: "2.0.0", publishedAt: "2026-01-02T00:00:00Z", kind: "fixed", breaking: true, paths: [], summary: "둘" },
    { id: "c3", version: "2.0.0", publishedAt: "2026-01-02T00:00:00Z", kind: "changed", breaking: false, paths: ["/api"], summary: "셋" },
    { id: "bad", version: "2.0.0", publishedAt: "2026-01-03T00:00:00Z", kind: "unknown", breaking: false, paths: [], summary: "제외" },
    { id: "bad2", version: "2.0.0", publishedAt: "2026-01-03T00:00:00Z", kind: "added", breaking: false, paths: ["/v2/api"], summary: "제외" },
  ];
  const first = listChanges(changes, parseChangelogQuery(params("limit=2")));
  assert.deepEqual(first.changes.map((change) => change.id), ["c2", "c3"]);
  assert.ok(first.nextCursor);
  const second = listChanges(changes, parseChangelogQuery(params(`limit=2&cursor=${first.nextCursor}`)));
  assert.deepEqual(second.changes.map((change) => change.id), ["c1"]);
  assert.equal(second.nextCursor, null);

  const clipCursor = listClips(CLIPS, parseClipsQuery(params("limit=2"))).nextCursor;
  const mismatched = listChanges(changes, parseChangelogQuery(params(`cursor=${clipCursor}`)));
  assert.equal(mismatched.error.code, "invalid_cursor");
  assert.equal(parseChangelogQuery(params("limit=99")).error.code, "invalid_limit");
});
