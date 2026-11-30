/**
 * ホームの見出し(あいさつ＋日付)の後ろに敷く写真(2026-11-30、本人「参考サイトを参考に、このアプリに
 * 合いそうな画像をダウンロードして入れてみて」→ 置き場所は本人「お任せ」)。
 *
 * 参考は旅行アプリの見本(X の uixalamin「Roamora」)の、写真を大きく使った見出し。朝・昼・夕・夜で
 * 1枚ずつ替える。白と青緑の画面に合うよう、色の落ち着いた風景だけを選んだ。
 * 写真は Unsplash(https://unsplash.com/license — 無料・商用可・クレジット不要)から 1600×900 に縮めて
 * public/home/ に置いた(画面を開くたびに外へ取りに行かない・オフラインでも出る)。
 */

export type HomePhotoPart = "morning" | "day" | "evening" | "night";

export interface HomePhoto {
  part: HomePhotoPart;
  src: string;
  /** 撮影者(Unsplash)。画面には出さない控え。 */
  by: string;
  /** 何が写っているか(控え)。 */
  what: string;
}

export const HOME_PHOTOS: Record<HomePhotoPart, HomePhoto> = {
  morning: { part: "morning", src: "/home/morning.jpg", by: "Lidong", what: "朝霧の湖と富士山(unsplash.com/photos/vQBj_dtfVZY)" },
  day: { part: "day", src: "/home/day.jpg", by: "Reinis Birznieks", what: "青緑の海と砂浜を上から(unsplash.com/photos/lu5uhEAy2lI)" },
  evening: { part: "evening", src: "/home/evening.jpg", by: "Josh Sorenson", what: "海の夕焼け(unsplash.com/photos/AvPmoTPdbOM)" },
  night: { part: "night", src: "/home/night.jpg", by: "Chan Hoi", what: "雲海と星空(unsplash.com/photos/uj-w-v7OFT4)" },
};

/** 時刻で1枚を選ぶ。あいさつ(TopPage の greeting)と大体そろえ、夕方だけ別に分ける。 */
export function homePhotoFor(hour: number): HomePhoto {
  if (hour >= 4 && hour < 11) return HOME_PHOTOS.morning;
  if (hour >= 11 && hour < 16) return HOME_PHOTOS.day;
  if (hour >= 16 && hour < 19) return HOME_PHOTOS.evening;
  return HOME_PHOTOS.night;
}
