# lune-de-miel-polynesie-2027

Carnet de voyage interactif (PWA hors-ligne) : **lune de miel en Polynésie française, 21 mai – 10 juin 2027**.

## Structure harmonisée du projet

- `index.html` — Tableau de bord
- `hotels.html` — Comparateur et suivi des hébergements sur les 20 nuits (options Moorea et autres îles, règle d'un hôtel par île vs split Bora Bora, suivi devis Lune de miel et coûts réels) — d'avancement, check-list chronologique des 20 réservations (avec mémos/références) et arbitrages interactifs.
- `programme.html` — Carte interactive Société + Tuamotu (6 étapes : Moorea, Raiatea/Taha'a, Bora Bora, Rangiroa, Fakarava, Tahiti ; arcs Ferry J1 + 5 vols Pass Fenua 4 îles, excursions Taha'a / Tupai / Lagon Bleu / Hirifa / Tetiaroa, export mobile .KML, vue Satellite & Lagons, explorateur d'escales) et planning filtrable des 21 journées avec repères sécurité plongée/avion.
- `savoir.html` — Points clés, simulateur interactif des 3 scénarios budget & 3 options plongée (EUR / XPF), fiches pratiques et check-list des 20 achats avant départ.
- `bagage.html` — Check-list bagages avec sous-jauges Cabine (5 kg), Soute (23 kg) et Sac plongée (+5 kg) + remise à zéro rapide à chaque changement d'île.
- `styles.css` — Feuille de style unique partagée entre les 4 pages (responsive mobile + impression).
- `app.js` — Logique applicative unifiée (rétrocompatible avec les clés `localStorage` existantes `ldm-resa-v1`, `ldm-achats-v1`, `ldm-bagage-v1`), convertisseur XPF ↔ EUR, horloge Papeete/Paris et synchronisation JSON entre appareils.
- `sw.js`, `manifest.webmanifest`, `icon.svg` — Mode hors-ligne complet (Service Worker pré-cachant les pages, les scripts/styles, Leaflet et les tuiles de carte consultées) et installation sur écran d'accueil mobile.
