import test from "node:test";
import assert from "node:assert/strict";

import { ALL_SONGS, filterSongs, parseSongQuery, recentSongs } from "../src/lib/songs.js";

test("전체 77곡, 원곡 20곡", () => {
  assert.equal(ALL_SONGS.length, 77);
  assert.equal(ALL_SONGS.filter((song) => song.type === "original").length, 20);
});

test("원곡은 발매일 최신 순, 날짜 없는 곡은 뒤에 둔다", () => {
  const first = ALL_SONGS.filter((song) => song.type === "original");
  const dates = first.map((song) => song.releaseDate).filter(Boolean);
  const sorted = [...dates].sort((a, b) => b.localeCompare(a));
  assert.deepEqual(dates, sorted);
  assert.equal(ALL_SONGS[0].releaseDate, "2026-07-27");
});

test("멤버로 거르면 합방곡도 각 멤버에게 들어간다", () => {
  const tabi = filterSongs(ALL_SONGS, { memberId: "tabi" });
  assert.ok(tabi.length > 0);
  assert.ok(tabi.every((song) => song.memberIds.includes("tabi")));
  assert.ok(tabi.some((song) => song.memberIds.length > 1));
});

test("종류로 거른다", () => {
  assert.ok(filterSongs(ALL_SONGS, { type: "cover" }).every((song) => song.type === "cover"));
  assert.ok(filterSongs(ALL_SONGS, { type: "original" }).every((song) => song.type === "original"));
});

test("쿼리 검증", () => {
  assert.equal(parseSongQuery(new URLSearchParams("")).limit, 20);
  assert.equal(parseSongQuery(new URLSearchParams("limit=500")).limit, 77);
  assert.equal(parseSongQuery(new URLSearchParams("member=tabi")).member.id, "tabi");
  assert.equal(parseSongQuery(new URLSearchParams("type=cover")).type, "cover");
  assert.equal(parseSongQuery(new URLSearchParams("type=remix")).error.code, "invalid_type");
  assert.equal(parseSongQuery(new URLSearchParams("member=unknown")).error.code, "unknown_member");
  assert.equal(parseSongQuery(new URLSearchParams("limit=-2")).error.code, "invalid_limit");
});

test("최신 곡 목록을 limit 만큼 돌려준다", () => {
  const result = recentSongs({ member: null, type: "original", limit: 3 });
  assert.equal(result.songs.length, 3);
  assert.equal(result.total, 20);
  assert.equal(result.songs[0].title, "Maid My Way");
  assert.match(result.songs[0].youtubeUrl, /^https:\/\/www\.youtube\.com\/watch\?v=/);
  assert.match(result.songs[0].thumbnail, /^https:\/\/i\.ytimg\.com\/vi\//);
});
