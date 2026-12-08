import type { JobApplication, JobApplicationStage } from "../types";

export interface JobStageDef {
  value: JobApplicationStage;
  label: string;
  tone: "neutral" | "accent" | "success" | "danger";
  /** 結果が出て、もう先に進まない段階か。一覧を「選考中」と「終わった」に分ける。 */
  closed: boolean;
}

/**
 * 選考の段階。上から順に進んでいく想定で並べる — 一覧の並び替えも
 * この配列の位置を使うので、間に足すときは順番の意味に気を付ける。
 */
export const JOB_STAGES: JobStageDef[] = [
  { value: "applied", label: "応募済み", tone: "neutral", closed: false },
  { value: "document", label: "書類選考", tone: "accent", closed: false },
  { value: "interview1", label: "一次面接", tone: "accent", closed: false },
  { value: "interview2", label: "二次面接", tone: "accent", closed: false },
  { value: "final", label: "最終面接", tone: "accent", closed: false },
  { value: "offer", label: "内定", tone: "success", closed: false },
  { value: "rejected", label: "お見送り", tone: "danger", closed: true },
  { value: "declined", label: "辞退", tone: "neutral", closed: true },
];

/** 知らない段階(手で書き換えたデータなど)は「応募済み」として見せる。
 * 記録の側は書き換えない — getScheduleCategory と同じ扱い方。 */
export function getJobStage(value: JobApplicationStage | undefined): JobStageDef {
  return JOB_STAGES.find((stage) => stage.value === value) ?? JOB_STAGES[0];
}

export function stageOrder(value: JobApplicationStage | undefined): number {
  const index = JOB_STAGES.findIndex((stage) => stage.value === value);
  return index < 0 ? 0 : index;
}

/**
 * 一覧の並び。
 *
 * 次の予定が決まっているものを、その日の近い順に上へ。日付が無いものは
 * その下に、進んでいる段階が上に来るように置く。「次に何があるか」を
 * 最初に答える画面なので、会社名の五十音順より日付が先。
 */
export function sortJobApplications(applications: JobApplication[]): JobApplication[] {
  return [...applications].sort((a, b) => {
    if (a.nextDate && b.nextDate) {
      const byDate = a.nextDate.localeCompare(b.nextDate);
      if (byDate !== 0) return byDate;
      const byTime = (a.nextTime ?? "99:99").localeCompare(b.nextTime ?? "99:99");
      if (byTime !== 0) return byTime;
    } else if (a.nextDate !== b.nextDate) {
      return a.nextDate ? -1 : 1;
    }
    const byStage = stageOrder(b.stage) - stageOrder(a.stage);
    if (byStage !== 0) return byStage;
    return a.createdAt - b.createdAt;
  });
}

export interface JobApplicationGroups {
  /** まだ結果が出ていないもの(応募済み〜内定)。 */
  active: JobApplication[];
  /** お見送り・辞退。数は出すが、下にたたんで置く。 */
  closed: JobApplication[];
}

export function groupJobApplications(applications: JobApplication[]): JobApplicationGroups {
  const sorted = sortJobApplications(applications);
  return {
    active: sorted.filter((application) => !getJobStage(application.stage).closed),
    closed: sorted.filter((application) => getJobStage(application.stage).closed),
  };
}

/**
 * 予定表に入れるときのタイトル。「NNN株式会社 一次面接」のように、
 * カレンダーで見たときに何の予定か分かる形にする。
 */
export function jobEventTitle(application: JobApplication): string {
  return `${application.companyName.trim()} ${getJobStage(application.stage).label}`.trim();
}

/** 次の予定が過ぎているか。過ぎたままの応募先は、段階を進め忘れている可能性が高いので印を出す。 */
export function isNextDatePast(application: JobApplication, today: string): boolean {
  return Boolean(application.nextDate && application.nextDate < today);
}

/** 応募先を足したときに一緒に作るタスクの下書き。 */
export interface JobPreparationTask {
  title: string;
  /** 期限日(YYYY-MM-DD)。次の予定日が入っていないときは付けない。 */
  dueDate?: string;
}

/** 段階ごとの「やること」。ここに無い段階(内定・お見送り・辞退)は、
 * これから準備することが無いのでタスクを作らない。 */
const PREPARATION_BY_STAGE: Partial<Record<JobApplicationStage, string>> = {
  applied: "応募書類を準備する",
  document: "応募書類を準備する",
  interview1: "一次面接の準備をする",
  interview2: "二次面接の準備をする",
  final: "最終面接の準備をする",
};

/**
 * 応募先1件ぶんの、一緒に作るタスク。作らない段階では undefined を返す。
 *
 * 期限は次の予定日の前日 — 面接当日を期限にすると、当日の朝に「まだ残っている」
 * と出てしまい、準備を促す役に立たない。次の予定日が月初(1日)のときは前月末に
 * なるが、それでも「その日までに」の意味は変わらないのでそのまま使う。
 */
