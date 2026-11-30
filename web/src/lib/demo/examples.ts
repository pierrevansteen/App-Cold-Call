import type { AnalysisResult, Segment } from "../analysis/schema";
import { talkRatio } from "../analysis/derive";
import type { Call } from "../types";

/** Appels d'exemple (fictifs) montrés à chaque nouvel espace. */

type L = [r: "rep" | "prospect", at: number, text: string, dur?: number];
const seg = (lines: L[]): Segment[] =>
  lines.map(([speaker, start, text, dur], i) => ({
    speaker,
    start,
    end: Math.min(start + (dur ?? Math.max(4, text.length / 14)), lines[i + 1]?.[1] ?? start + 60),
    text,
  }));

// ───────────── 1. Gagné net ─────────────
const t1 = seg([
  ["rep", 0, "Bonjour Claire, merci d'avoir pris ce créneau. Vous m'entendez bien ?"],
  ["prospect", 6, "Très bien, bonjour ! Oui, j'avais hâte, on en parle depuis des semaines en interne."],
  ["rep", 14, "Super. Pour commencer, racontez-moi comment vous gérez votre prospection aujourd'hui.", 30],
  ["prospect", 60, "On est trois chez Atelier Norme. Moi je fais tout : les posts LinkedIn, les relances, les devis. Je passe mes soirées à relancer des leads qui ne répondent pas.", 120],
  ["rep", 190, "Et si rien ne change d'ici six mois, qu'est-ce qui se passe ?", 20],
  ["prospect", 215, "Honnêtement, je ne tiens pas le rythme. On a perdu deux gros devis le mois dernier faute de relance.", 160],
  ["rep", 400, "Deux devis perdus, ça représente combien pour vous ?", 15],
  ["prospect", 420, "À peu près 18 000 euros. C'est pour ça que j'ai mis un budget de côté pour un outil.", 90],
  ["rep", 540, "Très clair. Je vous montre comment l'assistant relance automatiquement chaque devis et rédige vos posts.", 600],
  ["prospect", 1150, "D'accord, et la mise en place, ça prend combien de temps ? On démarre quand ?", 40],
  ["rep", 1195, "Une semaine. On importe vos contacts, on règle le ton, et l'assistant tourne.", 120],
  ["prospect", 1330, "Par contre 390 euros par mois, c'est plus que ce que j'avais prévu.", 30],
  ["rep", 1365, "Je comprends. Plus que prévu par rapport à quoi exactement : au budget, ou à ce que ça vous rapporte ?", 25],
  ["prospect", 1395, "Au budget. Si ça récupère un seul devis, c'est rentabilisé, ça je le vois bien.", 60],
  ["rep", 1460, "Alors on peut démarrer en annuel : deux mois offerts, ça vous ramène à 325 euros par mois.", 60],
  ["prospect", 1530, "Ça, ça passe. Il faut juste que j'en parle à mon associé avant.", 30],
  ["rep", 1565, "Bien sûr. Qu'est-ce qu'il voudra savoir, à votre avis ?", 20],
  ["prospect", 1590, "S'il peut arrêter quand il veut. Il a été échaudé par un logiciel l'an dernier.", 45],
  ["rep", 1640, "Il y a une garantie de 30 jours, remboursé sans question. On l'appelle ensemble maintenant ?", 40],
  ["prospect", 1690, "Bonne idée, je l'ajoute à l'appel.", 120],
  ["prospect", 1820, "C'est bon pour nous deux. On signe aujourd'hui.", 30],
  ["rep", 1855, "Parfait. Je vous envoie le lien de paiement et on cale l'onboarding jeudi à 10 h.", 60],
  ["prospect", 1920, "Reçu, c'est payé. À jeudi !", 20],
]);
const a1: AnalysisResult = {
  title: "Démo réussie avec Claire Dumont",
  prospect_name: "Claire Dumont",
  prospect_company: "Atelier Norme",
  outcome: "won",
  verdict: "clear",
  verdict_reason: "Le passage en annuel a levé le frein du prix et l'associé a validé en direct grâce à la garantie.",
  key_points: [
    "Claire dirige Atelier Norme (3 personnes) et gère seule la prospection, le soir.",
    "Douleur chiffrée : deux devis perdus le mois dernier faute de relance, environ 18 000 €.",
    "Objection prix (390 €/mois) traitée par l'offre annuelle à 325 €/mois.",
    "Validation interne de l'associé obtenue pendant l'appel grâce à la garantie de 30 jours.",
    "Paiement effectué pendant l'appel, onboarding calé jeudi 10 h.",
  ],
  detailed_summary: [
    { heading: "Contexte", bullets: ["Agence de design de 3 personnes.", "Claire gère posts LinkedIn, relances et devis seule."] },
    { heading: "Besoins", bullets: ["Relancer chaque devis automatiquement.", "Gagner ses soirées."] },
    { heading: "Objections", bullets: ["Prix au-dessus du budget prévu.", "Besoin de l'accord de l'associé."] },
    { heading: "Infos utiles", bullets: ["L'associé a été déçu par un logiciel l'an dernier."] },
  ],
  next_steps: {
    rep: ["Envoyer l'invitation à l'onboarding de jeudi 10 h", "Préparer l'import des contacts d'Atelier Norme"],
    prospect: ["Exporter la liste des contacts et devis en cours", "Lister 3 exemples de posts au ton souhaité"],
  },
  chapters: [
    { title: "Accueil", start: 0 },
    { title: "Prospection actuelle", start: 14 },
    { title: "Coût de l'inaction", start: 190 },
    { title: "Démonstration", start: 540 },
    { title: "Mise en place", start: 1150 },
    { title: "Prix et offre annuelle", start: 1330 },
    { title: "Validation de l'associé", start: 1530 },
    { title: "Signature", start: 1820 },
  ],
  moments: [
    { kind: "signal", category: "Budget confirmé", at_sec: 420, handled: true, prospect_quote: "J'ai mis un budget de côté pour un outil." },
    { kind: "signal", category: "Question sur la mise en place", at_sec: 1150, handled: true, prospect_quote: "On démarre quand ?" },
    { kind: "objection", category: "Prix / Budget", at_sec: 1330, handled: true, prospect_quote: "390 euros par mois, c'est plus que prévu.", rep_quote: "Plus que prévu par rapport à quoi exactement ?" },
    { kind: "objection", category: "Validation interne", at_sec: 1530, handled: true, prospect_quote: "Il faut que j'en parle à mon associé.", rep_quote: "On l'appelle ensemble maintenant ?" },
    { kind: "coaching", category: "Démo trop longue", at_sec: 540, handled: false },
  ],
  priority: {
    title: "Raccourcir la démo à 10 minutes centrées sur la douleur citée par le prospect.",
    detail: "La démonstration a duré 10 minutes sans question au prospect.",
  },
  coaching: [
    {
      title: "Faire réagir le prospect toutes les 3 minutes pendant la démo.",
      category: "Démonstration",
      at_sec: 540,
      diagnosis: "Dix minutes de démonstration sans une seule question.",
      prospect_quote: "On a perdu deux gros devis le mois dernier faute de relance.",
      rep_quote: "Je vous montre comment l'assistant relance automatiquement chaque devis et rédige vos posts.",
      try_phrase: "Voilà la relance automatique. Sur vos deux devis perdus, est-ce que ça aurait changé quelque chose ?",
    },
  ],
  lost_reason: null,
};

