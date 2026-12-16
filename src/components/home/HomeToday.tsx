import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { Check, ChevronRight, Plus } from "lucide-react";
import type { TodayList, TodayRow } from "../../lib/homeLayout";
import { haptic } from "../../lib/haptics";
import { prefersReducedMotion } from "../../lib/reducedMotion";
import { SwipeRow, type SwipeAction } from "../ui/SwipeRow";
import { MeetingJoinLink } from "../calendar/MeetingJoinLink";

interface Props {
  list: TodayList;
  /** 予定とやることを読み終えたか。読み込み中は「ありません」を出さない(一瞬だけ出て跳ねないように)。 */
  ready: boolean;
  /** 丸を押した・右へ払ったやること。完了の書き込み(「元に戻す」のお知らせつき)は呼ぶ側。 */
  onComplete: (taskId: string) => void;
  onAdd: (kind: "event" | "task") => void;
}

/**
 * 完了の演出の時間(予定・タスクの TaskItem と同じ段取り): 丸がはずんで粒が散り、取り消し線を左から引く → 行をたたむ。
 * 完了の書き込みは、押した時に済ませる(演出のあとに書くと、押してすぐ画面を閉じた時に落ちる)。書き込むと、その行は
 * 一覧からすぐ抜けるので、演出の間は HomeToday が「押す前の一覧」を出しておく。
 */
const STRIKE_MS = 460;
const COLLAPSE_MS = 260;
/** 散る粒の数と色(機能の色。見た目は pages/home-board.css の .hm-burst)。 */
const BURST = ["var(--brand-500)", "var(--tone-notes)", "var(--tone-schedule)", "var(--tone-gmail)"];
const BURST_COUNT = 12;

function RowCopy({ row, striking }: { row: TodayRow; striking?: boolean }) {
  return (
    <>
      <span className={`hm-row__lead is-${row.leadTone}`}>{row.lead}</span>
      <span className="hm-row__copy">
        <strong>
          {/* 完了にした瞬間だけ、取り消し線を左から引く(components/gestures.css の .task-strike)。 */}
          <span className={striking ? "task-strike is-striking" : "task-strike"}>{row.title}</span>
        </strong>
        {row.sub && <small>{row.sub}</small>}
      </span>
    </>
  );
}

interface TaskRowProps {
  row: TodayRow;
  /** 完了の演出をしている最中か(HomeToday が持つ)。 */
  leaving: boolean;
  /** 丸を押した・右へ払った。 */
  onStart: (row: TodayRow) => void;
  /** 演出が終わった(たたみ終わった)。 */
  onFinish: (key: string) => void;
}

function TaskRow({ row, leaving, onStart, onFinish }: TaskRowProps) {
  const [phase, setPhase] = useState<"strike" | "collapse" | null>(null);
  const outerRef = useRef<HTMLDivElement>(null);
  const finishRef = useRef(onFinish);
  finishRef.current = onFinish;

  // 完了の演出: 線を引く → たたむ → 終わりを伝える。途中で取り消された(leaving が外れた)時は、元の行に戻す。
  useEffect(() => {
    if (!leaving) {
      setPhase(null);
      return;
    }
    setPhase("strike");
    const toCollapse = window.setTimeout(() => {
      // たたむ直前の高さを測って、そこから 0 へ動かす(auto からは動かせないため)。
      const el = outerRef.current;
      if (el) el.style.setProperty("--task-row-h", `${el.offsetHeight}px`);
      setPhase("collapse");
    }, STRIKE_MS);
    const toFinish = window.setTimeout(() => finishRef.current(row.key), STRIKE_MS + COLLAPSE_MS);
    return () => {
      window.clearTimeout(toCollapse);
      window.clearTimeout(toFinish);
    };
  }, [leaving, row.key]);

  function complete() {
    if (leaving || !row.taskId) return;
    haptic("success");
    onStart(row);
  }

  // 右へ払うと完了(行のボタンはそのまま残す: パソコン・読み上げ・払うのが苦手な人の通り道)。
  const swipeRight: SwipeAction | undefined = leaving ? undefined : { label: "完了", icon: Check, tone: "complete", after: "return", onCommit: complete };

  return (
    <div ref={outerRef} className={phase === "collapse" ? "hm-row-wrap task-row--collapsing" : "hm-row-wrap"}>
      <SwipeRow right={swipeRight}>
        <div className={`hm-row is-task${phase ? " is-done" : ""}`}>
          <Link to="/schedule?view=list" className="hm-row__main">
            <RowCopy row={row} striking={phase !== null} />
          </Link>
          <button type="button" className="hm-check" aria-label={`「${row.title}」を完了にする`} aria-pressed={phase !== null} onClick={complete}>
            <Check size={15} strokeWidth={3.2} aria-hidden="true" />
            {phase === "strike" && (
              <span className="hm-burst" aria-hidden="true">
                {Array.from({ length: BURST_COUNT }, (_, at) => (
                  <i key={at} style={{ "--a": `${at * (360 / BURST_COUNT)}deg`, "--d": `${-(26 + ((at * 7) % 14))}px`, background: BURST[at % BURST.length] } as CSSProperties} />
                ))}
              </span>
            )}
          </button>
        </div>
      </SwipeRow>
    </div>
  );
}

