// 스텔 노트(StelNote) 15인 명단. 치지직 채널 ID와 네이버 카페 멤버 게시판 ID를 함께 둡니다.
export const MEMBERS = [
  {"id": "yuni", "name": "아야츠노 유니", "nameEn": "Ayatsuno Yuni", "gen": "1기", "unit": "에버리스", "color": "#ad97f3", "birthday": "05-21", "debut": "2023-01-08", "chzzkId": "45e71a76e949e16a34764deb962f9d9f", "cafeMenuId": 134},
  {"id": "huya", "name": "사키하네 후야", "nameEn": "Sakihane Huya", "gen": "1기", "unit": "에버리스", "color": "#5c457f", "birthday": "07-07", "debut": "2025-09-20", "chzzkId": "36ddb9bb4f17593b60f1b63cec86611d", "cafeMenuId": 382},
  {"id": "hina", "name": "시라유키 히나", "nameEn": "Shirayuki Hina", "gen": "2기", "unit": "유니버스", "color": "#d0a382", "birthday": "01-05", "debut": "2023-06-10", "chzzkId": "b044e3a3b9259246bc92e863e7d3f3b8", "cafeMenuId": 149},
  {"id": "mashiro", "name": "네네코 마시로", "nameEn": "Neneko Mashiro", "gen": "2기", "unit": "유니버스", "color": "#540a0a", "birthday": "02-22", "debut": "2023-06-10", "chzzkId": "4515b179f86b67b4981e16190817c580", "cafeMenuId": 150},
  {"id": "lize", "name": "아카네 리제", "nameEn": "Akane Lize", "gen": "2기", "unit": "유니버스", "color": "#7d3635", "birthday": "10-01", "debut": "2023-06-11", "chzzkId": "4325b1d5bbc321fad3042306646e2e50", "cafeMenuId": 151},
  {"id": "tabi", "name": "아라하시 타비", "nameEn": "Arahashi Tabi", "gen": "2기", "unit": "유니버스", "color": "#a9e5ff", "birthday": "09-07", "debut": "2023-06-11", "chzzkId": "a6c4ddb09cdb160478996007bff35296", "cafeMenuId": 152},
  {"id": "shibuki", "name": "텐코 시부키", "nameEn": "Tenko Shibuki", "gen": "3기", "unit": "클리셰", "color": "#d7c6e8", "birthday": "03-21", "debut": "2024-05-18", "chzzkId": "64d76089fba26b180d9c9e48a32600d9", "cafeMenuId": 250},
  {"id": "rin", "name": "아오쿠모 린", "nameEn": "Aokumo Rin", "gen": "3기", "unit": "클리셰", "color": "#4d7dcd", "birthday": "05-03", "debut": "2024-05-18", "chzzkId": "516937b5f85cbf2249ce31b0ad046b0f", "cafeMenuId": 251},
  {"id": "nana", "name": "하나코 나나", "nameEn": "Hanako Nana", "gen": "3기", "unit": "클리셰", "color": "#ff8ca1", "birthday": "08-07", "debut": "2024-05-19", "chzzkId": "4d812b586ff63f8a2946e64fa860bbf5", "cafeMenuId": 252},
  {"id": "riko", "name": "유즈하 리코", "nameEn": "Yuzuha Riko", "gen": "3기", "unit": "클리셰", "color": "#8fe1b0", "birthday": "04-13", "debut": "2024-05-19", "chzzkId": "8fd39bb8de623317de90654718638b10", "cafeMenuId": 253},
  {"id": "toa", "name": "시즈키 토아", "nameEn": "Shizuki Toa", "gen": "4기", "unit": "어비스", "color": "#9347a1", "birthday": "11-22", "debut": "2026-10-17", "chzzkId": "2299fad4bebb504b0978e1ec08b2f7d3", "cafeMenuId": 429},
  {"id": "rang", "name": "코가네 랑", "nameEn": "Cogane Rang", "gen": "4기", "unit": "어비스", "color": "#ffc14b", "birthday": "08-22", "debut": "2026-10-17", "chzzkId": "c657aa3592260a2b59669a72ec151936", "cafeMenuId": 430},
  {"id": "hiyori", "name": "하나요 히요리", "nameEn": "Hanayo Hiyori", "gen": "4기", "unit": "어비스", "color": "#f4a5c2", "birthday": "03-31", "debut": "2026-10-18", "chzzkId": "49d2c3cf8f0b2843d934ec15e82bb54c", "cafeMenuId": 431},
  {"id": "mary", "name": "토키노 메리", "nameEn": "Tokino Mary", "gen": "4기", "unit": "어비스", "color": "#efd379", "birthday": "06-13", "debut": "2026-10-18", "chzzkId": "792acf9ca28b42918710327e14b06b68", "cafeMenuId": 432},
  {"id": "gangji", "name": "강지", "nameEn": null, "gen": "설립자", "unit": "스텔라이브", "color": "#8182b8", "birthday": null, "debut": null, "chzzkId": "b5ed5db484d04faf4d150aedd362f34b", "cafeMenuId": null},
];

const BY_ID = new Map(MEMBERS.map((m) => [m.id, m]));

export function findMember(id) {
  return BY_ID.get(String(id || "").trim().toLowerCase()) || null;
}

export const MEMBER_IDS = MEMBERS.map((m) => m.id);
