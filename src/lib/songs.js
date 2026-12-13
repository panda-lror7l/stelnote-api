// 공개 곡 목록을 멤버·종류로 걸러 최신 순으로 돌려줍니다.
import { SONGS } from "../data/songs.js";
import { findMember } from "../data/members.js";

const ORDERED = SONGS.map((song, index) => ({ song, index }))
  .sort((a, b) => {
    const dateA = a.song.releaseDate || "";
    const dateB = b.song.releaseDate || "";
    if (dateA && dateB && dateA !== dateB) return dateB.localeCompare(dateA);
    if (dateA && !dateB) return -1;
    if (!dateA && dateB) return 1;
    return a.index - b.index;
  })
  .map(({ song }) => ({
    id: song.id,
    title: song.title,
    artist: song.artist,
    type: song.type,
    memberIds: song.memberIds,
    group: song.group,
    releaseDate: song.releaseDate || null,
    themes: song.themes,
    youtubeUrl: `https://www.youtube.com/watch?v=${song.id}`,
    thumbnail: `https://i.ytimg.com/vi/${song.id}/hqdefault.jpg`,
  }));

export const ALL_SONGS = ORDERED;

export function filterSongs(songs, { memberId, type } = {}) {
  return songs.filter((song) => {
    if (memberId && !song.memberIds.includes(memberId)) return false;
    if (type && song.type !== type) return false;
    return true;
  });
}

export function parseSongQuery(params) {
  const memberParam = (params.get("member") || "").trim().toLowerCase();
  const member = memberParam ? findMember(memberParam) : null;
  if (memberParam && !member) {
    return { error: { code: "unknown_member", message: `알 수 없는 멤버입니다: ${memberParam}` } };
  }

  const type = (params.get("type") || "").trim().toLowerCase();
  if (type && !["original", "cover"].includes(type)) {
    return { error: { code: "invalid_type", message: "type 은 original 또는 cover 만 쓸 수 있습니다." } };
  }

  const rawLimit = params.get("limit");
  let limit = 20;
  if (rawLimit !== null && rawLimit !== "") {
    const parsed = Number(rawLimit);
    if (!Number.isInteger(parsed) || parsed < 1) {
      return { error: { code: "invalid_limit", message: "limit 은 1 이상의 정수여야 합니다." } };
    }
    limit = Math.min(parsed, 77);
  }

  return { member, type, limit };
}

export function recentSongs(query) {
  const filtered = filterSongs(ALL_SONGS, { memberId: query.member?.id, type: query.type });
  return { total: filtered.length, songs: filtered.slice(0, query.limit) };
}
