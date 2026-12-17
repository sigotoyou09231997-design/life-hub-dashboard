import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * 使っている CSS 変数(var(--名前))が、どこかで定義されているか。
 *
 * 2026-12-17 に影の古い名前(--shadow-card・--shadow-float)を片付けた時、tailwind.config.js だけが古い名前を
 * 指したままになり、`shadow-sm` を使うボタンの縁が黙って消えた。定義の無い変数は、エラーにならず「指定なし」に
 * なるだけなので、画面を1つずつ見ない限り気付けない。名前を変える・消す時に、ここで止める。
 *
 * 見る所: src の CSS・TS・TSX、tailwind.config.js、index.html。
 * 数えない物: `var(--名前, 代わりの値)` のように代わりの値がある使い方、Tailwind が自分で入れる --tw-*。
 * 定義として数える物: CSS の `--名前: 値`、JS から渡す名前("--名前" の形の文字列。style・setProperty)。
 */
const ROOT = resolve(__dirname, "../..");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(css|ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

function collect() {
  const files = [...walk(join(ROOT, "src")), join(ROOT, "tailwind.config.js"), join(ROOT, "index.html")];
  const defined = new Set<string>();
  const used = new Map<string, string>();
  for (const file of files) {
    // コメントの中の名前(説明に出てくる昔の名前など)は数えない。
    const text = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of text.matchAll(/(?<![\w-])(--[\w-]+)\s*:/g)) defined.add(m[1]);
    for (const m of text.matchAll(/["'`](--[\w-]+)["'`]/g)) defined.add(m[1]);
    for (const m of text.matchAll(/var\(\s*(--[\w-]+)\s*(,)?/g)) {
      if (!m[2] && !used.has(m[1])) used.set(m[1], file.slice(ROOT.length + 1));
    }
  }
  return { defined, used };
}

describe("CSS 変数", () => {
  const { defined, used } = collect();

  it("変数を十分に拾えている(見る場所がずれていない)", () => {
    expect(defined.size).toBeGreaterThan(100);
    expect(used.size).toBeGreaterThan(80);
  });

  it("使っている変数は、どこかで定義されている", () => {
    const missing = [...used]
      .filter(([name]) => !defined.has(name) && !name.startsWith("--tw-"))
      .map(([name, file]) => `${name} (${file})`);
    expect(missing).toEqual([]);
  });
});
