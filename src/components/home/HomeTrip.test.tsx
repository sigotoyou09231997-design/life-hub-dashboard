/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { Trip } from "../../types";
import type { TripCoverResult } from "../../hooks/useTripCover";
import { tripRing } from "../../lib/homeLayout";
import { HomeTrip, HomeTripInvite } from "./HomeTrip";

afterEach(cleanup);

const trip: Trip = { id: "trip-1", name: "秋の京都", destination: "京都", startDate: "2026-12-19", endDate: "2026-12-22", status: "planning", createdAt: 0 };
const cover = { url: "/covers/kyoto.jpg", tone: "teal", place: "京都" } as unknown as TripCoverResult;
const facts = { lodging: 1, transport: 2, plans: 0, packed: 2, packingTotal: 4 };

function renderTrip(desktop: boolean) {
  return render(
    <MemoryRouter>
      <HomeTrip trip={trip} cover={cover} ring={tripRing(trip, "2026-12-14")} when="12/19〜12/22" facts={facts} desktop={desktop} />
    </MemoryRouter>,
  );
}

describe("ホームの「次の旅行」", () => {
  it("帯に、名前・日付と持ち物の残り・「あと5日」の輪が出る", () => {
    const { container } = renderTrip(false);
    expect(screen.getByText("秋の京都")).toBeTruthy();
    expect(screen.getByText("12/19〜12/22・持ち物 あと2つ")).toBeTruthy();
    expect(container.querySelector(".hm-trip__ring-text")?.textContent).toBe("あと5日");
  });

  it("輪の字が長い時(「120日」「12日目」)は、線に当たらないよう一回り小さくする。短い時はそのまま", () => {
    const ring = (today: string, value: Trip) =>
      render(
        <MemoryRouter>
          <HomeTrip trip={value} cover={cover} ring={tripRing(value, today)} when="" facts={facts} desktop={false} />
        </MemoryRouter>,
      ).container.querySelector(".hm-trip__ring-text b");
    expect(ring("2026-12-14", trip)?.classList.contains("is-long")).toBe(false);
    cleanup();
    const far = ring("2026-08-21", trip);
    expect(far?.textContent).toBe("120日");
    expect(far?.classList.contains("is-long")).toBe(true);
    cleanup();
    const longTrip: Trip = { ...trip, status: "ongoing", startDate: "2026-12-03", endDate: "2026-12-30" };
    const ongoing = ring("2026-12-14", longTrip);
    expect(ongoing?.textContent).toBe("12日目");
    expect(ongoing?.classList.contains("is-long")).toBe(true);
  });

  it("スマホは、帯を押すと準備の進み具合が開く(もう一度押すと閉じる)。中の「しおりを開く」で旅行へ", () => {
    const { container } = renderTrip(false);
    const toggle = screen.getByRole("button", { name: "秋の京都の準備の進み具合を開く" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    // 押すと開くと分かる印(下向きの山かっこ)が、帯の中にある。
    expect(container.querySelector(".hm-trip__plate .hm-trip__chev")).toBeTruthy();
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(container.querySelector(".hm-trip.is-open")).toBeTruthy();
    const steps = Array.from(container.querySelectorAll(".hm-track li")).map((li) => `${li.querySelector("b")?.textContent}:${li.classList.contains("is-done") ? "済" : "未"}`);
    expect(steps).toEqual(["宿:済", "移動:済", "日程:未", "持ち物:未"]);
    // 緑の線は、先頭から続けて済んでいる所(宿 → 移動)まで = 1区間。
    expect((container.querySelector(".hm-track") as HTMLElement).style.getPropertyValue("--lead")).toBe("1");
    expect(screen.getByRole("link", { name: /しおりを開く/ }).getAttribute("href")).toBe("/trips/trip-1");
    fireEvent.click(screen.getByRole("button", { name: "秋の京都の準備の進み具合を閉じる" }));
    expect(container.querySelector(".hm-trip.is-open")).toBeNull();
  });

  it("PC は、帯を押すとそのまま旅行へ移る(準備の進み具合は開かない)", () => {
    const { container } = renderTrip(true);
    expect(screen.getByRole("link", { name: /秋の京都/ }).getAttribute("href")).toBe("/trips/trip-1");
    expect(screen.queryByRole("button")).toBeNull();
    expect(container.querySelector(".hm-trip__chev")).toBeNull();
  });

  it("旅行がまだ無い時は、旅行計画への1行の入口", () => {
    render(
      <MemoryRouter>
        <HomeTripInvite />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: /次はどこへ/ }).getAttribute("href")).toBe("/trips");
  });
});
