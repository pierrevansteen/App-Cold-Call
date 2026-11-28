# FLUGIA Appels

Analyse et coaching des appels commerciaux, intégré à FLUGIA : on enregistre un appel Google Meet, Teams ou Zoom, et FLUGIA produit le résumé, les prochaines étapes, le coaching, l'email de suivi et des analytics sur les objections et les signaux d'achat.

```
appels/
├── web/         App Next.js 15 (interface + API + pipeline d'analyse)
│   ├── src/app/            Pages : accueil, appels, fiche d'appel, analytics, réglages
│   ├── src/lib/analysis/   Transcription (Deepgram) et analyse IA (Claude, sortie JSON validée par zod)
│   ├── src/lib/pipeline.ts Traitement d'un appel : transcription → analyse → résultats → notification → CRM
│   ├── src/lib/integrations/  HubSpot (OAuth + note sur le contact) et Stripe (abonnement, essai 10 appels)
│   ├── supabase/migrations/   Schéma Postgres, RLS, stockage des enregistrements
│   └── tests/              Tests unitaires (vitest)
└── extension/   Extension Chrome (Manifest V3) : capture onglet + micro, envoi à l'API
```

## Fonctionnalités

| Module | Contenu |
|---|---|
| Capture | Extension Chrome (Meet, Teams, Zoom), audio stéréo micro/réunion pour séparer les voix ; import de fichier depuis l'app |
| Fiche d'appel | Lecteur avec timeline des moments (objections, signaux, coaching), temps de parole, onglets Résumé / Suivi / Coaching / Transcription |
| Résumé | L'essentiel corrigeable phrase par phrase, résumé détaillé, prochaines étapes cochables (vous / prospect) |
| Suivi | Email, message court et promesses rédigés par l'IA ; rien n'est envoyé automatiquement |
| Coaching | Verdict sur 5 niveaux, priorité du prochain appel, axes avec citations, réécoute et phrase à essayer |
| Transcription | Chapitres, horodatages cliquables, recherche |
| Analytics | Taux de closing, raisons de perte, objections et signaux (fréquence, taux de traitement), réponses qui ont marché, signaux manqués, comparaison gagnés / perdus |
| Réglages | Compte, espace, membres et rôles (lien d'invitation), contexte IA (offres, persona, glossaire, catégories d'objections), intégrations, facturation |
| Onboarding | 3 appels d'exemple, checklist en 7 étapes, essai de 10 appels |

## Démarrer en local (mode démo)

```bash
cd appels/web
npm install
npm run dev        # http://localhost:3000, données d'exemple en mémoire
npm test
```

Sans variables Supabase, l'app tourne en **mode démo** : les 3 appels d'exemple sont chargés et l'interface est entièrement navigable.

## Mise en production

1. **Supabase** : créer un projet, exécuter `supabase/migrations/*.sql` (SQL Editor ou `supabase db push`), activer Google et le lien magique dans Authentication.
2. **Clés** : copier `web/.env.example` en `.env.local` (ou dans Vercel) et renseigner Supabase, `DEEPGRAM_API_KEY`, `ANTHROPIC_API_KEY`.
3. **Hébergement** : déployer `appels/web` sur Vercel (racine du projet : `appels/web`). Le traitement des appels tourne après la réponse HTTP (`after()`), avec `maxDuration = 300`. Pour des appels de plus d'une heure, passer le pipeline sur une file (Inngest, Supabase Queues).
4. **HubSpot** (optionnel) : créer une app, URL de redirection `https://<domaine>/api/integrations/hubspot/callback`, renseigner `HUBSPOT_CLIENT_ID/SECRET`.
5. **Stripe** (optionnel) : créer un prix récurrent (`STRIPE_PRICE_ID`) et un webhook vers `/api/stripe/webhook` sur les événements `customer.subscription.*`.
6. **Extension** : remplacer `appels.flugia.com` par le domaine réel dans `extension/manifest.json`, puis la charger (`chrome://extensions` › Mode développeur › Charger l'extension non empaquetée) ou la publier sur le Chrome Web Store.

## Points d'attention

- **Consentement** : l'extension rappelle de prévenir l'interlocuteur. Prévoir une mention RGPD (enregistrement, durée de conservation, sous-traitants : Supabase, Deepgram, Anthropic).
- **Coûts variables** : transcription Deepgram et analyse Claude, à chaque appel.
- **Pipedrive et Salesforce** sont affichés « bientôt ».
