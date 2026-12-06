import { describe, expect, it } from "vitest";
import { phoneKind, toInternational } from "../src/lib/phone";

/** Cas partagés avec la fonction SQL public.phone_kind (migration 0015). */
export const CASES: [string, string | null, string | null][] = [
  // France
  ["06 12 34 56 78", "fr", "mobile"],
  ["+33 7 81 22 33 44", "be", "mobile"],
  ["0033 6 12 34 56 78", null, "mobile"],
  ["01 42 22 11 00", "fr", "fixe"],
  ["+33 (0)1 42 22 11 00", null, "fixe"],
  ["09 70 12 34 56", "fr", "fixe"],
  ["0800 12 34 56", "fr", "autre"],
  // Belgique : 04 = mobile sur 10 chiffres, Liège (fixe) sur 9
  ["0470 12 34 56", "be", "mobile"],
  ["+32 498 12 34 56", null, "mobile"],
  ["04 223 45 67", "be", "fixe"],
  ["+32 4 223 45 67", null, "fixe"],
  ["02 511 22 33", "be", "fixe"],
  // Suisse
  ["079 123 45 67", "ch", "mobile"],
  ["+41 76 123 45 67", null, "mobile"],
  ["022 123 45 67", "ch", "fixe"],
  ["0800 123 456", "ch", "autre"],
  // Luxembourg (pas de 0 national)
  ["621 123 456", "lu", "mobile"],
  ["+352 691 234 567", null, "mobile"],
  ["+352 26 12 34 56", null, "fixe"],
  ["44 55 66", "lu", "fixe"],
  // Formats mal écrits
  ["33146454066", "fr", "fixe"],
  ["33-3-80-90-53-53", "fr", "fixe"],
  ["T:+3906699811", "fr", "autre"],
  ["Tél. 06 12 34 56 78", "fr", "mobile"],
  ["32470123456", "be", "mobile"],
  // Maroc
  ["06 61 23 45 67", "ma", "mobile"],
  ["+212 7 01 23 45 67", null, "mobile"],
  ["05 22 12 34 56", "ma", "fixe"],
  ["0800 00 00 00", "ma", "autre"],
  // Autres
  ["+44 7700 900123", null, "autre"],
  ["06 12 34 56 78", null, null], // national sans pays connu : on ne devine pas
  ["", "fr", null],
];

describe("Type de téléphone", () => {
  it.each(CASES)("%s (%s) → %s", (raw, country, expected) => {
    expect(phoneKind(raw, country)).toBe(expected);
  });
  it("normalise au format international", () => {
    expect(toInternational("+32 (0)4 223 45 67")).toBe("3242234567");
    expect(toInternational("06.12.34.56.78 / 01 42 22 11 00", "fr")).toBe("33612345678");
  });
});
