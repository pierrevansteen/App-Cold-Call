import { afterEach, describe, expect, it, vi } from "vitest";

const notified: string[] = [];
vi.mock("../src/lib/notify", () => ({ notifyWorkspace: async (_ws: string, m: string) => void notified.push(m) }));
vi.mock("../src/lib/supabase/server", () => ({ supabaseAdmin: () => ({}), supabaseServer: async () => ({}), isDemo: false }));

import { GOOGLE_MONTHLY_LIMIT, GoogleBudget } from "../src/lib/prospects/maps/engine";
import { discoverPlaces } from "../src/lib/prospects/maps/google";

/** Faux client Supabase : une seule ligne « integrations » google_places, modifiable. */
function fakeDb(config: Record<string, unknown> | null) {
  const state = { config };
  const chain = (result: () => unknown) => {
    const q: Record<string, unknown> = {};
    for (const k of ["select", "eq", "in"]) q[k] = () => q;
    q.maybeSingle = async () => ({ data: result() });
    q.then = (r: (v: unknown) => unknown) => Promise.resolve({ data: null }).then(r);
    return q;
  };
  const db = {
    from: () => ({
      select: () => (chain(() => (state.config ? { access_token: "cle-google", config: state.config } : null)).select as () => unknown)(),
      update: (v: { config: Record<string, unknown> }) => {
        state.config = v.config;
        return chain(() => null);
      },
      insert: async () => ({}),
    }),
  };
  return { db: db as never, state };
}

const thisMonth = new Date().toISOString().slice(0, 7);

describe("Quota Google Places", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    notified.length = 0;
  });

  it("s'arrête au plafond mensuel et reprend le mois suivant", async () => {
    const { db, state } = fakeDb({ usage: { month: thisMonth, calls: GOOGLE_MONTHLY_LIMIT - 2 } });
    const b = await GoogleBudget.load(db, "ws");
    expect([b.take(), b.take(), b.take()]).toEqual([true, true, false]);
    await b.save();
    expect(state.config).toMatchObject({ usage: { month: thisMonth, calls: GOOGLE_MONTHLY_LIMIT } });
    await b.warnIfExhausted();
    expect(notified[0]).toMatch(/quota gratuit Google Places du mois atteint/);

    const old = fakeDb({ usage: { month: "2020-01", calls: GOOGLE_MONTHLY_LIMIT } });
    expect((await GoogleBudget.load(old.db, "ws")).remaining).toBe(GOOGLE_MONTHLY_LIMIT);
  });

  it("sans clé Google, n'appelle jamais Google", async () => {
    const b = await GoogleBudget.load(fakeDb(null).db, "ws");
    expect(b.connected).toBe(false);
    expect(b.take()).toBe(false);
  });

  it("une clé refusée arrête Google pour l'exécution et prévient", async () => {
    const { db, state } = fakeDb({});
    const b = await GoogleBudget.load(db, "ws");
    await b.fail(new Error("Google Places : API key not valid"));
    expect(b.take()).toBe(false);
    expect(state.config).toMatchObject({ last_error: "Google Places : API key not valid" });
    expect(notified[0]).toMatch(/Google Places ne répond plus.*continue avec OpenStreetMap/);
  });

  it("la découverte pagine (3 pages max) et s'arrête quand le quota refuse une page", async () => {
    const page = (n: number, next?: string) => new Response(JSON.stringify({ places: Array.from({ length: 20 }, (_, i) => ({ id: `p${n}-${i}`, displayName: { text: `Lieu ${n}-${i}` } })), nextPageToken: next }), { status: 200 });
    const fetchMock = vi.fn().mockResolvedValueOnce(page(1, "t2")).mockResolvedValueOnce(page(2, "t3")).mockResolvedValueOnce(page(3, "t4"));
    vi.stubGlobal("fetch", fetchMock);
    expect(await discoverPlaces("k", { query: "restaurant Liège", regionCode: "be" }, () => true)).toHaveLength(60);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({ pageToken: "t2" });

    fetchMock.mockReset().mockResolvedValue(page(1, "t2"));
    let left = 1;
    expect(await discoverPlaces("k", { query: "restaurant Liège", regionCode: "be" }, () => left-- > 0)).toHaveLength(20);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
