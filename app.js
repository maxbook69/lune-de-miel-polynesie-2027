(function(){
'use strict';

  // --- GitHub Pages Persistence (Backward-compatible with v1 localStorage keys) ---
  const IS_CANVAS = false;
  const KEY_RESA = 'ldm-resa-v1';
  const KEY_BUY  = 'ldm-achats-v1';
  const KEY_BAG  = 'ldm-bagage-v1';
  const KEY_META = 'ldm-carnet-v2';

  const DEFAULT_RESA_SEED = { 'nuits': true, 'maupiti-pension': true };
  const DEFAULT_MEMOS_SEED = {
    'resa:maupiti-pension': '✓ Rangiroa Reef Lodge (387 € espèces, annulable 30/05) + Takava Lodge tampon (~971 € PDJ) · Suivi Havaiki & Fafapiti (16-20 janv.)',
    'resa:pilotis-bora': '✉️ Mail devis Island Dream (-25 %) envoyé à reservations@pearlresorts.com (Le Bora Bora + Le Tahiti)',
    'resa:lune-de-miel': '📞 Appeler Sunset Beach Motel (+689 40 66 33 47) entre 19h30 et 21h30 heure de France'
  };

  let appState = {
    schemaVersion: 2,
    activeTab: document.body.dataset.page || 'reserver',
    resa: Object.assign({}, DEFAULT_RESA_SEED),
    buy: {},
    bag: {},
    memos: Object.assign({}, DEFAULT_MEMOS_SEED),
    custom: { resa: [], buy: [], bag: [] },
    budgetScenario: 1,
    diveOption: 'B',
    myMapsUrl: '',
    hotels: {}
  };

  function safeParse(str, fallback) {
    try { return JSON.parse(str) || fallback; } catch (e) { return fallback; }
  }

  async function loadInitialState() {
    try {
      const savedResa = safeParse(localStorage.getItem(KEY_RESA), null);
      const meta = safeParse(localStorage.getItem(KEY_META), {});
      const prevVer = Number(meta?.schemaVersion) || 1;
      appState.resa = Object.assign(prevVer < 2 ? Object.assign({}, DEFAULT_RESA_SEED) : {}, savedResa || {});
      appState.buy  = safeParse(localStorage.getItem(KEY_BUY), {});
      appState.bag  = safeParse(localStorage.getItem(KEY_BAG), {});
      if (meta && typeof meta === 'object') {
        appState.memos = Object.assign(prevVer < 2 ? Object.assign({}, DEFAULT_MEMOS_SEED) : {}, meta.memos || {});
        appState.custom = {
          resa: Array.isArray(meta.custom?.resa) ? meta.custom.resa : [],
          buy:  Array.isArray(meta.custom?.buy) ? meta.custom.buy : [],
          bag:  Array.isArray(meta.custom?.bag) ? meta.custom.bag : []
        };
        if ([1, 2, 3].includes(Number(meta.budgetScenario))) appState.budgetScenario = Number(meta.budgetScenario);
        if (['A', 'B', 'C'].includes(meta.diveOption)) appState.diveOption = meta.diveOption;
        if (typeof meta.myMapsUrl === 'string') appState.myMapsUrl = meta.myMapsUrl;
        if (meta.hotels && typeof meta.hotels === 'object') appState.hotels = meta.hotels;
      }
    } catch (e) {}
  }

  function persistFromUserAction() {
    try {
      localStorage.setItem(KEY_RESA, JSON.stringify(appState.resa));
      localStorage.setItem(KEY_BUY, JSON.stringify(appState.buy));
      localStorage.setItem(KEY_BAG, JSON.stringify(appState.bag));
      localStorage.setItem(KEY_META, JSON.stringify({
        schemaVersion: 2,
        memos: appState.memos,
        custom: appState.custom,
        budgetScenario: appState.budgetScenario,
        diveOption: appState.diveOption,
        myMapsUrl: appState.myMapsUrl || '',
        hotels: appState.hotels || {}
      }));
    } catch (e) {}
  }

  // --- Password Gate (preserves hash 1614312264 + optional device remember) ---
  function initGate() {
    const TARGET = 1614312264;
    const g = document.getElementById('gate');
    if (!g) return;
    const pw = document.getElementById('pw');
    const err = document.getElementById('pwerr');
    const rem = document.getElementById('pwrem');
    function djb2(s) {
      let x = 5381;
      for (let i = 0; i < s.length; i++) x = (((x << 5) + x) + s.charCodeAt(i)) >>> 0;
      return x;
    }
    function unlock() {
      if (g && g.parentNode) g.parentNode.removeChild(g);
      document.body.classList.remove('locked');
      if (window.__ldmMap) setTimeout(() => window.__ldmMap.invalidateSize(), 150);
    }
    try {
      if (sessionStorage.getItem('ldm-ok') === '1' || localStorage.getItem('ldm-ok-device') === '1') {
        unlock();
        return;
      }
    } catch (e) {}
    document.body.classList.add('locked');
    function tryOpen() {
      if (djb2((pw.value || '').trim().toLowerCase()) === TARGET) {
        try {
          sessionStorage.setItem('ldm-ok', '1');
          if (rem && rem.checked) localStorage.setItem('ldm-ok-device', '1');
        } catch (e) {}
        unlock();
      } else {
        err.textContent = 'Mot de passe incorrect.';
        pw.value = '';
        pw.focus();
      }
    }
    document.getElementById('pwgo')?.addEventListener('click', tryOpen);
    pw?.addEventListener('keydown', (e) => { if (e.key === 'Enter') tryOpen(); });
    setTimeout(() => pw?.focus(), 200);
  }

  // --- Service Worker Registration & Offline Precache ---
  function initServiceWorker() {
    const pill = document.getElementById('offline-status');
    const lbl = document.getElementById('offline-status-text');
    function updateNetBadge() {
      if (!pill || !lbl) return;
      const online = navigator.onLine;
      pill.classList.toggle('is-offline', !online);
      if (!online) {
        lbl.textContent = 'Mode hors-ligne actif';
      }
    }
    window.addEventListener('online', () => {
      if (pill) pill.classList.remove('is-offline');
      if (lbl) lbl.textContent = 'Hors-ligne prêt ✓';
    });
    window.addEventListener('offline', updateNetBadge);
    updateNetBadge();

    if ('serviceWorker' in navigator) {
      let refreshing = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!refreshing) { refreshing = true; window.location.reload(); }
      });
      navigator.serviceWorker.register('./sw.js').then((reg) => {
        if (navigator.onLine) { try { reg.update(); } catch (e) {} }
        if (lbl && navigator.onLine) lbl.textContent = 'Hors-ligne prêt ✓';
        navigator.serviceWorker.addEventListener('message', (ev) => {
          if (ev.data && ev.data.type === 'PRECACHE_DONE') {
            if (lbl) lbl.textContent = 'Carnet mis en cache ✓';
            showToast('Toutes les pages sont enregistrées pour lecture hors-ligne.');
          }
        });
        document.getElementById('btn-precache')?.addEventListener('click', () => {
          const activeSw = reg.active || navigator.serviceWorker.controller;
          if (activeSw) {
            activeSw.postMessage({ type: 'PRECACHE_ALL' });
          } else {
            showToast('Service Worker en cours d’initialisation…');
          }
        });
      }).catch(() => {});
    }
  }

  // --- Constants & Verified Travel Data ---
  const XPF_PER_EUR = 119.33174; // Parité fixe légale : 1 000 XPF = 8,38 €
  const TRIP_START_ISO = '2027-05-21T05:30:00-10:00';
  const DAY_DATES = [
    '2027-05-21','2027-05-22','2027-05-23','2027-05-24','2027-05-25',
    '2027-05-26','2027-05-27','2027-05-28','2027-05-29','2027-05-30',
    '2027-05-31','2027-06-01','2027-06-02','2027-06-03','2027-06-04',
    '2027-06-05','2027-06-06','2027-06-07','2027-06-08','2027-06-09',
    '2027-06-10'
  ];

  // Counts of built-in items across the 3 checklists (used even on pages where another list isn't in DOM)
  const BASE_COUNTS = { resa: 20, buy: 20, bag: 15 };

  const BUDGET_SCENARIOS = {
    1: { name: '1 · B2 Réservé (sans hélico)', total: 11426, margin: -626, desc: '6/6 réservés Booking (7 551,71 €) + navette Pearl 2027 (174,30 €) + taxe Pearl 5★ (50,28 €) + autres postes sans hélico (~3 650 €) ≈ 11 426 € (~11 376 € si taxe incluse).' },
    2: { name: '2 · B2 Réservé + Hélico 20 min', total: 12126, margin: -1326, desc: 'Plan B2 réservé (7 776,29 € navette & taxe Bora comprises) + autres postes avec hélicoptère Bora 20 min (~4 350 €) ≈ 12 126 €.' },
    3: { name: '3 · Repli B2 Maitai Prem (sans hélico)', total: 9329, margin: 1471, desc: 'Si besoin de repasser sous 10 800 € : repli Bora Maitai Pilotis Premium (2 739,47 €, −2 097,55 € vs Pearl + extras) + 5 autres réservations + ~3 650 € ≈ 9 329 €.' }
  };
  const DIVE_OPTIONS = {
    'A': { name: 'Pass Te Moana · 10 plongées', cost: 746, detail: '89 000 XPF (grille 2026) · 10 plongées partagées à deux sur Rangiroa & Fakarava' },
    'B': { name: 'Pass 10 pl. + 4 pl. appoint', cost: 1050, detail: '10 plongées Pass Te Moana + ~4 plongées complémentaires aux Tuamotu' },
    'C': { name: '2 × Pass Te Moana · 20 plongées', cost: 1492, detail: '178 000 XPF · 20 plongées partagées (10/pers.) sur Tiputa, Garuae & Tumakohua' }
  };
  const PASS_AIR_TAHITI_EUR = 1460; // Pass Fenua 4 îles basse saison (730 € × 2)

  const ESCALES = [
    {
      key: 'Moorea', labelDir: 'dir-sw', step: 1,
      status: '✓ Réservé : Eco Lodge Village Temanoha (579,90 € · annul. 21 avr.)',
      label: '1 · Moorea', nights: '4 nuits', dates: 'Ven. 21 → Mar. 25 mai (J1–J5)', color: '#2f7d4f',
      lat: -17.5333, lng: -149.8333, zoom: 11,
      transport: 'Ven. 21 mai matin : Ferry Tauati (5h40 · 8h30 · 11h15, ~1 100 XPF) ou Aremiti (30 min, 2 350 XPF) → Mar. 25 mai : Vol VT248 (12h35→13h20)',
      highlights: 'Temanoha (codes Avis TEMANOHA24, Hertz TEMANOHA, Coral Gardeners TEMA10), Trois Pinus, Manava danse (sam. 22), Captain Taina, Coco Beach (sam. 22/dim. 23), Coral Gardeners (lun. 24).',
      vigilance: 'Coco Beach fermé lun./mar. ; Coral Gardeners ouvert lun.–ven. uniquement ; eau potable en partie ; baleines hors saison fin mai.'
    },
    {
      key: 'Raiatea', labelDir: 'dir-sw', step: 2,
      status: '✓ Réservé : Raiatea sur Mer (569,30 € ESPÈCES · annul. 11 mai)',
      label: '2 · Raiatea & Taha’a', nights: '3 nuits', dates: 'Mar. 25 → Ven. 28 mai (J5–J8)', color: '#3d6392',
      lat: -16.7333, lng: -151.4333, zoom: 10,
      transport: 'Arrivée VT248 (mar. 25 à 13h20) · Excursion bateau Taha’a jeu. 27 (8h15) · Départ VT486 ven. 28 (12h35→12h55)',
      highlights: 'Bungalow Côté Plage 55 m² à Opoa (PK 35,5, 9,7/10), Marae Taputapuatea (7j/7), Vairua Perles (mer. 26), kayak Faaroa et journée Taha’a (Vallée de la Vanille, Champon/Iaorana, Pari Pari, jardin de corail).',
      vigilance: 'Paiement en ESPÈCES UNIQUEMENT (~67 936 XPF) et voiture indispensable (~35–45 min d’Uturoa).'
    },
    {
      key: 'Bora Bora', labelDir: 'dir-n', step: 3,
      status: '✓ Réservé : Le Bora Bora Pearl — Pilotis Otemanu (4 612,44 € · réf. 5725615352)',
      label: '3 · Bora-Bora', nights: '2 nuits', dates: 'Ven. 28 → Dim. 30 mai (J8–J10)', color: '#b07a2c',
      lat: -16.5033, lng: -151.7417, zoom: 11,
      transport: 'Arrivée VT486 ven. 28 (12h55) + navette Pearl (20 800 XPF A/R à deux) · Départ VT698 dim. 30 (12h10→13h25)',
      highlights: '2 nuits pures sans split en Bungalow Pilotis Otemanu 79,1 m² (5★ Relais & Châteaux, 2 Clés Michelin, PDJ buffet inclus), zéro réveil samedi 29, option hélico 7j/7.',
      vigilance: 'Activer LCL CityExplorer avant l’acompte 1re nuit (~2 306,22 € / ~275 205 XPF). Annulation gratuite avant le 14 mai 2027.'
    },
    {
      key: 'Rangiroa', labelDir: 'dir-n', step: 4,
      status: '✓ Réservé : Rangiroa Reef Lodge 4n (516,21 € ESPÈCES · annul. 28 mai)',
      label: '4 · Rangiroa', nights: '4 nuits', dates: 'Dim. 30 mai → Jeu. 3 juin (J10–J14)', color: '#0a6c8c',
      lat: -14.9650, lng: -147.6550, zoom: 10,
      transport: 'Arrivée VT698 dim. 30 (13h25) · Départ VT674 jeu. 3 juin (12h40→13h25)',
      highlights: '4 nuits confortables : dauphins Tiputa dim. soir, Gauguin’s Pearl (lun. 9h30) + plongée Tiputa #1 (The Six Passengers), Le Triangle mar. 1er (8h30–16h45), plongée #2 / Lagon Vert & Vin de Tahiti mer. 2 (16h–18h).',
      vigilance: 'Paiement en ESPÈCES UNIQUEMENT (~61 600 XPF, DAB à l’aéroport et Avatoru). Eau 0 % potable. Gauguin’s Pearl fermé sam.–dim. ; Vin de Tahiti fermé dim.'
    },
    {
      key: 'Fakarava', labelDir: 'dir-e', step: 5,
      status: '✓ Réservé en tampon : Takava Lodge 5n (972,18 € · annul. 3 mai)',
      label: '5 · Fakarava', nights: '5 nuits', dates: 'Jeu. 3 → Mar. 8 juin (J14–J19)', color: '#a63a64',
      lat: -16.2200, lng: -145.5600, zoom: 9,
      transport: 'Arrivée VT674 jeu. 3 (13h25) · Départ VT692 mar. 8 juin (14h55→16h10, alt. VT535 10h05)',
      highlights: 'Quai requins dormeurs, double plongée Passe Nord Garuae (O2 / Kaina), Lagon Bleu, Passe Sud Tumakohua + Sables roses, loterie perle Havaiki (ven. 4 ou lun. 7 à 9h) & vélo PK 9 / Topaka.',
      vigilance: 'Havaiki fermée sam. 5 & dim. 6 ! Alerte No-Fly : ZÉRO plongée lun. 7 après-midi (ni matin si VT535). Pas de DAB fiable, eau 0 % potable.'
    },
    {
      key: 'Tahiti', labelDir: 'dir-se', step: 6,
      status: '✓ Réservé : Fare D’hôtes Tutehau Papeete (301,68 € PDJ incl. · annul. 9 mai)',
      label: '6 · Tahiti', nights: '2 nuits', dates: 'Mar. 8 → Jeu. 10 juin (J19–J21)', color: '#0b6f72',
      lat: -17.5373, lng: -149.5665, zoom: 10,
      transport: 'Arrivée VT692 mar. 8 (16h10) · Navette Paradise Tours (3 300 XPF) jeu. 10 à 04h30 → Vol retour 07h40',
      highlights: 'Chambre 35 m² climatisée à Papeete : Roulottes Place Vai’ete (18 min à pied) & Marché de Papeete (20 min à pied), Musée de Tahiti le mer. 9 uniquement, ou Tetiaroa (Poe Charter) / Day Pass Tahiti Lagoon.',
      vigilance: 'Musée de Tahiti fermé au public le mardi. Annuler le doublon Coco Fare Beach (420 €, annul. 25 mai) si Tutehau confirmé.'
    }
  ];

  const DAY_ROUTES = [
    {
      id: 'j1', num: 1, island: 'Moorea', stayLabel: 'Moorea · Nuit 1/4 (Temanoha)', shortLabel: 'J1 Ven. 21 · Arrivée 05h30, Ferry & Temanoha',
      date: 'Ven. 21 mai 2027', title: 'Arrivée 05h30, ferry Moorea & check-in Temanoha (11h–13h)', color: '#2f7d4f',
      stops: [
        { time: '05h30', name: 'Aéroport Tahiti-Faa’a', detail: 'Arrivée internationale & transfert gare maritime.', lat: -17.55959, lng: -149.61078, dir: 'alt-left' },
        { time: 'Matin', name: 'Gare maritime Papeete', detail: 'Tauati Ferry (5h40 · 8h30 · 11h15, ~1 100 XPF) ou Aremiti (30 min, 2 350 XPF).', lat: -17.53730, lng: -149.56650, dir: 'alt-top' },
        { time: '09h30', name: 'Quai de Vaiare (Moorea)', detail: 'Voiture avec codes Avis TEMANOHA24 ou Hertz TEMANOHA.', lat: -17.52000, lng: -149.77879, dir: 'alt-bottom' },
        { time: '11h–13h', name: 'Eco Lodge Village Temanoha', detail: '✓ Réservé (579,90 €) : Bungalow 45 m² en vallée de Paopao (Poema +689 87 21 55 92).', lat: -17.51863, lng: -149.82193, dir: '' }
      ]
    },
    {
      id: 'j2', num: 2, island: 'Moorea', stayLabel: 'Moorea · Nuit 2/4', shortLabel: 'J2 Sam. 22 · Trois Pinus, Ta’ahiamanu & Danse Manava',
      date: 'Sam. 22 mai 2027', title: 'Col des Trois Pinus, plage Ta’ahiamanu & danse Manava', color: '#2f7d4f',
      stops: [
        { time: '09h30', name: 'Belvédère & Col des Trois Pinus', detail: 'Rando panoramique (~1h30 A/R) + Lycée agricole.', lat: -17.54038, lng: -149.82682, dir: 'alt-bottom' },
        { time: '14h00', name: 'Plage de Ta’ahiamanu', detail: 'Baignade et snorkeling raies / requins-citrons.', lat: -17.49173, lng: -149.85081, dir: 'alt-top' },
        { time: '18h30', name: 'Manava Beach Resort (Maharepa)', detail: 'Spectacle danse polynésienne (mer. & sam. dès 18h30, 8 500 XPF/pers.).', lat: -17.48390, lng: -149.80350, dir: 'alt-right' }
      ]
    },
    {
      id: 'j3', num: 3, island: 'Moorea', stayLabel: 'Moorea · Nuit 3/4', shortLabel: 'J3 Dim. 23 · Captain Taina & Déjeuner Coco Beach',
      date: 'Dim. 23 mai 2027', title: 'Sortie Captain Taina (ou kayaks) & Coco Beach (mer.–dim.)', color: '#2f7d4f',
      stops: [
        { time: '09h30', name: 'Départ Lagon / Tipaniers', detail: 'Captain Taina (7j/7 9h30–15h, 17 000 XPF/pers.) ou kayaks vers les motus.', lat: -17.49050, lng: -149.91420, dir: 'alt-left' },
        { time: '11h–14h', name: 'Coco Beach (Motu Tiahura)', detail: 'Ouvert mer.–dim. uniquement (fermé lun./mar. !), navettes 10h–13h.', lat: -17.49204, lng: -149.90562, dir: 'alt-top' },
        { time: '17h30', name: 'Retour Vallée de Paopao', detail: 'Soirée calme au bungalow Temanoha.', lat: -17.51863, lng: -149.82193, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j4', num: 4, island: 'Moorea', stayLabel: 'Moorea · Nuit 4/4', shortLabel: 'J4 Lun. 24 · Coral Gardeners (TEMA10), Temae & Massage',
      date: 'Lun. 24 mai 2027', title: 'Coral Gardeners (lun.–ven.), Pareo Mana, Temae & massage', color: '#2f7d4f',
      stops: [
        { time: '09h00', name: 'Coral Gardeners (Paopao)', detail: 'Ouvert lun.–ven. uniquement ! Code partenaire TEMA10 (−1 000 XPF/pers.).', lat: -17.48950, lng: -149.81880, dir: 'alt-top' },
        { time: '11h00', name: 'Pareo Mana', detail: 'Atelier paréo peint le matin (8h30–14h, à reconfirmer).', lat: -17.49454, lng: -149.87211, dir: 'alt-left' },
        { time: '13h30', name: 'Plage de Temae', detail: 'Grande plage de sable blanc et snorkeling.', lat: -17.49819, lng: -149.76065, dir: 'alt-right' },
        { time: '16h30', name: 'Aux Colorées (Maharepa)', detail: 'Massage duo (ou plan B massage au bungalow via Poema).', lat: -17.48531, lng: -149.79875, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j5', num: 5, island: 'Raiatea', stayLabel: 'Raiatea · Nuit 1/3 (Raiatea sur Mer)', shortLabel: 'J5 Mar. 25 · Vol VT248 (12h35) → Raiatea sur Mer',
      date: 'Mar. 25 mai 2027', title: 'Vol VT248 (12h35→13h20) & installation Raiatea sur Mer (Opoa)', color: '#3d6392',
      stops: [
        { time: '12h35', name: 'Aéroport Moorea-Temae (VT248)', detail: 'Check-out Temanoha 10h max → décollage VT248 à 12h35.', lat: -17.48984, lng: -149.76134, dir: '' },
        { time: '13h20', name: 'Aéroport de Raiatea (RFP)', detail: 'Voiture indispensable & arrêt courses/DAB à Uturoa.', lat: -16.72520, lng: -151.46682, dir: 'alt-left' },
        { time: '15h00', name: 'Raiatea sur Mer (Opoa PK 35,5)', detail: '✓ Réservé (569,30 € ESPÈCES) : Bungalow Côté Plage 55 m² (9,7/10).', lat: -16.84985, lng: -151.36210, dir: 'alt-bottom' },
        { time: '16h30', name: 'Marae Taputapuatea', detail: 'Premier coup d’œil au grand marae UNESCO à 5 min.', lat: -16.84140, lng: -151.37240, dir: 'alt-top' }
      ]
    },
    {
      id: 'j6', num: 6, island: 'Raiatea', stayLabel: 'Raiatea · Nuit 2/3', shortLabel: 'J6 Mer. 26 · Vairua Perles, Marae & Kayak Faaroa',
      date: 'Mer. 26 mai 2027', title: 'Vairua Perles (lun.–ven.), Marae Taputapuatea & rivière Faaroa', color: '#3d6392',
      stops: [
        { time: '09h30', name: 'Vairua Perles (Taputapuatea)', detail: 'Ouvert lun.–ven. 9h–16h (sam. 9h–12h) : perles direct producteur.', lat: -16.83525, lng: -151.38500, dir: 'alt-top' },
        { time: '11h00', name: 'Marae Taputapuatea (UNESCO)', detail: 'Ouvert tous les jours face à la passe sacrée.', lat: -16.84140, lng: -151.37240, dir: 'alt-bottom' },
        { time: '14h30', name: 'Rivière de Faaroa (Kayak)', detail: 'Descente en kayak de l’unique rivière navigable de Polynésie.', lat: -16.81667, lng: -151.41667, dir: 'alt-left' }
      ]
    },
    {
      id: 'j7', num: 7, island: 'Raiatea', stayLabel: 'Raiatea · Nuit 3/3 (Taha’a)', shortLabel: 'J7 Jeu. 27 · Excursion Taha’a (8h15–16h30)',
      date: 'Jeu. 27 mai 2027', title: 'Journée Taha’a : Vallée de la Vanille, perles, Pari Pari & corail', color: '#3d6392',
      stops: [
        { time: '08h15', name: 'Quai d’Uturoa', detail: 'Destination Lagon (8h15–16h30, 12 500 XPF/pers.) ou Taha’a Express.', lat: -16.73330, lng: -151.43330, dir: 'alt-bottom' },
        { time: '10h00', name: 'Vallée de la Vanille', detail: 'Ouvert lun.–sam. 8h30–16h (récolte & préparation des gousses).', lat: -16.62472, lng: -151.45972, dir: 'alt-right' },
        { time: '11h30', name: 'Champon / Iaorana & Domaine Pari Pari', detail: 'Fermes perlières & rhumerie Pari Pari (lun.–sam. 8h30–17h).', lat: -16.63580, lng: -151.49148, dir: 'alt-left' },
        { time: '14h00', name: 'Jardin de corail de Tautau', detail: 'Snorkeling dérivant face à Bora-Bora.', lat: -16.58430, lng: -151.49088, dir: 'alt-top' }
      ]
    },
    {
      id: 'j8', num: 8, island: 'Bora Bora', stayLabel: 'Bora-Bora · Nuit 1/2 (Pilotis Otemanu)', shortLabel: 'J8 Ven. 28 · Vol VT486 (12h35) → Pilotis Otemanu 5★',
      date: 'Ven. 28 mai 2027', title: 'Vol VT486 (12h35→12h55) & check-in Pilotis Otemanu 5★', color: '#b07a2c',
      stops: [
        { time: '12h55', name: 'Aéroport Bora-Bora (Motu Mute)', detail: 'Arrivée VT486 (alt. VT286 13h20) & navette bateau Pearl (5 200 XPF/pers.).', lat: -16.44438, lng: -151.75129, dir: 'alt-top' },
        { time: '15h00', name: 'Le Bora Bora by Pearl Resorts (Pilotis Otemanu)', detail: '✓ Réservé (4 612,44 €, réf. 5725615352) : 79,1 m² face au Mont Otemanu.', lat: -16.47615, lng: -151.77242, dir: 'alt-left' },
        { time: '18h30', name: 'Vue Mont Otemanu / Bloody Mary’s', detail: 'Coucher de soleil depuis le pilotis (Bloody Mary’s ouvert 7j/7 17h30–21h30).', lat: -16.50161, lng: -151.73327, dir: 'alt-right' }
      ]
    },
    {
      id: 'j9', num: 9, island: 'Bora Bora', stayLabel: 'Bora-Bora · Nuit 2/2 (Pilotis Otemanu)', shortLabel: 'J9 Sam. 29 · Journée zéro réveil sur Pilotis Otemanu',
      date: 'Sam. 29 mai 2027', title: 'Journée complète zéro réveil sur Pilotis Otemanu & lagon', color: '#b07a2c',
      stops: [
        { time: 'Libre', name: 'Bungalow Pilotis Otemanu (Motu Tevairoa)', detail: 'PDJ buffet inclus, kayak, paddle et jardin de corail du resort.', lat: -16.47615, lng: -151.77242, dir: 'alt-left' },
        { time: 'Option', name: 'Survol Hélicoptère (7j/7)', detail: 'Tahiti Nui Helicopters (8h–12h / 13h–17h) en option.', lat: -16.50161, lng: -151.73327, dir: 'alt-top' },
        { time: 'Aprem', name: 'Navette Vaitape / Plage Matira', detail: 'Balade libre sur l’île principale si souhaité.', lat: -16.53766, lng: -151.73948, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j10', num: 10, island: 'Rangiroa', stayLabel: 'Rangiroa · Nuit 1/4 (Reef Lodge)', shortLabel: 'J10 Dim. 30 · Vol VT698 (12h10) → Rangiroa (4 nuits)',
      date: 'Dim. 30 mai 2027', title: 'Check-out 11h, vol VT698 (12h10→13h25) & dauphins de Tiputa', color: '#0a6c8c',
      stops: [
        { time: '12h10', name: 'Départ Bora-Bora (VT698)', detail: 'Check-out Pearl 11h → vol direct VT698 (alt. VT667 10h25→11h40).', lat: -16.44438, lng: -151.75129, dir: 'alt-left' },
        { time: '13h25', name: 'Rangiroa Reef Lodge (4 nuits)', detail: '✓ Réservé (516,21 € ESPÈCES) : studio climatisé près de l’aéroport.', lat: -14.95150, lng: -147.67450, dir: 'alt-bottom' },
        { time: '17h00', name: 'Passe de Tiputa (Dauphins)', detail: 'Dauphins dans le courant au coucher du soleil.', lat: -14.97118, lng: -147.62856, dir: 'alt-top' }
      ]
    },
    {
      id: 'j11', num: 11, island: 'Rangiroa', stayLabel: 'Rangiroa · Nuit 2/4', shortLabel: 'J11 Lun. 31 · Gauguin’s Pearl (9h30) & Plongée Tiputa #1',
      date: 'Lun. 31 mai 2027', title: 'Gauguin’s Pearl (lun.–ven.) & plongée #1 Passe de Tiputa', color: '#0a6c8c',
      stops: [
        { time: '09h30', name: 'Gauguin’s Pearl (Avatoru)', detail: 'Ouvert lun.–ven. à 9h30 et 14h (1 000 XPF/adulte, fermé sam.–dim.).', lat: -14.95319, lng: -147.66958, dir: 'alt-bottom' },
        { time: '14h00', name: 'Passe de Tiputa (The Six Passengers)', detail: 'Plongée #1 avec The Six Passengers (7j/7 selon marée, Te Moana).', lat: -14.97118, lng: -147.62856, dir: 'alt-top' },
        { time: '17h30', name: 'Avatoru', detail: 'Retour vélo calme le long du lagon.', lat: -14.94581, lng: -147.70594, dir: 'alt-left' }
      ]
    },
    {
      id: 'j12', num: 12, island: 'Rangiroa', stayLabel: 'Rangiroa · Nuit 3/4', shortLabel: 'J12 Mar. 1er · Le Triangle (8h30–16h45)',
      date: 'Mar. 1er juin 2027', title: 'Excursion « Le Triangle » : Lagon Bleu & Île aux Récifs', color: '#0a6c8c',
      stops: [
        { time: '08h30', name: 'Départ Quai Tiputa / Ohotu', detail: 'Tous les jours 8h30–16h45 (16 000 XPF/pers. ≈ 134,08 €).', lat: -14.97118, lng: -147.62856, dir: 'alt-top' },
        { time: '10h00', name: 'Lagon Bleu de Rangiroa', detail: 'Lagune turquoise et bébés requins pointes noires.', lat: -15.10019, lng: -147.92793, dir: 'alt-left' },
        { time: '13h30', name: 'Île aux Récifs (feo)', detail: 'Barbecue motu & piscines naturelles dans le corail fossilisé.', lat: -15.12500, lng: -147.64500, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j13', num: 13, island: 'Rangiroa', stayLabel: 'Rangiroa · Nuit 4/4', shortLabel: 'J13 Mer. 2 · Plongée Tiputa #2 / Lagon Vert & Vin de Tahiti',
      date: 'Mer. 2 juin 2027', title: 'Plongée #2 Tiputa (ou Lagon Vert), DAB & Vin de Tahiti', color: '#0a6c8c',
      stops: [
        { time: 'Matin', name: 'Passe de Tiputa / Lagon Vert', detail: 'Plongée #2 le matin (>24 h avant VT674) ou Lagon Vert.', lat: -14.97118, lng: -147.62856, dir: 'alt-top' },
        { time: '15h00', name: 'DAB Avatoru', detail: 'Retrait espèces XPF avant Fakarava.', lat: -14.94581, lng: -147.70594, dir: 'alt-left' },
        { time: '16h/17h', name: 'Cave Vin de Tahiti (Avatoru)', detail: 'Ouvert lun.–sam. à 16h, 17h et 18h (fermé dimanche !).', lat: -14.94678, lng: -147.68879, dir: 'alt-bottom' },
        { time: '18h30', name: 'Rangiroa Reef Lodge', detail: 'Dernière soirée à Rangiroa.', lat: -14.95150, lng: -147.67450, dir: 'alt-right' }
      ]
    },
    {
      id: 'j14', num: 14, island: 'Fakarava', stayLabel: 'Fakarava · Nuit 1/5 (Takava)', shortLabel: 'J14 Jeu. 3 · Vol VT674 (12h40) → Fakarava (5 nuits)',
      date: 'Jeu. 3 juin 2027', title: 'Vol VT674 (12h40→13h25), Takava Lodge & requins dormeurs', color: '#a63a64',
      stops: [
        { time: '13h25', name: 'Aérodrome de Fakarava (VT674)', detail: 'Arrivée depuis Rangiroa en 45 min.', lat: -16.05407, lng: -145.65642, dir: 'alt-left' },
        { time: '14h30', name: 'Takava Lodge (5 nuits)', detail: '✓ Réservé en tampon (972,18 €) : plage privée, clim, PDJ.', lat: -16.12668, lng: -145.57933, dir: 'alt-bottom' },
        { time: '17h00', name: 'Quai de Rotoava', detail: 'Vélo calme jusqu’aux requins dormeurs.', lat: -16.05638, lng: -145.61859, dir: 'alt-right' }
      ]
    },
    {
      id: 'j15', num: 15, island: 'Fakarava', stayLabel: 'Fakarava · Nuit 2/5', shortLabel: 'J15 Ven. 4 · Double plongée Passe Nord (Garuae)',
      date: 'Ven. 4 juin 2027', title: 'Double plongée Passe Nord (Garuae) & sieste plage', color: '#a63a64',
      stops: [
        { time: '08h00', name: 'O2 Fakarava / Kaina Plongée', detail: 'Centres partenaires Pass Te Moana à Rotoava.', lat: -16.05638, lng: -145.61859, dir: 'alt-right' },
        { time: '09h00', name: 'Passe Nord de Garuae (1,6 km)', detail: 'Double plongée dans la plus large passe de Polynésie.', lat: -16.06429, lng: -145.68220, dir: 'alt-left' },
        { time: 'Aprem', name: 'Plage privée Takava', detail: 'Sieste en hamac et baignade.', lat: -16.12668, lng: -145.57933, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j16', num: 16, island: 'Fakarava', stayLabel: 'Fakarava · Nuit 3/5', shortLabel: 'J16 Sam. 5 · Lagon Bleu / Vert & farniente',
      date: 'Sam. 5 juin 2027', title: 'Excursion Lagon Bleu / Vert ou farniente lagon', color: '#a63a64',
      stops: [
        { time: '09h00', name: 'Départ Rotoava', detail: 'Sortie bateau souple (Havaiki perle fermée sam. & dim.).', lat: -16.05638, lng: -145.61859, dir: 'alt-right' },
        { time: '10h00', name: 'Lagon Bleu (Motu Tehatea)', detail: 'Baignade turquoise et pique-nique cocotiers.', lat: -16.06429, lng: -145.68220, dir: 'alt-left' },
        { time: '16h00', name: 'Takava Lodge', detail: 'Soirée paisible sous les étoiles.', lat: -16.12668, lng: -145.57933, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j17', num: 17, island: 'Fakarava', stayLabel: 'Fakarava · Nuit 4/5', shortLabel: 'J17 Dim. 6 · Passe Sud Tumakohua & Sables roses',
      date: 'Dim. 6 juin 2027', title: 'Passe Sud (mur de requins gris), Tetamanu & Sables roses', color: '#a63a64',
      stops: [
        { time: '08h00', name: 'Départ Rotoava (~1h30 bateau)', detail: 'Sortie journée Passe Sud (~3×/sem. dès 5 plongeurs).', lat: -16.05638, lng: -145.61859, dir: 'alt-top' },
        { time: '10h00', name: 'Passe Sud Tumakohua & Tetamanu', detail: 'Mur de requins gris (accessible Open Water) & église en corail 1874.', lat: -16.51431, lng: -145.45958, dir: 'alt-bottom' },
        { time: '13h00', name: 'Sables Roses / Hirifa', detail: 'Pique-nique et bancs de sable rose.', lat: -16.44966, lng: -145.36670, dir: 'alt-right' }
      ]
    },
    {
      id: 'j18', num: 18, island: 'Fakarava', stayLabel: 'Fakarava · Nuit 5/5 (No-Fly aprem)', shortLabel: 'J18 Lun. 7 · Loterie Havaiki (9h), PK 9 & No-Fly aprem',
      date: 'Lun. 7 juin 2027', title: 'Loterie perle Havaiki (9h), vélo PK 9 & zéro plongée aprem', color: '#a63a64',
      stops: [
        { time: '09h00', name: 'Ferme perlière Havaiki', detail: 'Ouverte lun.–ven. 9h uniquement (3 700–4 000 XPF) !', lat: -16.07266, lng: -145.61489, dir: 'alt-right' },
        { time: '11h00', name: 'Phare de Topaka', detail: 'Ancien phare pyramidal en corail à vélo.', lat: -16.04861, lng: -145.64222, dir: 'alt-top' },
        { time: '13h00', name: 'Plage du PK 9 (Zéro plongée aprem !)', detail: 'Plage déserte en semaine · 🛑 No-Fly strict dès l’après-midi avant VT692 !', lat: -16.06429, lng: -145.68220, dir: 'alt-left' }
      ]
    },
    {
      id: 'j19', num: 19, island: 'Tahiti', stayLabel: 'Tahiti · Nuit 1/2 (Tutehau)', shortLabel: 'J19 Mar. 8 · Vol VT692 (14h55) → Tutehau & Roulottes',
      date: 'Mar. 8 juin 2027', title: 'Vol VT692 (14h55→16h10), Fare Tutehau & roulottes à pied', color: '#0b6f72',
      stops: [
        { time: '16h10', name: 'Aéroport Tahiti-Faa’a (VT692)', detail: 'Arrivée depuis Fakarava (alt. VT535 10h05→11h20).', lat: -17.55959, lng: -149.61078, dir: 'alt-left' },
        { time: '17h00', name: 'Fare D’hôtes Tutehau (Papeete)', detail: '✓ Réservé (301,68 € PDJ incl.) : chambre 35 m² climatisée à Fariipiti.', lat: -17.53150, lng: -149.56060, dir: 'alt-right' },
        { time: '19h00', name: 'Roulottes Place Vai’ete', detail: 'À 1,3 km / 18 min à pied (ouvert tous les jours 18h–00h).', lat: -17.53730, lng: -149.56650, dir: 'alt-top' }
      ]
    },
    {
      id: 'j20', num: 20, island: 'Tahiti', stayLabel: 'Tahiti · Nuit 2/2 (Tutehau)', shortLabel: 'J20 Mer. 9 · Marché, Musée de Tahiti (mer.) ou Tetiaroa',
      date: 'Mer. 9 juin 2027', title: 'Marché à pied, Musée de Tahiti (mer. 9 !) ou Tetiaroa / Day Pass', color: '#0b6f72',
      stops: [
        { time: '08h00', name: 'Marché de Papeete', detail: 'À 1,4 km / 20 min à pied de Tutehau (lun.–ven. 5h30–16h).', lat: -17.53730, lng: -149.56650, dir: 'alt-top' },
        { time: '10h30', name: 'Musée de Tahiti et des Îles', detail: 'Mercredi 9 uniquement (mer.–dim. 9h–17h, 1 000 XPF ; fermé public le mardi).', lat: -17.63195, lng: -149.61358, dir: 'alt-left' },
        { time: 'Option', name: 'Tetiaroa (Poe Charter) ou Day Pass Lagoon', detail: 'Poe Charter 5h45–17h30 (193 €/pers.) OU Day Pass Lagoon 6 000 XPF/pers.', lat: -17.63719, lng: -149.61121, dir: 'alt-bottom' },
        { time: '16h00', name: 'Pointe Vénus & Cascades Faarumai', detail: 'Pointe Vénus à 19 min et Faarumai à 33 min de Tutehau.', lat: -17.52838, lng: -149.39536, dir: 'alt-right' }
      ]
    },
    {
      id: 'j21', num: 21, island: 'Vol retour', stayLabel: 'Départ 07h40', shortLabel: 'J21 Jeu. 10 · Navette 04h30 → Vol retour 07h40',
      date: 'Jeu. 10 juin 2027', title: 'Navette Paradise Tours (13 min) & vol retour 07h40', color: '#6a5086',
      stops: [
        { time: '04h45', name: 'Aéroport Tahiti-Faa’a (Vol 07h40)', detail: 'À 7,7 km / 13 min de Tutehau (Paradise Tours 3 300 XPF pour deux) → décollage 07h40.', lat: -17.55959, lng: -149.61078, dir: 'alt-top' }
      ]
    }
  ];
  const DAY_ROUTE_BY_ID = {};
  DAY_ROUTES.forEach(d => { DAY_ROUTE_BY_ID[d.id] = d; });

  const EXCURSION_SPOTS = [
    { name: 'Taha’a & Vallée de la Vanille', day: 'J7', desc: 'Destination Lagon (8h15–16h30, 12 500 XPF/pers.) : vanille, perles, Pari Pari & corail.', lat: -16.6247, lng: -151.4597, fromLat: -16.7333, fromLng: -151.4333 },
    { name: 'Atoll de Tupai (option hélico)', day: 'J9', desc: 'Tahiti Nui Helicopters ouvert 7j/7 depuis Bora-Bora.', lat: -16.2576, lng: -151.8180, fromLat: -16.5033, fromLng: -151.7417 },
    { name: 'Le Triangle : Lagon Bleu & Récifs', day: 'J12', desc: 'Tous les jours 8h30–16h45 (16 000 XPF/pers. ≈ 134,08 €).', lat: -15.1002, lng: -147.9279, fromLat: -14.9650, fromLng: -147.6550 },
    { name: 'Passe Sud & Sables Roses', day: 'J17', desc: 'O2 Fakarava / Kaina (~3×/sem. dès 5 plongeurs) + Tetamanu & Hirifa.', lat: -16.5143, lng: -145.4596, fromLat: -16.2200, fromLng: -145.5600 },
    { name: 'Tetiaroa (Poe Charter)', day: 'J20', desc: 'Poe Charter 5h45–17h30 (193 €/pers. grille 2026) ou Day Pass Tahiti Lagoon.', lat: -17.0058, lng: -149.5612, fromLat: -17.5373, fromLng: -149.5665 }
  ];

  // Main transport legs across Société -> Tuamotu -> Tahiti (indices refer to ESCALES 0..5)
  const CIRCUIT_LEGS = [
    { from: 5, to: 0, mode: 'ferry',  badge: '⛴️J1', curve: -0.42, color: '#0ea5a4', dash: null,  label: 'Ven. 21 mai · Ferry Tauati (5h40 · 8h30 · 11h15, ~1 100 XPF) ou Aremiti (30 min, 2 350 XPF)' },
    { from: 0, to: 1, mode: 'air',    badge: 'VT248', curve: -0.20, color: '#083b3d', dash: '7 5', label: 'Mar. 25 mai (J5) · MOZ → RFP : VT248 (12h35 → 13h20)' },
    { from: 1, to: 2, mode: 'air',    badge: 'VT486', curve: -0.38, color: '#083b3d', dash: '7 5', label: 'Ven. 28 mai (J8) · RFP → BOB : VT486 (12h35 → 12h55, alt. VT286 13h00)' },
    { from: 2, to: 3, mode: 'air',    badge: 'VT698', curve: -0.16, color: '#083b3d', dash: '7 5', label: 'Dim. 30 mai (J10) · BOB → RGI : VT698 (12h10 → 13h25, alt. VT667 10h25)' },
    { from: 3, to: 4, mode: 'air',    badge: 'VT674', curve: -0.22, color: '#083b3d', dash: '7 5', label: 'Jeu. 3 juin (J14) · RGI → FAV : VT674 (12h40 → 13h25)' },
    { from: 4, to: 5, mode: 'retour', badge: 'VT692', curve:  0.18, color: '#b45b3e', dash: '8 6', label: 'Mar. 8 juin (J19) · FAV → PPT : VT692 (14h55 → 16h10, alt. VT535 10h05)' }
  ];

  function fmtEur(n) {
    return Math.round(n).toLocaleString('fr-FR') + ' €';
  }
  function fmtXpf(eur) {
    return Math.round(eur * XPF_PER_EUR).toLocaleString('fr-FR') + ' XPF';
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast-msg');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
  }

  // --- Hero Dashboard Clocks & Countdown ---
  function updateHeroStats() {
    const now = new Date();
    const start = new Date(TRIP_START_ISO);
    const countdownVal = document.getElementById('stat-countdown-val');
    const countdownSub = document.getElementById('stat-countdown-sub');

    // Tahiti current date YYYY-MM-DD
    let tahitiDateStr = '';
    let tahitiTimeStr = '';
    let parisTimeStr = '';
    try {
      const fmtTahitiTime = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Pacific/Tahiti', hour: '2-digit', minute: '2-digit' });
      const fmtParisTime  = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });
      const fmtTahitiIso  = new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Tahiti', year: 'numeric', month: '2-digit', day: '2-digit' });
      tahitiTimeStr = fmtTahitiTime.format(now);
      parisTimeStr  = fmtParisTime.format(now);
      tahitiDateStr = fmtTahitiIso.format(now);
    } catch (e) {}

    const dayIdx = DAY_DATES.indexOf(tahitiDateStr);
    if (countdownVal && countdownSub) {
      if (dayIdx >= 0) {
        countdownVal.textContent = 'Jour ' + (dayIdx + 1) + ' / 21';
        countdownSub.textContent = 'Sur place · voir le jour';
        document.querySelectorAll('.day').forEach((d, i) => d.classList.toggle('is-today', i === dayIdx));
      } else if (now < start) {
        const diffDays = Math.ceil((start.getTime() - now.getTime()) / 86400000);
        countdownVal.textContent = 'J-' + diffDays;
        countdownSub.textContent = 'Départ · 21 mai 2027';
      } else {
        countdownVal.textContent = '21 jours';
        countdownSub.textContent = '21 mai – 10 juin 2027';
      }
    }

    const clockVal = document.getElementById('stat-clock-val');
    const clockSub = document.getElementById('stat-clock-sub');
    if (clockVal && tahitiTimeStr) {
      clockVal.textContent = tahitiTimeStr;
      if (clockSub) clockSub.textContent = 'Papeete (Paris ' + parisTimeStr + ')';
    }

    // Global readiness across all 3 checklists
    const totalItems =
      BASE_COUNTS.resa + appState.custom.resa.length +
      BASE_COUNTS.buy  + appState.custom.buy.length +
      BASE_COUNTS.bag  + appState.custom.bag.length;

    const doneCount =
      Object.values(appState.resa).filter(Boolean).length +
      Object.values(appState.buy).filter(Boolean).length +
      Object.values(appState.bag).filter(Boolean).length;

    const pct = totalItems ? Math.round((doneCount / totalItems) * 100) : 0;
    const readyVal = document.getElementById('stat-ready-val');
    const readySub = document.getElementById('stat-ready-sub');
    if (readyVal) readyVal.textContent = pct + ' %';
    if (readySub) readySub.textContent = doneCount + ' / ' + totalItems + ' cochés';

    const scen = BUDGET_SCENARIOS[appState.budgetScenario] || BUDGET_SCENARIOS[1];
    const budVal = document.getElementById('stat-budget-val');
    const budSub = document.getElementById('stat-budget-sub');
    if (budVal) budVal.textContent = fmtEur(scen.total);
    if (budSub) budSub.textContent = 'Scénario ' + appState.budgetScenario + ' (' + (scen.margin >= 0 ? '+' : '−') + Math.abs(scen.margin) + ' € marge)';

    // Nav badges & home overview strip
    const resaTotal = BASE_COUNTS.resa + appState.custom.resa.length;
    const buyTotal  = BASE_COUNTS.buy  + appState.custom.buy.length;
    const bagTotal  = BASE_COUNTS.bag  + appState.custom.bag.length;
    const resaDone  = Object.values(appState.resa).filter(Boolean).length;
    const buyDone   = Object.values(appState.buy).filter(Boolean).length;
    const bagDone   = Object.values(appState.bag).filter(Boolean).length;

    document.querySelectorAll('[data-nav-count="resa"]').forEach(el => { el.textContent = resaDone + '/' + resaTotal; });
    document.querySelectorAll('[data-nav-count="buy"]').forEach(el => { el.textContent = buyDone + '/' + buyTotal; });
    document.querySelectorAll('[data-nav-count="bag"]').forEach(el => { el.textContent = bagDone + '/' + bagTotal; });

    const ovBuy = document.getElementById('ov-buy-txt'), ovBuyBar = document.getElementById('ov-buy-bar');
    if (ovBuy) ovBuy.textContent = buyDone + ' / ' + buyTotal;
    if (ovBuyBar) ovBuyBar.style.width = (buyTotal ? (buyDone / buyTotal * 100) : 0) + '%';

    const ovBag = document.getElementById('ov-bag-txt'), ovBagBar = document.getElementById('ov-bag-bar');
    if (ovBag) ovBag.textContent = bagDone + ' / ' + bagTotal;
    if (ovBagBar) ovBagBar.style.width = (bagTotal ? (bagDone / bagTotal * 100) : 0) + '%';
  }

  // --- Travel Tools Drawer (FX Converter + Sync JSON) ---
  function initToolsDrawer() {
    const toggleBtns = document.querySelectorAll('[data-toggle-tools]');
    const drawer = document.getElementById('tools-drawer');
    const navBtn = document.getElementById('tools-toggle-btn');
    if (!drawer) return;

    toggleBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const willOpen = drawer.hasAttribute('hidden');
        if (willOpen) drawer.removeAttribute('hidden');
        else drawer.setAttribute('hidden', '');
        if (navBtn) navBtn.classList.toggle('open', willOpen);
      });
    });

    const inpEur = document.getElementById('fx-eur');
    const inpXpf = document.getElementById('fx-xpf');
    if (inpEur && inpXpf) {
      inpEur.addEventListener('input', () => {
        const v = parseFloat(inpEur.value);
        inpXpf.value = Number.isFinite(v) ? Math.round(v * XPF_PER_EUR) : '';
      });
      inpXpf.addEventListener('input', () => {
        const v = parseFloat(inpXpf.value);
        inpEur.value = Number.isFinite(v) ? (v / XPF_PER_EUR).toFixed(2) : '';
      });
      document.querySelectorAll('[data-fx-xpf]').forEach(chip => {
        chip.addEventListener('click', () => {
          const xpf = parseFloat(chip.dataset.fxXpf);
          inpXpf.value = Math.round(xpf);
          inpEur.value = (xpf / XPF_PER_EUR).toFixed(2);
        });
      });
    }

    // Export / Import JSON Sync
    const box = document.getElementById('sync-json-box');
    document.getElementById('btn-export-json')?.addEventListener('click', () => {
      const payload = JSON.stringify(appState);
      if (box) {
        box.removeAttribute('hidden');
        box.value = payload;
        box.select();
      }
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(payload).then(() => showToast('Sauvegarde copiée dans le presse-papiers !')).catch(() => showToast('Code prêt ci-dessous : copiez-le.'));
        } else {
          document.execCommand('copy');
          showToast('Sauvegarde copiée !');
        }
      } catch (e) {
        showToast('Code affiché : copiez-le pour synchroniser.');
      }
    });

    document.getElementById('btn-import-toggle')?.addEventListener('click', () => {
      if (!box) return;
      box.removeAttribute('hidden');
      box.placeholder = 'Collez ici le code JSON exporté depuis l’autre appareil puis cliquez sur « Appliquer »…';
      box.focus();
      document.getElementById('btn-import-apply')?.removeAttribute('hidden');
    });

    document.getElementById('btn-import-apply')?.addEventListener('click', () => {
      if (!box || !box.value.trim()) {
        showToast('Collez d’abord une sauvegarde JSON valide.');
        return;
      }
      try {
        const parsed = JSON.parse(box.value.trim());
        if (!parsed || typeof parsed !== 'object') throw new Error('invalid');
        appState.resa = parsed.resa || appState.resa;
        appState.buy  = parsed.buy  || appState.buy;
        appState.bag  = parsed.bag  || appState.bag;
        appState.memos = parsed.memos || appState.memos;
        if (parsed.custom) {
          appState.custom.resa = Array.isArray(parsed.custom.resa) ? parsed.custom.resa : appState.custom.resa;
          appState.custom.buy  = Array.isArray(parsed.custom.buy)  ? parsed.custom.buy  : appState.custom.buy;
          appState.custom.bag  = Array.isArray(parsed.custom.bag)  ? parsed.custom.bag  : appState.custom.bag;
        }
        if (parsed.hotels && typeof parsed.hotels === 'object') appState.hotels = parsed.hotels;
        if ([1, 2, 3].includes(Number(parsed.budgetScenario))) appState.budgetScenario = Number(parsed.budgetScenario);
        if (['A', 'B', 'C'].includes(parsed.diveOption)) appState.diveOption = parsed.diveOption;
        persistFromUserAction();
        renderAll();
        showToast('Synchronisation appliquée avec succès !');
      } catch (e) {
        showToast('Format JSON invalide — vérifiez le texte collé.');
      }
    });
  }

  // --- Checklists, Custom Items, Filters & Memos ---
  const checklistFilters = { resa: 'all', buy: 'all', bag: 'all' };

  function renderCustomItems(kind, containerId, attrName) {
    const host = document.getElementById(containerId);
    if (!host) return;
    host.innerHTML = '';
    const items = appState.custom[kind] || [];
    if (!items.length) {
      host.setAttribute('hidden', '');
      return;
    }
    host.removeAttribute('hidden');
    const title = document.createElement('h3');
    title.className = 'chk-when';
    title.innerHTML = 'Ajouts personnels <span>sur cet appareil</span>';
    host.appendChild(title);

    items.forEach(item => {
      const wrap = document.createElement('div');
      wrap.className = 'chk-item';
      wrap.dataset.itemWrap = item.id;
      const checked = !!appState[kind][item.id];
      const catBadge = item.cat ? '<span class="amt">' + escapeHtml(item.cat) + '</span>' : '';
      wrap.innerHTML =
        '<label class="chk' + (checked ? ' done' : '') + '">' +
          '<input type="checkbox" ' + attrName + '="' + escapeHtml(item.id) + '"' +
          (item.bagGroup ? ' data-bag-group="' + escapeHtml(item.bagGroup) + '"' : '') +
          (checked ? ' checked' : '') + '>' +
          '<span class="box"></span>' +
          '<span class="txt"><b>' + escapeHtml(item.title) + '</b>' +
          (item.note ? '<em>' + escapeHtml(item.note) + '</em>' : '') +
          '</span>' +
          catBadge +
          '<button type="button" class="del-custom" data-del-custom="' + kind + ':' + escapeHtml(item.id) + '" title="Supprimer">✕</button>' +
        '</label>';
      host.appendChild(wrap);
    });
  }

  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function paintChecklist(sectionId, attr, kind, barId, countId) {
    const sec = document.getElementById(sectionId);
    if (!sec) return;
    renderCustomItems(kind, 'custom-' + kind + '-group', attr);

    const boxes = Array.from(sec.querySelectorAll('input[' + attr + ']'));
    let done = 0;
    const mode = checklistFilters[kind] || 'all';

    boxes.forEach(b => {
      const k = b.getAttribute(attr);
      const on = !!appState[kind][k];
      b.checked = on;
      const row = b.closest('.chk');
      if (row) row.classList.toggle('done', on);
      const wrap = b.closest('.chk-item') || row;
      if (wrap) {
        const visible = mode === 'all' || (mode === 'todo' && !on) || (mode === 'done' && on);
        wrap.style.display = visible ? '' : 'none';
      }
      if (on) done++;
    });

    // Hide groups whose items are all filtered out
    sec.querySelectorAll('.chk-group').forEach(grp => {
      const items = Array.from(grp.querySelectorAll('.chk-item'));
      if (!items.length) return;
      const anyVisible = items.some(it => it.style.display !== 'none');
      grp.style.display = anyVisible ? '' : 'none';
    });

    const cEl = document.getElementById(countId);
    const bEl = document.getElementById(barId);
    if (cEl) cEl.textContent = done + ' / ' + boxes.length;
    if (bEl) bEl.style.width = (boxes.length ? (done / boxes.length * 100) : 0) + '%';

    // Bagage sub-meters (Cabine 5 kg / Soute 23 kg / Sac plongée)
    if (kind === 'bag') {
      ['cabine', 'soute', 'plongee'].forEach(cat => {
        const subBoxes = boxes.filter(b => b.dataset.bagGroup === cat);
        const subDone = subBoxes.filter(b => b.checked).length;
        const txt = document.getElementById('bag-sub-' + cat);
        const bar = document.getElementById('bag-bar-' + cat);
        if (txt) txt.textContent = subDone + ' / ' + subBoxes.length;
        if (bar) bar.style.width = (subBoxes.length ? (subDone / subBoxes.length * 100) : 0) + '%';
      });
    }
  }

  function highlightActiveDeadlines() {
    const todayIso = new Date().toISOString().slice(0, 10);
    let highlighted = false;
    document.querySelectorAll('#reserver .chk-group[data-deadline]').forEach(grp => {
      const dl = grp.dataset.deadline;
      const hasUnchecked = Array.from(grp.querySelectorAll('input[data-k]')).some(i => !appState.resa[i.dataset.k]);
      if (!highlighted && hasUnchecked && dl >= todayIso) {
        grp.classList.add('deadline-urgent');
        highlighted = true;
      } else if (hasUnchecked && dl < todayIso) {
        grp.classList.add('deadline-urgent');
      } else {
        grp.classList.remove('deadline-urgent');
      }
    });
  }

  function paintMemos() {
    document.querySelectorAll('[data-memo-preview]').forEach(el => {
      const key = el.dataset.memoPreview;
      const val = (appState.memos[key] || '').trim();
      if (val) {
        el.textContent = val;
        el.removeAttribute('hidden');
      } else {
        el.textContent = '';
        el.setAttribute('hidden', '');
      }
    });
    document.querySelectorAll('[data-memo-input]').forEach(inp => {
      const key = inp.dataset.memoInput;
      if (document.activeElement !== inp) {
        inp.value = appState.memos[key] || '';
      }
    });
  }

  function initChecklistsAndMemos() {
    // Event delegation for checkboxes, custom deletes, and memo toggles
    document.addEventListener('change', (e) => {
      const t = e.target;
      if (!(t instanceof HTMLInputElement)) return;
      if (t.hasAttribute('data-k')) {
        appState.resa[t.getAttribute('data-k')] = t.checked;
        persistFromUserAction();
        renderAll();
      } else if (t.hasAttribute('data-buy')) {
        appState.buy[t.getAttribute('data-buy')] = t.checked;
        persistFromUserAction();
        renderAll();
      } else if (t.hasAttribute('data-bag')) {
        appState.bag[t.getAttribute('data-bag')] = t.checked;
        persistFromUserAction();
        renderAll();
      }
    });

    document.addEventListener('click', (e) => {
      const delBtn = e.target.closest('[data-del-custom]');
      if (delBtn) {
        e.preventDefault();
        e.stopPropagation();
        const [kind, id] = delBtn.dataset.delCustom.split(':');
        if (appState.custom[kind]) {
          appState.custom[kind] = appState.custom[kind].filter(x => x.id !== id);
          delete appState[kind][id];
          persistFromUserAction();
          renderAll();
          showToast('Élément retiré.');
        }
        return;
      }

      const memoBtn = e.target.closest('[data-memo-target]');
      if (memoBtn) {
        const key = memoBtn.dataset.memoTarget;
        const box = document.querySelector('[data-memo-box="' + key + '"]');
        if (box) {
          const open = box.hasAttribute('hidden');
          if (open) {
            box.removeAttribute('hidden');
            box.querySelector('input')?.focus();
          } else {
            box.setAttribute('hidden', '');
          }
        }
        return;
      }

      const filterBtn = e.target.closest('[data-chk-filter]');
      if (filterBtn) {
        const [kind, mode] = filterBtn.dataset.chkFilter.split(':');
        checklistFilters[kind] = mode;
        document.querySelectorAll('[data-chk-filter^="' + kind + ':"]').forEach(b => {
          b.classList.toggle('on', b === filterBtn);
        });
        renderAll();
      }
    });

    document.addEventListener('input', (e) => {
      const inp = e.target;
      if (inp instanceof HTMLInputElement && inp.dataset.memoInput) {
        const key = inp.dataset.memoInput;
        const v = inp.value;
        if (v.trim()) appState.memos[key] = v;
        else delete appState.memos[key];
        persistFromUserAction();
        paintMemos();
      }
    });

    // Custom item forms
    document.querySelectorAll('[data-add-form]').forEach(form => {
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const kind = form.dataset.addForm;
        const titleInp = form.querySelector('[name="title"]');
        const noteInp  = form.querySelector('[name="note"]');
        const catSel   = form.querySelector('[name="bagGroup"]');
        const title = (titleInp?.value || '').trim();
        if (!title) return;
        const id = 'c-' + Date.now().toString(36);
        const entry = {
          id,
          title,
          note: (noteInp?.value || '').trim()
        };
        if (kind === 'bag' && catSel) {
          entry.bagGroup = catSel.value;
          entry.cat = catSel.options[catSel.selectedIndex]?.text || '';
        }
        appState.custom[kind].push(entry);
        if (titleInp) titleInp.value = '';
        if (noteInp) noteInp.value = '';
        persistFromUserAction();
        renderAll();
        showToast('Ajouté à la liste !');
      });
    });

    // Safe two-step reset buttons (no browser confirm())
    document.querySelectorAll('[data-reset-kind]').forEach(btn => {
      let armTimer = null;
      const defaultLabel = btn.textContent;
      btn.addEventListener('click', () => {
        const kind = btn.dataset.resetKind;
        if (!btn.classList.contains('confirming')) {
          btn.classList.add('confirming');
          btn.textContent = 'Confirmer la remise à zéro ?';
          armTimer = setTimeout(() => {
            btn.classList.remove('confirming');
            btn.textContent = defaultLabel;
          }, 3500);
        } else {
          if (armTimer) clearTimeout(armTimer);
          btn.classList.remove('confirming');
          btn.textContent = defaultLabel;
          appState[kind] = {};
          persistFromUserAction();
          renderAll();
          showToast(kind === 'bag' ? 'Sacs décochés pour le prochain changement d’île !' : 'Cases réinitialisées.');
        }
      });
    });
  }

  // --- Interactive Budget & Arbitrages ---
  function paintBudgetAndArbitrages() {
    const scenId = appState.budgetScenario;
    const diveId = appState.diveOption;
    const scen = BUDGET_SCENARIOS[scenId] || BUDGET_SCENARIOS[1];
    const dive = DIVE_OPTIONS[diveId] || DIVE_OPTIONS['B'];

    document.querySelectorAll('[data-set-scenario]').forEach(b => {
      b.classList.toggle('on', Number(b.dataset.setScenario) === scenId);
    });
    document.querySelectorAll('[data-set-dive]').forEach(b => {
      b.classList.toggle('on', b.dataset.setDive === diveId);
    });

    // Highlight active column in budget table (column index 1, 2, or 3)
    const table = document.getElementById('budget-table');
    if (table) {
      table.querySelectorAll('tr').forEach(row => {
        Array.from(row.children).forEach((cell, idx) => {
          cell.classList.toggle('col-active', idx === scenId);
        });
      });
    }

    const elTerrain = document.getElementById('bsum-terrain');
    const elTerrainXpf = document.getElementById('bsum-terrain-xpf');
    const elMargin = document.getElementById('bsum-margin');
    const elMarginDesc = document.getElementById('bsum-margin-desc');
    const elGrand = document.getElementById('bsum-grand');
    const elGrandSub = document.getElementById('bsum-grand-sub');

    const grandTotal = scen.total + PASS_AIR_TAHITI_EUR + dive.cost;
    if (elTerrain) elTerrain.textContent = fmtEur(scen.total);
    if (elTerrainXpf) elTerrainXpf.textContent = '≈ ' + fmtXpf(scen.total) + ' sur place';
    if (elMargin) elMargin.textContent = (scen.margin >= 0 ? '+' : '−') + fmtEur(Math.abs(scen.margin));
    if (elMarginDesc) elMarginDesc.textContent = 'sur l’enveloppe de 10 800 €';
    if (elGrand) elGrand.textContent = fmtEur(grandTotal);
    if (elGrandSub) elGrandSub.textContent = 'Terrain + Pass Fenua 4 îles (1 460 €) + ' + dive.name.split('·')[0].trim() + ' (' + fmtEur(dive.cost) + ')';

    // Reflect active choices inside index.html's "Trois arbitrages" card
    const arbScen = document.getElementById('arb-scen-text');
    const arbDive = document.getElementById('arb-dive-text');
    if (arbScen) arbScen.innerHTML = '<b>' + escapeHtml(scen.name) + ' (' + fmtEur(scen.total) + ')</b> : ' + escapeHtml(scen.desc);
    if (arbDive) arbDive.innerHTML = '<b>' + escapeHtml(dive.name) + '</b> : ' + escapeHtml(dive.detail) + ', soit ' + fmtEur(dive.cost) + ' hors budget terrain.';
  }

  function initBudgetControls() {
    document.addEventListener('click', (e) => {
      const sBtn = e.target.closest('[data-set-scenario]');
      if (sBtn) {
        appState.budgetScenario = Number(sBtn.dataset.setScenario);
        persistFromUserAction();
        renderAll();
        return;
      }
      const dBtn = e.target.closest('[data-set-dive]');
      if (dBtn) {
        appState.diveOption = dBtn.dataset.setDive;
        persistFromUserAction();
        renderAll();
      }
    });
  }

  // --- Itinerary Filtering, Search & Collapse ---
  let activeIslandFilter = 'Tout';
  let activeTagFilter = 'all';
  let activeSearchQuery = '';

  function applyProgrammeFilters() {
    const days = Array.from(document.querySelectorAll('#programme article.day'));
    if (!days.length) return;
    let shown = 0;
    const q = activeSearchQuery.trim().toLowerCase();

    days.forEach(d => {
      const isl = d.dataset.island || '';
      const tags = (d.dataset.tags || '').split(/\s+/);
      const matchIsland = activeIslandFilter === 'Tout' || isl === activeIslandFilter;
      const matchTag = activeTagFilter === 'all' || tags.includes(activeTagFilter);
      const matchQuery = !q || d.textContent.toLowerCase().includes(q);
      const ok = matchIsland && matchTag && matchQuery;
      d.style.display = ok ? '' : 'none';
      if (ok) shown++;
    });

    document.querySelectorAll('#programme .island-chapter').forEach(ch => {
      const anyVis = Array.from(ch.querySelectorAll('article.day')).some(d => d.style.display !== 'none');
      ch.style.display = anyVis ? '' : 'none';
    });
    const cnt = document.getElementById('prog-match-count');
    if (cnt) cnt.textContent = shown + (shown > 1 ? ' jours affichés' : ' jour affiché');
  }

  function setIslandFilter(island, scrollToProgramme) {
    activeIslandFilter = island;
    document.querySelectorAll('#filters button[data-f]').forEach(b => {
      b.classList.toggle('on', b.dataset.f === island);
    });
    applyProgrammeFilters();
    if (scrollToProgramme) {
      document.getElementById('programme')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function initProgrammeControls() {
    document.querySelectorAll('#filters button[data-f]').forEach(b => {
      b.addEventListener('click', () => {
        const f = b.dataset.f;
        setIslandFilter(f, false);
        if (window.__focusMapEscale) {
          window.__focusMapEscale(f === 'Tout' || f === 'Vol retour' ? 'all' : f, false);
        }
      });
    });

    document.querySelectorAll('#tag-filters button[data-tag]').forEach(b => {
      b.addEventListener('click', () => {
        activeTagFilter = b.dataset.tag;
        document.querySelectorAll('#tag-filters button[data-tag]').forEach(x => x.classList.toggle('on', x === b));
        applyProgrammeFilters();
      });
    });

    
    // Moorea 16-Restaurant Opening-Day Filter
    document.querySelectorAll('#moorea-resto-filters button[data-mresto]').forEach(btn => {
      btn.addEventListener('click', () => {
        const tag = btn.dataset.mresto;
        document.querySelectorAll('#moorea-resto-filters button[data-mresto]').forEach(b => b.classList.toggle('on', b === btn));
        document.querySelectorAll('#moorea-resto-table tbody tr').forEach(row => {
          const rtags = (row.dataset.rtags || '').split(/\s+/);
          row.style.display = (tag === 'all' || rtags.includes(tag)) ? '' : 'none';
        });
      });
    });

    const sInp = document.getElementById('prog-search');
    if (sInp) {
      sInp.addEventListener('input', () => {
        activeSearchQuery = sInp.value || '';
        applyProgrammeFilters();
      });
    }

    const collapseAllBtn = document.getElementById('btn-collapse-all');
    if (collapseAllBtn) {
      let allCollapsed = false;
      collapseAllBtn.addEventListener('click', () => {
        allCollapsed = !allCollapsed;
        document.querySelectorAll('#programme article.day').forEach(d => {
          d.classList.toggle('collapsed', allCollapsed);
          const btn = d.querySelector('.day-collapse-btn');
          if (btn) btn.setAttribute('aria-expanded', String(!allCollapsed));
        });
        collapseAllBtn.textContent = allCollapsed ? 'Tout déplier' : 'Titres seuls';
      });
    }

    document.addEventListener('click', (e) => {
      const cBtn = e.target.closest('[data-collapse-day]');
      if (cBtn) {
        const art = cBtn.closest('article.day');
        if (art) {
          const collapsed = art.classList.toggle('collapsed');
          cBtn.setAttribute('aria-expanded', String(!collapsed));
        }
        return;
      }

      const jumpBtn = e.target.closest('[data-jump-island]');
      if (jumpBtn) {
        const isl = jumpBtn.dataset.jumpIsland;
        if (window.__focusMapEscale) window.__focusMapEscale(isl, true);
        setIslandFilter(isl, false);
        const gDr = document.getElementById('global-map-drawer');
        if (gDr && gDr.hasAttribute('hidden')) {
          gDr.removeAttribute('hidden');
          document.getElementById('btn-toggle-global-map')?.classList.add('on');
          if (window.__ldmMap) window.__ldmMap.invalidateSize();
        }
        gDr?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  }

  // --- Quadratic Bezier Curve Helper for Non-Overlapping Map Arcs ---
  function computeCurvedLatLngs(p1, p2, offsetFactor, steps) {
    const lat1 = p1[0], lng1 = p1[1];
    const lat2 = p2[0], lng2 = p2[1];
    const dLat = lat2 - lat1, dLng = lng2 - lng1;
    const midLat = (lat1 + lat2) / 2;
    const midLng = (lng1 + lng2) / 2;
    // Perpendicular normal vector
    const ctrlLat = midLat + (-dLng) * offsetFactor;
    const ctrlLng = midLng + (dLat) * offsetFactor;
    const pts = [];
    const n = steps || 28;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const u = 1 - t;
      const lat = u * u * lat1 + 2 * u * t * ctrlLat + t * t * lat2;
      const lng = u * u * lng1 + 2 * u * t * ctrlLng + t * t * lng2;
      pts.push([lat, lng]);
    }
    return { points: pts, mid: pts[Math.floor(n / 2)] };
  }

  // --- Interactive Polynesia Circuit Map + Day-by-Day Island & Daily Maps ---
  
  // --- Full Trip Mobile Map (.KML) Exporter (6 Islands + Excursions + J1..J21 Routes & Stops) ---
  function buildFullTripKml() {
    const xmlEsc = (str) => String(str || '').replace(/[<>&'"]/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;',"'":'&apos;','"':'&quot;'}[c]));
    const lines = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<kml xmlns="http://www.opengis.net/kml/2.2">',
      '<Document>',
      '  <name>Lune de miel Polynésie 2027 (21 mai – 10 juin)</name>',
      '  <description>Carte mobile hors-ligne : 6 îles principales, boucle aérienne/ferry, excursions phares et itinéraires jour par jour (J1 à J21).</description>',
      '  <Folder><name>1. Les 6 escales &amp; boucle du circuit</name>'
    ];
    ESCALES.forEach(e => {
      lines.push('    <Placemark><name>' + xmlEsc(e.label + ' (' + e.nights + ')') + '</name><description>' + xmlEsc(e.dates + ' — ' + e.highlights) + '</description><Point><coordinates>' + e.lng + ',' + e.lat + ',0</coordinates></Point></Placemark>');
    });
    const loopCoords = ESCALES.concat([ESCALES[0]]).map(e => e.lng + ',' + e.lat + ',0').join(' ');
    lines.push('    <Placemark><name>Boucle complète (Ferry J1 + 5 vols Pass Fenua 4 îles)</name><LineString><tessellate>1</tessellate><coordinates>' + loopCoords + '</coordinates></LineString></Placemark>');
    lines.push('  </Folder>');

    lines.push('  <Folder><name>2. Excursions phares</name>');
    EXCURSION_SPOTS.forEach(sp => {
      lines.push('    <Placemark><name>' + xmlEsc('★ ' + sp.name + ' (' + sp.day + ')') + '</name><description>' + xmlEsc(sp.desc) + '</description><Point><coordinates>' + sp.lng + ',' + sp.lat + ',0</coordinates></Point></Placemark>');
    });
    lines.push('  </Folder>');

    lines.push('  <Folder><name>3. Parcours jour par jour (J1 à J21)</name>');
    DAY_ROUTES.forEach(d => {
      lines.push('    <Folder><name>' + xmlEsc('J' + d.num + ' · ' + d.island + ' — ' + d.title) + '</name>');
      if (d.stops.length > 1) {
        const dayCoords = d.stops.map(st => st.lng + ',' + st.lat + ',0').join(' ');
        lines.push('      <Placemark><name>' + xmlEsc('Tracé J' + d.num + ' (' + d.date + ')') + '</name><LineString><tessellate>1</tessellate><coordinates>' + dayCoords + '</coordinates></LineString></Placemark>');
      }
      d.stops.forEach((st, idx) => {
        lines.push('      <Placemark><name>' + xmlEsc('J' + d.num + ' (' + (idx + 1) + ') · ' + st.name) + '</name><description>' + xmlEsc(d.date + ' · ' + st.time + ' — ' + st.detail) + '</description><Point><coordinates>' + st.lng + ',' + st.lat + ',0</coordinates></Point></Placemark>');
      });
      lines.push('    </Folder>');
    });
    lines.push('  </Folder>');
    lines.push('</Document>');
    lines.push('</kml>');
    return lines.join(String.fromCharCode(10));
  }

  let currentEscaleKey = 'all';
  let currentDayMapId = null; // e.g. 'j2', 'j3' when viewing a specific day on the main map
  const miniMaps = {}; // dayId -> { map, topo, sat, isSat, markers }

  function populateDaySelect() {
    const sel = document.getElementById('day-map-select');
    if (!sel) return;
    let html = '<option value="">🗺️ Carte par jour (J1 à J21)…</option>';
    DAY_ROUTES.forEach(d => {
      html += '<option value="' + d.id + '">J' + d.num + ' · ' + escapeHtml(d.island) + ' (' + escapeHtml(d.stayLabel) + ')</option>';
    });
    sel.innerHTML = html;
    sel.addEventListener('change', () => {
      if (!sel.value) {
        if (window.__focusMapEscale) window.__focusMapEscale('all', true);
      } else {
        if (window.__focusMapDay) window.__focusMapDay(sel.value, true);
      }
    });
  }

  function renderIslandDaysBar(islandKey, activeDayId) {
    const bar = document.getElementById('island-days-bar');
    if (!bar) return;
    if (!islandKey || islandKey === 'all') {
      bar.setAttribute('hidden', '');
      bar.innerHTML = '';
      return;
    }
    const matchingDays = DAY_ROUTES.filter(d => d.island === islandKey);
    if (!matchingDays.length) {
      bar.setAttribute('hidden', '');
      return;
    }
    bar.removeAttribute('hidden');
    let html = '<span class="island-days-lbl">Jours sur place :</span>';
    html += '<button type="button" class="iday-pill' + (!activeDayId ? ' on' : '') + '" data-iday-all="' + escapeHtml(islandKey) + '">Tous (' + matchingDays.length + ' j)</button>';
    matchingDays.forEach(d => {
      const on = activeDayId === d.id ? ' on' : '';
      html += '<button type="button" class="iday-pill' + on + '" data-iday-pick="' + d.id + '">' + escapeHtml(d.shortLabel) + '</button>';
    });
    bar.innerHTML = html;
  }

  function renderEscaleCard(key) {
    const box = document.getElementById('escale-detail-box');
    if (!box) return;
    currentEscaleKey = key;
    currentDayMapId = null;
    const sel = document.getElementById('day-map-select');
    if (sel) sel.value = '';

    document.querySelectorAll('[data-step-escale]').forEach(b => {
      b.classList.toggle('on', b.dataset.stepEscale === key);
    });
    renderIslandDaysBar(key, null);

    if (key === 'all') {
      box.innerHTML =
        '<div class="escale-detail-top">' +
          '<div>' +
            '<div class="escale-meta">Nouveau circuit Société + Tuamotu · 21 mai – 10 juin 2027 (20 nuits / 6 étapes)</div>' +
            '<h3>Îles hautes &amp; atolls : 1 ferry direct J1, 5 vols Pass Fenua 4 îles &amp; 5 nuits à Fakarava</h3>' +
          '</div>' +
          '<button type="button" class="btn-sm primary" data-escale-filter="Tout">Afficher les 21 jours</button>' +
        '</div>' +
        '<div class="escale-grid">' +
          '<div class="escale-box"><b>1 nuit gagnée dès J1</b>Atterrissage 05h30 → ferry direct vers Moorea (4n) : vous économisez 1 déménagement à Papeete et offrez une 5e nuit précieuse à Fakarava !</div>' +
          '<div class="escale-box"><b>Pass Fenua verrouillé bas</b>Sens unique Société (Moorea, Raiatea/Taha’a, Bora Bora) → Tuamotu (Rangiroa, Fakarava) → Tahiti, avec 1er vol le 25 mai (&lt; 1er juin = ~1 460 € à deux).</div>' +
          '<div class="escale-box"><b>Calendrier &amp; sécurité plongée</b>Raiatea et Rangiroa tombent en semaine (perles &amp; cave ouvertes), Bora Bora le dimanche, et J18 sert de journée tampon sans plongée à Fakarava.</div>' +
        '</div>';
      box.style.borderLeftColor = '#0b6f72';
      return;
    }
    const esc = ESCALES.find(x => x.key === key);
    if (!esc) return;
    const islandDays = DAY_ROUTES.filter(d => d.island === key);
    const firstDay = islandDays[0];
    box.style.borderLeftColor = esc.color;
    box.innerHTML =
      '<div class="escale-detail-top">' +
        '<div>' +
          '<div class="escale-meta">' + escapeHtml(esc.dates) + ' · ' + escapeHtml(esc.nights) + ' · ' + escapeHtml(esc.status || '⏳ Provisoire (à détailler)') + '</div>' +
          '<h3>' + escapeHtml(esc.label) + '</h3>' +
        '</div>' +
        '<div class="day-nav-btns">' +
          (firstDay ? '<button type="button" class="btn-sm" data-iday-pick="' + firstDay.id + '">Voir Jour 1 sur l’île →</button>' : '') +
          '<button type="button" class="btn-sm primary" data-escale-filter="' + escapeHtml(esc.key) + '">Filtrer le planning ' + escapeHtml(esc.key) + ' ↓</button>' +
        '</div>' +
      '</div>' +
      '<div class="escale-grid">' +
        '<div class="escale-box"><b>Accès & liaisons</b>' + escapeHtml(esc.transport) + '</div>' +
        '<div class="escale-box"><b>Temps forts prévus</b>' + escapeHtml(esc.highlights) + '</div>' +
        '<div class="escale-box"><b>À garder en tête</b>' + escapeHtml(esc.vigilance) + '</div>' +
      '</div>';
  }

  function renderDayDetailOnMainCard(dayObj) {
    const box = document.getElementById('escale-detail-box');
    if (!box || !dayObj) return;
    currentDayMapId = dayObj.id;
    currentEscaleKey = dayObj.island === 'Vol retour' ? 'Tahiti' : dayObj.island;

    const sel = document.getElementById('day-map-select');
    if (sel) sel.value = dayObj.id;

    document.querySelectorAll('[data-step-escale]').forEach(b => {
      b.classList.toggle('on', b.dataset.stepEscale === currentEscaleKey);
    });
    renderIslandDaysBar(dayObj.island === 'Vol retour' ? null : dayObj.island, dayObj.id);

    const prevId = dayObj.num > 1 ? 'j' + (dayObj.num - 1) : null;
    const nextId = dayObj.num < 21 ? 'j' + (dayObj.num + 1) : null;

    let stopsHtml = '';
    dayObj.stops.forEach((st, idx) => {
      stopsHtml +=
        '<button type="button" class="stop-chip" data-main-stop-idx="' + idx + '">' +
          '<span class="snum" style="background:' + dayObj.color + '">' + (idx + 1) + '</span>' +
          '<span><span class="stime">' + escapeHtml(st.time) + '</span> · <b>' + escapeHtml(st.name) + '</b></span>' +
        '</button>';
    });

    box.style.borderLeftColor = dayObj.color;
    box.innerHTML =
      '<div class="escale-detail-top">' +
        '<div>' +
          '<div class="escale-meta">J' + dayObj.num + ' · ' + escapeHtml(dayObj.date) + ' · ' + escapeHtml(dayObj.stayLabel) + '</div>' +
          '<h3>' + escapeHtml(dayObj.title) + '</h3>' +
        '</div>' +
        '<div class="day-nav-btns">' +
          (prevId ? '<button type="button" class="btn-sm" data-iday-pick="' + prevId + '">← J' + (dayObj.num - 1) + '</button>' : '') +
          (nextId ? '<button type="button" class="btn-sm" data-iday-pick="' + nextId + '">J' + (dayObj.num + 1) + ' →</button>' : '') +
          '<button type="button" class="btn-sm primary" data-scroll-day="' + dayObj.id + '">Fiche horaire J' + dayObj.num + ' ↓</button>' +
        '</div>' +
      '</div>' +
      '<div class="day-stops-strip">' + stopsHtml + '</div>';
  }

  function renderOfflineSvgStops(el, stops, color) {
    let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
    stops.forEach(s => {
      if (s.lat < minLat) minLat = s.lat;
      if (s.lat > maxLat) maxLat = s.lat;
      if (s.lng < minLng) minLng = s.lng;
      if (s.lng > maxLng) maxLng = s.lng;
    });
    const padLat = Math.max((maxLat - minLat) * 0.35, 0.02);
    const padLng = Math.max((maxLng - minLng) * 0.35, 0.03);
    minLat -= padLat; maxLat += padLat; minLng -= padLng; maxLng += padLng;
    const W = 720, H = 260;
    const proj = (lat, lng) => [
      ((lng - minLng) / (maxLng - minLng)) * (W - 120) + 60,
      ((maxLat - lat) / (maxLat - minLat)) * (H - 70) + 35
    ];
    const pts = stops.map(s => proj(s.lat, s.lng));
    let poly = '';
    if (pts.length > 1) {
      const d = pts.map((p, i) => (i === 0 ? 'M' : 'L') + p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ');
      poly = '<path d="' + d + '" fill="none" stroke="' + color + '" stroke-width="3" stroke-dasharray="6 5"/>';
    }
    let nodes = '';
    stops.forEach((s, idx) => {
      const [x, y] = pts[idx];
      nodes +=
        '<g>' +
          '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="12" fill="' + color + '" stroke="#fff" stroke-width="2.5"/>' +
          '<text x="' + x.toFixed(1) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="middle" fill="#fff" font-size="11" font-weight="700">' + (idx + 1) + '</text>' +
          '<text x="' + x.toFixed(1) + '" y="' + (y + 25).toFixed(1) + '" text-anchor="middle" fill="#083b3d" font-size="11" font-weight="700">' + escapeHtml(s.name) + '</text>' +
        '</g>';
    });
    el.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:100%;background:linear-gradient(180deg,#d8eef2,#bfe2e8)">' + poly + nodes + '</svg>';
  }

  function renderOfflineSvgMap(el) {
    const minLng = -152.20, maxLng = -145.00;
    const minLat = -18.10, maxLat = -14.60;
    const W = 860, H = 400;
    const proj = (lat, lng) => [
      ((lng - minLng) / (maxLng - minLng)) * (W - 100) + 50,
      ((maxLat - lat) / (maxLat - minLat)) * (H - 80) + 40
    ];
    let paths = '';
    CIRCUIT_LEGS.forEach(leg => {
      const a = ESCALES[leg.from], b = ESCALES[leg.to];
      const curve = computeCurvedLatLngs([a.lat, a.lng], [b.lat, b.lng], leg.curve, 24);
      const d = curve.points.map((pt, idx) => {
        const [x, y] = proj(pt[0], pt[1]);
        return (idx === 0 ? 'M' : 'L') + x.toFixed(1) + ',' + y.toFixed(1);
      }).join(' ');
      const dash = leg.dash ? ' stroke-dasharray="' + leg.dash + '"' : '';
      paths += '<path d="' + d + '" fill="none" stroke="' + leg.color + '" stroke-width="2.5"' + dash + ' opacity="0.8"/>';
    });
    let circles = '';
    ESCALES.forEach(esc => {
      const [x, y] = proj(esc.lat, esc.lng);
      circles +=
        '<g class="svg-isl" data-svg-escale="' + esc.key + '" style="cursor:pointer">' +
          '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="14" fill="' + esc.color + '" stroke="#fff" stroke-width="2.5"/>' +
          '<text x="' + x.toFixed(1) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="middle" fill="#fff" font-size="12" font-weight="700">' + esc.step + '</text>' +
          '<text x="' + x.toFixed(1) + '" y="' + (y + 28).toFixed(1) + '" text-anchor="middle" fill="#083b3d" font-size="12" font-weight="700">' + esc.key + '</text>' +
        '</g>';
    });
    el.innerHTML =
      '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:100%;background:linear-gradient(180deg,#d8eef2,#bfe2e8)">' +
        paths + circles +
      '</svg>';
    el.querySelectorAll('[data-svg-escale]').forEach(g => {
      g.addEventListener('click', () => {
        renderEscaleCard(g.dataset.svgEscale);
      });
    });
  }

  // Open or toggle an inline Multi-Stop Trajectory Map right inside a Day Card (#j1..#j21)
  function toggleInlineDayMiniMap(dayId) {
    const panel = document.getElementById('daymap-panel-' + dayId);
    const btn = document.querySelector('[data-toggle-daymap="' + dayId + '"]');
    const dayObj = DAY_ROUTE_BY_ID[dayId];
    if (!panel || !dayObj) return;

    const willOpen = panel.hasAttribute('hidden');
    if (!willOpen) {
      panel.setAttribute('hidden', '');
      if (btn) {
        btn.classList.remove('open');
        btn.setAttribute('aria-expanded', 'false');
      }
      return;
    }

    panel.removeAttribute('hidden');
    if (btn) {
      btn.classList.add('open');
      btn.setAttribute('aria-expanded', 'true');
    }

    const stopsHost = document.getElementById('daystops-' + dayId);
    if (stopsHost && !stopsHost.children.length) {
      dayObj.stops.forEach((st, idx) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'stop-chip' + (idx === 0 ? ' active' : '');
        chip.innerHTML =
          '<span class="snum" style="background:' + dayObj.color + '">' + (idx + 1) + '</span>' +
          '<span><span class="stime">' + escapeHtml(st.time) + '</span> · <b>' + escapeHtml(st.name) + '</b></span>';
        chip.addEventListener('click', () => {
          stopsHost.querySelectorAll('.stop-chip').forEach(c => c.classList.remove('active'));
          chip.classList.add('active');
          const inst = miniMaps[dayId];
          if (inst && inst.map) {
            inst.map.flyTo([st.lat, st.lng], 14, { duration: 0.45 });
            if (inst.markers[idx]) inst.markers[idx].openPopup();
          }
        });
        stopsHost.appendChild(chip);
      });
    }

    const mapEl = document.getElementById('daymap-' + dayId);
    if (!mapEl) return;

    if (!navigator.onLine || !window.L) {
      renderOfflineSvgStops(mapEl, dayObj.stops, dayObj.color);
      return;
    }

    if (!miniMaps[dayId]) {
      const m = L.map(mapEl, { scrollWheelZoom: false, zoomControl: true });
      const sImg = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 17 });
      const sLbl = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', { maxZoom: 17 });
      const satG = L.layerGroup([sImg, sLbl]).addTo(m);
      const strG = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 17 });

      const coords = dayObj.stops.map(st => [st.lat, st.lng]);
      if (coords.length > 1) {
        L.polyline(coords, { color: '#ffffff', weight: 6, opacity: 0.9 }).addTo(m);
        L.polyline(coords, { color: dayObj.color, weight: 3.6, opacity: 0.96, dashArray: '7 5' }).addTo(m);
      }

      const markers = dayObj.stops.map((st, idx) => {
        const ic = L.divIcon({
          className: '',
          html:
            '<div class="dstop-node ' + (st.dir || '') + '" style="--stop-color:' + dayObj.color + '">' +
              '<span class="dstop-dot">' + (idx + 1) + '</span>' +
              '<span class="dstop-tag">' + escapeHtml(st.time) + ' · ' + escapeHtml(st.name) + '</span>' +
            '</div>',
          iconSize: [24, 24],
          iconAnchor: [12, 12]
        });
        return L.marker([st.lat, st.lng], { icon: ic })
          .bindPopup('<b>' + (idx + 1) + '. ' + escapeHtml(st.name) + ' (' + escapeHtml(st.time) + ')</b><br>' + escapeHtml(st.detail))
          .addTo(m);
      });

      if (coords.length === 1) m.setView(coords[0], 13);
      else m.fitBounds(L.latLngBounds(coords), { padding: [46, 46], maxZoom: 13 });

      miniMaps[dayId] = { map: m, satG, strG, isSat: true, markers };
      setTimeout(() => m.invalidateSize(), 120);
    } else if (miniMaps[dayId].map) {
      setTimeout(() => miniMaps[dayId].map.invalidateSize(), 80);
    }
  }

  function initMap() {
    const el = document.getElementById('map');
    if (!el) return;
    populateDaySelect();
    renderEscaleCard('all');

    // Downloadable mobile map (.KML) with 6 islands, excursions & 21 daily routes
    document.getElementById('btn-download-kml')?.addEventListener('click', (ev) => {
      if (!IS_CANVAS && ev.currentTarget && ev.currentTarget.tagName === 'A') {
        showToast('Téléchargement de la carte mobile (.KML) lancé !');
        return;
      }
      ev.preventDefault();
      const kml = buildFullTripKml();
      const blob = new Blob([kml], { type: 'application/vnd.google-earth.kml+xml' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'lune-de-miel-polynesie-2027.kml';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('Carte mobile (.KML) téléchargée pour votre téléphone !');
    });

    let mainDayStopMarkers = [];

    document.addEventListener('click', (e) => {
      const toggleDmap = e.target.closest('[data-toggle-daymap]');
      if (toggleDmap) {
        toggleInlineDayMiniMap(toggleDmap.dataset.toggleDaymap);
        return;
      }

      const satToggle = e.target.closest('[data-minimap-sat]');
      if (satToggle) {
        const dayId = satToggle.dataset.minimapSat;
        const inst = miniMaps[dayId];
        if (inst && inst.map) {
          inst.isSat = !inst.isSat;
          satToggle.classList.toggle('on', !inst.isSat);
          satToggle.textContent = inst.isSat ? 'Carte & Relief' : 'Satellite & Lagons';
          if (inst.isSat) {
            if (inst.map.hasLayer(inst.strG)) inst.map.removeLayer(inst.strG);
            inst.satG.addTo(inst.map);
          } else {
            if (inst.map.hasLayer(inst.satG)) inst.map.removeLayer(inst.satG);
            inst.strG.addTo(inst.map);
          }
        }
        return;
      }

      const focusBig = e.target.closest('[data-focus-daymap]');
      if (focusBig && window.__focusMapDay) {
        const gDrawer = document.getElementById('global-map-drawer');
        if (gDrawer && gDrawer.hasAttribute('hidden')) {
          gDrawer.removeAttribute('hidden');
          document.getElementById('btn-toggle-global-map')?.classList.add('on');
          if (window.__ldmMap) window.__ldmMap.invalidateSize();
        }
        setTimeout(() => {
          window.__focusMapDay(focusBig.dataset.focusDaymap, true);
          gDrawer?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 60);
        return;
      }

      const stepBtn = e.target.closest('[data-step-escale]');
      if (stepBtn && window.__focusMapEscale) {
        window.__focusMapEscale(stepBtn.dataset.stepEscale, true);
        return;
      }

      const idayPick = e.target.closest('[data-iday-pick]');
      if (idayPick && window.__focusMapDay) {
        window.__focusMapDay(idayPick.dataset.idayPick, true);
        return;
      }

      const idayAll = e.target.closest('[data-iday-all]');
      if (idayAll && window.__focusMapEscale) {
        window.__focusMapEscale(idayAll.dataset.idayAll, true);
        return;
      }

      const mainStop = e.target.closest('[data-main-stop-idx]');
      if (mainStop) {
        const idx = Number(mainStop.dataset.mainStopIdx);
        document.querySelectorAll('[data-main-stop-idx]').forEach(c => c.classList.toggle('active', c === mainStop));
        if (window.__ldmMap && mainDayStopMarkers[idx]) {
          window.__ldmMap.flyTo(mainDayStopMarkers[idx].getLatLng(), 14, { duration: 0.45 });
          mainDayStopMarkers[idx].openPopup();
        }
        return;
      }

      const scrollDay = e.target.closest('[data-scroll-day]');
      if (scrollDay) {
        const targetId = scrollDay.dataset.scrollDay;
        setIslandFilter('Tout', false);
        const card = document.getElementById(targetId);
        if (card) {
          card.classList.remove('collapsed');
          card.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        return;
      }

      const fBtn = e.target.closest('[data-escale-filter]');
      if (fBtn) {
        setIslandFilter(fBtn.dataset.escaleFilter, true);
      }
    });

    if (!window.L) {
      renderOfflineSvgMap(el);
      window.__focusMapEscale = (key) => {
        renderEscaleCard(key);
        if (key === 'all') renderOfflineSvgMap(el);
        else {
          const spots = [];
          DAY_ROUTES.filter(d => d.island === key).forEach(d => d.stops.forEach(st => spots.push(st)));
          if (spots.length) renderOfflineSvgStops(el, spots, '#0b6f72');
        }
      };
      window.__focusMapDay = (dayId) => {
        const d = DAY_ROUTE_BY_ID[dayId];
        if (!d) return;
        renderDayDetailOnMainCard(d);
        renderOfflineSvgStops(el, d.stops, d.color);
      };
      return;
    }

    const map = L.map(el, { scrollWheelZoom: false, zoomControl: true });
    window.__ldmMap = map;

    const topoLayer = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 17, attribution: '© Esri' }
    );
    const satImagery = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 17, attribution: 'Imagery © Esri' }
    );
    const satLabels = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 17 }
    );
    const satLayer = L.layerGroup([satImagery, satLabels]);
    satLayer.addTo(map);

    function syncZoomClass() {
      el.classList.toggle('zoom-low', map.getZoom() < 9);
    }
    map.on('zoomend', syncZoomClass);

    const boundsCoords = ESCALES.map(e => [e.lat, e.lng]).concat(EXCURSION_SPOTS.map(s => [s.lat, s.lng]));
    const fullBounds = L.latLngBounds(boundsCoords);
    let mapFittedOnce = el.offsetWidth > 0 && el.offsetHeight > 0;
    if (mapFittedOnce) {
      map.fitBounds(fullBounds, { paddingTopLeft: [115, 58], paddingBottomRight: [120, 52] });
    }
    window.__ldmEnsureFitted = function() {
      if (!mapFittedOnce && el.offsetWidth > 0 && el.offsetHeight > 0) {
        mapFittedOnce = true;
        if (!currentDayMapId && currentEscaleKey === 'all') {
          map.fitBounds(fullBounds, { paddingTopLeft: [115, 58], paddingBottomRight: [120, 52] });
        }
      }
      syncZoomClass();
    };
    syncZoomClass();

    // Archipelago layers
    const legsGroup = L.layerGroup().addTo(map);
    CIRCUIT_LEGS.forEach(leg => {
      const a = ESCALES[leg.from], b = ESCALES[leg.to];
      const curve = computeCurvedLatLngs([a.lat, a.lng], [b.lat, b.lng], leg.curve, 32);
      L.polyline(curve.points, {
        color: leg.color,
        weight: leg.mode === 'ferry' ? 3.2 : 2.3,
        opacity: 0.85,
        dashArray: leg.dash || null
      }).bindTooltip(leg.label, { sticky: true }).addTo(legsGroup);

      const badgeIcon = L.divIcon({
        className: '',
        html: '<span class="leg-badge ' + leg.mode + '">' + leg.badge + '</span>',
        iconSize: [0, 0],
        iconAnchor: [0, 0]
      });
      L.marker(curve.mid, { icon: badgeIcon, interactive: true })
        .bindTooltip(leg.label)
        .addTo(legsGroup);
    });

    const excursionsGroup = L.layerGroup().addTo(map);
    EXCURSION_SPOTS.forEach(sp => {
      if (sp.fromLat !== null) {
        L.polyline([[sp.fromLat, sp.fromLng], [sp.lat, sp.lng]], {
          color: '#e07a5f',
          weight: 1.8,
          opacity: 0.78,
          dashArray: '3 5'
        }).addTo(excursionsGroup);
      }
      const spIcon = L.divIcon({
        className: '',
        html: '<span class="spot-dot">★<span class="spot-txt"> ' + sp.name + ' (' + sp.day + ')</span></span>',
        iconSize: [20, 20],
        iconAnchor: [10, 10]
      });
      L.marker([sp.lat, sp.lng], { icon: spIcon })
        .bindTooltip('<b>★ ' + sp.name + ' (' + sp.day + ')</b> — ' + sp.desc)
        .bindPopup('<b>' + sp.name + ' (' + sp.day + ')</b><br>' + sp.desc)
        .addTo(excursionsGroup);
    });

    const islandsGroup = L.layerGroup().addTo(map);
    ESCALES.forEach(esc => {
      const icon = L.divIcon({
        className: '',
        html:
          '<div class="isl-node ' + esc.labelDir + '" data-pin-key="' + esc.key + '" style="--pin-color:' + esc.color + '">' +
            '<span class="isl-dot">' + esc.step + '</span>' +
            '<span class="isl-tag"><span class="lbl">' + esc.key + '</span><span class="nts">' + esc.nights.replace(' nuits', 'n') + '</span></span>' +
          '</div>',
        iconSize: [26, 26],
        iconAnchor: [13, 13]
      });
      L.marker([esc.lat, esc.lng], { icon })
        .addTo(islandsGroup)
        .on('click', () => {
          window.__focusMapEscale(esc.key, true);
        });
    });

    // Dedicated LayerGroup for Island Multi-Day Spots or Single-Day Itinerary
    const dailyFocusGroup = L.layerGroup().addTo(map);
    let showExc = true;

    function restoreArchipelagoLayers(visible) {
      if (visible) {
        if (!map.hasLayer(legsGroup)) legsGroup.addTo(map);
        if (!map.hasLayer(islandsGroup)) islandsGroup.addTo(map);
        if (showExc && !map.hasLayer(excursionsGroup)) excursionsGroup.addTo(map);
      } else {
        if (map.hasLayer(legsGroup)) map.removeLayer(legsGroup);
        if (map.hasLayer(islandsGroup)) map.removeLayer(islandsGroup);
        if (map.hasLayer(excursionsGroup)) map.removeLayer(excursionsGroup);
      }
    }

    function drawIslandAllDaysSpots(islandKey) {
      dailyFocusGroup.clearLayers();
      mainDayStopMarkers = [];
      const matchingDays = DAY_ROUTES.filter(d => d.island === islandKey);
      if (!matchingDays.length) return null;
      const esc = ESCALES.find(e => e.key === islandKey);
      const color = esc ? esc.color : '#0b6f72';
      const seen = {};
      const boundsPts = [];

      matchingDays.forEach((d, dIdx) => {
        const localDayTag = 'J' + (dIdx + 1) + '/' + matchingDays.length;
        d.stops.forEach((st) => {
          // Skip departure airports/ports located on the previous island when framing a specific destination island
          if (islandKey === 'Moorea' && st.lng > -149.68) return;
          if (esc && Math.hypot(st.lat - esc.lat, st.lng - esc.lng) > 0.85) return;
          const coordKey = st.lat.toFixed(4) + ',' + st.lng.toFixed(4);
          boundsPts.push([st.lat, st.lng]);
          if (seen[coordKey]) {
            seen[coordKey].days.push('J' + d.num);
            return;
          }
          seen[coordKey] = { st, days: ['J' + d.num], localDayTag, dayId: d.id };
        });
      });

      Object.values(seen).forEach((entry) => {
        const st = entry.st;
        const badgeTxt = entry.days.join('·');
        const ic = L.divIcon({
          className: '',
          html:
            '<div class="dstop-node ' + (st.dir || '') + '" style="--stop-color:' + color + '">' +
              '<span class="dstop-dot" style="font-size:10px">' + badgeTxt + '</span>' +
              '<span class="dstop-tag">' + escapeHtml(st.name) + '</span>' +
            '</div>',
          iconSize: [24, 24],
          iconAnchor: [12, 12]
        });
        L.marker([st.lat, st.lng], { icon: ic })
          .bindPopup(
            '<b>' + escapeHtml(st.name) + ' (' + badgeTxt + ')</b><br>' +
            escapeHtml(st.detail) +
            '<br><button type="button" class="icard-action" data-iday-pick="' + entry.dayId + '">Isoler le trajet de cette journée →</button>'
          )
          .addTo(dailyFocusGroup);
      });

      return boundsPts.length ? L.latLngBounds(boundsPts) : null;
    }

    // Basemap & Excursions toggles
    document.querySelectorAll('[data-map-base]').forEach(btn => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.mapBase;
        document.querySelectorAll('[data-map-base]').forEach(b => b.classList.toggle('on', b === btn));
        if (mode === 'sat') {
          if (map.hasLayer(topoLayer)) map.removeLayer(topoLayer);
          satLayer.addTo(map);
        } else {
          if (map.hasLayer(satLayer)) map.removeLayer(satLayer);
          satLayer.addTo(map);
        }
      });
    });

    const btnExc = document.getElementById('btn-toggle-excursions');
    if (btnExc) {
      btnExc.addEventListener('click', () => {
        showExc = !showExc;
        btnExc.classList.toggle('on', showExc);
        if (!currentDayMapId && currentEscaleKey === 'all') {
          if (showExc) excursionsGroup.addTo(map);
          else map.removeLayer(excursionsGroup);
        }
      });
    }

    window.__focusMapEscale = function(key, zoomMap) {
      renderEscaleCard(key);
      dailyFocusGroup.clearLayers();
      mainDayStopMarkers = [];

      if (key === 'all') {
        restoreArchipelagoLayers(true);
        document.querySelectorAll('.isl-node').forEach(p => p.classList.remove('active'));
        if (zoomMap) {
          map.fitBounds(fullBounds, { paddingTopLeft: [115, 58], paddingBottomRight: [120, 52] });
        }
        return;
      }

      restoreArchipelagoLayers(false);
      const islBounds = drawIslandAllDaysSpots(key);
      if (zoomMap) {
        if (islBounds && islBounds.isValid()) {
          map.fitBounds(islBounds, { padding: [55, 55], maxZoom: 12 });
        } else {
          const esc = ESCALES.find(x => x.key === key);
          if (esc) map.flyTo([esc.lat, esc.lng], esc.zoom, { duration: 0.65 });
        }
      }
    };

    window.__focusMapDay = function(dayId, zoomMap) {
      const dayObj = DAY_ROUTE_BY_ID[dayId];
      if (!dayObj) return;
      renderDayDetailOnMainCard(dayObj);
      restoreArchipelagoLayers(false);
      dailyFocusGroup.clearLayers();
      mainDayStopMarkers = [];

      const coords = dayObj.stops.map(st => [st.lat, st.lng]);
      if (coords.length > 1) {
        L.polyline(coords, { color: '#ffffff', weight: 6.5, opacity: 0.92 }).addTo(dailyFocusGroup);
        L.polyline(coords, { color: dayObj.color, weight: 3.8, opacity: 0.98, dashArray: '8 6' }).addTo(dailyFocusGroup);
      }

      mainDayStopMarkers = dayObj.stops.map((st, idx) => {
        const ic = L.divIcon({
          className: '',
          html:
            '<div class="dstop-node ' + (st.dir || '') + '" style="--stop-color:' + dayObj.color + '">' +
              '<span class="dstop-dot">' + (idx + 1) + '</span>' +
              '<span class="dstop-tag">' + escapeHtml(st.time) + ' · ' + escapeHtml(st.name) + '</span>' +
            '</div>',
          iconSize: [24, 24],
          iconAnchor: [12, 12]
        });
        return L.marker([st.lat, st.lng], { icon: ic })
          .bindPopup('<b>' + (idx + 1) + '. ' + escapeHtml(st.name) + ' (' + escapeHtml(st.time) + ')</b><br>' + escapeHtml(st.detail))
          .addTo(dailyFocusGroup);
      });

      if (zoomMap) {
        if (coords.length === 1) {
          map.flyTo(coords[0], 13, { duration: 0.6 });
        } else {
          map.fitBounds(L.latLngBounds(coords), { padding: [65, 65], maxZoom: 13 });
        }
      }
    };

    setTimeout(() => map.invalidateSize(), 350);
  }

  // --- In-Page Tab Switching (Used in Single-File Canvas Preview) ---
  function setActiveTab(tabId, fromUser) {
    const views = document.querySelectorAll('[data-tab-view]');
    if (!views.length) return;
    appState.activeTab = tabId;
    views.forEach(v => {
      if (v.dataset.tabView === tabId) v.removeAttribute('hidden');
      else v.setAttribute('hidden', '');
    });
    document.querySelectorAll('[data-switch-tab]').forEach(btn => {
      if (btn.classList.contains('nav-link')) {
        btn.classList.toggle('active', btn.dataset.switchTab === tabId);
      }
    });
    const titles = {
      programme: { h1: 'Itinéraire B2 & Programme (4-3-2-4-5-2)', sub: 'Maxime & Elise · 20 nuits, 6/6 hôtels réservés, zéro split intra-île, vols Air Tahiti et jours d’ouverture vérifiés.' },
      hotels:    { h1: 'Hébergements : Réservé vs Options B', sub: '6/6 confirmés Booking (7 551,71 € bruts) — comparez vos réservations aux Options B avec cartes et échéances d’annulation.' },
      reserver:  { h1: 'Prochaines étapes & Réservations', sub: '1. Maintenant (attente Air Tahiti & CityExplorer) · 2. Dès vols confirmés · 3. Mars–avril 2027 (plongée PADI).' },
      savoir:    { h1: 'Budget, Espèces XPF & Carte LCL', sub: 'Compteurs B2 réels, 1 085,51 € (~129 536 XPF) d’espèces à retirer, option LCL CityExplorer et conseils pratiques.' },
      bagage:    { h1: 'Check-list bagage', sub: 'Sac souple 23 kg soute, 5 kg cabine, solaires La Rosée, gourdes filtrantes et kit PMT.' }
    };
    const meta = titles[tabId];
    if (meta) {
      const h1 = document.getElementById('hero-title');
      const sub = document.getElementById('hero-sub');
      if (h1) h1.textContent = meta.h1;
      if (sub) sub.textContent = meta.sub;
    }
    if (tabId === 'programme' && window.__ldmMap) {
      setTimeout(() => {
        const dr = document.getElementById('global-map-drawer');
        if (dr && !dr.hasAttribute('hidden')) {
          window.__ldmMap.invalidateSize();
          if (window.__ldmEnsureFitted) window.__ldmEnsureFitted();
        }
      }, 120);
    }
    if (tabId === 'hotels' && typeof refreshAllHotelMaps === 'function') {
      setTimeout(() => refreshAllHotelMaps(false), 120);
    }
    if (fromUser) {
      persistFromUserAction();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  function initTabsIfSinglePage() {
    const views = document.querySelectorAll('[data-tab-view]');
    if (!views.length) return;
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-switch-tab]');
      if (btn) {
        e.preventDefault();
        setActiveTab(btn.dataset.switchTab, true);
      }
    });
    setActiveTab(appState.activeTab || 'programme', false);
  }

  // --- Hero Quick-Jump Stats Clicks ---
  function initStatShortcuts() {
    document.getElementById('stat-countdown')?.addEventListener('click', () => {
      const todayEl = document.querySelector('.day.is-today');
      if (IS_CANVAS) {
        setActiveTab('programme', true);
        setTimeout(() => {
          (todayEl || document.getElementById('programme'))?.scrollIntoView({ behavior: 'smooth' });
        }, 120);
      } else if (document.getElementById('programme')) {
        (todayEl || document.getElementById('programme'))?.scrollIntoView({ behavior: 'smooth' });
      } else {
        window.location.href = 'programme.html#programme';
      }
    });

    document.getElementById('stat-budget')?.addEventListener('click', () => {
      if (IS_CANVAS) {
        setActiveTab('savoir', true);
        setTimeout(() => document.getElementById('budget')?.scrollIntoView({ behavior: 'smooth' }), 120);
      } else if (document.getElementById('budget')) {
        document.getElementById('budget')?.scrollIntoView({ behavior: 'smooth' });
      } else {
        window.location.href = 'savoir.html#budget';
      }
    });
  }


  // --- Grounded B2 Confirmed Bookings + Option B Comparison Cards & Island Maps (v11 Dec 23, 2026) ---
  const BOOKING_BRUT_B2 = 7551.71;
  const PEARL_BOAT_2027 = 174.30; // 20 800 XPF A/R à deux (5 200 XPF/adulte/trajet dès 01/04/2027)
  const PEARL_TAX_2027  = 50.28;  // 6 000 XPF éventuels (5★ Bora, 2 pers × 2 nuits)

  const HOTEL_STAGE_BY_ISLAND = {
    'Moorea': 'moorea',
    'Raiatea': 'raiatea',
    'Bora Bora': 'borabora',
    'Rangiroa': 'rangiroa',
    'Fakarava': 'fakarava',
    'Tahiti': 'tahiti_retour'
  };

  let hotelViewMode = 'compare';   // 'compare' = Réservé vs Options B; 'booked_only' = Plan réservé seul
  let hotelIslandFilter = 'all';   // 'all' or stage.id ('moorea', 'raiatea', 'borabora', 'rangiroa', 'fakarava', 'tahiti_retour')
  const hotelMapRegistry = {};

  function fmtEurExact(n) {
    return Number(n).toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
  }

  function copyTextToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => showToast('Code « ' + text + ' » copié !'),
        () => fallbackCopy(text)
      );
    } else {
      fallbackCopy(text);
    }
  }
  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); showToast('Code « ' + text + ' » copié !'); }
    catch (e) { showToast('Code : ' + text); }
    document.body.removeChild(ta);
  }

  const HOTEL_STAGES = [
    {
      id: 'moorea',
      shortNav: '1 · Moorea (4n)',
      step: 'Île 1 · Ven. 21 → Mar. 25 mai 2027 (4 nuits)',
      title: 'Moorea — Eco Lodge Village Temanoha (Réservé) vs Fare Tiaia',
      nights: 4,
      pillClass: 'moorea',
      islandStatus: '✓ Réservé · 579,90 € (annul. 21 avr.)',
      defaultStatus: 'booked',
      defaultCost: 579.90,
      defaultOpt: 'moo_temanoha',
      defaultRef: 'Confirmé Booking (579,90 €, annul. avant le 21 avr. 2027) · Confirmer créneau check-in 11h–13h à Poema (+689 87 21 55 92).',
      advice: 'Eau potable en partie seulement à Moorea. Note : Fare Oaoa Haapiti (1 287 €) portait sur 5 nuits et n’est plus compatible avec l’itinéraire B2 (4 nuits).',
      landmarks: [
        { name: '⛴️ Ferry Vaiare', lat: -17.52000, lng: -149.77879 },
        { name: '✈️ Aéroport Temae', lat: -17.48984, lng: -149.76134 },
        { name: '🪸 Coral Gardeners', lat: -17.48950, lng: -149.81880 },
        { name: '🍽️ Coco Beach (Motu)', lat: -17.49204, lng: -149.90562 }
      ],
      options: [
        {
          id: 'moo_temanoha',
          isBookedPrimary: true,
          roleBadge: '✓ RÉSERVÉ · Confirmée Booking · Annulable',
          roleClass: 'booked',
          num: '✓',
          pinLabel: '✓ Temanoha (579,90 €)',
          lat: -17.51863,
          lng: -149.82193,
          labelDir: 'dir-bottom',
          name: 'Eco Lodge Village Temanoha',
          zone: 'Vallée de Paopao · Contact Poema : WhatsApp +689 87 21 55 92',
          price: '579,90 €',
          deltaTxt: 'Base B2 réservée',
          deltaClass: 'neutral',
          estTotal: 579.90,
          alerts: [
            { cls: 'cxl', txt: '🛡️ Annul. gratuite avant le 21 avr. 2027 (J-30)' }
          ],
          promos: [
            { label: 'Avis (−10 à −20 %)', code: 'TEMANOHA24' },
            { label: 'Hertz (−15 %)', code: 'TEMANOHA' },
            { label: 'Coral Gardeners (−1 000 XPF/p)', code: 'TEMA10' }
          ],
          specs: ['🏡 Bungalow 45 m² (1 canapé-lit)', '🌿 Vallée · Tout véhicule', '🌬️ Sans clim ni plage', '🕚 Check-in 11h–13h / 17h–19h · Out 10h'],
          pro: 'Extras maison sur place : PDJ 1 500 XPF/pers./j (~12,57 €, réserver la veille) · Dîner plat+dessert à 19h à 2 800 XPF/pers. (~23,46 €, avant 11h).',
          con: 'Eau potable en partie seulement ; voiture indispensable (codes promo Avis/Hertz ci-dessus).'
        },
        {
          id: 'moo_tiaia',
          isBookedPrimary: false,
          roleBadge: 'Option B — Plage & Clim',
          roleClass: 'optb',
          num: 'B',
          pinLabel: 'B · Fare Tiaia (1 288 € · +708 €)',
          lat: -17.47583,
          lng: -149.77526,
          labelDir: 'dir-left',
          name: 'Fare Tiaia Beach (Bungalow Tropical Poeiti)',
          zone: 'Domaine privé Motu Tiaia (~2 km aéroport · ~5 km quai ferries)',
          price: '1 288,00 €',
          deltaTxt: '+708,10 € bruts',
          deltaClass: 'plus',
          estTotal: 1288.00,
          alerts: [
            { cls: 'strict', txt: '🚨 Direct : acompte 50 % & pénalités dès J-90 (~20 févr. 2027)' }
          ],
          specs: ['🏖️ Plage sable blanc privée', '❄️ Climatisation', '🚲 Vélos, kayaks & paddles incl.', '🍳 Cuisine partagée'],
          pro: 'Pieds dans le sable avec clim et équipements nautiques gratuits tout près du ferry et de l’aéroport.',
          con: 'PDJ en sus (2 500 XPF/adulte ≈ ~168 €), caution 10 000 XPF (~84 €), taxe 2027 (~40 €), pénalités directes 30 % J-90..J-61 / 60 % J-60..J-31 / 100 % ≤30 j.'
        }
      ]
    },
    {
      id: 'raiatea',
      shortNav: '2 · Raiatea (3n)',
      step: 'Île 2 · Mar. 25 → Ven. 28 mai 2027 (3 nuits)',
      title: 'Raiatea — Raiatea sur Mer (Réservé) vs 3 Options B',
      nights: 3,
      pillClass: 'raiatea',
      islandStatus: '✓ Réservé · 569,30 € (ESPÈCES · annul. 11 mai)',
      defaultStatus: 'booked',
      defaultCost: 569.30,
      defaultOpt: 'rai_surmer',
      defaultRef: 'Confirmé Booking sans CB (569,30 € ≈ 67 936 XPF en ESPÈCES UNIQUEMENT, annul. avant le 11 mai 2027).',
      advice: 'Sunset Beach Motel était complet le 25 mai (non retenu). Voiture indispensable depuis Opoa (~35–45 min d’Uturoa).',
      landmarks: [
        { name: '✈️ Aéroport Raiatea', lat: -16.72520, lng: -151.46682 },
        { name: '⛴️ Quai Uturoa (Taha’a)', lat: -16.73330, lng: -151.43330 },
        { name: '🏛️ Marae Taputapuatea', lat: -16.84140, lng: -151.37240 },
        { name: '🌿 Vallée Vanille (Taha’a)', lat: -16.62472, lng: -151.45972 }
      ],
      options: [
        {
          id: 'rai_surmer',
          isBookedPrimary: true,
          roleBadge: '✓ RÉSERVÉ · Confirmée Booking · Annulable',
          roleClass: 'booked',
          num: '✓',
          pinLabel: '✓ Raiatea sur Mer (569,30 €)',
          lat: -16.84985,
          lng: -151.36210,
          labelDir: 'dir-bottom',
          name: 'Raiatea sur Mer (Bungalow Côté Plage)',
          zone: 'Secteur Opoa · PK 35,5 côte est/sud-est · Note 9,7/10 Booking',
          price: '569,30 €',
          deltaTxt: '~67 936 XPF espèces',
          deltaClass: 'neutral',
          estTotal: 569.30,
          alerts: [
            { cls: 'cash', txt: '💵 ESPÈCES UNIQUEMENT (~67 936 XPF)' },
            { cls: 'cxl', txt: '🛡️ Annul. gratuite avant le 11 mai 2027 (J-14)' }
          ],
          specs: ['🏖️ Bungalow Côté Plage 55 m²', '⭐ 9,7/10 Booking', '💳 Sans carte requise à la résa', '🚗 Voiture indispensable'],
          pro: 'Grand bungalow de 55 m² directement côté plage privée au calme, à deux pas du Marae Taputapuatea et de Vairua Perles.',
          con: 'À ~35–45 min de route d’Uturoa (prévoir le temps de trajet le jeudi 27 matin pour l’excursion Taha’a de 8h15).'
        },
        {
          id: 'rai_oviri',
          isBookedPrimary: false,
          roleBadge: 'Option B1 — Zéro prépaiement',
          roleClass: 'optb',
          num: 'B1',
          pinLabel: 'B1 · Fare Oviri (571 € · +1,70 €)',
          lat: -16.84766,
          lng: -151.36059,
          labelDir: 'dir-right',
          name: 'Fare Oviri Lodge',
          zone: 'Opoa · PK 35,2 côté mer (voisin immédiat)',
          price: '571,00 €',
          deltaTxt: '+1,70 €',
          deltaClass: 'plus',
          estTotal: 571.00,
          alerts: [],
          specs: ['🏖️ Plage privée', '🛶 Kayaks', '💳 Zéro prépaiement', '📐 Plus petit que 55 m²'],
          pro: 'Même secteur calme d’Opoa avec plage privée, kayaks et aucun prépaiement.',
          con: 'Logement plus petit que le Bungalow Côté Plage 55 m² de Raiatea sur Mer.'
        },
        {
          id: 'rai_anapa',
          isBookedPrimary: false,
          roleBadge: 'Option B2 — Piscine privée',
          roleClass: 'optb',
          num: 'B2',
          pinLabel: 'B2 · Villa Anapa (757 € · +188 €)',
          lat: -16.75820,
          lng: -151.43450,
          labelDir: 'dir-right',
          name: 'Villa Anapa',
          zone: 'PK 3,5 près d’Uturoa (accès colline)',
          price: '757,00 €',
          deltaTxt: '+187,70 €',
          deltaClass: 'plus',
          estTotal: 757.00,
          alerts: [],
          specs: ['🏊 Villa 70 m² piscine privée', '❄️ Climatisation', '🌊 Vue lagon/mer', '💳 Zéro prépaiement'],
          pro: 'Grande villa de 70 m² climatisée avec piscine privée et toute proche du quai d’Uturoa.',
          con: 'Sans accès plage et voiture indispensable (montée colline).'
        },
        {
          id: 'rai_apatoa',
          isBookedPrimary: false,
          roleBadge: 'Option B3 — Resort',
          roleClass: 'optb',
          num: 'B3',
          pinLabel: 'B3 · Apatoa Beach (1 641 €)',
          lat: -16.91354,
          lng: -151.45825,
          labelDir: 'dir-left',
          name: 'Apatoa Beach & Garden Village',
          zone: 'Pointe sud de Raiatea',
          price: '1 641,00 €',
          deltaTxt: '+1 071,70 € bruts',
          deltaClass: 'plus',
          estTotal: 1641.00,
          alerts: [],
          specs: ['🏖️ Resort plage & spa', '🍽️ Demi-pension à confirmer', '🏡 Bungalows coquillage'],
          pro: 'Prestations resort plage & spa haut de gamme sur Raiatea.',
          con: 'Surcoût brut de +1 071,70 € (inclusion de la demi-pension à confirmer).'
        }
      ]
    },
    {
      id: 'borabora',
      shortNav: '3 · Bora-Bora (2n)',
      step: 'Île 3 · Ven. 28 → Dim. 30 mai 2027 (2 nuits · Zéro split)',
      title: 'Bora-Bora — Le Bora Bora Pearl Pilotis Otemanu (Réservé) vs Options B',
      nights: 2,
      pillClass: 'bora',
      islandStatus: '✓ Réservé · 4 612,44 € (+ navette 174,30 € · réf. 5725615352)',
      defaultStatus: 'booked',
      defaultCost: 4612.44,
      defaultOpt: 'bor_pearl_otemanu',
      defaultRef: 'Confirmé Booking réf. 5725615352 (ancienne réf. Lagon 6791468594 annulée) · Annul. avant le 14 mai 2027 · Activer LCL CityExplorer avant acompte ~2 306,22 €.',
      advice: 'Extras 2027 à ajouter au tarif Booking : navette bateau partagée 20 800 XPF (~174,30 € A/R à deux dès 01/04/2027) + taxe 5★ éventuelle 6 000 XPF (~50,28 €). Eau potable.',
      landmarks: [
        { name: '✈️ Aéroport Motu Mute', lat: -16.44438, lng: -151.75129 },
        { name: '⛴️ Quai Vaitape', lat: -16.50652, lng: -151.74360 },
        { name: '⛰️ Mont Otemanu', lat: -16.50161, lng: -151.73327 }
      ],
      options: [
        {
          id: 'bor_pearl_otemanu',
          isBookedPrimary: true,
          roleBadge: '✓ RÉSERVÉ · Réf. 5725615352 · Annulable',
          roleClass: 'booked',
          num: '✓',
          pinLabel: '✓ Pearl Pilotis Otemanu (4 612,44 €)',
          lat: -16.47615,
          lng: -151.77242,
          labelDir: 'dir-left',
          name: 'Le Bora Bora by Pearl Resorts — Pilotis Otemanu',
          zone: 'Motu Tevairoa · 5★ Relais & Châteaux · 2 Clés Michelin',
          price: '4 612,44 €',
          deltaTxt: '+174,30 € navette (+50,28 € taxe)',
          deltaClass: 'neutral',
          estTotal: 4612.44,
          alerts: [
            { cls: 'cxl', txt: '🛡️ Annul. gratuite avant le 14 mai 2027 (J-14)' },
            { cls: 'action', txt: '💳 Acompte 1re nuit ~2 306,22 € (~275 205 XPF) → Activer LCL CityExplorer !' }
          ],
          specs: ['🏝️ Pilotis Otemanu 79,1 m²', '🥐 PDJ buffet inclus', '🕒 In 15h (bagagerie) · Out 11h', '💍 Demande King / bout ponton envoyée'],
          pro: 'Vue frontale iconique sur le Mont Otemanu, 2 nuits sans split, demande lune de miel / 2e anniversaire enregistrée (ancienne réf. Lagon 6791468594 bien annulée).',
          con: 'Navette partagée 2027 en sus : 5 200 XPF/adulte/trajet = 20 800 XPF (~174,30 €) + taxe 5★ éventuelle 6 000 XPF (~50,28 €).'
        },
        {
          id: 'bor_pearl_lagon',
          isBookedPrimary: false,
          roleBadge: 'Option B1 — À surveiller si baisse',
          roleClass: 'optb',
          num: 'B1',
          pinLabel: 'B1 · Pilotis Lagon (4 189 € · −423 €)',
          lat: -16.47850,
          lng: -151.77020,
          labelDir: 'dir-bottom',
          name: 'Le Bora Bora by Pearl Resorts — Pilotis Lagon',
          zone: 'Motu Tevairoa (même resort 5★, orientation lagon)',
          price: '4 189,00 €',
          deltaTxt: '−423,44 € vs Otemanu',
          deltaClass: 'minus',
          estTotal: 4189.00,
          alerts: [],
          specs: ['🏝️ Même bungalow 79,1 m²', '🌊 Vue lagon (sans Otemanu frontal)', '🥐 PDJ buffet inclus'],
          pro: 'Même superficie et prestations 5★ Relais & Châteaux pour 423,44 € de moins.',
          con: 'À reconsidérer uniquement si son tarif repasse nettement plus bas avant le 14 mai 2027.'
        },
        {
          id: 'bor_island_dream',
          isBookedPrimary: false,
          roleBadge: 'Option B2 — Devis en cours',
          roleClass: 'optb',
          num: 'B2',
          pinLabel: 'B2 · Devis Island Dream (−25 %)',
          lat: -16.47420,
          lng: -151.77450,
          labelDir: 'dir-top',
          name: 'Devis direct Island Dream (−25 % Pearl Resorts)',
          zone: 'Centrale reservations@pearlresorts.com',
          price: 'En attente',
          deltaTxt: 'Combiné Le Tahiti requis',
          deltaClass: 'minus',
          estTotal: 3650.00,
          alerts: [],
          specs: ['✉️ Demande envoyée', '🔗 Conditionné à Le Tahiti by Pearl', '🏷️ Remise −25 %'],
          pro: 'Pourrait réduire la facture si le combiné avec Le Tahiti by Pearl Resorts bat votre duo actuel Pearl Booking + Tutehau.',
          con: 'En attente du retour chiffré de la centrale Pearl Resorts.'
        },
        {
          id: 'bor_maitai_repli',
          isBookedPrimary: false,
          roleBadge: 'Option B3 — Annulé · Repli budgétaire',
          roleClass: 'repli',
          num: 'B3',
          pinLabel: 'B3 · Maitai Premium (2 739,47 € · −2 098 € réel)',
          lat: -16.53617,
          lng: -151.73619,
          labelDir: 'dir-right',
          name: 'Maitai Polynesia — Pilotis Premium (Repli)',
          zone: '3★ Île principale près de la plage de Matira',
          price: '2 739,47 €',
          deltaTxt: '−1 872,97 € (−2 097,55 € réel)',
          deltaClass: 'minus',
          estTotal: 2739.47,
          alerts: [],
          specs: ['🏝️ Pilotis 27–30 m² + terrasse 15 m²', '🥐 PDJ inclus', '🚤 Zéro navette bateau motu'],
          pro: 'Économise −2 097,55 € tout compris (navette & taxe Pearl incluses), ce qui ramène tout le voyage à ~9 329 € sur place (+1 471 € sous 10 800 €).',
          con: '3★ sans piscine ni baignoire ; réservation annulée (disponibilité à revérifier si besoin de récupérer du budget).'
        }
      ]
    },
    {
      id: 'rangiroa',
      shortNav: '4 · Rangiroa (4n)',
      step: 'Île 4 · Dim. 30 mai → Jeu. 3 juin 2027 (4 nuits)',
      title: 'Rangiroa — Rangiroa Reef Lodge (Réservé 4n) vs Surclassement',
      nights: 4,
      pillClass: 'rangiroa',
      islandStatus: '✓ Réservé · 516,21 € (ESPÈCES · annul. 28 mai)',
      defaultStatus: 'booked',
      defaultCost: 516.21,
      defaultOpt: 'rgi_reef',
      defaultRef: 'Confirmé Booking sur 4 nuits (516,21 € ≈ 61 600 XPF en ESPÈCES UNIQUEMENT, annul. gratuite avant le 28 mai 2027).',
      advice: 'Eau 0 % potable à Rangiroa (gourdes filtrantes). DAB présents à l’aéroport et au village d’Avatoru.',
      landmarks: [
        { name: '✈️ Aéroport & DAB', lat: -14.95325, lng: -147.66446 },
        { name: '🐬 Passe de Tiputa', lat: -14.97118, lng: -147.62856 },
        { name: '🍷 Vin de Tahiti & DAB Avatoru', lat: -14.94678, lng: -147.68879 }
      ],
      options: [
        {
          id: 'rgi_reef',
          isBookedPrimary: true,
          roleBadge: '✓ RÉSERVÉ · Confirmée Booking · Annulable',
          roleClass: 'booked',
          num: '✓',
          pinLabel: '✓ Rangiroa Reef Lodge (516,21 €)',
          lat: -14.95150,
          lng: -147.67450,
          labelDir: 'dir-bottom',
          name: 'Rangiroa Reef Lodge (4 nuits)',
          zone: 'Lotissement Atimutimu · ~1 km aéroport (9,5/10 Booking)',
          price: '516,21 €',
          deltaTxt: '~61 600 XPF espèces',
          deltaClass: 'neutral',
          estTotal: 516.21,
          alerts: [
            { cls: 'cash', txt: '💵 ESPÈCES UNIQUEMENT (~61 600 XPF)' },
            { cls: 'cxl', txt: '🛡️ Annul. gratuite avant le 28 mai 2027 (J-2)' }
          ],
          specs: ['❄️ Studio climatisé', '🚲 Vélos & kitchenette', '🏧 DAB aéroport & Avatoru', '🚰 Eau 0 % potable'],
          pro: '4 nuits calées dès le dimanche 30 mai (VT698) avec souplesse d’annulation maximale jusqu’à J-2 (28 mai).',
          con: 'Prévoir les ~61 600 XPF en liquide + repas en sus.'
        },
        {
          id: 'rgi_upsell',
          isBookedPrimary: false,
          roleBadge: 'Option B — Upsell Booking',
          roleClass: 'optb',
          num: 'B',
          pinLabel: 'B · Surclassement Reef Lodge (589,95 €)',
          lat: -14.95040,
          lng: -147.67320,
          labelDir: 'dir-top',
          name: 'Surclassement Rangiroa Reef Lodge',
          zone: 'Même établissement (offre d’upsell proposée dans Booking)',
          price: '589,95 €',
          deltaTxt: '+73,74 € (~+8 800 XPF espèces)',
          deltaClass: 'plus',
          estTotal: 589.95,
          alerts: [
            { cls: 'cash', txt: '💵 +8 800 XPF en espèces' }
          ],
          specs: ['📐 Probablement studio 29 m²', '❄️ Climatisé', '🔍 Catégorie exacte à vérifier'],
          pro: 'Surcoût modéré (+18,44 €/nuit) si le studio supérieur offre plus d’espace sur 4 nuits.',
          con: 'Vérifier la catégorie exacte proposée par Booking avant d’accepter, et ajouter ~8 800 XPF à l’enveloppe espèces.'
        }
      ]
    },
    {
      id: 'fakarava',
      shortNav: '5 · Fakarava (5n)',
      step: 'Île 5 · Jeu. 3 → Mar. 8 juin 2027 (5 nuits)',
      title: 'Fakarava — Takava Lodge (Tampon réservé) vs KoriKori DP & Split Fafapiti',
      nights: 5,
      pillClass: 'fakarava',
      islandStatus: '✓ Tampon réservé · 972,18 € (annul. 3 mai)',
      defaultStatus: 'booked',
      defaultCost: 972.18,
      defaultOpt: 'fak_takava',
      defaultRef: 'Confirmé en tampon Booking (972,18 € PDJ inclus, annul. gratuite avant le 3 mai 2027) · Ne verser aucun acompte non remboursable avant Air Tahiti !',
      advice: 'Eau 0 % potable et pas de DAB fiable à Fakarava (retirer vos XPF avant !). Havaiki Lodge est complet les 3–4 juin.',
      landmarks: [
        { name: '✈️ Aérodrome FAV', lat: -16.05407, lng: -145.65642 },
        { name: '🏘️ Rotoava (O2 / Kaina)', lat: -16.05638, lng: -145.61859 },
        { name: '🦪 Ferme Havaiki (lun.–ven. 9h)', lat: -16.07266, lng: -145.61489 },
        { name: '🏖️ Plage PK 9 & Garuae', lat: -16.06429, lng: -145.68220 }
      ],
      options: [
        {
          id: 'fak_takava',
          isBookedPrimary: true,
          roleBadge: '✓ RÉSERVÉ · Tampon Booking · Annulable',
          roleClass: 'booked',
          num: '✓',
          pinLabel: '✓ Takava Lodge (972,18 €)',
          lat: -16.12668,
          lng: -145.57933,
          labelDir: 'dir-right',
          name: 'Takava Lodge (5 nuits)',
          zone: 'Motu Est · ~9 km au sud de Rotoava',
          price: '972,18 €',
          deltaTxt: 'Hors dîners (~200–300 € / 5 soirs)',
          deltaClass: 'neutral',
          estTotal: 972.18,
          alerts: [
            { cls: 'cxl', txt: '🛡️ Annul. gratuite avant le 3 mai 2027 (J-31)' }
          ],
          specs: ['🏖️ Plage privée', '❄️ Climatisation', '🥐 PDJ inclus', '🚲 Vélos gratuits · Eau 0 % potable'],
          pro: 'Zéro prépaiement non remboursable, vraie climatisation et plage privée très calme.',
          con: 'Dîners en sus (~200–300 € à prévoir sur 5 soirs) et éloignement de ~9 km du village.'
        },
        {
          id: 'fak_korikori',
          isBookedPrimary: false,
          roleBadge: 'Option B1 — Demi-pension',
          roleClass: 'optb',
          num: 'B1',
          pinLabel: 'B1 · KoriKori DP (1 175,20 € · +203 €)',
          lat: -16.08864,
          lng: -145.60437,
          labelDir: 'dir-left',
          name: 'KoriKori Lodge (Devis ferme 140 239 XPF)',
          zone: 'Motu Est · ~4 km de Rotoava',
          price: '1 175,20 €',
          deltaTxt: '+203,02 € bruts (5 dîners incl.)',
          deltaClass: 'plus',
          estTotal: 1175.20,
          alerts: [
            { cls: 'strict', txt: '🚨 Acompte ~226 € (26 967 XPF) non remb. par virement (attendre vols !)' }
          ],
          specs: ['🍽️ 5 dîners & PDJ inclus (DP)', '🚐 Transfert 4 404 XPF + taxe 1 000 XPF', '🌊 Accès direct lagon', '🌬️ Sans climatisation'],
          pro: 'Souvent équivalent voire moins cher tout compris que Takava une fois les 5 dîners et transferts intégrés.',
          con: 'Sans clim ; vérifier que 4 404 XPF couvre bien l’A/R complet pour 2 et que O2 Fakarava / Kaina assurent la navette (Te Ava Nui voisin non partenaire Te Moana).'
        },
        {
          id: 'fak_fafapiti_split',
          isBookedPrimary: false,
          roleBadge: 'Option B2 — 1 changement d’hôtel',
          roleClass: 'optb',
          num: 'B2',
          pinLabel: 'B2 · Split Nord + Fafapiti (~1 273 €)',
          lat: -16.17233,
          lng: -145.54928,
          labelDir: 'dir-right',
          name: 'Split Nord (3–5 juin) + Fafapiti Lodge (5–8 juin)',
          zone: '2n Nord (Fare Moana / Pacific) + 3n Fafapiti PK 15',
          price: '~1 273,00 € est.',
          deltaTxt: '~+300,82 € (repas inclus)',
          deltaClass: 'plus',
          estTotal: 1273.00,
          alerts: [
            { cls: 'strict', txt: '🚨 Fafapiti : fermé jusqu’au 15 janv. & acompte ~277 € non remb.' }
          ],
          specs: ['🧳 1 déménagement le sam. 5 juin', '🍽️ 3n Fafapiti DP (~835 € est.)', '🌬️ Fafapiti sans clim'],
          pro: 'Permet de découvrir l’accueil et la table d’hôtes de Fafapiti sur les 3 dernières nuits.',
          con: 'Casse la règle « zéro split intra-île » de B2 et impose un acompte non remboursable.'
        }
      ]
    },
    {
      id: 'tahiti_retour',
      shortNav: '6 · Tahiti (2n)',
      step: 'Île 6 · Mar. 8 → Jeu. 10 juin 2027 (2 nuits)',
      title: 'Tahiti — Fare D’hôtes Tutehau (Réservé) vs Coco Fare & Relais Fenua',
      nights: 2,
      pillClass: 'tahiti',
      islandStatus: '✓ Réservé · 301,68 € PDJ incl. (annul. 9 mai)',
      defaultStatus: 'booked',
      defaultCost: 301.68,
      defaultOpt: 'tah_tutehau',
      defaultRef: 'Confirmé Booking sans CB (301,68 € PDJ inclus, annul. avant le 9 mai 2027 ; paiement demandé avant l’arrivée) · Penser à annuler le doublon Coco Fare (420 €) si Tutehau validé.',
      advice: 'Vol retour jeudi 10 juin à 07h40 (présence Faa’a 04h45–05h30) : Tutehau est à 13 min de l’aéroport (navette Paradise Tours 3 300 XPF ≈ 27,65 € pour deux) et tout Papeete se fait à pied !',
      landmarks: [
        { name: '✈️ Aéroport Faa’a (7,7 km)', lat: -17.55959, lng: -149.61078 },
        { name: '🛍️ Marché & Roulottes Vai’ete', lat: -17.53730, lng: -149.56650 },
        { name: '🏛️ Musée de Tahiti (mer. 9)', lat: -17.63195, lng: -149.61358 }
      ],
      options: [
        {
          id: 'tah_tutehau',
          isBookedPrimary: true,
          roleBadge: '✓ RÉSERVÉ · Confirmée Booking · Annulable',
          roleClass: 'booked',
          num: '✓',
          pinLabel: '✓ Fare Tutehau (301,68 € PDJ incl.)',
          lat: -17.53150,
          lng: -149.56060,
          labelDir: 'dir-right',
          name: 'Fare D’hôtes Tutehau (Papeete)',
          zone: 'Quartier calme Fariipiti · Papeete · Note 9,3/10 Booking',
          price: '301,68 €',
          deltaTxt: 'PDJ inclus · Marché à pied',
          deltaClass: 'neutral',
          estTotal: 301.68,
          alerts: [
            { cls: 'cxl', txt: '🛡️ Annul. gratuite avant le 9 mai 2027 (J-30)' },
            { cls: 'action', txt: '💳 Sans CB à la résa, mais paiement demandé avant l’arrivée' }
          ],
          specs: ['❄️ Chambre familiale 35 m² clim', '🥐 PDJ inclus', '🚶 Marché 20 min · Roulottes 18 min', '✈️ Faa’a 7,7 km / 13 min'],
          pro: 'Tout à pied sans taxi (Marché 1,4 km, Vai’ete 1,3 km), Pointe Vénus à 19 min, Faarumai à 33 min, eau potable et navette Paradise Tours vol intl à 3 300 XPF (~27,65 € pour deux).',
          con: 'Pas d’accès plage ni piscine sur place (compensable par le Day Pass Tahiti Lagoon Resort à 6 000 XPF/pers.).'
        },
        {
          id: 'tah_cocofare',
          isBookedPrimary: false,
          roleBadge: 'Option B1 — Bord de lagon (Doublon)',
          roleClass: 'optb',
          num: 'B1',
          pinLabel: 'B1 · Coco Fare PK 16 (420 € · +118 €)',
          lat: -17.64180,
          lng: -149.60950,
          labelDir: 'dir-left',
          name: 'Coco Fare Beach Tahiti (Punaauia, PK 16)',
          zone: 'Punaauia PK 16 bord de lagon · Note 9,6/10 (−10 % Genius)',
          price: '420,00 €',
          deltaTxt: '+118,32 €',
          deltaClass: 'plus',
          estTotal: 420.00,
          alerts: [
            { cls: 'action', txt: '⚠️ Tampon à annuler avant le 25 mai 2027 si Tutehau gardé' }
          ],
          specs: ['🏖️ Maison entière 50 m² plage', '❄️ Clim · Kayaks & PMT', '💳 Zéro prépaiement', '🛡️ Annul. 25 mai 2027'],
          pro: 'Maison entière les pieds dans l’eau avec kayaks et masques/tubas pour finir au bord du lagon.',
          con: 'Sans PDJ ni piscine, Wi-Fi faible, Marché à 15,2 km / 23 min (~29 € taxi jour ou bus 150 XPF) et taxi 04h45 estimé ~36 €.'
        },
        {
          id: 'tah_relaisfenua',
          isBookedPrimary: false,
          roleBadge: 'Option B2 — Piscine',
          roleClass: 'optb',
          num: 'B2',
          pinLabel: 'B2 · Relais Fenua PK 18,3 (379 €)',
          lat: -17.66158,
          lng: -149.59505,
          labelDir: 'dir-left',
          name: 'Relais Fenua (Punaauia, PK 18,3)',
          zone: 'Punaauia PK 18,3 · Plage Vaiava à ~300 m',
          price: '379,00 €',
          deltaTxt: '+77,32 €',
          deltaClass: 'plus',
          estTotal: 379.00,
          alerts: [],
          specs: ['🏊 Piscine extérieure', '❄️ Chambre triple 23 m²', '🏖️ Plage à 300 m (route)', '🛡️ Annul. 9 mai 2027'],
          pro: 'Piscine agréable et proximité de la plage de sable blanc du PK 18.',
          con: 'Sans petit-déjeuner, route à traverser pour la plage et plus éloigné de Papeete/Faa’a.'
        }
      ]
    }
  ];

  function getStageState(stage) {
    const saved = (appState.hotels && appState.hotels[stage.id]) || {};
    const validSavedOpt = stage.options.some(o => o.id === saved.selectedOpt) ? saved.selectedOpt : '';
    return {
      selectedOpt: validSavedOpt || stage.defaultOpt || stage.options[0].id,
      status: ['todo', 'quote', 'booked'].includes(saved.status) ? saved.status : (stage.defaultStatus || 'booked'),
      cost: (saved.cost !== undefined && saved.cost !== '') ? saved.cost : '',
      ref: (saved.ref !== undefined) ? saved.ref : (stage.defaultRef || '')
    };
  }

  function computeHotelsTotals() {
    let bookedStages = 0;
    let bookedNights = 0;
    let simBrut = 0;
    let isDefaultB2 = true;

    HOTEL_STAGES.forEach(st => {
      const stState = getStageState(st);
      if (stState.status === 'booked') {
        bookedStages++;
        bookedNights += st.nights;
      }
      if (stState.selectedOpt !== st.defaultOpt) isDefaultB2 = false;
      const typed = parseFloat(stState.cost);
      if (Number.isFinite(typed) && typed > 0) {
        simBrut += typed;
        if (Math.abs(typed - st.defaultCost) > 0.05) isDefaultB2 = false;
      } else {
        const opt = st.options.find(o => o.id === stState.selectedOpt) || st.options[0];
        simBrut += opt ? opt.estTotal : st.defaultCost;
      }
    });

    // Add Pearl 2027 boat + tax only when a Pearl motu option is selected on Bora-Bora
    const boraState = getStageState(HOTEL_STAGES.find(x => x.id === 'borabora'));
    const usesPearlMotu = boraState.selectedOpt !== 'bor_maitai_repli';
    const extrasBora = usesPearlMotu ? (PEARL_BOAT_2027 + PEARL_TAX_2027) : 0;

    return {
      bookedStages,
      bookedNights,
      simBrut: Math.round(simBrut * 100) / 100,
      extrasBora: Math.round(extrasBora * 100) / 100,
      simWithExtras: Math.round((simBrut + extrasBora) * 100) / 100,
      isDefaultB2
    };
  }

  function destroyHotelMaps() {
    Object.keys(hotelMapRegistry).forEach(k => {
      try { hotelMapRegistry[k].map.remove(); } catch (e) {}
      delete hotelMapRegistry[k];
    });
  }

  function mountHotelStageMaps() {
    if (typeof L === 'undefined') return;
    HOTEL_STAGES.forEach(st => {
      const el = document.getElementById('hmap-' + st.id);
      if (!el) return;
      const stState = getStageState(st);

      const map = L.map(el, { zoomControl: true, scrollWheelZoom: false, attributionControl: true });
      const topoLayer = L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
        { maxZoom: 17, attribution: 'Tiles &copy; Esri' }
      );
      const satImagery = L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        { maxZoom: 17, attribution: 'Tiles &copy; Esri' }
      );
      const satLabels = L.tileLayer(
        'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
        { maxZoom: 17 }
      );
      const satLayer = L.layerGroup([satImagery, satLabels]);
      satLayer.addTo(map);

      const boundsPts = [];

      (st.landmarks || []).forEach(lm => {
        boundsPts.push([lm.lat, lm.lng]);
        const lmIcon = L.divIcon({
          className: '',
          html: '<span class="lmark-pill">' + escapeHtml(lm.name) + '</span>',
          iconSize: [16, 16],
          iconAnchor: [8, 8]
        });
        L.marker([lm.lat, lm.lng], { icon: lmIcon, zIndexOffset: 100 })
          .bindPopup('<b>Repère :</b> ' + escapeHtml(lm.name))
          .addTo(map);
      });

      const markersByOpt = {};
      const visibleOpts = hotelViewMode === 'booked_only'
        ? st.options.filter(o => o.isBookedPrimary || o.id === stState.selectedOpt)
        : st.options;

      visibleOpts.forEach(opt => {
        boundsPts.push([opt.lat, opt.lng]);
        const isSel = opt.id === stState.selectedOpt;
        const isPrimary = !!opt.isBookedPrimary;
        const hIcon = L.divIcon({
          className: '',
          html:
            '<div class="hpin-node ' + (opt.labelDir || '') + ((isSel || isPrimary) ? ' is-selected' : '') + '">' +
              '<span class="hpin-circle">' + escapeHtml(String(opt.num)) + '</span>' +
              '<span class="hpin-lbl">' + escapeHtml(opt.pinLabel) + '</span>' +
            '</div>',
          iconSize: [28, 28],
          iconAnchor: [14, 14]
        });
        const mk = L.marker([opt.lat, opt.lng], { icon: hIcon, zIndexOffset: isPrimary ? 950 : (isSel ? 850 : 500) })
          .bindPopup(
            '<b>' + escapeHtml(opt.roleBadge) + '</b><br>' +
            '<b>' + escapeHtml(opt.name) + '</b> — <span style="color:#0b6f72;font-weight:700">' + escapeHtml(opt.price) + '</span> (' + escapeHtml(opt.deltaTxt) + ')<br>' +
            '<small>' + escapeHtml(opt.zone) + '</small>'
          )
          .addTo(map);
        mk.on('click', () => {
          const cardEl = document.getElementById('hopt-' + opt.id);
          if (cardEl) {
            cardEl.classList.remove('flash-highlight');
            void cardEl.offsetWidth;
            cardEl.classList.add('flash-highlight');
            setTimeout(() => cardEl.classList.remove('flash-highlight'), 1800);
          }
        });
        markersByOpt[opt.id] = mk;
      });

      const bounds = boundsPts.length ? L.latLngBounds(boundsPts) : null;
      const entry = { map, satLayer, topoLayer, mode: 'sat', markersByOpt, bounds, fitted: false, el };
      hotelMapRegistry[st.id] = entry;

      if (el.offsetWidth > 0 && el.offsetHeight > 0 && bounds && bounds.isValid()) {
        map.fitBounds(bounds, { padding: [46, 46], maxZoom: 13 });
        entry.fitted = true;
      }
    });
  }

  function refreshAllHotelMaps(forceRefit) {
    Object.values(hotelMapRegistry).forEach(entry => {
      if (!entry.el || entry.el.offsetWidth === 0 || entry.el.offsetHeight === 0) return;
      entry.map.invalidateSize();
      if ((forceRefit || !entry.fitted) && entry.bounds && entry.bounds.isValid()) {
        entry.map.fitBounds(entry.bounds, { padding: [46, 46], maxZoom: 13 });
        entry.fitted = true;
      }
    });
  }

  function renderHotelsSection() {
    const totals = computeHotelsTotals();
    document.querySelectorAll('[data-nav-count="hotels"]').forEach(el => {
      el.textContent = totals.bookedStages + '/' + HOTEL_STAGES.length;
    });

    const host = document.getElementById('hotels-stages-list');
    if (!host) return;

    const elBooked = document.getElementById('hkpi-booked');
    const elNights = document.getElementById('hkpi-nights');
    const elTarget = document.getElementById('hkpi-target');
    const elScenLbl = document.getElementById('hkpi-scen-lbl');
    const elCurr = document.getElementById('hkpi-current');
    const elDelta = document.getElementById('hkpi-delta');
    const resetWrap = document.getElementById('hsim-reset-wrap');

    if (elBooked) elBooked.textContent = '6 / 6 réservés (B2)';
    if (elNights) elNights.textContent = '20 nuits sans split · 100 % annulables Booking';
    if (elTarget) elTarget.textContent = fmtEurExact(BOOKING_BRUT_B2);
    if (elScenLbl) elScenLbl.textContent = '7 726,01 € (+navette Pearl) · 7 776,29 € (+taxe 5★)';
    if (elCurr) elCurr.textContent = fmtEurExact(totals.simWithExtras);
    if (elDelta) {
      const sansHeli = Math.round(totals.simWithExtras + 3650);
      const diffCap = 10800 - sansHeli;
      if (diffCap >= 0) {
        elDelta.textContent = 'Sur place sans hélico : ~' + fmtEur(sansHeli) + ' (+' + fmtEur(diffCap) + ' sous 10 800 €)';
      } else {
        elDelta.textContent = 'Sur place sans hélico : ~' + fmtEur(sansHeli) + ' (−' + fmtEur(Math.abs(diffCap)) + ' vs 10 800 €)';
      }
    }
    if (resetWrap) {
      if (totals.isDefaultB2) resetWrap.setAttribute('hidden', '');
      else resetWrap.removeAttribute('hidden');
    }

    document.querySelectorAll('[data-hview]').forEach(btn => {
      btn.classList.toggle('on', btn.dataset.hview === hotelViewMode);
    });
    document.querySelectorAll('[data-hisland]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.hisland === hotelIslandFilter);
    });

    const activeEl = document.activeElement;
    if (activeEl && host.contains(activeEl) && activeEl.tagName === 'INPUT') {
      return;
    }

    destroyHotelMaps();

    let cardsHtml = '';

    HOTEL_STAGES.forEach(st => {
      if (hotelIslandFilter !== 'all' && st.id !== hotelIslandFilter) return;

      const stState = getStageState(st);
      const isBooked = stState.status === 'booked';
      const isQuote = stState.status === 'quote';
      const optChosen = st.options.find(o => o.id === stState.selectedOpt) || st.options[0];
      const placeholderCost = optChosen ? optChosen.estTotal.toFixed(2) : st.defaultCost.toFixed(2);
      const pillTone = isBooked ? ' booked' : (isQuote ? ' quote' : ' todo');

      const visibleOpts = hotelViewMode === 'booked_only'
        ? st.options.filter(o => o.isBookedPrimary || o.id === stState.selectedOpt)
        : st.options;

      let optsHtml = '';
      visibleOpts.forEach(opt => {
        const sel = opt.id === stState.selectedOpt;
        const isPrimary = !!opt.isBookedPrimary;
        const cardCls = 'hopt-card' + (isPrimary ? ' is-primary-booked' : ' is-opt-b') + (sel ? ' selected' : '');
        const specsHtml = (opt.specs || []).map(sp => '<span class="hspec-chip">' + escapeHtml(sp) + '</span>').join('');
        const alertsHtml = (opt.alerts && opt.alerts.length)
          ? '<div class="halert-row">' + opt.alerts.map(a => '<span class="halert-badge ' + a.cls + '">' + escapeHtml(a.txt) + '</span>').join('') + '</div>'
          : '';
        const promosHtml = (opt.promos && opt.promos.length)
          ? '<div class="promo-codes-box"><span class="promo-codes-lbl">🏷️ Codes promo (clic = copier) :</span>' +
            opt.promos.map(p =>
              '<button type="button" class="promo-copy-btn" data-copy-code="' + escapeHtml(p.code) + '" title="Copier ' + escapeHtml(p.code) + '">' +
                escapeHtml(p.label) + ' : <code>' + escapeHtml(p.code) + '</code> 📋' +
              '</button>'
            ).join('') +
            '</div>'
          : '';

        optsHtml +=
          '<div class="' + cardCls + '" id="hopt-' + opt.id + '">' +
            '<div>' +
              '<div class="hopt-role-row">' +
                '<span class="hrole-pill ' + (opt.roleClass || 'optb') + '">' + escapeHtml(opt.roleBadge) + '</span>' +
                '<span class="hdelta-pill ' + (opt.deltaClass || 'neutral') + '">' + escapeHtml(opt.deltaTxt) + '</span>' +
              '</div>' +
              '<div class="hopt-top">' +
                '<div class="hopt-title-wrap">' +
                  '<span class="hopt-num-badge">' + escapeHtml(String(opt.num)) + '</span>' +
                  '<b>' + escapeHtml(opt.name) + '</b>' +
                '</div>' +
                '<span class="hopt-price">' + escapeHtml(opt.price) + '</span>' +
              '</div>' +
              '<div class="hopt-status-row">' +
                '<span class="hopt-zone" style="margin:0">' + escapeHtml(opt.zone) + '</span>' +
              '</div>' +
              alertsHtml +
              promosHtml +
              '<div class="hopt-specs">' + specsHtml + '</div>' +
              '<ul class="hopt-bullets">' +
                '<li><b class="pro">✓ Atouts :</b> ' + escapeHtml(opt.pro || '') + '</li>' +
                '<li><b class="con">⚠️ Vigilance :</b> ' + escapeHtml(opt.con || '') + '</li>' +
              '</ul>' +
            '</div>' +
            '<div class="hopt-foot">' +
              '<button type="button" class="hopt-locate-btn" data-locate-hotel="' + st.id + ':' + opt.id + '">📍 Voir sur carte</button>' +
              '<button type="button" class="hopt-pick" data-pick-hotel="' + st.id + ':' + opt.id + '">' +
                (sel ? (isPrimary ? '✓ Réservation active' : '★ Option B simulée') : (isPrimary ? 'Revenir au réservé' : 'Simuler cette Option B')) +
              '</button>' +
            '</div>' +
          '</div>';
      });

      cardsHtml +=
        '<article class="hstage-card' + (isBooked ? ' is-booked' : '') + '" id="hstage-' + st.id + '">' +
          '<div class="hstage-head">' +
            '<div>' +
              '<div class="day-meta">' +
                '<span class="pill ' + st.pillClass + '">' + escapeHtml(st.step) + '</span>' +
                '<span class="stay-pill' + pillTone + '">' + escapeHtml(st.islandStatus) + '</span>' +
              '</div>' +
              '<h3>' + escapeHtml(st.title) + '</h3>' +
              '<div class="hstage-sub">' + escapeHtml(st.advice) + '</div>' +
            '</div>' +
          '</div>' +

          '<div class="hmap-box">' +
            '<div class="hmap-toolbar">' +
              '<div class="hmap-legend">' +
                '<span><i class="hmap-dot-sample" style="background:#1d7a4c"></i>✓ Réservé B2</span>' +
                (hotelViewMode === 'compare' ? '<span><i class="hmap-dot-sample" style="background:#c96a2b"></i>B · Options B / Repli</span>' : '') +
                '<span><i class="hmap-dot-sample" style="background:#12302e"></i>Repères île</span>' +
              '</div>' +
              '<div class="day-nav-btns">' +
                '<button type="button" class="chip-btn mini" data-hmap-layer="' + st.id + '">Carte &amp; Relief</button>' +
                '<button type="button" class="chip-btn mini" data-hmap-fit="' + st.id + '">Recadrer</button>' +
              '</div>' +
            '</div>' +
            '<div class="hstage-map" id="hmap-' + st.id + '" aria-label="Carte des hébergements ' + escapeHtml(st.title) + '"></div>' +
          '</div>' +

          '<div class="hoptions-grid">' + optsHtml + '</div>' +
          '<div class="hstage-tracker">' +
            '<div class="htrack-field">' +
              '<label for="hcost-' + st.id + '">Montant personnalisé (€)</label>' +
              '<input id="hcost-' + st.id + '" type="number" step="0.01" inputmode="decimal" data-hotel-cost="' + st.id + '" placeholder="Réservé : ' + placeholderCost + ' €" value="' + escapeHtml(stState.cost) + '">' +
            '</div>' +
            '<div class="htrack-field">' +
              '<label for="href-' + st.id + '">Référence Booking, échéance &amp; note</label>' +
              '<input id="href-' + st.id + '" type="text" data-hotel-ref="' + st.id + '" placeholder="Réf. Booking, échéance annulation…" value="' + escapeHtml(stState.ref) + '">' +
            '</div>' +
          '</div>' +
        '</article>';
    });

    host.innerHTML = cardsHtml;
    mountHotelStageMaps();
    setTimeout(() => refreshAllHotelMaps(false), 90);
  }

  function initStickyJumpMenus() {
    document.addEventListener('click', (e) => {
      const copyBtn = e.target.closest('[data-copy-code]');
      if (copyBtn) {
        copyTextToClipboard(copyBtn.dataset.copyCode);
        return;
      }

      const pJump = e.target.closest('[data-prog-jump]');
      if (pJump) {
        e.preventDefault();
        const anchorId = pJump.dataset.progJump;
        if (typeof setIslandFilter === 'function' && activeIslandFilter !== 'Tout') {
          setIslandFilter('Tout', false);
        }
        if (activeTagFilter !== 'all') {
          activeTagFilter = 'all';
          document.querySelectorAll('#tag-filters button[data-tag]').forEach(x => x.classList.toggle('on', x.dataset.tag === 'all'));
          applyProgrammeFilters();
        }
        document.querySelectorAll('[data-prog-jump]').forEach(b => b.classList.toggle('active', b === pJump));
        document.getElementById(anchorId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }

      const hIslBtn = e.target.closest('[data-hisland]');
      if (hIslBtn) {
        e.preventDefault();
        hotelIslandFilter = hIslBtn.dataset.hisland;
        renderHotelsSection();
        return;
      }

      const cxlJump = e.target.closest('[data-cxl-jump]');
      if (cxlJump) {
        const stId = cxlJump.dataset.cxlJump;
        if (hotelIslandFilter !== 'all' && hotelIslandFilter !== stId) {
          hotelIslandFilter = 'all';
          renderHotelsSection();
        }
        setTimeout(() => {
          document.getElementById('hstage-' + stId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 40);
        return;
      }

      const gMapToggle = e.target.closest('#btn-toggle-global-map');
      if (gMapToggle) {
        const drawer = document.getElementById('global-map-drawer');
        if (drawer) {
          const willOpen = drawer.hasAttribute('hidden');
          if (willOpen) {
            drawer.removeAttribute('hidden');
            gMapToggle.classList.add('on');
            setTimeout(() => {
              if (window.__ldmMap) {
                window.__ldmMap.invalidateSize();
                if (window.__ldmEnsureFitted) window.__ldmEnsureFitted();
              }
            }, 90);
          } else {
            drawer.setAttribute('hidden', '');
            gMapToggle.classList.remove('on');
          }
        }
      }
    });

    const chapters = Array.from(document.querySelectorAll('.island-chapter[id]'));
    if (chapters.length && 'IntersectionObserver' in window) {
      const obs = new IntersectionObserver((entries) => {
        entries.forEach(ent => {
          if (ent.isIntersecting) {
            const id = ent.target.id;
            document.querySelectorAll('[data-prog-jump]').forEach(b => {
              b.classList.toggle('active', b.dataset.progJump === id);
            });
          }
        });
      }, { rootMargin: '-135px 0px -68% 0px', threshold: 0 });
      chapters.forEach(ch => obs.observe(ch));
    }
  }

  function initHotelsControls() {
    initStickyJumpMenus();

    window.addEventListener('resize', () => {
      refreshAllHotelMaps(false);
    });

    document.addEventListener('click', (e) => {
      const viewBtn = e.target.closest('[data-hview]');
      if (viewBtn) {
        hotelViewMode = viewBtn.dataset.hview;
        renderHotelsSection();
        return;
      }

      const resetSimBtn = e.target.closest('#btn-reset-b2-hotels');
      if (resetSimBtn) {
        appState.hotels = {};
        persistFromUserAction();
        renderAll();
        showToast('Plan réservé B2 restauré (7 551,71 € bruts)');
        return;
      }

      const locateBtn = e.target.closest('[data-locate-hotel]');
      if (locateBtn) {
        const [stageId, optId] = locateBtn.dataset.locateHotel.split(':');
        const entry = hotelMapRegistry[stageId];
        const stObj = HOTEL_STAGES.find(x => x.id === stageId);
        const optObj = stObj ? stObj.options.find(o => o.id === optId) : null;
        if (entry && optObj) {
          document.getElementById('hmap-' + stageId)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          entry.map.invalidateSize();
          entry.map.flyTo([optObj.lat, optObj.lng], 14, { duration: 0.55 });
          const mk = entry.markersByOpt[optId];
          if (mk) setTimeout(() => mk.openPopup(), 350);
        }
        return;
      }

      const layerBtn = e.target.closest('[data-hmap-layer]');
      if (layerBtn) {
        const stId = layerBtn.dataset.hmapLayer;
        const entry = hotelMapRegistry[stId];
        if (entry) {
          if (entry.mode === 'sat') {
            entry.map.removeLayer(entry.satLayer);
            entry.topoLayer.addTo(entry.map);
            entry.mode = 'topo';
            layerBtn.textContent = 'Satellite & Lagons';
          } else {
            entry.map.removeLayer(entry.topoLayer);
            entry.satLayer.addTo(entry.map);
            entry.mode = 'sat';
            layerBtn.textContent = 'Carte & Relief';
          }
        }
        return;
      }

      const fitBtn = e.target.closest('[data-hmap-fit]');
      if (fitBtn) {
        const stId = fitBtn.dataset.hmapFit;
        const entry = hotelMapRegistry[stId];
        if (entry && entry.bounds && entry.bounds.isValid()) {
          entry.map.invalidateSize();
          entry.map.fitBounds(entry.bounds, { padding: [46, 46], maxZoom: 13 });
        }
        return;
      }

      const jumpHotelBtn = e.target.closest('[data-jump-hotel-island]');
      if (jumpHotelBtn) {
        const isl = jumpHotelBtn.dataset.jumpHotelIsland;
        const stId = HOTEL_STAGE_BY_ISLAND[isl] || 'moorea';
        hotelIslandFilter = 'all';
        if (IS_CANVAS) {
          setActiveTab('hotels', true);
          renderHotelsSection();
          setTimeout(() => {
            refreshAllHotelMaps(false);
            document.getElementById('hstage-' + stId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 140);
        } else {
          window.location.href = 'hotels.html#hstage-' + stId;
        }
        return;
      }

      const pickBtn = e.target.closest('[data-pick-hotel]');
      if (pickBtn) {
        const [stageId, optId] = pickBtn.dataset.pickHotel.split(':');
        if (!appState.hotels) appState.hotels = {};
        appState.hotels[stageId] = Object.assign({}, appState.hotels[stageId] || {}, { selectedOpt: optId, cost: '' });
        persistFromUserAction();
        renderAll();
        showToast('Comparaison budgétaire mise à jour !');
      }
    });

    document.addEventListener('input', (e) => {
      const t = e.target;
      if (!(t instanceof HTMLInputElement)) return;
      if (t.dataset.hotelCost) {
        const stageId = t.dataset.hotelCost;
        if (!appState.hotels) appState.hotels = {};
        appState.hotels[stageId] = Object.assign({}, appState.hotels[stageId] || {}, { cost: t.value });
        persistFromUserAction();
        renderHotelsSection();
      } else if (t.dataset.hotelRef) {
        const stageId = t.dataset.hotelRef;
        if (!appState.hotels) appState.hotels = {};
        appState.hotels[stageId] = Object.assign({}, appState.hotels[stageId] || {}, { ref: t.value });
        persistFromUserAction();
      }
    });
  }

  // --- Master Render ---
  function renderAll() {
    paintChecklist('reserver', 'data-k', 'resa', 'chkbar', 'chkcount');
    paintChecklist('acheter', 'data-buy', 'buy', 'buybar', 'buycount');
    paintChecklist('bagage', 'data-bag', 'bag', 'bagbar', 'bagcount');
    highlightActiveDeadlines();
    paintMemos();
    paintBudgetAndArbitrages();
    renderHotelsSection();
    applyProgrammeFilters();
    updateHeroStats();
  }

  // --- Boot ---
  async function boot() {
    if (!IS_CANVAS && typeof initGate === 'function') initGate();
    await loadInitialState();
    initToolsDrawer();
    initChecklistsAndMemos();
    initBudgetControls();
    initHotelsControls();
    initProgrammeControls();
    initMap();
    initTabsIfSinglePage();
    initStatShortcuts();
    if (!IS_CANVAS && typeof initServiceWorker === 'function') initServiceWorker();
    renderAll();
    setInterval(updateHeroStats, 30000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

})();
