import { prefectureOf } from "./prefecturePlaces";

/**
 * 47都道府県の表紙写真(2026-11-30、本人「どこに旅行になってもいいように47都道府県」)。
 *
 * 写真は Unsplash(https://unsplash.com/license — 無料・商用可・クレジット不要)のもので、
 * 画像は Unsplash の配信(images.unsplash.com)から直接読む。リポジトリには入れていない
 * (大きさを増やさない・幅に合わせて縮めた画像を受け取れる)。
 * 1枚ずつ「その都道府県で撮られた写真か」(写真の説明・撮影地のタグ)と、見た目を確かめて選んだ。
 */

interface PrefecturePhoto {
  /** images.unsplash.com の写真の名前(photo-…)。 */
  photo: string;
  /** 撮影者の名前(詳しい画面の右下に小さく出す)。 */
  by: string;
  /** 何が写っているか(選んだ理由の控え。画面には出さない)。 */
  what: string;
}

export const PREFECTURE_PHOTOS: Record<string, PrefecturePhoto> = {
  "北海道": { photo: "photo-1629725593792-727bbe2255b2", by: "Ken Shono", what: "美瑛の花畑" },
  "青森県": { photo: "photo-1673142424031-a96fffc2366c", by: "Seiya Maeda", what: "ねぶた" },
  "岩手県": { photo: "photo-1792392300145-cf02343ceeca", by: "ibuki shuto", what: "盛岡・岩手銀行赤レンガ館" },
  "宮城県": { photo: "photo-1702822244908-e97f1fc58cae", by: "Hena Das", what: "白石川の一目千本桜" },
  "秋田県": { photo: "photo-1711969658921-ccf7daacc837", by: "Geoff Oliver", what: "角館の武家屋敷(冬)" },
  "山形県": { photo: "photo-1736893309645-708c3be76a0c", by: "JP Sheard", what: "山寺" },
  "福島県": { photo: "photo-1584441695492-71ce0b7aecbe", by: "enkuu smile", what: "田んぼと山" },
  "茨城県": { photo: "photo-1655056948890-94c37952bb9c", by: "Nguyen TP Hai", what: "ひたち海浜公園のネモフィラ" },
  "栃木県": { photo: "photo-1598420328973-18484a664428", by: "Aaron Katz", what: "日光の神橋" },
  "群馬県": { photo: "photo-1657502481142-20b88d1e9601", by: "mits hak", what: "草津温泉の湯畑" },
  "埼玉県": { photo: "photo-1680827237099-75f88f4264f1", by: "Se. Tsuchiya", what: "川越の蔵造りの町並み" },
  "千葉県": { photo: "photo-1652963212851-bfc736ce2ff3", by: "wanderplans.com", what: "海と灯台" },
  "東京都": { photo: "photo-1513407030348-c983a97b98d8", by: "Louie Martinez", what: "東京タワーと街並み" },
  "神奈川県": { photo: "photo-1709809994895-2d59065093e5", by: "note thanun", what: "鎌倉の海と富士山" },
  "新潟県": { photo: "photo-1615341427612-d52e5e153c50", by: "Susann Schuster", what: "清津峡" },
  "富山県": { photo: "photo-1703145665798-f86f4b5a3434", by: "kiki", what: "立山・室堂" },
  "石川県": { photo: "photo-1687355358866-c9ff1ed350eb", by: "Tunafish", what: "金沢のひがし茶屋街" },
  "福井県": { photo: "photo-1722035193444-54e198dcd2fc", by: "Rafael Otaki", what: "池と庭園" },
  "山梨県": { photo: "photo-1701589201242-8120bb9e2fd1", by: "Joshua Tan", what: "河口湖と富士山" },
  "長野県": { photo: "photo-1615305828049-b51220eb0653", by: "Alexander Schimmeck", what: "松本城" },
  "岐阜県": { photo: "photo-1786779626244-05ee3c74ee07", by: "Eva Balogh", what: "白川郷" },
  "静岡県": { photo: "photo-1743216107968-7910e32244f9", by: "ben liau", what: "茶畑と富士山" },
  "愛知県": { photo: "photo-1708373130353-a2d6710af5ca", by: "Steffen Triekels", what: "名古屋城" },
  "三重県": { photo: "photo-1609333728948-8faa8fffdca1", by: "Shino Nakamura", what: "夫婦岩" },
  "滋賀県": { photo: "photo-1735949108837-22b7e03f2969", by: "Brian Covert", what: "琵琶湖の夕暮れ" },
  "京都府": { photo: "photo-1779862826415-04ba7fdb9867", by: "MINGHAO HE", what: "清水寺の三重塔" },
  "大阪府": { photo: "photo-1782937256380-d68811c476a8", by: "Ramon Buçard", what: "新世界と通天閣" },
  "兵庫県": { photo: "photo-1607586355793-34ab20949e28", by: "note thanun", what: "神戸ポートタワー" },
  "奈良県": { photo: "photo-1550303435-1703d8811aaa", by: "Timo Volz", what: "鹿と鳥居" },
  "和歌山県": { photo: "photo-1614913501059-9fb836fe1769", by: "Susann Schuster", what: "那智の三重塔" },
  "鳥取県": { photo: "photo-1702973258145-f0a08f461c26", by: "Anni W", what: "鳥取砂丘" },
  "島根県": { photo: "photo-1766933943018-f9e3e2005c49", by: "Yosuke Ota", what: "出雲大社の注連縄" },
  "岡山県": { photo: "photo-1562887059-f11cd4f5e989", by: "Vicky Ng", what: "倉敷美観地区" },
  "広島県": { photo: "photo-1504109586057-7a2ae83d1338", by: "Nicki Eliza Schinow", what: "厳島神社の大鳥居" },
  "山口県": { photo: "photo-1571191716473-96283d82f429", by: "ken chan3", what: "錦帯橋" },
  "徳島県": { photo: "photo-1754068693972-647cf32949da", by: "Tuan P.", what: "鳴門の渦潮と大鳴門橋" },
  // 2026-11-30: 直島の南瓜から替えた(本人「四国の画像変えて／よくわからん」。「四国・小豆島」の旅行に直島の南瓜が出ていた)。
  "香川県": { photo: "photo-1696329200234-e7d9f03d1287", by: "H C", what: "高松の栗林公園" },
  "愛媛県": { photo: "photo-1754685725795-77b5305e74bd", by: "Tuan P.", what: "松山城" },
  "高知県": { photo: "photo-1714823335514-48c110c5ea96", by: "よしひで いちかわ", what: "高知城" },
  "福岡県": { photo: "photo-1605088298038-2876387a80c1", by: "Alexander Schimmeck", what: "中洲の夕暮れ" },
  "佐賀県": { photo: "photo-1688717258279-81e790815629", by: "Dendy Darma Satyazi", what: "佐賀の神社" },
  "長崎県": { photo: "photo-1624517608242-72f3138818dd", by: "Tayawee Supan", what: "眼鏡橋" },
  "熊本県": { photo: "photo-1573045736358-4dbd3e63919d", by: "Zion C", what: "熊本城と桜" },
  "大分県": { photo: "photo-1624517607060-b0bfafdb19a9", by: "Tayawee Supan", what: "別府の地獄めぐり" },
  "宮崎県": { photo: "photo-1650861063389-8197786fb2df", by: "Tomo M", what: "海辺の鳥居" },
  "鹿児島県": { photo: "photo-1704686508379-8ee92cad45f6", by: "Geoff Oliver", what: "桜島" },
  "沖縄県": { photo: "photo-1645610115316-dc38e31a1e9b", by: "Roméo A.", what: "石垣島の川平湾" },
};

