import { beforeEach, describe, expect, it, vi } from "vitest";

const inserts: { table: string; row: Record<string, unknown> }[] = [];
const updates: { table: string; row: Record<string, unknown> }[] = [];
function q(table: string) {
  const b: Record<string, unknown> = {};
  for (const k of ["select", "eq", "order", "limit", "in"]) b[k] = () => b;
  b.insert = (row: Record<string, unknown>) => (inserts.push({ table, row }), Promise.resolve({ error: null }));
  b.update = (row: Record<string, unknown>) => (updates.push({ table, row }), b);
  b.then = (r: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(r);
  return b;
}
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("../src/lib/supabase/server", () => ({ isDemo: false, supabaseServer: async () => ({ from: q, rpc: async () => ({ data: [] }) }), supabaseAdmin: () => ({ from: q }) }));
vi.mock("../src/lib/data", () => ({
  getViewer: async () => ({ user_id: "u1", role: "member", workspace: { id: "ws" } }),
  getAiSettings: async () => ({ signal_taxonomy: ["Besoin confirmé"], objection_taxonomy: ["Prix / Budget"] }),
}));

import { changeProspectStatus } from "../src/app/notes-actions";
import { setMapsProspectStatus } from "../src/app/maps-actions";

beforeEach(() => {
  inserts.length = 0;
  updates.length = 0;
});

describe("Statut : signal d'achat / objection obligatoire", () => {
  it("refuse « Démo » sans signal d'achat, sans rien modifier", async () => {
    const r = await changeProspectStatus("maps", "p1", "meeting");
    expect(r).toMatchObject({ needs: "signal" });
    expect(r?.error).toMatch(/signal d'achat est obligatoire/);
    expect(updates).toHaveLength(0);
  });

  it("accepte « Démo » avec un signal d'achat : note enregistrée puis statut changé", async () => {
    const r = await changeProspectStatus("maps", "p1", "meeting", { label: "Besoin confirmé", comment: "Veut une démo jeudi" });
    expect(r).toEqual({ ok: true });
    expect(inserts[0]).toMatchObject({ table: "prospect_notes", row: { kind: "signal", label: "Besoin confirmé", comment: "Veut une démo jeudi", status: "meeting", source: "maps" } });
    expect(updates[0]).toMatchObject({ table: "maps_prospects", row: { status: "meeting" } });
  });

  it("exige une objection pour « Perdu » (Recrutement)", async () => {
    expect((await changeProspectStatus("recrutement", "c1", "lost", { label: "  " }))?.needs).toBe("objection");
    const r = await changeProspectStatus("recrutement", "c1", "lost", { label: "Prix / Budget" });
    expect(r).toEqual({ ok: true });
    expect(inserts[0].row).toMatchObject({ kind: "objection", label: "Prix / Budget", comment: null });
    expect(updates[0]).toMatchObject({ table: "prospect_companies", row: { status: "lost" } });
  });

  it("autres statuts : aucun champ obligatoire, commentaire facultatif enregistré s'il est saisi", async () => {
    expect(await changeProspectStatus("maps", "p1", "contacted")).toEqual({ ok: true });
    expect(inserts).toHaveLength(0);
    await changeProspectStatus("maps", "p1", "follow_up", { comment: "Rappeler lundi" });
    expect(inserts[0].row).toMatchObject({ kind: "comment", comment: "Rappeler lundi" });
  });

  it("l'ancienne action ne permet pas de contourner la règle", async () => {
    await setMapsProspectStatus("p1", "lost");
    await setMapsProspectStatus("p1", "meeting");
    expect(updates).toHaveLength(0);
  });
});