function EventRow({ row }: { row: TodayRow }) {
  const to = row.kind === "event" ? `/schedule?view=calendar&date=${row.date}` : "/schedule?view=list";
  return (
    <div className="hm-row-wrap">
      <div className={`hm-row is-${row.kind}${row.past ? " is-past" : ""}`}>
        <Link to={to} className="hm-row__main">
          <RowCopy row={row} />
        </Link>
        {row.badge && <span className="hm-badge">{row.badge}</span>}
        {/* 会議のリンクがある予定は、右に「参加」(行のリンクとは別の <a>。<a> の中に <a> は置けない)。 */}
        {row.meeting && <MeetingJoinLink link={row.meeting} variant="compact" />}
      </div>
    </div>
  );
}

/**
 * ホームの「今日」(2026-12-17)。期限切れのやること → 今日の予定とやることを、時刻の順に1つの一覧で出す。
 * 行の形は1つ: 左に時刻(または「終日」「今日中」「期限切れ」)、まん中に題とひとこと、右に押す所は1つ
 * (やることは丸、会議のある予定は「参加」。次の予定には「あと19分」の印)。
 * 何を出すかは src/lib/homeLayout.ts の todayRows。今日が空の日は、この先の予定を3行まで。
 */
export function HomeToday({ list, ready, onComplete, onAdd }: Props) {
  /** 完了の演出をしている行(key)。 */
  const [leaving, setLeaving] = useState<string[]>([]);
  /** 演出の間に出しておく、押す前の一覧(書き込むと、その行は list からすぐ抜けるため)。 */
  const [held, setHeld] = useState<TodayList | null>(null);
  // 演出が全部終わったら、いまの一覧に戻す。
  useEffect(() => {
    if (leaving.length === 0) setHeld(null);
  }, [leaving.length]);

  if (!ready) return <div className="hm-card hm-list hm-list--loading" aria-hidden="true" />;

  const view = held ?? list;

  /** 丸を押した・右へ払った。先に書き込み(「元に戻す」のお知らせは呼ぶ側)、行は演出が終わるまで出しておく。 */
  const start = (row: TodayRow) => {
    if (!row.taskId) return;
    onComplete(row.taskId);
    // 動きを減らす設定の時は、演出なし(一覧は書き込みに合わせてすぐ変わる)。
    if (prefersReducedMotion()) return;
    setHeld((current) => current ?? list);
    setLeaving((keys) => (keys.includes(row.key) ? keys : [...keys, row.key]));
  };
  const finish = (key: string) => {
    setLeaving((keys) => keys.filter((item) => item !== key));
    // 演出の終わった行は、出しておいた一覧からも外す(ほかの行の演出が続いている間に、戻って見えないように)。
    setHeld((current) => (current ? { ...current, rows: current.rows.filter((row) => row.key !== key) } : current));
  };

  const addKeys = (
    <div className="hm-empty__keys">
      <button type="button" className="hm-key hm-key--sm" onClick={() => onAdd("event")}>
        <Plus size={14} aria-hidden="true" />
        予定
      </button>
      <button type="button" className="hm-key hm-key--sm" onClick={() => onAdd("task")}>
        <Plus size={14} aria-hidden="true" />
        やること
      </button>
    </div>
  );

  if (view.rows.length === 0) {
    return (
      <div className="hm-empty">
        <p>この1週間、予定もやることもありません。</p>
        {addKeys}
      </div>
    );
  }

  return (
    <div className="hm-card hm-list">
      {view.fallback && <p className="hm-list__note">今日は予定もやることもありません。この先の予定です。</p>}
      {/* 一覧として読み上げられるように <ul>(list-style を消すと Safari が一覧と見なさなくなるので、role も付ける)。 */}
      <ul className="hm-list__rows" role="list">
        {view.rows.map((row, at) => (
          <li key={row.key} className="hm-list__item" style={{ "--i": at } as CSSProperties}>
            {row.taskId ? <TaskRow row={row} leaving={leaving.includes(row.key)} onStart={start} onFinish={finish} /> : <EventRow row={row} />}
          </li>
        ))}
      </ul>
      {view.overdueMore > 0 && (
        <Link to="/schedule?view=list" className="hm-list__more">
          期限切れのやること ほか{view.overdueMore}件
          <ChevronRight size={14} aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}