// ───────────── 2. Gagné de justesse ─────────────
const t2 = seg([
  ["rep", 0, "Bonjour Malik, merci pour votre temps."],
  ["prospect", 5, "Bonjour. J'ai vingt minutes, pas plus."],
  ["rep", 10, "Entendu. Qu'est-ce qui vous a poussé à réserver cet appel ?", 15],
  ["prospect", 28, "On recrute un commercial, mais ça coûte cher. Je me demande si un assistant IA peut faire une partie du travail.", 90],
  ["rep", 125, "Quelle partie, concrètement ?", 10],
  ["prospect", 140, "La qualification des leads entrants. On en reçoit 200 par mois, on en traite peut-être 50.", 80],
  ["rep", 230, "Alors notre offre comprend trois modules, avec des options, et selon le volume le prix varie entre plusieurs paliers, sans oublier l'onboarding qui peut être inclus ou pas selon la formule…", 120],
  ["prospect", 360, "Je suis perdu. Ça coûte combien, au final, pour mon cas ?", 15],
  ["rep", 380, "Pour 200 leads par mois, c'est 490 euros, tout compris.", 20],
  ["prospect", 405, "Bon. C'est quand même moins qu'un commercial. Mais j'ai déjà regardé un concurrent moins cher.", 40],
  ["rep", 450, "Nous, on a une équipe vraiment investie à vos côtés.", 20],
  ["prospect", 475, "Tout le monde dit ça.", 10],
  ["rep", 490, "Vous avez raison. Un client de votre taille est passé de 50 à 170 leads traités en un mois.", 40],
  ["prospect", 535, "Ça, c'est parlant. Si on fait un mois d'essai, je peux arrêter ?", 20],
  ["rep", 560, "Oui, le premier mois est sans engagement.", 20],
  ["prospect", 585, "OK, on part là-dessus. Envoyez-moi le contrat.", 20],
]);
const a2: AnalysisResult = {
  title: "Appel de découverte avec Malik Benali",
  prospect_name: "Malik Benali",
  prospect_company: null,
  outcome: "won",
  verdict: "close",
  verdict_reason: "La présentation du prix, confuse, a failli faire décrocher Malik ; le chiffre client précis a sauvé l'appel.",
  key_points: [
    "Malik hésite entre recruter un commercial et un assistant IA.",
    "Besoin : qualifier 200 leads entrants par mois, seulement 50 traités aujourd'hui.",
    "L'explication des paliers de prix a perdu le prospect.",
    "Objection concurrence traitée par un résultat client chiffré.",
    "Accord sur un premier mois sans engagement, contrat à envoyer.",
  ],
  detailed_summary: [
    { heading: "Contexte", bullets: ["Temps limité : vingt minutes.", "Recrutement d'un commercial envisagé."] },
    { heading: "Objections", bullets: ["Prix incompris.", "Concurrent moins cher déjà étudié."] },
  ],
  next_steps: { rep: ["Envoyer le contrat avec le mois sans engagement"], prospect: ["Signer le contrat", "Donner l'accès au formulaire de leads"] },
  chapters: [
    { title: "Accueil", start: 0 },
    { title: "Besoin", start: 10 },
    { title: "Présentation du prix", start: 230 },
    { title: "Concurrence", start: 405 },
    { title: "Accord", start: 535 },
  ],
  moments: [
    { kind: "signal", category: "Comparaison favorable", at_sec: 405, handled: true, prospect_quote: "C'est quand même moins qu'un commercial." },
    { kind: "objection", category: "Prix / Budget", at_sec: 360, handled: false, prospect_quote: "Je suis perdu. Ça coûte combien ?" },
    { kind: "objection", category: "Concurrence", at_sec: 405, handled: false, prospect_quote: "J'ai déjà regardé un concurrent moins cher.", rep_quote: "Nous, on a une équipe vraiment investie." },
    { kind: "signal", category: "Projection", at_sec: 535, handled: true, prospect_quote: "Si on fait un mois d'essai, je peux arrêter ?" },
  ],
  priority: { title: "Annoncer un seul prix, adapté au besoin cité, avant de détailler l'offre.", detail: "Les paliers et options ont noyé le prospect." },
  coaching: [
    {
      title: "Donner directement le prix du cas du prospect.",
      category: "Prix / Budget",
      at_sec: 230,
      diagnosis: "Trois modules et des paliers présentés avant de répondre au besoin.",
      prospect_quote: "Je suis perdu. Ça coûte combien, au final, pour mon cas ?",
      rep_quote: "Notre offre comprend trois modules, avec des options…",
      try_phrase: "Pour vos 200 leads par mois, c'est 490 € tout compris. Je vous détaille ce que ça inclut ?",
    },
    {
      title: "Répondre à la concurrence par un résultat chiffré, pas par une promesse.",
      category: "Concurrence",
      at_sec: 450,
      diagnosis: "« Équipe investie » ressemble à tous les autres arguments.",
      prospect_quote: "J'ai déjà regardé un concurrent moins cher.",
      rep_quote: "Nous, on a une équipe vraiment investie à vos côtés.",
      try_phrase: "Qu'est-ce qui, pour vous, ferait la différence entre les deux ?",
    },
  ],
  lost_reason: null,
};

