import { beforeEach, describe, expect, it, vi } from "vitest";

// ───── Fausse base Supabase : chaque table est un tableau ; les requêtes chaînées renvoient { data } ─────
type Row = Record<string, unknown>;
const tables: Record<string, Row[]> = {};
const updates: { table: string; values: Row }[] = [];
function builder(table: string) {
  let op: "select" | "update" | "upsert" | "insert" | "delete" = "select";
  let payload: unknown = null;
  const filters: ((r: Row) => boolean)[] = [];
  const result = () => {
    const rows = (tables[table] ??= []);
    if (op === "update") {
      for (const r of rows.filter((r) => filters.every((f) => f(r)))) Object.assign(r, payload);
      updates.push({ table, values: payload as Row });
      return { data: null, error: null };
    }
    if (op === "upsert" || op === "insert") {
      const list = (Array.isArray(payload) ? payload : [payload]) as Row[];
      const added = list.map((r, i) => ({ id: `${table}-${rows.length + i}`, ...r }));
      rows.push(...added);
      return { data: added, error: null };
    }
    return { data: rows.filter((r) => filters.every((f) => f(r))), error: null, count: 0 };
  };
  const q: Record<string, unknown> = {
    select: () => q,
    update: (v: unknown) => ((op = "update"), (payload = v), q),
    upsert: (v: unknown) => ((op = "upsert"), (payload = v), q),
    insert: (v: unknown) => ((op = "insert"), (payload = v), q),
    delete: () => ((op = "delete"), q),
    eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
    in: (k: string, v: unknown[]) => (filters.push((r) => v.includes(r[k])), q),
    gte: () => q,
    order: () => q,
    limit: () => q,
    maybeSingle: async () => ({ data: result().data?.[0] ?? null }),
    single: async () => ({ data: result().data?.[0] ?? null }),
    then: (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(result()).then(res, rej),
  };
  return q;
}
vi.mock("../src/lib/supabase/server", () => ({ supabaseAdmin: () => ({ from: builder }), supabaseServer: async () => ({ from: builder }), isDemo: false }));
vi.mock("../src/lib/notify", () => ({ notifyWorkspace: vi.fn(async () => undefined) }));
vi.mock("../src/lib/prospects/classify", () => ({ classifyCompanies: async () => ({}) }));
vi.mock("../src/lib/prospects/approach", () => ({ fillApproaches: async () => 0 }));

const offer = (source: string, id: string, title: string, country: string) => ({
  source, externalId: id, title, description: "", url: null, location: null, country, companyName: `Société ${id}`,
  companyWebsite: null, naf: null, industryLabel: null, sizeLabel: null, contract: null, publishedAt: null, contactName: null, contactEmail: null, contactPhone: null,
});
const calls: string[] = [];
vi.mock("../src/lib/prospects/sources", async (orig) => ({
  ...(await orig<typeof import("../src/lib/prospects/sources")>()),
  throttle: async () => undefined,
  getSourceKeys: async () => ({
    franceTravail: { clientId: "x", clientSecret: "y" },
    adzuna: { appId: "a", appKey: "b" },
    lusha: null,
    jooble: { keys: { be: "cle-be-123456" }, usage: {} },
  }),
  searchFranceTravail: async () => {
    calls.push("ft");
    throw new Error("France Travail : identifiants refusés (401)");
  },
  searchAdzuna: async (_k: unknown, country: string, keyword: string) => (calls.push(`az|${country}|${keyword}`), [offer("adzuna", `az-${country}-${calls.length}`, keyword, country)]),
  searchJooble: async (_t: unknown, country: string, keyword: string) => (calls.push(`jb|${country}|${keyword}`), [offer("jooble", `jb-${country}-${calls.length}`, keyword, country)]),
}));

import { collectWorkspace } from "../src/lib/prospects/collect";
import { notifyWorkspace } from "../src/lib/notify";

beforeEach(() => {
  for (const k of Object.keys(tables)) delete tables[k];
  updates.length = 0;
  calls.length = 0;
  tables.prospect_watchlists = [
    { id: "w1", workspace_id: "ws", active: true, name: "Sales", roles: [], keywords: ["Commercial", "Vendeur"], countries: ["be", "fr"], languages: [], industries: [], sizes: [], include_unknown: true, exclude_agencies: false, last_run_at: null },
  ];
  tables.integrations = [
    { workspace_id: "ws", provider: "adzuna", config: {} },
    { workspace_id: "ws", provider: "jooble", config: {} },
    { workspace_id: "ws", provider: "france_travail", config: {} },
  ];
});

describe("Collecte Recrutement", () => {
  it("France Travail en panne n'empêche pas Adzuna et Jooble ; le statut est mis à jour et on prévient", async () => {
    const r = await collectWorkspace("ws");
    expect(calls.filter((c) => c === "ft")).toHaveLength(1); // une seule tentative, puis la voie s'arrête
    expect(calls.some((c) => c.startsWith("az|"))).toBe(true);
    expect(calls.some((c) => c.startsWith("jb|be|"))).toBe(true);
    expect(r.newOffers).toBeGreaterThan(0);
    const wl = tables.prospect_watchlists[0];
    expect(wl.last_run_at).toBeTruthy();
    expect(String(wl.last_error)).toMatch(/France Travail.*les autres sources ont fonctionné/);
    expect(vi.mocked(notifyWorkspace).mock.calls.at(-1)?.[1]).toMatch(/Les autres sources \(Adzuna, Jooble\) ont fonctionné/);
  });

  it("s'arrête à temps et reprend où elle s'était arrêtée", async () => {
    // Plus que 90 s avant la limite : la phase de recherche n'a pas de temps, rien n'est interrogé mais la liste est mise à jour
    await collectWorkspace("ws", { deadline: Date.now() + 60_000 });
    expect(calls).toHaveLength(0);
    expect(tables.prospect_watchlists[0].last_run_at).toBeTruthy();

    // Collecte complète : le curseur Adzuna revient au point de départ après un tour complet
    await collectWorkspace("ws");
    const adzuna = tables.integrations.find((r) => r.provider === "adzuna")!;
    expect((adzuna.config as { cursor?: number }).cursor).toBe(0);
    expect(new Set(calls.filter((c) => c.startsWith("az|"))).size).toBe(calls.filter((c) => c.startsWith("az|")).length); // pas de doublon
  });
});