/**
 * 島や名所の名前が行き先に書いてある時は、都道府県の写真より先にこちらを出す(2026-11-30)。
 * 「四国・小豆島」に香川県の1枚(別の島)を出すと、どこの写真か分からなかったため。
 */
export const SPOT_PHOTOS: (PrefecturePhoto & { word: string })[] = [
  { word: "小豆島", photo: "photo-1617182324534-968d3f92e5cb", by: "Yu", what: "小豆島オリーブ公園と海" },
  { word: "直島", photo: "photo-1732234009493-aec357977329", by: "Rebecca Lam", what: "直島の南瓜" },
];

function spotIn(text: string): (PrefecturePhoto & { word: string }) | null {
  return SPOT_PHOTOS.find((spot) => text.includes(spot.word)) ?? null;
}

/** 表紙に使う大きさ。旅行の詳しい画面の表紙(PC幅)でも粗く見えない幅。 */
const COVER_WIDTH = 1400;

export function prefecturePhotoUrl(photo: string, width = COVER_WIDTH): string {
  return `https://images.unsplash.com/${photo}?auto=format&fit=crop&w=${width}&q=70`;
}

/** 旅行の行き先(無ければ名前)から、その都道府県の表紙写真を返す。分からなければ null。 */
/** width: 写真の横幅(px)。小さく出す所(ホームの「次の旅行」)は小さい幅を渡す — 2026-12-02、ホームが表紙と同じ 1400px(257KB)を読んでいた。 */
export function prefecturePhotoFor(name: string, destination: string, width = COVER_WIDTH): { url: string; attribution: string; prefecture: string } | null {
  const place = prefectureOf(name, destination);
  if (!place) return null;
  const spot = spotIn(destination || "") ?? spotIn(name || "");
  if (spot) return { url: prefecturePhotoUrl(spot.photo, width), attribution: `${spot.by} / Unsplash`, prefecture: place.name };
  const entry = PREFECTURE_PHOTOS[place.name];
  if (!entry) return null;
  return { url: prefecturePhotoUrl(entry.photo, width), attribution: `${entry.by} / Unsplash`, prefecture: place.name };
}
