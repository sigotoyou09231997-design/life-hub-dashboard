/** @vitest-environment jsdom */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BrandMark } from "./BrandMark";

const root = join(__dirname, "../../..");

describe("BrandMark(ロゴの印)", () => {
  it("飾りとして読み上げず、針は mask でくり抜く。2つ並べても mask の id がぶつからない", () => {
    const { container } = render(
      <>
        <BrandMark />
        <BrandMark size={20} />
      </>,
    );
    const svgs = container.querySelectorAll("svg");
    expect(svgs).toHaveLength(2);
    svgs.forEach((svg) => expect(svg.getAttribute("aria-hidden")).toBe("true"));
    const ids = [...container.querySelectorAll("mask")].map((m) => m.id);
    expect(new Set(ids).size).toBe(2);
    const circle = svgs[0].querySelector("circle");
    expect(circle?.getAttribute("mask")).toBe(`url(#${ids[0]})`);
  });
});

describe("アプリのアイコン(2026-11-29 のロゴ・名前に -v2)", () => {
  it("index.html・PWA の設定・通知が指すアイコンは、どれも public/ にある", () => {
    const sources = [
      readFileSync(join(root, "index.html"), "utf8"),
      readFileSync(join(root, "vite.config.ts"), "utf8"),
      readFileSync(join(root, "public/push-sw.js"), "utf8"),
      readFileSync(join(root, "src/lib/snoozedNotifications.ts"), "utf8"),
      readFileSync(join(root, "src/hooks/usePlaceReminderWatch.ts"), "utf8"),
    ].join("\n");
    const names = [...sources.matchAll(/["/]((?:favicon|apple-touch-icon|icon)[\w-]*\.(?:png|svg))"/g)].map((m) => m[1]);
    expect(names.length).toBeGreaterThanOrEqual(6);
    for (const name of new Set(names)) {
      expect(name, `${name} は名前に -v2 を付ける(端末が古いアイコンを使い回さないため)`).toMatch(/-v2\./);
      expect(existsSync(join(root, "public", name)), `public/${name} が無い`).toBe(true);
    }
  });
});
