import "server-only";
// Apify : exécution des « actors » (scrapers prêts à l'emploi), facturée sur le compte Apify de l'espace.
// Offre gratuite : 5 $ de crédits par mois, soit quelques milliers de commentaires.
//  - apify/facebook-comments-scraper : commentaires d'un post public (nom, profil, texte) ;
//  - apify/google-search-scraper     : résultats Google, pour trouver le site et la page LinkedIn d'une entreprise.

const API = "https://api.apify.com/v2";
export const COMMENTS_ACTOR = "apify~facebook-comments-scraper";
export const SEARCH_ACTOR = "apify~google-search-scraper";

type RunStatus = "READY" | "RUNNING" | "SUCCEEDED" | "FAILED" | "TIMING-OUT" | "TIMED-OUT" | "ABORTING" | "ABORTED";
interface Run {
  id: string;
  status: RunStatus;
  defaultDatasetId: string;
  statusMessage?: string | null;
}

async function call<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    /* texte brut */
  }
  if (!res.ok) {
    const e = (body as { error?: { message?: string; type?: string } })?.error;
    const detail = e?.message ?? (typeof body === "string" ? body.slice(0, 160) : "");
    if (res.status === 401) throw new Error("Apify refuse le jeton : vérifiez-le dans Réglages › Intégrations.");
    if (res.status === 402 || e?.type === "not-enough-usage-to-run-paid-actor") throw new Error("Crédits Apify épuisés pour ce mois.");
    throw new Error(`Apify ${res.status}${detail ? ` : ${detail}` : ""}`);
  }
  return body as T;
}

/** Vérifie le jeton (gratuit) : nom du compte et offre. */
export async function testApifyToken(token: string): Promise<string> {
  const { data } = await call<{ data: { username?: string; plan?: { id?: string } } }>(token, "/users/me");
  return `Compte Apify « ${data.username ?? "?"} » · offre ${data.plan?.id ?? "?"}.`;
}

/** Lance un actor sans attendre la fin. */
export async function startActor(token: string, actor: string, input: object): Promise<string> {
  const { data } = await call<{ data: Run }>(token, `/acts/${actor}/runs`, { method: "POST", body: JSON.stringify(input) });
  return data.id;
}

/**
 * Attend la fin d'une exécution jusqu'à `deadline` (horodatage ms). Renvoie les résultats, ou `null` si elle tourne encore :
 * on reprendra plus tard avec le même identifiant, sans relancer (donc sans repayer).
 */
export async function awaitRun(token: string, runId: string, deadline: number): Promise<unknown[] | null> {
  for (;;) {
    const left = Math.floor((deadline - Date.now()) / 1000);
    if (left < 3) return null;
    // waitForFinish : Apify garde la requête ouverte jusqu'à 60 s, sans frais
    const { data } = await call<{ data: Run }>(token, `/actor-runs/${runId}?waitForFinish=${Math.min(25, left - 2)}`);
    if (data.status === "SUCCEEDED") {
      return call<unknown[]>(token, `/datasets/${data.defaultDatasetId}/items?clean=true&format=json&limit=5000`);
    }
    if (["FAILED", "TIMED-OUT", "ABORTED"].includes(data.status)) {
      throw new Error(`Apify : exécution ${data.status === "FAILED" ? "en échec" : "interrompue"}${data.statusMessage ? ` (${data.statusMessage})` : ""}.`);
    }
  }
}

/** Entrée du scraper de commentaires : tous les commentaires visibles, réponses comprises. */
export const commentsInput = (postUrl: string, limit: number) => ({
  startUrls: [{ url: postUrl }],
  resultsLimit: limit,
  includeNestedComments: true,
  viewOption: "RANKED_UNFILTERED",
});

/** Entrée de la recherche Google : une page de 10 résultats par requête. */
export const searchInput = (queries: string[], country: string) => ({
  queries: queries.join("\n"),
  resultsPerPage: 10,
  maxPagesPerQuery: 1,
  countryCode: country,
  languageCode: "fr",
  mobileResults: false,
  saveHtml: false,
});
