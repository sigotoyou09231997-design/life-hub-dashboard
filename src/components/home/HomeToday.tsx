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
 * 完了の演出の時間(予定・タスクの TaskItem と同じ段取り): 丸がはずんで粒が散り、取り消し線を左から引く →
 * 行をたたむ → たたみ終わってから完了を書き込む(先に書き込むと、行はその瞬間に一覧から抜けて演出が見えない)。
 */
const STRIKE_MS = 460;
const COLLAPSE_MS = 260;
/** 書き込んだのに完了が届かない時に、行を元へ戻すまでの時間。 */
const FALLBACK_MS = 2000;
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

function TaskRow({ row, onComplete }: { row: TodayRow; onComplete: (taskId: string) => void }) {
  const [phase, setPhase] = useState<"strike" | "collapse" | null>(null);
  const outerRef = useRef<HTMLDivElement>(null);
  const timersRef = useRef<number[]>([]);
  /** 演出が終わったら書き込む、の待ちがあるか(途中で画面ごと消えた時に、待たずに書き込むため)。 */
  const pendingRef = useRef(false);
  const latestRef = useRef({ onComplete, taskId: row.taskId });
  latestRef.current = { onComplete, taskId: row.taskId };

  useEffect(() => {
    // 予約した動きの一覧(同じ配列に足していくだけで、入れ替えない)。
    const timers = timersRef.current;
    // 演出の途中で画面が隠れた・閉じた時は、待たずに書き込む(押してすぐ別のアプリへ移っても、完了にしたことを落とさない)。
    const flush = () => {
      if (!pendingRef.current) return false;
      pendingRef.current = false;
      timers.forEach((timer) => window.clearTimeout(timer));
      const { onComplete: run, taskId } = latestRef.current;
      if (taskId) run(taskId);
      return true;
    };
    const onHide = () => {
      // 書き込んだのに完了が届かなかった時は、行を元へ戻す(演出の途中の形のまま残さない)。
      if (flush()) timers.push(window.setTimeout(() => setPhase(null), FALLBACK_MS));
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") onHide();
    };
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onVisibility);
      // 画面を移った時(この行ごと消える時)も同じ。
      flush();
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, []);

  function later(fn: () => void, ms: number) {
    timersRef.current.push(window.setTimeout(fn, ms));
  }

  function write() {
    pendingRef.current = false;
    const { onComplete: run, taskId } = latestRef.current;
    if (taskId) run(taskId);
    later(() => setPhase(null), FALLBACK_MS);
  }

  /** 丸を押した・右へ払った。 */
  function complete() {
    if (phase || !row.taskId) return;
    haptic("success");
    // 動きを減らす設定の時は、演出を飛ばしてすぐ完了にする。
    if (prefersReducedMotion()) {
      onComplete(row.taskId);
      return;
    }
    setPhase("strike");
    pendingRef.current = true;
    later(() => {
      // たたむ直前の高さを測って、そこから 0 へ動かす(auto からは動かせないため)。
      const el = outerRef.current;
      if (el) el.style.setProperty("--task-row-h", `${el.offsetHeight}px`);
      setPhase("collapse");
    }, STRIKE_MS);
    later(write, STRIKE_MS + COLLAPSE_MS);
  }

  // 右へ払うと完了(行のボタンはそのまま残す: パソコン・読み上げ・払うのが苦手な人の通り道)。
  const swipeRight: SwipeAction | undefined = phase ? undefined : { label: "完了", icon: Check, tone: "complete", after: "return", onCommit: complete };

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
  if (!ready) return <div className="hm-card hm-list hm-list--loading" aria-hidden="true" />;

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

  if (list.rows.length === 0) {
    return (
      <div className="hm-empty">
        <p>この1週間、予定もやることもありません。</p>
        {addKeys}
      </div>
    );
  }

  return (
    <div className="hm-card hm-list">
      {list.fallback && <p className="hm-list__note">今日は予定もやることもありません。この先の予定です。</p>}
      {/* 一覧として読み上げられるように <ul>(list-style を消すと Safari が一覧と見なさなくなるので、role も付ける)。 */}
      <ul className="hm-list__rows" role="list">
        {list.rows.map((row, at) => (
          <li key={row.key} className="hm-list__item" style={{ "--i": at } as CSSProperties}>
            {row.taskId ? <TaskRow row={row} onComplete={onComplete} /> : <EventRow row={row} />}
          </li>
        ))}
      </ul>
      {list.overdueMore > 0 && (
        <Link to="/schedule?view=list" className="hm-list__more">
          期限切れのやること ほか{list.overdueMore}件
          <ChevronRight size={14} aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}
