import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import * as generated from "./tokens.generated";

/**
 * 色の元(tokens/color.json)と、Style Dictionary の生成物(src/styles/tokens.generated.js・base/tokens.generated.css)が
 * 食い違っていないか。元を直して `npm run tokens` を忘れた時・生成物を手で直した時にここで止まる。
 */
type Node = { $value?: string; [key: string]: unknown };

function flatten(node: Node, path: string[] = [], out = new Map<string, string>()): Map<string, string> {
  for (const [key, child] of Object.entries(node)) {
    if (key.startsWith("$") || typeof child !== "object" || child === null) continue;
    const next = [...path, key];
    const value = (child as Node).$value;
    if (typeof value === "string") out.set(next.join("."), value);
    else flatten(child as Node, next, out);
  }
  return out;
}

function resolveRefs(values: Map<string, string>): Map<string, string> {
  const resolved = new Map<string, string>();
  for (const [name, value] of values) {
    let v = value;
    for (let i = 0; i < 5 && /^\{.+\}$/.test(v); i++) v = values.get(v.slice(1, -1)) ?? v;
    resolved.set(name, v.toLowerCase());
  }
  return resolved;
}

const source = resolveRefs(flatten(JSON.parse(readFileSync(resolve(__dirname, "../../tokens/color.json"), "utf8"))));
const css = readFileSync(resolve(__dirname, "base/tokens.generated.css"), "utf8");
const pascal = (name: string) => name.split(".").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join("");

describe("デザイントークン(Style Dictionary)", () => {
  it("元の色が1つ以上ある", () => {
    expect(source.size).toBeGreaterThan(10);
  });

  it("JS の生成物が元と同じ値(npm run tokens を忘れていない)", () => {
    for (const [name, value] of source) {
      expect((generated as Record<string, string>)[pascal(name)], name).toBe(value);
    }
  });

  it("CSS の生成物が元と同じ値", () => {
    for (const [name, value] of source) {
      expect(css, name).toContain(`--${name.replace(/\./g, "-")}: ${value};`);
    }
  });
});
