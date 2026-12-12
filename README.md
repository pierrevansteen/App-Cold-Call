# FLUGIA Appels

Analyse et coaching des appels commerciaux, intégré à FLUGIA : on enregistre un appel Google Meet, Teams ou Zoom, et FLUGIA produit le résumé, les prochaines étapes, le coaching, l'email de suivi et des analytics sur les objections et les signaux d'achat.

```
appels/
├── web/         App Next.js 15 (interface + API + pipeline d'analyse)
│   ├── src/app/            Pages : accueil, appels, fiche d'appel, analytics, réglages
│   ├── src/lib/analysis/   Transcription (Deepgram) et analyse IA (Claude, sortie JSON validée par zod)
│   ├── src/lib/pipeline.ts Traitement d'un appel : transcription → analyse → résultats → notification → CRM
│   ├── src/lib/integrations/  HubSpot (OAuth + note sur le contact) et Stripe (abonnement, essai 10 appels)
│   ├── src/lib/whatsapp/   WhatsApp Business : API Meta, webhook, agent IA, campagnes, automatisations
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
| WhatsApp Business | Plusieurs numéros (API Cloud de Meta) attribués aux membres, boîte de réception rattachée aux prospects, agent IA (Claude) avec reprise de main, modèles validés, campagnes, automatisations, Analytics › WhatsApp |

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

## WhatsApp Business

Onglet **WhatsApp** (menu), **Réglages › WhatsApp** et **Analytics › WhatsApp**. Adapté de [wacrm](https://github.com/ArnasDon/wacrm) (licence MIT, voir `NOTICE.md`).

| Partie | Contenu |
|---|---|
| Numéros | Plusieurs numéros par espace, chacun attribué à des membres (les admins voient tout). Jeton Meta chiffré (AES-256-GCM). |
| Conversations | Messages reçus et envoyés, médias, statuts (envoyé, distribué, lu), rattachement automatique au prospect (Recrutement ou Maps) par son numéro, création d'un prospect pour un numéro inconnu, attribution, notifications. Bouton « Message » des prospects → conversation dans l'app. |
| Agent IA | Claude répond avec le contexte « IA & analyse », la fiche du prospect, des consignes par numéro et une base de connaissances. Horaires (toujours / hors heures de bureau), plafond de réponses, passage à un humain quand il n'est pas sûr, reprise de main à tout moment. « Suggérer une réponse » pour les commerciaux. |
| Modèles | Création (soumis à Meta), synchronisation, statut d'approbation. Obligatoires pour écrire en premier ou après 24 h sans message du contact. |
| Campagnes | Un modèle envoyé à une sélection de prospects (liste Maps, statuts, pays), mobiles uniquement, hors désinscrits et contacts récents, limite d'envois par 24 h, suivi envoyés / lus / réponses. |
| Automatisations | Déclencheurs : message reçu, premier message, mot-clé, pas de réponse après X jours. Actions : répondre, envoyer un modèle, changer le statut, attribuer, prévenir, mettre l'IA en pause, ajouter une note. Passent avant l'agent IA. |
| Désinscription | Un contact qui écrit « STOP » n'est plus jamais contacté par une campagne ou une relance. |

### Mise en service

1. **Migrations** `0022` à `0025` (SQL Editor ou `supabase db push`).
2. **Variables** (Vercel) : `WHATSAPP_VERIFY_TOKEN`, `META_APP_SECRET`, `WHATSAPP_ENCRYPTION_KEY` (`openssl rand -hex 32`, à ne jamais changer ensuite), `ANTHROPIC_API_KEY` (déjà présente), `CRON_SECRET` (déjà présente). Facultatif : `WHATSAPP_AI_MODEL`.
3. **Meta** (developers.facebook.com › votre app › WhatsApp) :
   - Configuration › Webhook : URL `https://<domaine>/api/whatsapp/webhook`, jeton de vérification = `WHATSAPP_VERIFY_TOKEN`, cocher le champ **messages** ;
   - Business Settings › Utilisateurs système : jeton **permanent** avec `whatsapp_business_messaging` et `whatsapp_business_management`.
4. **Réglages › WhatsApp** : ajouter chaque numéro (Phone Number ID, WhatsApp Business Account ID, jeton), choisir ses membres, régler l'agent IA.
5. **Tâche planifiée** `/api/cron/whatsapp` (vercel.json, chaque matin) : suite des campagnes, relances, statut des modèles. Sur un plan Vercel Pro, passer à toutes les heures (`0 * * * *`) pour des campagnes plus régulières.

### Points d'attention

- **Règles de Meta** : premier message et relances après 24 h uniquement avec un modèle approuvé (facturé par Meta à chaque conversation ouverte). Envoyer en masse à froid fait baisser la qualité du numéro et peut le faire bloquer : commencer petit, cibler, proposer « STOP ».
- **RGPD** : mentionner WhatsApp (Meta) et Anthropic comme sous-traitants ; les messages sont conservés dans Supabase.
- **Coûts variables** : conversations facturées par Meta, réponses de l'agent IA (Claude, modèle Haiku par défaut).

## Prospects - Facebook

Onglet **Prospects - Facebook** (menu) et **Réglages › Intégrations › Apify**. On colle l'adresse d'un post Facebook public ; l'app retrouve les entreprises qui l'ont commenté et prépare un premier message, que le commercial valide et envoie lui-même.

| Étape | Contenu |
|---|---|
| Extraction | Commentaires du post (réponses comprises, 500 au plus) via l'actor Apify `facebook-comments-scraper` |
| Tri | Claude ne garde que les pages d'entreprise et les pros qui présentent leur activité ; les particuliers sont écartés et jamais enregistrés |
| Enrichissement | Recherche Google (actor `google-search-scraper`) : site officiel et page LinkedIn de l'entreprise ; adresse e-mail lue sur le site, **génériques uniquement** (info@, contact@…) |
| Rédaction | E-mail (avec phrase de désinscription) et note d'invitation LinkedIn, sans jamais mentionner Facebook ni citer le commentaire ; sujet du post et lien à partager facultatifs |
| Validation | Message modifiable ; « Envoyer par e-mail » ouvre la messagerie, « Copier pour LinkedIn » / « Copier pour le site » copie le texte ; rien n'est envoyé automatiquement |

Reprenable : chaque étape est enregistrée et une exécution Apify en cours est reprise sans être relancée (« Reprendre »).

### Mise en service

1. **Migration** `0027_prospects_facebook.sql`.
2. **Réglages › Intégrations › Apify** : jeton personnel (console.apify.com › Settings › API & Integrations). Offre gratuite : 5 $ de crédits par mois.
3. Facultatif : `FACEBOOK_AI_MODEL` (sinon le modèle de rédaction de l'app).

Limites : seuls les posts publics sont lisibles (pas les groupes privés). Le scraping est contraire aux conditions de Meta : utilisez un compte Apify dédié, jamais vos identifiants Facebook.