// ───────────── 3. Perdu ─────────────
const t3 = seg([
  ["rep", 0, "Bonjour Sophie, comment allez-vous ?"],
  ["prospect", 5, "Bien, merci. On a pas mal discuté de votre proposition avec l'équipe."],
  ["rep", 12, "Génial ! Alors, on lance quand ?", 10],
  ["prospect", 25, "Justement, ce n'est pas le bon moment. On lance une nouvelle collection en janvier.", 60],
  ["rep", 90, "Raison de plus ! L'assistant vous aidera à préparer le lancement.", 30],
  ["prospect", 125, "Peut-être, mais l'équipe est déjà sous l'eau.", 30],
  ["rep", 160, "La mise en place prend une semaine, vraiment, c'est très rapide.", 40],
  ["prospect", 205, "Je comprends. Une partie de moi a envie d'y aller, je sais que le tarif de lancement s'arrête vendredi.", 40],
  ["rep", 250, "Oui, c'est une belle offre.", 10],
  ["prospect", 262, "Mais je préfère revoir ça en février, au calme. On se rappelle à ce moment-là ?", 30],
  ["rep", 300, "D'accord, je vous recontacte en février.", 15],
]);
const a3: AnalysisResult = {
  title: "Relance de Sophie Martin, Maison Lin",
  prospect_name: "Sophie Martin",
  prospect_company: "Maison Lin",
  outcome: "lost",
  verdict: "avoidable",
  verdict_reason: "L'objection de timing a été contre-argumentée au lieu d'être isolée, et l'urgence exprimée par Sophie n'a pas été saisie.",
  key_points: [
    "Sophie a discuté de la proposition avec son équipe.",
    "Objection : lancement de collection en janvier, équipe débordée.",
    "Signal manqué : Sophie a dit avoir envie d'y aller avant la fin du tarif de lancement.",
    "Report en février, sans date précise.",
  ],
  detailed_summary: [{ heading: "Objections", bullets: ["Timing : lancement en janvier.", "Charge de l'équipe."] }],
  next_steps: { rep: ["Rappeler Sophie début février"], prospect: [] },
  chapters: [
    { title: "Accueil", start: 0 },
    { title: "Objection de timing", start: 25 },
    { title: "Report", start: 205 },
  ],
  moments: [
    { kind: "objection", category: "Timing", at_sec: 25, handled: false, prospect_quote: "Ce n'est pas le bon moment.", rep_quote: "Raison de plus !" },
    { kind: "objection", category: "Timing", at_sec: 125, handled: false, prospect_quote: "L'équipe est déjà sous l'eau." },
    { kind: "signal", category: "Urgence exprimée", at_sec: 205, handled: false, prospect_quote: "Une partie de moi a envie d'y aller." },
  ],
  priority: { title: "Isoler l'objection par une question avant d'y répondre.", detail: "Chaque objection de timing a reçu un contre-argument immédiat." },
  coaching: [
    {
      title: "Saisir l'urgence exprimée avec une étape datée.",
      category: "Urgence exprimée",
      at_sec: 205,
      diagnosis: "Sophie a ouvert la porte, la réponse l'a refermée.",
      prospect_quote: "Une partie de moi a envie d'y aller, je sais que le tarif de lancement s'arrête vendredi.",
      rep_quote: "Oui, c'est une belle offre.",
      try_phrase: "Qu'est-ce qui vous permettrait de bloquer le tarif cette semaine, en démarrant après votre lancement ?",
    },
    {
      title: "Isoler l'objection de timing au lieu de la contredire.",
      category: "Timing",
      at_sec: 25,
      diagnosis: "« Raison de plus » a mis Sophie sur la défensive.",
      prospect_quote: "Ce n'est pas le bon moment. On lance une nouvelle collection en janvier.",
      rep_quote: "Raison de plus ! L'assistant vous aidera à préparer le lancement.",
      try_phrase: "En dehors du lancement, y a-t-il autre chose qui vous fait hésiter ?",
    },
  ],
  lost_reason: "Timing",
};

