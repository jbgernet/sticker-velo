# Comptes, accès d'un an et paiement

Ce dossier n'est pas encore branché sur l'app en ligne : `wrangler.jsonc`, à la racine, ne l'utilise pas.

- `worker.js` : sert l'app, les comptes, le paiement. `compte.html` : la page « Mon compte ». `schema.sql` : la base D1.
- `index.html` (racine) ne change de comportement que si le serveur pose `window.ACCES`.
- `test.mjs` : `WRANGLER=chemin/vers/wrangler node serveur/test.mjs`, avec un faux Stripe et un faux Resend.

## Réglages
| Nom | Type | Rôle |
|---|---|---|
| `POIVRE` | secret, obligatoire | Longue valeur aléatoire. La changer invalide tous les mots de passe. |
| `STRIPE_SECRET_KEY` | secret | `sk_test_…`. Sans elle, en mode test, le paiement est simulé. |
| `STRIPE_WEBHOOK_SECRET` | secret | Webhook vers `/stripe/webhook` : `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `charge.refunded`. |
| `RESEND_API_KEY` | secret | Envoi du lien « mot de passe oublié ». |
| `EMAIL_DE` | variable | Expéditeur des e-mails. |
| `MODE_TEST` | variable | `oui` : bandeau, simulation, clés réelles refusées. |
| `PAIEMENTS_REELS` | variable | `oui` pour accepter une clé réelle (et `MODE_TEST` retiré). |
| `GRATUITS` | variable | Nombre de stickers gratuits, avec la mention « Trace Sticker Story » (2 par défaut). |

Ne jamais écrire un secret dans ce dépôt.

## Limites connues
- L'adresse e-mail n'est pas confirmée à l'inscription.
- Le dessin du sticker se fait dans le navigateur : une personne qui sait programmer peut contourner la limite et la mention. Les stickers gratuits sont comptés par appareil et par compte : effacer les données du navigateur ou passer en navigation privée remet l'essai à zéro. Tant que le dépôt et GitHub Pages sont publics, l'app complète reste accessible à côté.
- Un remboursement partiel ne retire pas l'accès.
