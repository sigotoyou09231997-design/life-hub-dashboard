import { describe, expect, it, vi } from "vitest";

// 本物の代わり(読み込まれた回数と、渡された設定を数える)。
const created: Array<Record<string, unknown>> = [];
const unsubscribed: string[] = [];
vi.mock("@supabase/auth-js", () => ({
  GoTrueClient: class {
    settings: Record<string, unknown>;
    oauth = { listGrants: async (n: number) => ({ data: [n], error: null }) };
    constructor(settings: Record<string, unknown>) {
      this.settings = settings;
      created.push(settings);
    }
    async getSession() {
      return { data: { session: { user: { id: "u1" } } }, error: null };
    }
    onAuthStateChange(cb: (event: string) => void) {
      cb("INITIAL_SESSION");
      return { data: { subscription: { unsubscribe: () => unsubscribed.push("real") } } };
    }
  },
}));

describe("ログインの部品を初めて使う時に読む(src/lib/supabase.ts)", () => {
  it("読み込む前は作らず、使った時に1回だけ作る", async () => {
    const { auth, loadAuth } = await import("./supabase");
    expect(created).toHaveLength(0);
    const { data } = await auth.getSession();
    expect(data.session?.user.id).toBe("u1");
    await auth.getSession();
    await loadAuth();
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ persistSession: true, detectSessionInUrl: true, flowType: "implicit" });
  });

  it("onAuthStateChange は、その場で解除できる形を返し、読み終わったら本物に登録する", async () => {
    const { auth } = await import("./supabase");
    const events: string[] = [];
    const { data } = auth.onAuthStateChange((event) => void events.push(event));
    await vi.waitFor(() => expect(events).toEqual(["INITIAL_SESSION"]));
    data.subscription.unsubscribe();
    expect(unsubscribed).toEqual(["real"]);
  });

  it("読み終わる前に解除したら、本物には登録しない", async () => {
    const { auth } = await import("./supabase");
    const events: string[] = [];
    const { data } = auth.onAuthStateChange((event) => void events.push(event));
    data.subscription.unsubscribe();
    await new Promise((r) => setTimeout(r, 0));
    expect(events).toEqual([]);
  });

  it("auth.oauth.* も本物へ渡す", async () => {
    const { auth } = await import("./supabase");
    const result = await (auth.oauth as unknown as { listGrants: (n: number) => Promise<{ data: number[] }> }).listGrants(7);
    expect(result.data).toEqual([7]);
  });
});