const day = (d: number, h = 10) => {
  const x = new Date();
  x.setDate(x.getDate() - d);
  x.setHours(h, 0, 0, 0);
  return x.toISOString();
};

function mk(id: string, a: AnalysisResult, t: Segment[], started: string): Call {
  return {
    id,
    workspace_id: "demo",
    title: a.title,
    prospect_name: a.prospect_name,
    prospect_company: a.prospect_company,
    platform: "meet",
    started_at: started,
    duration_sec: Math.round(Math.max(...t.map((s) => s.end))),
    status: "ready",
    is_example: true,
    call_type: "Vente",
    outcome: a.outcome,
    verdict: a.verdict,
    verdict_reason: a.verdict_reason,
    talk_ratio_rep: talkRatio(t),
    transcript: t,
    analysis: a,
    follow_up: null,
    audio_url: null,
    next_steps: [
      ...a.next_steps.rep.map((text, i) => ({ id: `${id}-r${i}`, side: "rep" as const, text, done: false })),
      ...a.next_steps.prospect.map((text, i) => ({ id: `${id}-p${i}`, side: "prospect" as const, text, done: false })),
    ],
  };
}

export const EXAMPLE_CALLS: Call[] = [
  mk("exemple-gagne", a1, t1, day(1, 15)),
  mk("exemple-juste", a2, t2, day(3, 11)),
  mk("exemple-perdu", a3, t3, day(5, 9)),
];
