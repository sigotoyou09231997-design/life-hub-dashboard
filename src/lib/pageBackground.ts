/**
 * 画面ごとの背景写真(2026-12-02、本人「アプリ全体の背景に画像を入れたい・各ページに」)。
 * 写真は public/page-bg/<名前>-m.webp(スマホ縦 720×1280)と -pc.webp(PC 横 1600×1000)。出どころは同じ場所の CREDITS.md。
 * ホームだけは、あいさつと同じ時間の区切りで朝・昼・夜の富士山を出し分ける。
 */
export type PageBackground =
  | "home-morning"
  | "home-day"
  | "home-night"
  | "schedule"
  | "money"
  | "notes"
  | "review"
  | "gmail"
  | "trips"
  | "other";

/** 先頭が一致した最初の行を使う(長い方を先に)。どれにも当たらない画面は "other"(雪の白川郷)。 */
const ROUTES: Array<[prefix: string, background: PageBackground]> = [
  ["/schedule", "schedule"],
  ["/records/expense", "money"],
  ["/records/notes", "notes"],
  ["/review", "review"],
  ["/gmail", "gmail"],
  ["/trips", "trips"],
];

export function homeBackground(hour: number): PageBackground {
  if (hour >= 4 && hour < 11) return "home-morning";
  if (hour >= 11 && hour < 18) return "home-day";
  return "home-night";
}

export function pageBackground(pathname: string, hour: number): PageBackground {
  if (pathname === "/" || pathname === "/demo") return homeBackground(hour);
  for (const [prefix, background] of ROUTES) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`) || pathname.startsWith(`${prefix}?`)) return background;
  }
  return "other";
}