export function jobPreparationTask(
  application: Pick<JobApplication, "companyName" | "stage" | "nextDate">,
): JobPreparationTask | undefined {
  const what = PREPARATION_BY_STAGE[application.stage];
  const company = application.companyName.trim();
  if (!what || !company) return undefined;
  return { title: `${company} ${what}`, dueDate: dayBefore(application.nextDate) };
}

/** YYYY-MM-DD の前日。読めない文字列は「期限なし」として扱う。 */
function dayBefore(dateStr: string | undefined): string | undefined {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return undefined;
  const [year, month, day] = dateStr.split("-").map(Number);
  const date = new Date(year, month - 1, day - 1);
  if (Number.isNaN(date.getTime())) return undefined;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/* ---------------------------------------------------------------------------
   応募が100件を超えてきたときの道具(2026-12-08)。
   同じ会社への二重応募を防ぐ・一覧を探す・動きの止まった応募を見つける。
   ------------------------------------------------------------------------ */

/** 会社名を比べるための形。「株式会社」などの法人の種類・空白・全角半角・大文字小文字の違いを無視する。
 * 「株式会社ABC」「ABC株式会社」「(株)ＡＢＣ」をすべて同じ会社として扱うため。 */
export function normalizeCompanyName(name: string): string {
  return name
    .normalize("NFKC")
    .replace(/株式会社|有限会社|合同会社|合資会社|合名会社|一般社団法人|\(株\)|\(有\)|㈱|㈲/g, "")
    .replace(/[\s・.,'"「」『』()（）]/g, "")
    .toLowerCase();
}

/**
 * 同じ会社の、すでにある応募先。
 *
 * 名前を比べるのは normalizeCompanyName の形で。片方がもう片方を含むものも拾う
 * (「SHIP」と「SHIP株式会社 東京支社」など)。ただし短すぎる名前(1文字)で
 * 含むかどうかを見ると関係ない会社まで当たるので、含む判定は2文字以上のときだけ。
 * 編集中の応募先自身は excludeId で外す。
 */
export function findSameCompany(
  companyName: string,
  applications: JobApplication[],
  excludeId?: string,
): JobApplication[] {
  const key = normalizeCompanyName(companyName);
  if (!key) return [];
  return applications.filter((application) => {
    if (excludeId && application.id === excludeId) return false;
    const other = normalizeCompanyName(application.companyName);
    if (!other) return false;
    if (other === key) return true;
    if (key.length < 2 || other.length < 2) return false;
    return other.includes(key) || key.includes(other);
  });
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** 登録(応募)してから何日たったか。今日登録したものは 0。 */
export function daysSinceApplied(application: Pick<JobApplication, "createdAt">, now: number): number {
  return Math.max(0, Math.floor((now - application.createdAt) / DAY_MS));
}

/** 「動きが止まっている」とみなす日数。書類選考の結果は1〜2週間で来ることが多いので、それを過ぎたら印を出す。 */
export const STALE_AFTER_DAYS = 14;

/**
 * 応募済み・書類選考のまま、次の予定もなく STALE_AFTER_DAYS 日以上たった応募先か。
 * 結果の連絡を見落としているか、返事が来ないまま止まっている見込みが高い。
 * 面接の段階は次の予定(nextDate)で別に印が出るので、ここでは数えない。
 */
export function isStaleApplication(application: JobApplication, now: number): boolean {
  if (application.stage !== "applied" && application.stage !== "document") return false;
  if (application.nextDate) return false;
  return daysSinceApplied(application, now) >= STALE_AFTER_DAYS;
}

/** 一覧の絞り込み。"all" = すべて、"active" = 選考中だけ、それ以外は段階そのもの。 */
export type JobStageFilter = "all" | "active" | JobApplicationStage;

/**
 * 一覧を探す。言葉は会社名・職種・メモのどれかに含まれればよい(会社名は normalizeCompanyName の形でも見る)。
 * 空白で区切った言葉は、すべて含むものだけ残す。
 */
export function filterJobApplications(
  applications: JobApplication[],
  query: string,
  stageFilter: JobStageFilter,
): JobApplication[] {
  const words = query
    .normalize("NFKC")
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  return applications.filter((application) => {
    const stage = getJobStage(application.stage);
    if (stageFilter === "active" && stage.closed) return false;
    if (stageFilter !== "all" && stageFilter !== "active" && stage.value !== stageFilter) return false;
    if (words.length === 0) return true;
    const haystack = [application.companyName, application.role ?? "", application.memo ?? ""]
      .join("\n")
      .normalize("NFKC")
      .toLowerCase();
    const company = normalizeCompanyName(application.companyName);
    return words.every((word) => haystack.includes(word) || company.includes(normalizeCompanyName(word)));
  });
}
