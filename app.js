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
    1: { name: '1 · Temanoha + Maitai Pilotis std', total: 9709, margin: 1091, desc: 'Temanoha (580 €) + 2n Maitai Pilotis std (2 233 €) + 1n île (272 €) + base autres îles (2 274 €) + hors logement (4 350 €).' },
    2: { name: '2 · Temanoha + Pearl 5★ (-25 %)', total: 10364, margin: 436, desc: 'Temanoha (580 €) + Bora Pearl -25 % estimé (3 160 € avec 1n île) + base autres îles (2 274 €) + hors logement (4 350 €).' },
    3: { name: '3 · Fare Tiaia + Maitai Pilotis std', total: 10417, margin: 383, desc: 'Fare Tiaia Beach (1 288 €) + 2n Maitai Pilotis std (2 233 €) + 1n île (272 €) + base autres îles (2 274 €) + hors logement (4 350 €).' }
  };
  const DIVE_OPTIONS = {
    'A': { name: 'Option A · 1 Pass Te Moana (10 pl.)', cost: 746, detail: '10 plongées à deux concentrées sur Rangiroa (Tiputa) & Fakarava (Garuae, Tumakohua)' },
    'B': { name: 'Option B · 14–15 plongées à deux', cost: 1173, detail: 'Pass Te Moana (746 €) + appoint 4–5 plongées aux Tuamotu' },
    'C': { name: 'Option C · 2 Pass Te Moana (20 pl.)', cost: 1492, detail: '20 plongées à deux (10 plongées/pers. sur Tiputa, Garuae & Tumakohua)' }
  };
  const PASS_AIR_TAHITI_EUR = 1460; // Pass Fenua 4 îles basse saison (730 € × 2)

  const ESCALES = [
    {
      key: 'Moorea', labelDir: 'dir-sw', step: 1,
      status: '🟠 Trio à départager : Temanoha (580 €), Fare Tiaia (1 288 €), Fare Oaoa',
      label: '1 · Moorea', nights: '4 nuits', dates: 'Ven. 21 → Mar. 25 mai (J1–J4)', color: '#2f7d4f',
      lat: -17.5333, lng: -149.8333, zoom: 11,
      transport: 'Arrivée AF026 05h30 → ferry piéton (30–50 min) · Voiture prise à Vaiare & rendue à Temae J5',
      highlights: 'Trois Pinus (~9h30), paréo Pareomana, plage Ta’ahiamanu, sortie Captain Taina (9h30/12h30) ou kayaks Tipaniers, plage Temae, massage Aux Colorées & Coco Beach.',
      vigilance: 'Rythme 100 % Cool. Route des Ananas exclue par les loueurs ; permis physique original obligatoire ; réserver Coco Beach des mois à l’avance.'
    },
    {
      key: 'Raiatea', labelDir: 'dir-sw', step: 2,
      status: '🔴 Appel mar. 22 déc. : Sunset Beach (+689 40 66 33 47) + Plans B ~540–668 €',
      label: '2 · Raiatea & Taha’a', nights: '3 nuits', dates: 'Mar. 25 → Ven. 28 mai (J5–J7)', color: '#3d6392',
      lat: -16.7333, lng: -151.4333, zoom: 10,
      transport: 'Vol 1 Pass Fenua (< 1er juin = tarif bas) · Journée bateau Taha’a J7 (~8h15, Tôt #1)',
      highlights: 'Marae Taputapuatea (UNESCO), kayak rivière Faaroa (~9h30), ferme Vairua Perles (lun–ven) et journée Taha’a (jardin de corail, Vallée de la Vanille, perles & Pari Pari).',
      vigilance: 'Appeler Sunset Beach mar. 22 déc. (19h30–21h30 FR). Plans B annulables : Fare Oviri (~572 €), Te Fare Manulani (~540 €), Raiatea Sur Mer (~668 €).'
    },
    {
      key: 'Bora Bora', labelDir: 'dir-n', step: 3,
      status: '🟡 Devis Pearl (-25 %) en attente · ou Maitai Pilotis + 1n île',
      label: '3 · Bora-Bora', nights: '3 nuits', dates: 'Ven. 28 → Lun. 31 mai (J8–J10)', color: '#b07a2c',
      lat: -16.5033, lng: -151.7417, zoom: 11,
      transport: 'Vol 2 Pass Fenua (20 min) · Navette Vaitape gratuite',
      highlights: '1n île principale & coucher de soleil Matira (J8), canons US & entrée sur pilotis samedi après-midi (J9), journée ZÉRO RÉVEIL sur pilotis & option hélico dimanche (J10).',
      vigilance: 'Règle d’or : zéro réveil imposé pendant les 2 nuits sur pilotis ! Dimanche 30 mai à Bora évite les fermetures dominicales des fermes perlières ailleurs.'
    },
    {
      key: 'Rangiroa', labelDir: 'dir-n', step: 4,
      status: '🟢 Réservé annulable : Rangiroa Reef Lodge (387 € · espèces)',
      label: '4 · Rangiroa', nights: '3 nuits', dates: 'Lun. 31 mai → Jeu. 3 juin (J11–J13)', color: '#0a6c8c',
      lat: -14.9650, lng: -147.6550, zoom: 10,
      transport: 'Vol 3 Pass Fenua (~1h10) · Combiné Le Triangle J12 (~8h, Tôt #2)',
      highlights: 'Snorkeling/plongée Tiputa 14h & dauphins (J11), combiné Le Triangle : Lagon Bleu + Île aux Récifs + Tiputa (J12), Lagon Vert ou plongée + Gauguin’s Pearl & Vin de Tahiti à vélo (J13).',
      vigilance: 'Paiement Reef Lodge (387 €) et Le Triangle en espèces XPF (DAB présents à Rangiroa). Eau non potable : gourdes filtrantes.'
    },
    {
      key: 'Fakarava', labelDir: 'dir-e', step: 5,
      status: '🟢 Tampon Takava (~971 €) + suivi Havaiki / KoriKori / Fafapiti',
      label: '5 · Fakarava', nights: '5 nuits', dates: 'Jeu. 3 → Mar. 8 juin (J14–J18)', color: '#a63a64',
      lat: -16.2200, lng: -145.5600, zoom: 9,
      transport: 'Vol 4 Pass Fenua (40 min) · Double plongée Nord J15 (Tôt #3) & Passe Sud J17 (Tôt #4)',
      highlights: 'Vélo quai aux requins dormeurs (J14), double plongée Passe Nord Garuae (J15), loterie perle Havaiki 9h & lagon (J16), Passe Sud Tumakohua + Sables roses (J17), phare Topaka & plage PK 9 (J18).',
      vigilance: 'Appel Havaiki mar. 22 déc. (+689 40 93 40 15) ; KoriKori 5n en cours ; Fafapiti libre 5–8 juin (~835 € DP, acompte non remboursable).'
    },
    {
      key: 'Tahiti', labelDir: 'dir-se', step: 6,
      status: '🟡 Devis Le Tahiti Pearl + nuit proche aéroport (9–10 juin)',
      label: '6 · Tahiti', nights: '2 nuits', dates: 'Mar. 8 → Jeu. 10 juin (J19–J21)', color: '#0b6f72',
      lat: -17.5373, lng: -149.5665, zoom: 10,
      transport: 'Vol 5 Pass Fenua (8 juin) · Vol international retour AF019 le 10 juin à 07h40',
      highlights: 'Zéro plongée, marché couvert de Papeete ou piscine (J19), tour de l’île libre ou option Tetiaroa + nuit proche aéroport (J20), décollage AF019 07h40 (J21).',
      vigilance: 'Si 1 seule nuit à Arue (8–9 juin), bloquer Airport Motel (~119 €) ou Fare Suisse (~99 €) le 9–10 juin.'
    }
  ];

  const DAY_ROUTES = [
    {
      id: 'j1', num: 1, island: 'Moorea', stayLabel: 'Moorea · Cool', shortLabel: 'J1 Ven. 21 · Arrivée, ferry & sunset Moorea',
      date: 'Ven. 21 mai 2027', title: 'Arrivée 05h30, ferry direct & coucher de soleil', color: '#2f7d4f',
      stops: [
        { time: '05h30', name: 'Aéroport Tahiti-Faa’a', detail: 'Atterrissage AF026 & taxi vers le port (~20 min).', lat: -17.55959, lng: -149.61078, dir: 'alt-left' },
        { time: '07h00', name: 'Gare maritime Papeete', detail: 'Ferry piéton Aremiti / Vaeara’i / Tauati vers Moorea.', lat: -17.53730, lng: -149.56650, dir: 'alt-top' },
        { time: '08h30', name: 'Port de Vaiare (Moorea)', detail: 'Prise de la voiture de location (rendue à Temae J5).', lat: -17.52000, lng: -149.77879, dir: 'alt-bottom' },
        { time: 'Aprem', name: 'Belvédère Toatea & Installation', detail: 'Installation, grande sieste et coucher de soleil.', lat: -17.49819, lng: -149.76065, dir: '' }
      ]
    },
    {
      id: 'j2', num: 2, island: 'Moorea', stayLabel: 'Moorea · Cool (~9h30)', shortLabel: 'J2 Sam. 22 · Trois Pinus, Pareomana & Ta’ahiamanu',
      date: 'Sam. 22 mai 2027', title: 'Trois Pinus (~9h30), Pareomana & plage Ta’ahiamanu', color: '#2f7d4f',
      stops: [
        { time: '09h30', name: 'Belvédère & Col des Trois Pinus', detail: 'Rando panoramique (~1h30 A/R) au départ du Belvédère.', lat: -17.54038, lng: -149.82682, dir: 'alt-bottom' },
        { time: '11h30', name: 'Lycée agricole d’Opunohu', detail: 'Pause glace/fruits sur la descente (éviter la route des Ananas !).', lat: -17.53633, lng: -149.82950, dir: 'alt-left' },
        { time: '< 14h', name: 'Atelier Pareomana', detail: 'Fabrication de paréo peint au soleil avant 14h.', lat: -17.49454, lng: -149.87211, dir: 'alt-bottom' },
        { time: '15h30', name: 'Plage de Ta’ahiamanu', detail: 'Baignade, snorkeling raies/requins-citrons et coucher de soleil.', lat: -17.49173, lng: -149.85081, dir: 'alt-top' }
      ]
    },
    {
      id: 'j3', num: 3, island: 'Moorea', stayLabel: 'Moorea · Cool', shortLabel: 'J3 Dim. 23 · Lagon Captain Taina ou kayaks Tipaniers',
      date: 'Dim. 23 mai 2027', title: 'Sortie lagon Captain Taina (9h30/12h30) ou kayaks Tipaniers', color: '#2f7d4f',
      stops: [
        { time: '9h30/12h30', name: 'Plage des Tipaniers', detail: 'Départ sortie Captain Taina ou location de kayaks.', lat: -17.49050, lng: -149.91420, dir: 'alt-left' },
        { time: 'Midi', name: 'Motus Tiahura & Fareone', detail: 'Lagon turquoise, raies et motus (jamais à la nage : courants !).', lat: -17.48737, lng: -149.91210, dir: 'alt-top' },
        { time: '19h00', name: 'Secteur Haapiti / Tiahura', detail: 'Soirée douce bord de lagon (ex. Lézard Jaune sur réservation).', lat: -17.49352, lng: -149.89917, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j4', num: 4, island: 'Moorea', stayLabel: 'Moorea · Cool', shortLabel: 'J4 Lun. 24 · Plage Temae, massage & Coco Beach / roulottes',
      date: 'Lun. 24 mai 2027', title: 'Plage Temae, massage Aux Colorées & Coco Beach ou roulottes', color: '#2f7d4f',
      stops: [
        { time: 'Matin', name: 'Plage de Temae', detail: 'Grande plage de sable blanc et jardin de corail face à Tahiti.', lat: -17.49819, lng: -149.76065, dir: '' },
        { time: 'Midi', name: 'Coco Beach (motu) ou Maharepa', detail: 'Coco Beach (à réserver des mois à l’avance, vérifier jour d’ouverture) ou snack.', lat: -17.49204, lng: -149.90562, dir: 'alt-top' },
        { time: 'Aprem', name: 'Aux Colorées & Roulottes (Maharepa)', detail: 'Massage duo Aux Colorées puis roulottes (espèces à La Grand Voile).', lat: -17.48531, lng: -149.79875, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j5', num: 5, island: 'Raiatea', stayLabel: 'Transit · Vol 1', shortLabel: 'J5 Mar. 25 · Vol Raiatea & Marae Taputapuatea',
      date: 'Mar. 25 mai 2027', title: 'Vol vers Raiatea & Marae Taputapuatea', color: '#3d6392',
      stops: [
        { time: 'Départ', name: 'Aéroport Moorea-Temae', detail: 'Restitution voiture & Vol 1 Pass Fenua (< 1er juin = tarif bas).', lat: -17.48984, lng: -149.76134, dir: '' },
        { time: 'Arrivée', name: 'Aéroport de Raiatea', detail: 'Voiture de location & installation 3 nuits.', lat: -16.72520, lng: -151.46682, dir: 'alt-left' },
        { time: 'Midi', name: 'Uturoa', detail: 'Courses, DAB et pause déjeuner.', lat: -16.73330, lng: -151.43330, dir: 'alt-top' },
        { time: 'Aprem', name: 'Marae Taputapuatea (UNESCO)', detail: 'Grand sanctuaire sacré polynésien face à la passe d’Opoa.', lat: -16.84140, lng: -151.37240, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j6', num: 6, island: 'Raiatea', stayLabel: 'Raiatea · Cool (~9h30)', shortLabel: 'J6 Mer. 26 · Kayak rivière Faaroa & Vairua Perles',
      date: 'Mer. 26 mai 2027', title: 'Kayak rivière Faaroa (~9h30) & ferme Vairua Perles', color: '#3d6392',
      stops: [
        { time: '09h30', name: 'Rivière de Faaroa', detail: 'Kayak au cœur de la forêt tropicale sur la seule rivière navigable.', lat: -16.81667, lng: -151.41667, dir: 'alt-left' },
        { time: '13h30', name: 'Ferme Vairua Perles', detail: 'Visite guidée (lun–ven 9h–16h) & perles direct producteur.', lat: -16.83525, lng: -151.38500, dir: 'alt-top' },
        { time: '16h30', name: 'Côte de Raiatea', detail: 'Baignade lagon & coucher de soleil.', lat: -16.84140, lng: -151.37240, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j7', num: 7, island: 'Raiatea', stayLabel: 'Taha’a · Tôt #1 (~8h15)', shortLabel: 'J7 Jeu. 27 · Bateau Taha’a : vanille, corail & perles',
      date: 'Jeu. 27 mai 2027', title: 'Journée bateau Taha’a : jardin de corail, vanille, perles & Pari Pari', color: '#3d6392',
      stops: [
        { time: '08h15', name: 'Quai d’Uturoa', detail: 'Départ bateau journée vers Taha’a (Are Tour / Destination Lagon).', lat: -16.73330, lng: -151.43330, dir: 'alt-bottom' },
        { time: '10h00', name: 'Vallée de la Vanille (Faaaha)', detail: 'Visite guidée des lianes en saison de récolte & achat direct.', lat: -16.62472, lng: -151.45972, dir: 'alt-right' },
        { time: '11h30', name: 'Ferme perlière & Domaine Pari Pari', detail: 'Perles familiales et rhumerie/huiles artisanales.', lat: -16.63580, lng: -151.49148, dir: 'alt-left' },
        { time: '14h00', name: 'Jardin de corail de Tautau', detail: 'Déjeuner motu et snorkeling dérivant face à Bora-Bora.', lat: -16.58430, lng: -151.49088, dir: 'alt-top' }
      ]
    },
    {
      id: 'j8', num: 8, island: 'Bora Bora', stayLabel: 'Bora · Cool', shortLabel: 'J8 Ven. 28 · Vol Bora-Bora & coucher de soleil Matira',
      date: 'Ven. 28 mai 2027', title: 'Vol Bora-Bora (20 min), check-in île & coucher de soleil Matira', color: '#b07a2c',
      stops: [
        { time: 'Matin', name: 'Aéroport Motu Mute', detail: 'Arrivée aérienne sur le lagon (hublot gauche) & navette Vaitape.', lat: -16.44438, lng: -151.75129, dir: 'alt-top' },
        { time: 'Midi', name: 'Quai de Vaitape', detail: 'Transfert vers le sud de l’île principale.', lat: -16.50652, lng: -151.74360, dir: 'alt-left' },
        { time: 'Aprem', name: 'Plage de Matira', detail: 'Check-in 1 nuit île principale, baignade & coucher de soleil.', lat: -16.53766, lng: -151.73948, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j9', num: 9, island: 'Bora Bora', stayLabel: 'Bora · Entrée pilotis', shortLabel: 'J9 Sam. 29 · Tour tranquille, canons & entrée sur pilotis',
      date: 'Sam. 29 mai 2027', title: 'Tour tranquille / canons / plage & entrée sur pilotis', color: '#b07a2c',
      stops: [
        { time: 'Matin', name: 'Canons US & Tour côtier', detail: 'Balade tranquille sans réveil vers les points de vue du lagon.', lat: -16.48007, lng: -151.74499, dir: 'alt-top' },
        { time: 'Midi', name: 'Plage de Matira', detail: 'Déjeuner léger face au lagon.', lat: -16.53766, lng: -151.73948, dir: 'alt-bottom' },
        { time: '15h00', name: 'Bungalow sur Pilotis (Pearl ou Maitai)', detail: 'Entrée sur pilotis pour 2 nuits de rêve sans réveil !', lat: -16.47615, lng: -151.77242, dir: 'alt-left' }
      ]
    },
    {
      id: 'j10', num: 10, island: 'Bora Bora', stayLabel: 'Pilotis · Zéro réveil', shortLabel: 'J10 Dim. 30 · Zéro réveil pilotis, lagon & option hélico',
      date: 'Dim. 30 mai 2027', title: 'Zéro réveil sur pilotis : kayak, snorkeling & option hélico', color: '#b07a2c',
      stops: [
        { time: 'Libre', name: 'Lagon depuis votre Pilotis', detail: 'Grasse matinée, kayak et snorkeling direct depuis la terrasse.', lat: -16.47615, lng: -151.77242, dir: 'alt-left' },
        { time: 'Option', name: 'Survol Mont Otemanu (20 min)', detail: 'Hélicoptère Tahiti Nui (~704 € à deux).', lat: -16.50161, lng: -151.73327, dir: '' },
        { time: 'Option +', name: 'Cœur de Tupai (30 min)', detail: 'Extension survol de l’atoll cœur (+350 €).', lat: -16.25764, lng: -151.81804, dir: 'alt-top' }
      ]
    },
    {
      id: 'j11', num: 11, island: 'Rangiroa', stayLabel: 'Rangiroa · Cool', shortLabel: 'J11 Lun. 31 · Vol Rangiroa & Tiputa à 14h',
      date: 'Lun. 31 mai 2027', title: 'Vol Rangiroa, check-in Reef Lodge & Tiputa à 14h', color: '#0a6c8c',
      stops: [
        { time: 'Matin', name: 'Aéroport de Rangiroa', detail: 'Vol 3 depuis Bora-Bora (~1h10).', lat: -14.95325, lng: -147.66446, dir: 'alt-left' },
        { time: 'Midi', name: 'Rangiroa Reef Lodge (✓ 387 €)', detail: 'Installation 3 nuits en studio climatisé (espèces XPF).', lat: -14.95150, lng: -147.67450, dir: 'alt-bottom' },
        { time: '14h / 17h', name: 'Passe de Tiputa', detail: 'Plongée ou snorkeling à 14h + dauphins dans les vagues au sunset.', lat: -14.97118, lng: -147.62856, dir: 'alt-top' }
      ]
    },
    {
      id: 'j12', num: 12, island: 'Rangiroa', stayLabel: 'Rangiroa · Tôt #2 (~8h)', shortLabel: 'J12 Mar. 1er · Combiné Le Triangle (Lagon Bleu & Récifs)',
      date: 'Mar. 1er juin 2027', title: 'Combiné Le Triangle : Lagon Bleu, Île aux Récifs & Tiputa', color: '#0a6c8c',
      stops: [
        { time: '08h00', name: 'Départ Passe / Quai Tiputa', detail: 'Embarquement journée Le Triangle (prévoir espèces XPF).', lat: -14.97118, lng: -147.62856, dir: 'alt-top' },
        { time: '09h30', name: 'Lagon Bleu de Rangiroa', detail: 'Lagune turquoise irréelle et bébés requins pointes noires.', lat: -15.10019, lng: -147.92793, dir: 'alt-left' },
        { time: '13h30', name: 'Île aux Récifs (feo)', detail: 'Barbecue motu & piscines naturelles dans le corail fossilisé.', lat: -15.12500, lng: -147.64500, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j13', num: 13, island: 'Rangiroa', stayLabel: 'Rangiroa · Cool', shortLabel: 'J13 Mer. 2 · Lagon Vert / plongée, Gauguin’s Pearl & Vin',
      date: 'Mer. 2 juin 2027', title: 'Lagon Vert (ou plongée), Gauguin’s Pearl & Vin de Tahiti', color: '#0a6c8c',
      stops: [
        { time: 'Matin/14h', name: 'Lagon Vert ou Passe Tiputa', detail: 'Sortie douce Lagon Vert (ou plongée ≥18–24h avant vol J14).', lat: -14.97118, lng: -147.62856, dir: 'alt-top' },
        { time: '14h00', name: 'Ferme Gauguin’s Pearl', detail: 'Visite guidée à vélo (ouverte lun–ven à 14h).', lat: -14.95319, lng: -147.66958, dir: 'alt-bottom' },
        { time: '16h30', name: 'Cave Vin de Tahiti & Rhum Mana’o', detail: 'Dégustation des vins de corail près d’Avatoru (fermé dim.).', lat: -14.94678, lng: -147.68879, dir: 'alt-top' },
        { time: '18h00', name: 'Village & DAB Avatoru', detail: 'Retrait espèces XPF pour Fakarava.', lat: -14.94581, lng: -147.70594, dir: 'alt-left' }
      ]
    },
    {
      id: 'j14', num: 14, island: 'Fakarava', stayLabel: 'Transit · Vol 4', shortLabel: 'J14 Jeu. 3 · Vol Fakarava & quai aux requins dormeurs',
      date: 'Jeu. 3 juin 2027', title: 'Vol vers Fakarava & vélo calme au quai aux requins dormeurs', color: '#a63a64',
      stops: [
        { time: 'Matin', name: 'Aérodrome de Fakarava', detail: 'Vol 4 depuis Rangiroa (40 min).', lat: -16.05407, lng: -145.65642, dir: 'alt-left' },
        { time: 'Midi', name: 'Installation Fakarava Nord', detail: 'Tampon Takava Lodge (~971 €) ou Havaiki / KoriKori / split.', lat: -16.12668, lng: -145.57933, dir: 'alt-bottom' },
        { time: '16h30', name: 'Quai de Rotoava (Requins dormeurs)', detail: 'Balade vélo & requins dormeurs au quai (glace/dîner O2 Coco).', lat: -16.05638, lng: -145.61859, dir: 'alt-right' }
      ]
    },
    {
      id: 'j15', num: 15, island: 'Fakarava', stayLabel: 'Fakarava · Tôt #3 (~8h)', shortLabel: 'J15 Ven. 4 · Double plongée Passe Nord (Garuae) & sieste',
      date: 'Ven. 4 juin 2027', title: 'Double plongée Passe Nord (Garuae) & sieste plage', color: '#a63a64',
      stops: [
        { time: '08h00', name: 'Départ Club Rotoava', detail: 'Embarquement plongée (O2 Fakarava / Topdive / Kaina).', lat: -16.05638, lng: -145.61859, dir: 'alt-right' },
        { time: '09h00', name: 'Passe Nord de Garuae (1,6 km)', detail: 'Double plongée dans la plus grande passe de Polynésie.', lat: -16.06429, lng: -145.68220, dir: 'alt-left' },
        { time: 'Aprem', name: 'Plage de votre pension', detail: 'Après-midi 100 % repos, hamac et baignade.', lat: -16.12668, lng: -145.57933, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j16', num: 16, island: 'Fakarava', stayLabel: 'Fakarava · Cool (9h)', shortLabel: 'J16 Sam. 5 · Loterie perle Havaiki (9h) & lagon libre',
      date: 'Sam. 5 juin 2027', title: 'Loterie perle Havaiki (9h), transfert si split & lagon libre', color: '#a63a64',
      stops: [
        { time: '09h00', name: 'Ferme perlière Havaiki', detail: 'Loterie de la perle (3 700 XPF — vérifier ouverture sam. vs ven.).', lat: -16.07266, lng: -145.61489, dir: 'alt-right' },
        { time: '13h00', name: 'Option transfert PK 15 (Fafapiti)', detail: 'Uniquement si option split 3–5 + 5–8 juin retenue.', lat: -16.17233, lng: -145.54928, dir: 'alt-bottom' },
        { time: 'Aprem', name: 'Lagon de Fakarava Nord', detail: 'Kayak, paddle et snorkeling en liberté.', lat: -16.12668, lng: -145.57933, dir: 'alt-left' }
      ]
    },
    {
      id: 'j17', num: 17, island: 'Fakarava', stayLabel: 'Fakarava · Tôt #4 (~8h30)', shortLabel: 'J17 Dim. 6 · Passe Sud (Tumakohua) & Sables roses',
      date: 'Dim. 6 juin 2027', title: 'Excursion Passe Sud (mur de requins) & Sables roses', color: '#a63a64',
      stops: [
        { time: '08h30', name: 'Départ bateau Nord → Sud', detail: 'Traversée du lagon (~1h30, bateau ≤ 12 pers.).', lat: -16.05638, lng: -145.61859, dir: 'alt-top' },
        { time: '10h00', name: 'Passe Sud Tumakohua & Tetamanu', detail: 'Mur de requins gris (plongée ou snorkeling) & église en corail 1874.', lat: -16.51431, lng: -145.45958, dir: 'alt-bottom' },
        { time: '13h00', name: 'Sables Roses & Hirifa', detail: 'Pique-nique et baignade sur les bancs de sable rose.', lat: -16.44966, lng: -145.36670, dir: 'alt-right' }
      ]
    },
    {
      id: 'j18', num: 18, island: 'Fakarava', stayLabel: 'Fakarava · Cool', shortLabel: 'J18 Lun. 7 · Phare de Topaka & plage PK 9 à vélo',
      date: 'Lun. 7 juin 2027', title: 'Phare de Topaka & plage du PK 9 à vélo', color: '#a63a64',
      stops: [
        { time: 'Matin', name: 'Ancien phare de Topaka', detail: 'Balade à vélo (ou dernière plongée matin ≥ 18–24 h pré-vol).', lat: -16.04861, lng: -145.64222, dir: 'alt-top' },
        { time: 'Midi', name: 'Plage sauvage du PK 9', detail: 'Baignade et détente sur le plus beau sable blanc du Nord.', lat: -16.06429, lng: -145.68220, dir: 'alt-left' },
        { time: '18h00', name: 'Coucher de soleil Fakarava', detail: 'Dernière soirée paisible aux Tuamotu.', lat: -16.05638, lng: -145.61859, dir: 'alt-right' }
      ]
    },
    {
      id: 'j19', num: 19, island: 'Tahiti', stayLabel: 'Transit · Vol 5', shortLabel: 'J19 Mar. 8 · Vol Tahiti, piscine ou marché de Papeete',
      date: 'Mar. 8 juin 2027', title: 'Zéro plongée, vol vers Tahiti, piscine ou marché de Papeete', color: '#0b6f72',
      stops: [
        { time: 'Matin', name: 'Aéroport Tahiti-Faa’a', detail: 'Arrivée Vol 5 depuis Fakarava (~1h10).', lat: -17.55959, lng: -149.61078, dir: 'alt-left' },
        { time: 'Midi', name: 'Marché couvert de Papeete & Vaiete', detail: 'Souvenirs, vanille, monoï & roulottes le soir.', lat: -17.53730, lng: -149.56650, dir: 'alt-top' },
        { time: 'Aprem', name: 'Le Tahiti by Pearl Resorts (Arue)', detail: 'Détente piscine et plage de sable noir (devis Pearl en cours).', lat: -17.51791, lng: -149.50666, dir: 'alt-right' }
      ]
    },
    {
      id: 'j20', num: 20, island: 'Tahiti', stayLabel: 'Tahiti · Cool (ou Tôt #5)', shortLabel: 'J20 Mer. 9 · Tour de l’île (ou Tetiaroa) & nuit aéroport',
      date: 'Mer. 9 juin 2027', title: 'Tour de l’île libre (ou sortie Tetiaroa) & nuit proche aéroport', color: '#0b6f72',
      stops: [
        { time: 'Option A', name: 'Cascades Faaurumai / Tour libre', detail: 'Journée cool autour de Tahiti sans réveil matinal.', lat: -17.52838, lng: -149.39536, dir: 'alt-right' },
        { time: 'Option B', name: 'Atoll de Tetiaroa (catamaran)', detail: 'Excursion journée selon budget (~430 € à deux, Tôt #5).', lat: -17.00584, lng: -149.56121, dir: 'alt-top' },
        { time: 'Soir', name: 'Tahiti Airport Motel / Fare Suisse', detail: 'Nuit stratégique proche Faa’a avant le vol de 07h40.', lat: -17.55983, lng: -149.60912, dir: 'alt-left' }
      ]
    },
    {
      id: 'j21', num: 21, island: 'Vol retour', stayLabel: 'Vol 07h40', shortLabel: 'J21 Jeu. 10 · Vol retour AF019 à 07h40',
      date: 'Jeu. 10 juin 2027', title: 'Vol international retour AF019 à 07h40', color: '#6a5086',
      stops: [
        { time: '05h15', name: 'Terminal 1 Tahiti-Faa’a (AF019 07h40)', detail: 'Décollage 07h40 → transit LAX (ESTA) → CDG T5 ven. 11/06 16h45 → Bordeaux.', lat: -17.55959, lng: -149.61078, dir: 'alt-top' }
      ]
    }
  ];
  const DAY_ROUTE_BY_ID = {};
  DAY_ROUTES.forEach(d => { DAY_ROUTE_BY_ID[d.id] = d; });

  const EXCURSION_SPOTS = [
    { name: 'Taha’a & Vallée de la Vanille', day: 'J7', desc: 'Journée bateau (Tôt #1) : jardin de corail, vanille, perles & Pari Pari.', lat: -16.6247, lng: -151.4597, fromLat: -16.7333, fromLng: -151.4333 },
    { name: 'Atoll de Tupai (option hélico)', day: 'J10', desc: 'Survol hélicoptère 20 ou 30 min depuis Bora-Bora.', lat: -16.2576, lng: -151.8180, fromLat: -16.5033, fromLng: -151.7417 },
    { name: 'Lagon Bleu & Île aux Récifs', day: 'J12', desc: 'Combiné Le Triangle (Tôt #2) à Rangiroa.', lat: -15.1002, lng: -147.9279, fromLat: -14.9650, fromLng: -147.6550 },
    { name: 'Passe Sud & Sables Roses', day: 'J17', desc: 'Excursion Tumakohua + Sables roses (Tôt #4) à Fakarava.', lat: -16.5143, lng: -145.4596, fromLat: -16.2200, fromLng: -145.5600 },
    { name: 'Atoll de Tetiaroa (option)', day: 'J20', desc: 'Option catamaran à la journée depuis Papeete.', lat: -17.0058, lng: -149.5612, fromLat: -17.5373, fromLng: -149.5665 }
  ];

  // Main transport legs across Société -> Tuamotu -> Tahiti (indices refer to ESCALES 0..5)
  const CIRCUIT_LEGS = [
    { from: 5, to: 0, mode: 'ferry',  badge: '⛴️J1', curve: -0.42, color: '#0ea5a4', dash: null,  label: 'J1 matin · Ferry direct Tahiti → Moorea dès l’atterrissage (30–45 min, ~36–69 € taxi inclus)' },
    { from: 0, to: 1, mode: 'air',    badge: '✈️1',  curve: -0.20, color: '#083b3d', dash: '7 5', label: 'J5 · Vol 1 Pass Fenua : Moorea → Raiatea (25 mai < 1er juin = verrouille le tarif basse saison !)' },
    { from: 1, to: 2, mode: 'air',    badge: '✈️2',  curve: -0.38, color: '#083b3d', dash: '7 5', label: 'J8 · Vol 2 Pass Fenua : Raiatea → Bora Bora (20 min + navette bateau Vaitape incluse)' },
    { from: 2, to: 3, mode: 'air',    badge: '✈️3',  curve: -0.16, color: '#083b3d', dash: '7 5', label: 'J11 · Vol 3 Pass Fenua : Bora Bora → Rangiroa (~1h10, cap sur les Tuamotu !)' },
    { from: 3, to: 4, mode: 'air',    badge: '✈️4',  curve: -0.22, color: '#083b3d', dash: '7 5', label: 'J14 · Vol 4 Pass Fenua : Rangiroa → Fakarava (40 min, 5 nuits sur place)' },
    { from: 4, to: 5, mode: 'retour', badge: '✈️5',  curve:  0.18, color: '#b45b3e', dash: '8 6', label: 'J19 · Vol 5 Pass Fenua : Fakarava → Tahiti (~1h10, 2 dernières nuits avant AF019)' }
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
      programme: { h1: 'Programme anti-rush (J1–J21)', sub: 'Lecture visuelle en un coup d’œil : accès direct par île et filtres temps forts (plongées, vanille, pilotis, lagons).' },
      hotels:    { h1: 'Hôtels encore à choisir', sub: 'Cartes interactives par île et fiches comparatives (mise à jour du 21 décembre 2026).' },
      reserver:  { h1: 'À réserver & appels du 22 déc.', sub: 'Appels Sunset Beach & Havaiki (19h30–21h30), suivi devis Pearl / KoriKori et verrou Air Tahiti.' },
      savoir:    { h1: 'Budget actualisé & infos pratiques', sub: 'Matrice réelle vs 10 800 €, tables de Moorea, stratégie plongée Tuamotu et achats.' },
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


  // --- Grounded Hotel Candidates, Verified Coordinates & Interactive Island Maps (v10 Dec 21 evening) ---
  const HOTEL_SCENARIO_TARGETS = { 1: 5359, 2: 6014, 3: 6067 };
  const HOTEL_STAGE_BY_ISLAND = {
    'Moorea': 'moorea',
    'Raiatea': 'raiatea',
    'Bora Bora': 'borabora',
    'Rangiroa': 'rangiroa',
    'Fakarava': 'fakarava',
    'Tahiti': 'tahiti_retour'
  };

  let hotelFilterMode = 'pending'; // 'pending' = 5 islands with active choices; 'all' = all 6
  let expandedBookedStages = {};
  const hotelMapRegistry = {};

  const HOTEL_STAGES = [
    {
      id: 'moorea',
      shortNav: '1 · Moorea (4n)',
      needsChoice: true,
      step: 'Étape 1 · Ven. 21 → Mar. 25 mai 2027 (4 nuits)',
      title: 'Moorea — Trio à départager (rien de réservé)',
      nights: 4,
      pillClass: 'moorea',
      islandStatus: '🟠 À trancher (3 pistes + 1 plan B)',
      defaultStatus: 'todo',
      defaultRef: 'Trio ouvert : Temanoha (580 € Genius, choisir « Bungalow » 1 canapé-lit), Fare Tiaia (1 288 €, vérifier offre flexible) ou Fare Oaoa (vérifier en 4n).',
      advice: 'Moorea Beach Lodge et Fare Edith / Fare Miti sont complets. Taxe Moorea-Maiao 2027 à anticiper si non incluse : 600 XPF/pers./nuit (~40 € à deux sur 4 nuits).',
      defaultCostByScen: { 1: 580, 2: 580, 3: 1288 },
      defaultOptByScen: { 1: 'moo_temanoha', 2: 'moo_temanoha', 3: 'moo_tiaia' },
      landmarks: [
        { name: '⛴️ Ferry Vaiare', lat: -17.52000, lng: -149.77879 },
        { name: '✈️ Aéroport Temae', lat: -17.48984, lng: -149.76134 },
        { name: '🏖️ Plage Ta’ahiamanu', lat: -17.49173, lng: -149.85081 },
        { name: '⛰️ Belvédère & 3 Pinus', lat: -17.54038, lng: -149.82682 }
      ],
      options: [
        {
          id: 'moo_temanoha',
          num: 1,
          pinLabel: '1 · Temanoha (580 €)',
          lat: -17.51863,
          lng: -149.82193,
          labelDir: 'dir-bottom',
          stateTag: '🟠 -10 % Genius · Budget #1',
          stateClass: 'open',
          name: 'Eco Lodge Village Temanoha',
          zone: 'Vallée de Paopao (au lieu de 644 € · direct 19 000 XPF/n ≈ 637 €)',
          price: '580 € les 4n',
          estTotal: 580,
          specs: ['🛋️ Choisir « Bungalow » (1 canapé-lit, 45 m²)', '🌬️ Sans clim (ventilo + moustiquaires)', '🌿 Sans plage · Piscine', '🛡️ Annulable 21/04/2027'],
          pro: 'Économise 708 € vs Fare Tiaia ; le « Bungalow » (1 canapé-lit) laisse un salon plus spacieux que le « Standard » (2 canapés-lits).',
          con: '2 derniers km sur chemin de terre, pas de clim ; petit-déjeuner 13 € (1 500 XPF direct).'
        },
        {
          id: 'moo_tiaia',
          num: 2,
          pinLabel: '2 · Fare Tiaia (1 288 €)',
          lat: -17.47583,
          lng: -149.77526,
          labelDir: 'dir-left',
          stateTag: '🟠 Plage privée Motu Tiaia',
          stateClass: 'open',
          name: 'Fare Tiaia Beach (Bungalow Tropical Poeiti)',
          zone: 'Teavaro / Motu Tiaia (~2 km aéroport · ~5 km ferry)',
          price: '1 288 € (~322 €/n)',
          estTotal: 1288,
          specs: ['🏖️ Plage privée', '❄️ Climatisation', '🚲 Vélos / kayaks / paddles incl.', '⚠️ Vérifier « offre flexible »'],
          pro: 'Pieds dans le sable, coup de cœur Lonely Planet, ultra-pratique à l’arrivée ferry et au départ avion.',
          con: 'Vérifier l’offre flexible avant paiement (CGV directes : acompte 50 %, pénalités J-90), PDJ 2 500 XPF/pers (~168 € / 4 matins) + caution 10 000 XPF (~84 €).'
        },
        {
          id: 'moo_oaoa',
          num: 3,
          pinLabel: '3 · Fare Oaoa (~1 030 € est.)',
          lat: -17.56171,
          lng: -149.87137,
          labelDir: 'dir-right',
          stateTag: '🟠 À vérifier en 4 nuits',
          stateClass: 'open',
          name: 'Fare Oaoa Haapiti',
          zone: 'Côte ouest · Haapiti PK 23,9 côté mer',
          price: '~1 030 € est. (1 287 € / 5n)',
          estTotal: 1030,
          specs: ['🏖️ Bord de lagon', '❄️ Clim & cuisine', '🥐 PDJ, piscine & jacuzzi', '⚠️ Repéré sur 5 nuits'],
          pro: 'Compromis plage + équipements pile entre Temanoha (580 €) et Fare Tiaia (1 288 €).',
          con: '5 nuits décaleraient la suite du voyage : vérifier la dispo en 4 nuits (~257 €/n) et l’annulation gratuite.'
        },
        {
          id: 'moo_maatea',
          num: 4,
          pinLabel: '4 · Maatea Tahatai (~889 €)',
          lat: -17.58523,
          lng: -149.81085,
          labelDir: 'dir-right',
          stateTag: 'Plan B plage LP €€',
          stateClass: 'open',
          name: 'Moorea Maatea Tahatai Lodge (plan B)',
          zone: 'Sud-Est · Maatea PK 14,2 côté mer (4,8/5)',
          price: '~889 € (~222 €/n)',
          estTotal: 889,
          specs: ['🏖️ Plage privée sable', '❄️ Climatisation', '🍳 Kitchenette', '🛡️ 4 nuits sans décaler'],
          pro: 'Adresse plage €€ du Lonely Planet encore ouverte directement sur vos 4 nuits.',
          con: 'Plus éloigné des deux baies du nord (~20 min en voiture).'
        }
      ]
    },
    {
      id: 'raiatea',
      shortNav: '2 · Raiatea (3n)',
      needsChoice: true,
      step: 'Étape 2 · Mar. 25 → Ven. 28 mai 2027 (3 nuits)',
      title: 'Raiatea — Priorité (aucun tampon · appel le 22 déc. + 3 plans B)',
      nights: 3,
      pillClass: 'raiatea',
      islandStatus: '🔴 Appel mar. 22 déc. (19h30–21h30)',
      defaultStatus: 'quote',
      defaultRef: 'Mail envoyé à resa@sunset-raiatea.com ; appel prévu mar. 22 déc. (19h30–21h30) au +689 40 66 33 47. Plans B : Fare Oviri (~572 €), Manulani (~540 €), Raiatea Sur Mer (~668 €).',
      advice: 'Aucune réservation tampon sur Raiatea : vérifier la mention « annulation gratuite » avant de bloquer un plan B, et vérifier la facturation du +689 sur ton forfait mobile.',
      defaultCostByScen: { 1: 572, 2: 572, 3: 572 },
      defaultOptByScen: { 1: 'rai_oviri', 2: 'rai_oviri', 3: 'rai_oviri' },
      landmarks: [
        { name: '✈️ Aéroport Raiatea', lat: -16.72520, lng: -151.46682 },
        { name: '⛴️ Quai Uturoa (départ Taha’a)', lat: -16.73330, lng: -151.43330 },
        { name: '🏛️ Marae Taputapuatea', lat: -16.84140, lng: -151.37240 },
        { name: '🌿 Vallée Vanille (Taha’a)', lat: -16.62472, lng: -151.45972 }
      ],
      options: [
        {
          id: 'rai_sunset',
          num: 1,
          pinLabel: '1 · Sunset Beach (~830 €)',
          lat: -16.73237,
          lng: -151.48209,
          labelDir: 'dir-left',
          stateTag: '📞 Appel mar. 22 déc.',
          stateClass: 'quote',
          name: 'Sunset Beach Motel',
          zone: 'Apooiti (~5 min aéroport · +689 40 66 33 47)',
          price: '~830 € (99 000 XPF)',
          estTotal: 830,
          specs: ['🌅 Ponton coucher de soleil', '🍳 Cuisine équipée', '🛶 Kayaks gratuits', '✉️ Mail envoyé'],
          pro: 'Tout près d’Uturoa et des bateaux pour Taha’a (J7 ~8h15) ; couchers de soleil réputés.',
          con: 'Sans plage de sable ; ajoute ~+258 € par rapport au plan B Fare Oviri (~572 €).'
        },
        {
          id: 'rai_oviri',
          num: 2,
          pinLabel: '2 · Fare Oviri (~572 €)',
          lat: -16.84766,
          lng: -151.36059,
          labelDir: 'dir-right',
          stateTag: '🟢 Plan B #1 (base budget)',
          stateClass: 'open',
          name: 'Fare Oviri Lodge (Plan B annulable)',
          zone: 'Sud-Est · Opoa PK 35,2 côté mer (proche Taputapuatea)',
          price: '~572 € les 3n',
          estTotal: 572,
          specs: ['🌊 Bord de lagon Opoa', '🏡 Bungalow polynésien', '💰 Base budget 21 déc.', '🛡️ Vérifier « annulation gratuite »'],
          pro: 'Excellent tarif côté mer tout près du Marae Taputapuatea et de Vairua Perles.',
          con: 'À ~35 min de route d’Uturoa le matin du bateau Taha’a ; bien cocher le tarif annulable.'
        },
        {
          id: 'rai_surmer',
          num: 3,
          pinLabel: '3 · Raiatea Sur Mer (~668 €)',
          lat: -16.84985,
          lng: -151.36210,
          labelDir: 'dir-bottom',
          stateTag: '🟢 Plan B plage (9,7/10)',
          stateClass: 'open',
          name: 'Raiatea Sur Mer (Plan B bord de mer)',
          zone: 'Sud-Est · Est PK 35,5 Opoa - Taputapuatea',
          price: '~668 € les 3n',
          estTotal: 668,
          specs: ['🏖️ Plage privée & vue mer', '🥐 PDJ continental inclus', '💵 Espèces uniquement', '🛡️ Vérifier annulation'],
          pro: 'Noté 9,7/10 sur Booking (accueil Gilles & Henriette adoré), plage privée et petit-déjeuner inclus.',
          con: 'Règlement en espèces XPF uniquement ; à ~35 min d’Uturoa.'
        },
        {
          id: 'rai_manulani',
          num: 4,
          pinLabel: '4 · Te Fare Manulani (~540 €)',
          lat: -16.74740,
          lng: -151.44026,
          labelDir: 'dir-right',
          stateTag: '🟢 Plan B Uturoa',
          stateClass: 'open',
          name: 'Te Fare Manulani (Plan B économique)',
          zone: 'Uturoa · Tepua Aratia Mane (2,1 km centre · 9,2/10)',
          price: '~540 € les 3n',
          estTotal: 540,
          specs: ['🏊 Piscine & jardin (sans plage)', '🍳 Cuisine & Wi-Fi 10/10', '💵 Espèces uniquement', '⛴️ 5 min quai Taha’a'],
          pro: 'Le moins cher (~180 €/n) et tout près du quai d’Uturoa pour le départ Taha’a de 8h15.',
          con: 'Sans accès mer, espèces uniquement et restriction d’accès nocturne (20h–6h30) mentionnée sur Booking.'
        },
        {
          id: 'rai_atiapiti',
          num: 5,
          pinLabel: '5 · Atiapiti (~894 €)',
          lat: -16.83846,
          lng: -151.35827,
          labelDir: 'dir-top',
          stateTag: 'Repère plage LP',
          stateClass: 'open',
          name: 'Hôtel Atiapiti (ou Opoa Beach ~1 609 € DP)',
          zone: 'Opoa PK 32 (5/6 bungalows sur sable fin)',
          price: '~894 € les 3n',
          estTotal: 894,
          specs: ['🏖️ Plage de sable fin', '🍽️ Resto sur place', '🌬️ Ventilateur', '⚠️ +322 € vs Fare Oviri'],
          pro: 'Valeur sûre plage du Lonely Planet face aux tortues et raies.',
          con: 'Ajoute ~+322 € sur la base budget actuelle.'
        }
      ]
    },
    {
      id: 'borabora',
      shortNav: '3 · Bora-Bora (3n)',
      needsChoice: true,
      step: 'Étape 3 · Ven. 28 → Lun. 31 mai 2027 (3 nuits)',
      title: 'Bora-Bora — Attente devis Pearl (-25 %) vs Maitai Pilotis + 1n île',
      nights: 3,
      pillClass: 'bora',
      islandStatus: '🟡 Devis Pearl en attente',
      defaultStatus: 'quote',
      defaultRef: 'Devis demandé à reservations@pearlresorts.com : Island Dream (-25 %) 2n pilotis 29–31 mai (ou 28–30 + comparatif 3n Stay Longer) + Le Tahiti.',
      advice: 'Formule retenue dans le budget : 1re nuit le ven. 28 mai sur l’île principale (~272 €) + 2 nuits sur pilotis (sam. 29 → lun. 31 mai, zéro réveil !).',
      defaultCostByScen: { 1: 2505, 2: 3160, 3: 2505 },
      defaultOptByScen: { 1: 'bor_maitai_std', 2: 'bor_motu_pearl', 3: 'bor_maitai_std' },
      landmarks: [
        { name: '✈️ Aéroport Motu Mute', lat: -16.44438, lng: -151.75129 },
        { name: '⛴️ Quai Vaitape (navette gratuite)', lat: -16.50652, lng: -151.74360 },
        { name: '⛰️ Mont Otemanu', lat: -16.50161, lng: -151.73327 }
      ],
      options: [
        {
          id: 'bor_motu_pearl',
          num: 1,
          pinLabel: '1 · Le Bora Bora Pearl (~3 160 €)',
          lat: -16.47615,
          lng: -151.77242,
          labelDir: 'dir-left',
          stateTag: '✉️ Devis -25 % en cours',
          stateClass: 'quote',
          name: 'Le Bora Bora by Pearl Resorts 5★ (-25 % + 1n île)',
          zone: 'Motu Tevairoa · Face à l’Otemanu (reservations@pearlresorts.com)',
          price: '~3 160 € est. (272 € + 2n Pearl)',
          estTotal: 3160,
          specs: ['🏝️ 2n Pilotis motu 5★', '🥐 PDJ & navette Vaitape incl.', '📊 Comparé vs 3n Stay Longer', '🛡️ Annulable J-15'],
          pro: 'Le rêve 5★ face à l’Otemanu : passe à ~10 364 € sur place (+436 € de marge) avec Temanoha à Moorea !',
          con: 'Avec Fare Tiaia à Moorea, monte à ~11 072 € (−272 € hors dîners sur le motu).'
        },
        {
          id: 'bor_maitai_std',
          num: 2,
          pinLabel: '2 · Maitai Pilotis std (~2 505 €)',
          lat: -16.53617,
          lng: -151.73619,
          labelDir: 'dir-right',
          stateTag: '🟠 131 459 XPF/n direct',
          stateClass: 'open',
          name: 'Maitai Polynesia — Pilotis Standard (2n + 1n île)',
          zone: 'Sud Île principale · Matira (2 233 € TTC/2n + 272 € 1n île)',
          price: '~2 505 € les 3n',
          estTotal: 2505,
          specs: ['🏝️ 2n Pilotis (1 101,63 €/n)', '🧾 Taxe 3★ 900 XPF/pers incl.', '🍽️ Restos Matira proches', '🚐 Minibus 1 970 XPF/pers'],
          pro: 'Rentre sous 10 800 € aussi bien avec Temanoha (~9 709 €, +1 091 €) qu’avec Fare Tiaia (~10 417 €, +383 €) !',
          con: 'Tarif direct hors petit-déjeuner et hors transfert minibus aéroport (1 970 XPF/pers./trajet).'
        },
        {
          id: 'bor_maitai_prem',
          num: 3,
          pinLabel: '3 · Maitai Premium (~3 011 €)',
          lat: -16.53840,
          lng: -151.73720,
          labelDir: 'dir-bottom',
          stateTag: '🟠 161 653 XPF/n direct',
          stateClass: 'open',
          name: 'Maitai Polynesia — Pilotis Premium (2n + 1n île)',
          zone: 'Sud Île principale · Bout de ponton (2 739 € TTC/2n + 272 €)',
          price: '~3 011 € les 3n',
          estTotal: 3011,
          specs: ['🏝️ 2n Premium (1 354,65 €/n)', '🌊 Meilleure vue lagon', '🧾 Taxe 3★ incluse', '🥐 Hors petit-déjeuner'],
          pro: 'Catégorie recommandée par le Lonely Planet chez Maitai (+585 € de marge avec Temanoha).',
          con: 'Très proche du tarif estimé du Pearl 5★ (-25 %, PDJ inclus) : arbitrer à réception du devis Pearl.'
        },
        {
          id: 'bor_ile_nuit1',
          num: 4,
          pinLabel: '4 · Nuit 1 île : Royal / Temanuata (~272 €)',
          lat: -16.53334,
          lng: -151.73518,
          labelDir: 'dir-top',
          stateTag: '🟠 Nuit du ven. 28 mai',
          stateClass: 'open',
          name: 'Nuit du ven. 28 mai : Royal Bora / Temanuata / Matira',
          zone: 'Secteur Plage de Matira (navette Air Tahiti Vaitape gratuite)',
          price: '~272 € / 1n (~816 € / 3n)',
          estTotal: 816,
          specs: ['🏖️ Plage Matira', '❄️ Royal Bora ~272 €/n', '★ Temanuata : n°1 ou n°6', '🛏️ Ou Maitai chambre jardin'],
          pro: 'Absorbe l’arrivée du vendredi sans payer une 3e nuit pilotis ni un transfert motu immédiat.',
          con: 'Vérifier la dispo sur 1 nuit isolée (Royal Bora Bora, Maitai jardin, ou demande directe Temanuata / Matira).'
        }
      ]
    },
    {
      id: 'fakarava',
      shortNav: '5 · Fakarava (5n)',
      needsChoice: true,
      step: 'Étape 5 · Jeu. 3 → Mar. 8 juin 2027 (5 nuits)',
      title: 'Fakarava Nord — Tampon actif + 3 pistes parallèles',
      nights: 5,
      pillClass: 'fakarava',
      islandStatus: '🟢 Tampon Takava + arbitrages',
      defaultStatus: 'booked',
      defaultCost: 971,
      defaultRef: '✓ Takava Lodge réservé (~971 €, vérifier date limite Booking). Demandes KoriKori (5n) & Havaiki (appel mar. 22 déc. +689 40 93 40 15) + Fafapiti libre 5–8 juin.',
      advice: 'Option Sud (3–5 juin) écartée : Motu Aito & Raimiti imposent 3 nuits min., et Tetamanu Village est rustique (douche froide, ~419 € + 1h30 bateau). Tout se joue tranquillement au Nord !',
      defaultCostByScen: { 1: 971, 2: 971, 3: 971 },
      defaultOptByScen: { 1: 'fak_takava', 2: 'fak_takava', 3: 'fak_takava' },
      landmarks: [
        { name: '✈️ Aérodrome Fakarava', lat: -16.05407, lng: -145.65642 },
        { name: '🏘️ Rotoava (clubs & quai requins)', lat: -16.05638, lng: -145.61859 },
        { name: '🏖️ Plage PK 9 & Passe Garuae', lat: -16.06429, lng: -145.68220 }
      ],
      options: [
        {
          id: 'fak_takava',
          num: 1,
          pinLabel: '1 · Takava Lodge (✓ ~971 €)',
          lat: -16.12668,
          lng: -145.57933,
          labelDir: 'dir-right',
          stateTag: '✓ Tampon sécurisé',
          stateClass: 'booked',
          name: 'Takava Lodge (5 nuits réservées)',
          zone: 'Motu Est · ~9 km au sud de Rotoava (relevés récents ~1 051 €)',
          price: '~971 € (PDJ inclus)',
          estTotal: 971,
          specs: ['🏖️ Plage privée calme', '❄️ Climatisation', '🥐 Petit-déjeuner inclus', '⚠️ Vérifier date annulation'],
          pro: 'Bungalow plage climatisé et intime déjà verrouillé à bon prix sur les 5 nuits.',
          con: 'Vérifier la date limite d’annulation Booking ; prévoir ~200–300 € pour les 5 dîners.'
        },
        {
          id: 'fak_korikori',
          num: 2,
          pinLabel: '2 · KoriKori Lodge (demande 5n)',
          lat: -16.08864,
          lng: -145.60437,
          labelDir: 'dir-left',
          stateTag: '✉️ Demande 5n envoyée',
          stateClass: 'quote',
          name: 'KoriKori Lodge Fakarava',
          zone: 'Motu Est · 4 km de Rotoava (korikorilodge@gmail.com)',
          price: 'Attente tarif 5n DP (House ~309 €/2n)',
          estTotal: 1150,
          specs: ['🍽️ Demi-pension conviviale', '🌬️ Ventilateurs', '🛶 Kayaks gratuits', '🚐 Transfert 2 202 XPF/pers'],
          pro: 'Plus proche du village que Takava (4 km), kayaks gratuits et table demi-pension recommandée par le LP.',
          con: 'Lodge ventilé sans clim (NB : Korikori House ~309 €/2n est climatisée en location autonome).'
        },
        {
          id: 'fak_havaiki',
          num: 3,
          pinLabel: '3 · Havaiki (appel 22 déc.)',
          lat: -16.07266,
          lng: -145.61489,
          labelDir: 'dir-right',
          stateTag: '📞 Appel mar. 22 déc.',
          stateClass: 'quote',
          name: 'Havaiki Lodge (5 nuits Demi-Pension)',
          zone: '1,9 km de Rotoava (info@havaiki.com · +689 40 93 40 15)',
          price: '~1 219 à 1 704 € DP',
          estTotal: 1489,
          specs: ['🏖️ Plage & ponton', '🍽️ Demi-pension incluse', '🦪 Loterie perle sur place', '📞 19h30–21h30 FR'],
          pro: 'Confort tout-en-un près du village et des centres de plongée.',
          con: 'Plus fréquenté le midi ; Bungalow Beach climatisé nettement plus cher que Takava.'
        },
        {
          id: 'fak_fafapiti',
          num: 4,
          pinLabel: '4 · Fafapiti PK 15 (5–8/06 · ~835 €)',
          lat: -16.17233,
          lng: -145.54928,
          labelDir: 'dir-right',
          stateTag: '⚠️ Complet 3–4 · Libre 5–8/06',
          stateClass: 'warn',
          name: 'Fafapiti Lodge (3 nuits du 5 au 8 juin)',
          zone: 'Motu Est · PK 15 (René, fermé du 10 déc. au 15 janv.)',
          price: '~835 € DP / 3n (vs 1 108 € web)',
          estTotal: 1152,
          specs: ['🍽️ Demi-pension (33 000 XPF/n)', '🏖️ Plage PK 15', '🌬️ Sans climatisation', '🚫 Acompte non remboursable'],
          pro: 'Tarif direct 2027 intéressant (~835 € TTC + taxe pour 3n DP) ; relance vers le 16–20 janvier.',
          con: 'Impose un split les 3–5 juin, sans clim, et acompte non remboursable risqué avant Air Tahiti.'
        },
        {
          id: 'fak_split_2n',
          num: 5,
          pinLabel: '5 · Pacific Lodge PK 8,5 (~317 €/2n)',
          lat: -16.07066,
          lng: -145.69408,
          labelDir: 'dir-bottom',
          stateTag: '🟠 Si split 3–5 juin',
          stateClass: 'open',
          name: 'Options Split 3–5 juin : Pacific Lodge / Fare Moana',
          zone: 'Pacific Lodge PK 8,5 (~317 €) · Fare Moana Rotoava (~338 €) · Korikori House (~309 €)',
          price: '~309 à 338 € les 2n',
          estTotal: 1152,
          specs: ['🏖️ Pacific : 10 min à pied PK 9', '❄️ Fare Moana : Rotoava clim+PDJ', '❄️ Korikori House : ~309 €', '🔄 Complète Fafapiti 5–8/06'],
          pro: 'Trois bases Nord propres (~309–338 €) si vous choisissez le combiné 2n (3–5 juin) + 3n Fafapiti (5–8 juin).',
          con: 'Pacific Lodge s’entend hors frais Airbnb ; Fare Moana est à 1,1 km du centre de Rotoava.'
        }
      ]
    },
    {
      id: 'tahiti_retour',
      shortNav: '6 · Tahiti (2n)',
      needsChoice: true,
      step: 'Étape 6 · Mar. 8 → Jeu. 10 juin 2027 (2 nuits)',
      title: 'Tahiti — Attente devis Pearl (1n ou 2n) + nuit aéroport',
      nights: 2,
      pillClass: 'tahiti',
      islandStatus: '🟡 Devis Pearl en cours',
      defaultStatus: 'quote',
      defaultRef: 'Booking affiche 1 233 € pour 2n au Tahiti Pearl — attente tarif direct remisé. Si 1n Arue (8–9 juin), bloquer Airport Motel (~119 €) ou Fare Suisse (~99 €) le 9–10 juin.',
      advice: 'Vol retour jeudi 10 juin à 07h40 : si le devis Pearl 2 nuits reste cher, ne gardez qu’1 nuit à Arue (8–9 juin, ~225 € qui débloque -25 % à Bora) et dormez face à l’aéroport le 9–10 juin.',
      defaultCostByScen: { 1: 344, 2: 344, 3: 344 },
      defaultOptByScen: { 1: 'tah2_pearl_split', 2: 'tah2_pearl_split', 3: 'tah2_pearl_split' },
      landmarks: [
        { name: '✈️ Aéroport Faa’a (AF019 07h40)', lat: -17.55959, lng: -149.61078 },
        { name: '🛍️ Marché & Quai Papeete', lat: -17.53730, lng: -149.56650 }
      ],
      options: [
        {
          id: 'tah2_pearl_split',
          num: 1,
          pinLabel: '1 · Le Tahiti Pearl (~225 € · 8–9/06)',
          lat: -17.51791,
          lng: -149.50666,
          labelDir: 'dir-right',
          stateTag: '✉️ Devis direct attendu',
          stateClass: 'quote',
          name: 'Le Tahiti by Pearl Resorts (1n 8–9 juin ou 2n)',
          zone: 'Arue · Plage sable noir (1 233 € / 2n sur Booking hors remise)',
          price: '~225 € est. (1n) + Nuit 2 ≈ 344 €',
          estTotal: 344,
          specs: ['🔑 Active -25 % Island Dream Bora', '🏖️ Piscine & plage Lafayette', '📊 Comparer 1n vs 2n direct', '🛡️ Annulable'],
          pro: '1 seule nuit suffit à activer la remise combinée Pearl Resorts tout en gardant un budget Tahiti à ~344 €.',
          con: 'À ~25 min de Faa’a : moins pratique que l’Airport Motel pour le réveil à 04h45 le jeudi 10 juin.'
        },
        {
          id: 'tah2_airport',
          num: 2,
          pinLabel: '2 · Airport Motel / Fare Suisse (~99–119 €)',
          lat: -17.55983,
          lng: -149.60912,
          labelDir: 'dir-left',
          stateTag: '🟠 Nuit du 9–10 juin',
          stateClass: 'open',
          name: 'Nuit veille de vol (9–10 juin) : Airport Motel ou Fare Suisse',
          zone: 'Face au Terminal 1 Faa’a (~119 €) ou Papeete avec navette (~99 €)',
          price: '~99 à 119 € la nuit',
          estTotal: 344,
          specs: ['✈️ 2 min à pied du T1', '❄️ Climatisé', '🚐 Fare Suisse : navette incl.', '🛡️ Annulable Booking'],
          pro: 'Zéro stress taxi le matin du vol international AF019 de 07h40.',
          con: 'Étape fonctionnelle pour la dernière courte nuit.'
        }
      ]
    },
    {
      id: 'rangiroa',
      shortNav: '✓ Rangiroa (réservé)',
      needsChoice: false,
      step: 'Étape 4 · Lun. 31 mai → Jeu. 3 juin 2027 (3 nuits)',
      title: 'Rangiroa — ✓ Sécurisé (Rangiroa Reef Lodge · 387 €)',
      nights: 3,
      pillClass: 'rangiroa',
      islandStatus: '🟢 Réservé annulable (387 €)',
      defaultStatus: 'booked',
      defaultCost: 387,
      defaultRef: '✓ Rangiroa Reef Lodge réservé : 387 € les 3 nuits, studio 25 m² climatisé, annulable jusqu’au 30 mai 2027, repas en sus, espèces uniquement.',
      advice: 'Étape 100 % réglée : prévoir les 387 € (~46 200 XPF) en espèces sur place (DAB présents à Rangiroa).',
      defaultCostByScen: { 1: 387, 2: 387, 3: 387 },
      defaultOptByScen: { 1: 'rgi_reef', 2: 'rgi_reef', 3: 'rgi_reef' },
      landmarks: [
        { name: '✈️ Aéroport Rangiroa', lat: -14.95325, lng: -147.66446 },
        { name: '🐬 Passe de Tiputa', lat: -14.97118, lng: -147.62856 },
        { name: '🏧 DAB Avatoru', lat: -14.94581, lng: -147.70594 }
      ],
      options: [
        {
          id: 'rgi_reef',
          num: 1,
          pinLabel: '1 · Rangiroa Reef Lodge (✓ 387 €)',
          lat: -14.95150,
          lng: -147.67450,
          labelDir: 'dir-bottom',
          stateTag: '✓ Réservé annulable',
          stateClass: 'booked',
          name: 'Rangiroa Reef Lodge (Studio 25 m²)',
          zone: '1 km aéroport (9,5/10 Booking · annulable jusqu’au 30/05/2027)',
          price: '387 € les 3n (espèces)',
          estTotal: 387,
          specs: ['❄️ Climatisation', '🍳 Kitchenette & vélos', '🛡️ Annulable 30/05/2027', '💵 Espèces uniquement'],
          pro: 'Tarif imbattable avec climatisation et vélos gratuits.',
          con: 'Repas en sus et paiement en espèces XPF uniquement.'
        }
      ]
    }
  ];

  function getStageState(stage) {
    const scen = appState.budgetScenario || 1;
    const saved = (appState.hotels && appState.hotels[stage.id]) || {};
    const validSavedOpt = stage.options.some(o => o.id === saved.selectedOpt) ? saved.selectedOpt : '';
    return {
      selectedOpt: validSavedOpt || stage.defaultOptByScen[scen] || stage.options[0].id,
      status: ['todo', 'quote', 'booked'].includes(saved.status) ? saved.status : (stage.defaultStatus || 'todo'),
      cost: (saved.cost !== undefined) ? saved.cost : (stage.defaultCost !== undefined ? String(stage.defaultCost) : ''),
      ref: (saved.ref !== undefined) ? saved.ref : (stage.defaultRef || '')
    };
  }

  function computeHotelsTotals() {
    const scen = appState.budgetScenario || 1;
    let bookedStages = 0;
    let bookedNights = 0;
    let quoteStages = 0;
    let quoteNights = 0;
    let estimatedSum = 0;

    HOTEL_STAGES.forEach(st => {
      const stState = getStageState(st);
      if (stState.status === 'booked') {
        bookedStages++;
        bookedNights += st.nights;
      } else if (stState.status === 'quote') {
        quoteStages++;
        quoteNights += st.nights;
      }
      const saved = (appState.hotels && appState.hotels[st.id]) || {};
      const typed = parseFloat(stState.cost);
      if (Number.isFinite(typed) && typed >= 0) {
        estimatedSum += typed;
      } else if (saved.selectedOpt && st.options.some(o => o.id === saved.selectedOpt)) {
        const opt = st.options.find(o => o.id === saved.selectedOpt);
        estimatedSum += opt ? opt.estTotal : (st.defaultCostByScen[scen] || 0);
      } else {
        estimatedSum += (st.defaultCostByScen[scen] || 0);
      }
    });

    return {
      bookedStages,
      bookedNights,
      quoteStages,
      quoteNights,
      estimatedSum,
      targetSum: HOTEL_SCENARIO_TARGETS[scen] || 5359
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
      st.options.forEach(opt => {
        boundsPts.push([opt.lat, opt.lng]);
        const isSel = opt.id === stState.selectedOpt;
        const hIcon = L.divIcon({
          className: '',
          html:
            '<div class="hpin-node ' + (opt.labelDir || '') + (isSel ? ' is-selected' : '') + '">' +
              '<span class="hpin-circle">' + (isSel ? '★' : opt.num) + '</span>' +
              '<span class="hpin-lbl">' + escapeHtml(opt.pinLabel) + '</span>' +
            '</div>',
          iconSize: [28, 28],
          iconAnchor: [14, 14]
        });
        const mk = L.marker([opt.lat, opt.lng], { icon: hIcon, zIndexOffset: isSel ? 900 : 500 })
          .bindPopup(
            '<b>' + opt.num + '. ' + escapeHtml(opt.name) + '</b><br>' +
            '<span style="color:#0b6f72;font-weight:700">' + escapeHtml(opt.price) + '</span> · ' + escapeHtml(opt.stateTag) + '<br>' +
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

    const scen = appState.budgetScenario || 1;
    const scenInfo = BUDGET_SCENARIOS[scen] || BUDGET_SCENARIOS[1];

    const elBooked = document.getElementById('hkpi-booked');
    const elNights = document.getElementById('hkpi-nights');
    const elTarget = document.getElementById('hkpi-target');
    const elScenLbl = document.getElementById('hkpi-scen-lbl');
    const elCurr = document.getElementById('hkpi-current');
    const elDelta = document.getElementById('hkpi-delta');

    if (elBooked) elBooked.textContent = totals.bookedStages + ' / ' + HOTEL_STAGES.length + ' étapes sécurisées';
    if (elNights) {
      elNights.textContent =
        totals.bookedNights + ' / 20 nuits sécurisées · ' +
        totals.quoteStages + ' en devis/appel (' + totals.quoteNights + 'n)';
    }
    if (elTarget) elTarget.textContent = fmtEur(totals.targetSum);
    if (elScenLbl) elScenLbl.textContent = scenInfo.name;
    if (elCurr) elCurr.textContent = fmtEur(totals.estimatedSum);
    if (elDelta) {
      const terrainEst = totals.estimatedSum + 4350;
      const capMargin = 10800 - terrainEst;
      if (capMargin >= 0) {
        elDelta.textContent = 'Budget sur place : ' + fmtEur(terrainEst) + ' (+' + fmtEur(capMargin) + ' vs 10 800 €)';
      } else {
        elDelta.textContent = 'Budget sur place : ' + fmtEur(terrainEst) + ' (−' + fmtEur(Math.abs(capMargin)) + ' vs 10 800 €)';
      }
    }

    document.querySelectorAll('[data-hfilter]').forEach(btn => {
      btn.classList.toggle('on', btn.dataset.hfilter === hotelFilterMode);
    });

    const activeEl = document.activeElement;
    if (activeEl && host.contains(activeEl) && activeEl.tagName === 'INPUT') {
      return;
    }

    destroyHotelMaps();

    let compactBookedHtml = '';
    let cardsHtml = '';

    HOTEL_STAGES.forEach(st => {
      const stState = getStageState(st);
      const isBooked = stState.status === 'booked';
      const isQuote = stState.status === 'quote';
      const optChosen = st.options.find(o => o.id === stState.selectedOpt) || st.options[0];
      const placeholderCost = optChosen ? optChosen.estTotal : st.defaultCostByScen[scen];
      const pillTone = isBooked ? ' booked' : (isQuote ? ' quote' : ' todo');

      if (hotelFilterMode === 'pending' && !st.needsChoice && isBooked && !expandedBookedStages[st.id]) {
        compactBookedHtml +=
          '<div class="booked-compact-strip" id="hstage-' + st.id + '">' +
            '<div><b>✓ Déjà sécurisé :</b> ' + escapeHtml(st.step) + ' — <b>' + escapeHtml(optChosen.name) + '</b> (' + escapeHtml(optChosen.price) + ', annulable 30/05/2027)</div>' +
            '<button type="button" class="btn-sm" data-expand-booked="' + st.id + '">🗺️ Carte &amp; détails</button>' +
          '</div>';
        return;
      }

      let optsHtml = '';
      st.options.forEach(opt => {
        const sel = opt.id === stState.selectedOpt;
        const specsHtml = (opt.specs || []).map(sp => '<span class="hspec-chip">' + escapeHtml(sp) + '</span>').join('');
        optsHtml +=
          '<div class="hopt-card' + (sel ? ' selected' : '') + '" id="hopt-' + opt.id + '">' +
            '<div>' +
              '<div class="hopt-top">' +
                '<div class="hopt-title-wrap">' +
                  '<span class="hopt-num-badge">' + (sel ? '★' : opt.num) + '</span>' +
                  '<b>' + escapeHtml(opt.name) + '</b>' +
                '</div>' +
                '<span class="hopt-price">' + escapeHtml(opt.price) + '</span>' +
              '</div>' +
              '<div class="hopt-status-row">' +
                '<span class="hopt-zone" style="margin:0">' + escapeHtml(opt.zone) + '</span>' +
                '<span class="hopt-state-tag ' + (opt.stateClass || 'open') + '">' + escapeHtml(opt.stateTag || '') + '</span>' +
              '</div>' +
              '<div class="hopt-specs">' + specsHtml + '</div>' +
              '<ul class="hopt-bullets">' +
                '<li><b class="pro">✓</b> ' + escapeHtml(opt.pro || '') + '</li>' +
                '<li><b class="con">⚠️</b> ' + escapeHtml(opt.con || '') + '</li>' +
              '</ul>' +
            '</div>' +
            '<div class="hopt-foot">' +
              '<button type="button" class="hopt-locate-btn" data-locate-hotel="' + st.id + ':' + opt.id + '">📍 Voir sur carte</button>' +
              '<button type="button" class="hopt-pick" data-pick-hotel="' + st.id + ':' + opt.id + '">' +
                (sel ? '★ Option retenue' : 'Retenir cette piste') +
              '</button>' +
            '</div>' +
          '</div>';
      });

      cardsHtml +=
        '<article class="hstage-card' + (isBooked ? ' is-booked' : (isQuote ? ' is-quote' : '')) + '" id="hstage-' + st.id + '">' +
          '<div class="hstage-head">' +
            '<div>' +
              '<div class="day-meta">' +
                '<span class="pill ' + st.pillClass + '">' + escapeHtml(st.step) + '</span>' +
                '<span class="stay-pill' + pillTone + '">' + escapeHtml(st.islandStatus) + '</span>' +
              '</div>' +
              '<h3>' + escapeHtml(st.title) + '</h3>' +
              '<div class="hstage-sub">' + escapeHtml(st.advice) + '</div>' +
            '</div>' +
            '<div class="hstatus-group" role="group" aria-label="Statut réservation">' +
              '<button type="button" class="hstatus-btn' + (stState.status === 'todo' ? ' on' : '') + '" data-set-hstatus="' + st.id + ':todo" data-hstatus-val="todo">À trancher</button>' +
              '<button type="button" class="hstatus-btn' + (stState.status === 'quote' ? ' on' : '') + '" data-set-hstatus="' + st.id + ':quote" data-hstatus-val="quote">⏳ En cours</button>' +
              '<button type="button" class="hstatus-btn' + (stState.status === 'booked' ? ' on' : '') + '" data-set-hstatus="' + st.id + ':booked" data-hstatus-val="booked">✓ Réservé</button>' +
            '</div>' +
          '</div>' +

          '<div class="hmap-box">' +
            '<div class="hmap-toolbar">' +
              '<div class="hmap-legend">' +
                '<span><i class="hmap-dot-sample" style="background:#1d7a4c"></i>★ Piste retenue</span>' +
                '<span><i class="hmap-dot-sample" style="background:#c96a2b"></i>1–' + st.options.length + ' Hôtels comparés</span>' +
                '<span><i class="hmap-dot-sample" style="background:#12302e"></i>Repères île</span>' +
              '</div>' +
              '<div class="day-nav-btns">' +
                '<button type="button" class="chip-btn mini" data-hmap-layer="' + st.id + '">Carte &amp; Relief</button>' +
                '<button type="button" class="chip-btn mini" data-hmap-fit="' + st.id + '">Recadrer</button>' +
              '</div>' +
            '</div>' +
            '<div class="hstage-map" id="hmap-' + st.id + '" aria-label="Carte des hôtels ' + escapeHtml(st.title) + '"></div>' +
          '</div>' +

          '<div class="hoptions-grid">' + optsHtml + '</div>' +
          '<div class="hstage-tracker">' +
            '<div class="htrack-field">' +
              '<label for="hcost-' + st.id + '">Coût étape (€)</label>' +
              '<input id="hcost-' + st.id + '" type="number" inputmode="decimal" data-hotel-cost="' + st.id + '" placeholder="Estimé : ' + placeholderCost + ' €" value="' + escapeHtml(stState.cost) + '">' +
            '</div>' +
            '<div class="htrack-field">' +
              '<label for="href-' + st.id + '">Suivi contact, relance &amp; conditions d’annulation</label>' +
              '<input id="href-' + st.id + '" type="text" data-hotel-ref="' + st.id + '" placeholder="Ex : Appel 22 déc., devis Pearl, date limite annulation…" value="' + escapeHtml(stState.ref) + '">' +
            '</div>' +
          '</div>' +
        '</article>';
    });

    host.innerHTML = compactBookedHtml + cardsHtml;
    mountHotelStageMaps();
    setTimeout(() => refreshAllHotelMaps(false), 90);
  }

  function initStickyJumpMenus() {
    document.addEventListener('click', (e) => {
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

      const hJump = e.target.closest('[data-hotel-jump]');
      if (hJump) {
        e.preventDefault();
        const stageId = hJump.dataset.hotelJump;
        if (stageId === 'rangiroa' && hotelFilterMode === 'pending' && !expandedBookedStages['rangiroa']) {
          expandedBookedStages['rangiroa'] = true;
          renderHotelsSection();
        }
        document.querySelectorAll('[data-hotel-jump]').forEach(b => b.classList.toggle('active', b === hJump));
        setTimeout(() => {
          document.getElementById('hstage-' + stageId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
      const filterBtn = e.target.closest('[data-hfilter]');
      if (filterBtn) {
        hotelFilterMode = filterBtn.dataset.hfilter;
        renderHotelsSection();
        return;
      }

      const expandBtn = e.target.closest('[data-expand-booked]');
      if (expandBtn) {
        const stId = expandBtn.dataset.expandBooked;
        expandedBookedStages[stId] = true;
        renderHotelsSection();
        setTimeout(() => {
          document.getElementById('hstage-' + stId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 70);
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
        if (stId === 'rangiroa') expandedBookedStages['rangiroa'] = true;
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
        const stObj = HOTEL_STAGES.find(x => x.id === stageId);
        const pickedOpt = stObj ? stObj.options.find(o => o.id === optId) : null;
        if (!appState.hotels) appState.hotels = {};
        const prevStage = appState.hotels[stageId] || {};
        const nextStage = Object.assign({}, prevStage, { selectedOpt: optId });
        if (prevStage.cost === undefined && stObj && stObj.defaultCost !== undefined && pickedOpt) {
          nextStage.cost = String(pickedOpt.estTotal);
        }
        appState.hotels[stageId] = nextStage;
        persistFromUserAction();
        renderAll();
        showToast('Piste hébergement retenue !');
        return;
      }

      const stBtn = e.target.closest('[data-set-hstatus]');
      if (stBtn) {
        const [stageId, statusVal] = stBtn.dataset.setHstatus.split(':');
        if (!appState.hotels) appState.hotels = {};
        appState.hotels[stageId] = Object.assign({}, appState.hotels[stageId] || {}, { status: statusVal });
        persistFromUserAction();
        renderAll();
        if (statusVal === 'booked') showToast('Étape marquée comme réservée ✓');
        else if (statusVal === 'quote') showToast('Étape marquée en cours ⏳');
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
