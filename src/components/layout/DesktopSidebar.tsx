import { NavLink, useLocation } from "react-router-dom";
import {
  CalendarDays,
  ChevronRight,
  Home,
  Landmark,
  LineChart,
  Mail,
  NotebookPen,
  Plane,
  Newspaper,
  Settings,
  UserRound,
} from "lucide-react";
import { useHiddenFeatures } from "../../hooks/useHiddenFeatures";
import { isPathHidden } from "../../lib/hiddenFeatures";
import { BrandMark } from "../ui/BrandMark";

const PRIMARY_NAV = [
  { to: "/", label: "ホーム", icon: Home, tone: "home" },
  { to: "/schedule", label: "予定・タスク", icon: CalendarDays, tone: "schedule" },
  { to: "/records/expense", label: "お金管理", icon: Landmark, tone: "money" },
  { to: "/records/notes", label: "メモ・リスト", icon: NotebookPen, tone: "notes" },
  { to: "/gmail", label: "Gmail", icon: Mail, tone: "gmail" },
  { to: "/trips", label: "旅行計画", icon: Plane, tone: "trip" },
];

const SECONDARY_NAV = [
  { to: "/ai-news", label: "AIの最新情報", icon: Newspaper, tone: "news" },
  { to: "/review", label: "ふりかえり", icon: LineChart, tone: "review" },
  { to: "/settings", label: "設定", icon: Settings, tone: "settings" },
];

function SidebarLink({ to, label, icon: Icon, tone }: (typeof PRIMARY_NAV)[number]) {
  const location = useLocation();
  const active = to === "/" ? location.pathname === "/" : location.pathname.startsWith(to);
  return (
    <NavLink
      to={to}
      aria-current={active ? "page" : undefined}
      aria-label={label}
      data-label={label}
      data-tone={tone}
      className={`sidebar-link ${active ? "sidebar-link--active" : ""}`}
    >
      <span className="sidebar-link__indicator" aria-hidden="true" />
      {/* 機能ごとの色の小さな札(2026-12-17。色は look/current/shell.css の [data-tone])。 */}
      <span className="sidebar-link__chip" aria-hidden="true">
        <Icon size={15} strokeWidth={2.1} />
      </span>
      <span>{label}</span>
    </NavLink>
  );
}

export function DesktopSidebar() {
  // 設定の「使う機能」で隠した機能は、メニューに出さない(src/lib/hiddenFeatures.ts)。ホームと設定は隠せない。
  const hidden = useHiddenFeatures();
  const primary = PRIMARY_NAV.filter((item) => !isPathHidden(item.to, hidden));
  const secondary = SECONDARY_NAV.filter((item) => !isPathHidden(item.to, hidden));
  return (
    <aside className="desktop-sidebar" aria-label="メインナビゲーション">
      <NavLink to="/" className="sidebar-brand" aria-label="LIFE HUB ホーム">
        {/* ロゴの印(2026-11-29 決定「屋根の下の時計」)。タイル無しの印だけを青緑で。 */}
        <span className="sidebar-brand__mark"><BrandMark /></span>
        <span>
          <span className="sidebar-brand__name">LIFE HUB</span>
        </span>
      </NavLink>

      <nav className="sidebar-nav">
        {/* 小見出しで2つのまとまりに分ける(2026-12-02、X @uiuxjosh「Main menu / Settings and news」の左メニュー)。 */}
        <p className="sidebar-nav__label" id="sidebar-main">メイン</p>
        <div className="sidebar-nav__group sidebar-nav__group--secondary" role="group" aria-labelledby="sidebar-main">
          {primary.map((item) => <SidebarLink key={item.to} {...item} />)}
        </div>
        <p className="sidebar-nav__label" id="sidebar-more">そのほか</p>
        <div className="sidebar-nav__group" role="group" aria-labelledby="sidebar-more">
          {secondary.map((item) => <SidebarLink key={item.to} {...item} />)}
        </div>
      </nav>

      {/* 参考デザインではサイドバーの一番下が「プロフィールカード」になっている。
          プラン名などこのアプリに無い情報は出さず、見た目だけカードに寄せる
          （丸いアバター＋名前＋行き先を示す山かっこ）。 */}
      <NavLink to="/account" className="sidebar-account" data-label="アカウント">
        <span className="sidebar-account__avatar"><UserRound size={22} strokeWidth={1.6} /></span>
        <span className="sidebar-account__text">
          <span className="sidebar-account__name">アカウント</span>
          <span className="sidebar-account__sub">プロフィールと同期</span>
        </span>
        <ChevronRight className="sidebar-account__chevron" size={16} strokeWidth={2} aria-hidden="true" />
      </NavLink>
    </aside>
  );
}
