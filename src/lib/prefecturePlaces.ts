/**
 * 旅行の行き先の文字から、都道府県を1つ決める(2026-11-30、表紙の都道府県の写真のため)。
 *
 * 都道府県名(「県」なしでも)のほか、旅行の行き先によく書かれる市町村・温泉地・名所も拾う
 * (「草津」→ 群馬、「金沢」→ 石川)。長い言葉から先に当てる — 「京都」は「東京都」の中にも
 * 入っているので、短い方から当てると東京の旅行が京都の写真になる。
 */

export interface PrefecturePlace {
  /** 都道府県名(「県」などを付けた正式な形)。 */
  name: string;
  /** 行き先の文字にこれが入っていれば、この都道府県とみなす言葉。 */
  words: string[];
}

export const PREFECTURE_PLACES: PrefecturePlace[] = [
  { name: "北海道", words: ["北海道", "札幌", "小樽", "函館", "富良野", "美瑛", "旭川", "知床", "釧路", "洞爺", "登別", "ニセコ", "帯広"] },
  { name: "青森県", words: ["青森", "弘前", "八戸", "奥入瀬", "十和田"] },
  { name: "岩手県", words: ["岩手", "盛岡", "平泉", "花巻", "遠野"] },
  { name: "宮城県", words: ["宮城", "仙台", "松島", "蔵王", "鳴子"] },
  { name: "秋田県", words: ["秋田", "角館", "田沢湖", "乳頭温泉", "男鹿"] },
  { name: "山形県", words: ["山形", "銀山温泉", "山寺", "米沢", "酒田"] },
  { name: "福島県", words: ["福島", "会津", "猪苗代", "磐梯", "郡山", "いわき"] },
  { name: "茨城県", words: ["茨城", "水戸", "ひたち海浜", "ひたちなか", "つくば", "大洗"] },
  { name: "栃木県", words: ["栃木", "日光", "宇都宮", "那須", "鬼怒川"] },
  { name: "群馬県", words: ["群馬", "草津", "伊香保", "前橋", "高崎", "四万温泉", "水上"] },
  { name: "埼玉県", words: ["埼玉", "川越", "秩父", "長瀞", "大宮"] },
  { name: "千葉県", words: ["千葉", "舞浜", "成田", "房総", "鴨川", "館山", "銚子"] },
  { name: "東京都", words: ["東京", "浅草", "銀座", "新宿", "渋谷", "上野", "お台場", "スカイツリー"] },
  { name: "神奈川県", words: ["神奈川", "横浜", "鎌倉", "箱根", "江の島", "湘南", "川崎"] },
  { name: "新潟県", words: ["新潟", "佐渡", "湯沢"] },
  { name: "富山県", words: ["富山", "立山", "黒部", "五箇山"] },
  { name: "石川県", words: ["石川", "金沢", "能登", "加賀", "和倉"] },
  { name: "福井県", words: ["福井", "東尋坊", "敦賀", "永平寺"] },
  { name: "山梨県", words: ["山梨", "河口湖", "富士吉田", "甲府", "富士五湖", "山中湖"] },
  { name: "長野県", words: ["長野", "松本", "軽井沢", "上高地", "白馬", "諏訪", "善光寺"] },
  { name: "岐阜県", words: ["岐阜", "高山", "白川郷", "下呂", "郡上"] },
  { name: "静岡県", words: ["静岡", "熱海", "伊豆", "浜松", "修善寺"] },
  { name: "愛知県", words: ["愛知", "名古屋", "常滑", "犬山"] },
  { name: "三重県", words: ["三重", "伊勢", "鳥羽", "志摩", "四日市"] },
  { name: "滋賀県", words: ["滋賀", "琵琶湖", "彦根", "長浜", "大津"] },
  { name: "京都府", words: ["京都", "嵐山", "天橋立", "宇治", "祇園"] },
  { name: "大阪府", words: ["大阪", "難波", "なんば", "梅田", "道頓堀", "USJ", "ユニバ"] },
  { name: "兵庫県", words: ["兵庫", "神戸", "姫路", "有馬", "城崎", "淡路"] },
  { name: "奈良県", words: ["奈良", "吉野"] },
  { name: "和歌山県", words: ["和歌山", "白浜", "熊野", "高野山", "那智"] },
  { name: "鳥取県", words: ["鳥取", "米子", "大山", "境港"] },
  { name: "島根県", words: ["島根", "出雲", "松江", "石見"] },
  { name: "岡山県", words: ["岡山", "倉敷", "牛窓", "湯郷"] },
  { name: "広島県", words: ["広島", "宮島", "厳島", "尾道", "しまなみ", "福山"] },
  { name: "山口県", words: ["山口", "下関", "萩", "角島", "錦帯橋", "岩国"] },
  { name: "徳島県", words: ["徳島", "鳴門", "祖谷", "大歩危"] },
  { name: "香川県", words: ["香川", "高松", "直島", "小豆島", "琴平", "こんぴら", "讃岐"] },
  { name: "愛媛県", words: ["愛媛", "松山", "道後", "今治", "宇和島"] },
  { name: "高知県", words: ["高知", "四万十", "室戸", "足摺"] },
  { name: "福岡県", words: ["福岡", "博多", "天神", "太宰府", "北九州", "門司", "糸島", "柳川"] },
  { name: "佐賀県", words: ["佐賀", "唐津", "有田", "嬉野", "武雄", "呼子"] },
  { name: "長崎県", words: ["長崎", "佐世保", "ハウステンボス", "五島", "雲仙", "対馬", "壱岐"] },
  { name: "熊本県", words: ["熊本", "阿蘇", "黒川温泉", "天草"] },
  { name: "大分県", words: ["大分", "別府", "由布院", "湯布院"] },
  { name: "宮崎県", words: ["宮崎", "高千穂", "日南", "青島"] },
  { name: "鹿児島県", words: ["鹿児島", "桜島", "屋久島", "指宿", "奄美", "霧島"] },
  { name: "沖縄県", words: ["沖縄", "那覇", "石垣", "宮古島", "恩納", "美ら海", "竹富", "西表"] },
];

/** 長い言葉から当てる並び(「東京都」の「京都」を先に拾わないため)。 */
const WORDS_BY_LENGTH: { word: string; place: PrefecturePlace }[] = PREFECTURE_PLACES.flatMap((place) =>
  place.words.map((word) => ({ word, place })),
).sort((a, b) => b.word.length - a.word.length);

/** 文字の中で一番早く出てくる言葉の都道府県。同じ位置なら長い言葉。 */
function findIn(text: string): PrefecturePlace | null {
  const source = text.trim();
  if (!source) return null;
  let best: { index: number; length: number; place: PrefecturePlace } | null = null;
  for (const { word, place } of WORDS_BY_LENGTH) {
    const index = source.indexOf(word);
    if (index < 0) continue;
    // 「東京都」の中の「京都」は、その前に「東」がある時は東京として数える。
    if (word === "京都" && source[index - 1] === "東") continue;
    if (!best || index < best.index || (index === best.index && word.length > best.length)) {
      best = { index, length: word.length, place };
    }
  }
  return best?.place ?? null;
}

/**
 * 旅行の行き先(無ければ旅行の名前)から都道府県を決める。分からなければ null。
 * 行き先に「京都・大阪」のように複数あれば、先に書いてある方。
 */
export function prefectureOf(name: string, destination: string): PrefecturePlace | null {
  return findIn(destination || "") ?? findIn(name || "");
}
