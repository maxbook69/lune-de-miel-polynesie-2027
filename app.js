(function(){
'use strict';

  // --- GitHub Pages Persistence (Backward-compatible with v1 localStorage keys) ---
  const IS_CANVAS = false;
  const KEY_RESA = 'ldm-resa-v1';
  const KEY_BUY  = 'ldm-achats-v1';
  const KEY_BAG  = 'ldm-bagage-v1';
  const KEY_META = 'ldm-carnet-v2';

  let appState = {
    schemaVersion: 1,
    activeTab: document.body.dataset.page || 'reserver',
    resa: {},
    buy: {},
    bag: {},
    memos: {},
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
      appState.resa = safeParse(localStorage.getItem(KEY_RESA), {});
      appState.buy  = safeParse(localStorage.getItem(KEY_BUY), {});
      appState.bag  = safeParse(localStorage.getItem(KEY_BAG), {});
      const meta = safeParse(localStorage.getItem(KEY_META), {});
      if (meta && typeof meta === 'object') {
        appState.memos = meta.memos || {};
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
        schemaVersion: 1,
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
    1: { name: '1 · Grand Équilibre', total: 10152, margin: 648, desc: 'Pilotis 2n à Moorea + croisière Tetiaroa + hélico 30 min Tupai.' },
    2: { name: '2 · Mythe Bora Bora', total: 10092, margin: 708, desc: 'Pilotis au Maitai Bora Bora + Tetiaroa + hélico Tupai.' },
    3: { name: '3 · Motu 4–5★', total: 10300, margin: 500, desc: 'Pilotis 2n en resort 4–5★ sur motu à Bora Bora, sans hélicoptère.' }
  };
  const DIVE_OPTIONS = {
    'A': { name: 'Option A · 5 plongées/pers', cost: 746, detail: 'Pass Te Moana (10 plongées partageables)' },
    'B': { name: 'Option B · 8 plongées/pers', cost: 1173, detail: 'Pass Te Moana (746 €) + eDivingPass 6 pl. (~427 €)' },
    'C': { name: 'Option C · 10 plongées/pers', cost: 1492, detail: '2 × Pass Te Moana (20 plongées au total)' }
  };
  const PASS_AIR_TAHITI_EUR = 1168; // 584 € × 2

  // Verified island coordinates & circuit metadata
  const ESCALES = [
    {
      key: 'Tahiti',
      labelDir: 'dir-e',
      step: 1,
      label: '1 · Tahiti',
      nights: '1 + 2 nuits',
      dates: 'J1 (21 mai) & J19–J21 (8–10 juin)',
      color: '#0b6f72',
      lat: -17.5373,
      lng: -149.5665,
      zoom: 10,
      transport: 'Arrivée AF026 (21 mai 05h30) · Ferry vers Moorea (J2) · Retour de Bora Bora (J19) · Départ AF019 (10 juin 07h40)',
      highlights: 'Marché & roulottes de Papeete, plage PK18, cascades de Faaurumai, presqu’île de Teahupo’o, croisière journée à Tetiaroa.',
      vigilance: 'Aucune plongée J1 (repos post long-courrier). Consigne 24h/24 à Faa’a pour délester un sac. Nuit à Tahiti impérative la veille du vol de 07h40.'
    },
    {
      key: 'Moorea',
      labelDir: 'dir-sw',
      step: 2,
      status: '✓ Détaillé (logement à choisir)',
      label: '2 · Moorea',
      nights: '4 nuits / 5 j',
      dates: 'Sam. 22 → Mer. 26 mai (J2–J6)',
      color: '#2f7d4f',
      lat: -17.5333,
      lng: -149.8333,
      zoom: 11,
      transport: 'Ferry Tauati (1 100 XPF) ou Terevau (1 350 XPF) le 22 mai · Voiture 60 km · Départ Temae le 26 mai (1er vol Pass Maupiti → tarif basse saison)',
      highlights: 'Toatea & Temae, 3 Cocotiers / 3 Pinus, Ma’a Tahiti ou Coco Beach, Montagne Magique, Lézard Jaune, 2 plongées Pass lundi (Scubapiti / Blue Diving / Fun Dive), pirogue à voile Vaapiti & Motu Ahi.',
      vigilance: 'Voiture vide à Temae (vols). Ne jamais nager Hauru → motus (courants). Lundi : Coco Beach, Mahana, Vincenzo, Ke’iki & Lézard Jaune fermés ! Espèces à La Grand Voile & Montagne Magique (200 CFP).'
    },
    {
      key: 'Huahine',
      labelDir: 'dir-ne',
      step: 3,
      label: '3 · Huahine',
      nights: '3 nuits',
      dates: 'J6 à J8 (26–28 mai)',
      color: '#6b7a25',
      lat: -16.7047,
      lng: -151.0333,
      zoom: 11,
      transport: 'Vol 1 du Pass (Moorea → Huahine, 26 mai : verrouille le tarif basse saison à 584 €/pers) · Départ J9 vers Raiatea',
      highlights: 'Village de Fare, marae & pièges à poissons de Maeva, Mont Pohu Rahi (462 m), baie de Bourayne, anguilles sacrées de Faie, vanilleraie, dîner au Mahana.',
      vigilance: 'Aucun centre affilié au Pass Te Moana à Huahine (plongée Cité de corail en appoint 71–105 €). Retirer des espèces en XPF avant les îles suivantes.'
    },
    {
      key: 'Raiatea',
      labelDir: 'dir-sw',
      step: 4,
      label: '4 · Raiatea & Taha’a',
      nights: '3 nuits',
      dates: 'J9 à J11 (29–31 mai)',
      color: '#3d6392',
      lat: -16.7333,
      lng: -151.4333,
      zoom: 10,
      transport: 'Vol 2 du Pass (Huahine → Raiatea) · Excursion bateau A/R vers Taha’a dans le même lagon (sans consommer le pass) · Vol 3 vers Maupiti J12',
      highlights: 'Marché d’Uturoa, Marae Taputapuatea (UNESCO), 2 plongées dans la passe Teavapiti (0–27 m), Trois Cascades de Hamoa, journée complète à Taha’a (jardin de corail, vanille, perles, Ma’a Tahiti).',
      vigilance: 'Plongées à J10 puis excursion bateau Taha’a à J11 → plus de 24 h sans plongée avant le vol J12.'
    },
    {
      key: 'Maupiti',
      labelDir: 'dir-w',
      step: 5,
      label: '5 · Maupiti',
      nights: '3 nuits',
      dates: 'J12 à J14 (1–3 juin)',
      color: '#b45b3e',
      lat: -16.4500,
      lng: -152.2500,
      zoom: 12,
      transport: 'Vol 3 du Pass (Raiatea → Maupiti, piste sur motu + navette pension 3 500 XPF A/R) · Vol 4 vers Bora Bora J15 à 09h00',
      highlights: 'Tour de l’île à vélo (9 km), ascension matinale du Mont Teurafaatiu (330 m D+, vue 360°), plage de Tereia, station de nettoyage des raies mantas (10–12 m).',
      vigilance: 'Demi-pension indispensable en pension. Départ avant 9 h avec beaucoup d’eau pour le Mont Teurafaatiu. Houle du mara’amu pouvant fermer la passe.'
    },
    {
      key: 'Bora Bora',
      labelDir: 'dir-n',
      step: 6,
      label: '6 · Bora Bora',
      nights: '4 nuits',
      dates: 'J15 à J18 (4–7 juin)',
      color: '#b07a2c',
      lat: -16.5033,
      lng: -151.7417,
      zoom: 11,
      transport: 'Vol 4 du Pass (Maupiti → Bora Bora, navette Air Tahiti vers Vaitape incluse) · Vol 5 retour vers Tahiti J19 à 08h00',
      highlights: 'Plage de Matira, plongée Anau (ballet des raies mantas), jardin de corail de Toopua, survol hélicoptère 30 min Bora Bora & atoll de Tupai, Mont Popoti (2 h A/R).',
      vigilance: 'J18 volontairement sans plongée (journée tampon perles & Matira) avant le vol J19 vers Tahiti.'
    }
  ];

  
  // Verified Day-by-Day Stops (J1..J21) — all coordinates verified via OpenStreetMap / GeoView / Mapcarta
  const DAY_ROUTES = [
    {
      id: 'j1', num: 1, island: 'Tahiti', stayLabel: 'Arrivée · Nuit 1', shortLabel: 'J1 · Arrivée Papeete & PK18',
      date: 'Ven. 21 mai 2027', title: 'Arrivée à Papeete, en douceur', color: '#0b6f72',
      stops: [
        { time: '05h30', name: 'Aéroport de Tahiti-Faa’a', detail: 'Atterrissage AF026, formalités et biosécurité.', lat: -17.55959, lng: -149.61078, dir: 'alt-left' },
        { time: '09h00', name: 'Marché de Papeete & Roulottes', detail: 'Fruits, monoï, pareo, front de mer et dîner aux roulottes.', lat: -17.53730, lng: -149.56650, dir: 'alt-top' },
        { time: '16h30', name: 'Plage de Vaiava (PK18)', detail: 'Première baignade dans le lagon à Punaauia.', lat: -17.65684, lng: -149.59928, dir: '' }
      ]
    },
    {
      id: 'j2', num: 2, island: 'Moorea', stayLabel: 'Moorea · J1/5 (✓ Détaillé)', shortLabel: 'J1/5 Sam. 22 · Toatea, Temae & Pao Pao',
      date: 'Sam. 22 mai 2027', title: 'Arrivée à Moorea & côte nord-est', color: '#2f7d4f',
      stops: [
        { time: 'Matin', name: 'Quai de Vaiare (Arrivée ferry)', detail: 'Arrivée ferry Tauati/Terevau depuis Papeete (35–45 min) et voiture.', lat: -17.52000, lng: -149.77879, dir: 'alt-bottom' },
        { time: '10h00', name: 'Belvédère Toatea & Plage de Temae', detail: 'Vue sur les pilotis et snorkeling à Temae (voiture vide impérative !).', lat: -17.49819, lng: -149.76065, dir: '' },
        { time: '12h30', name: 'Pura Vida / Chapelle St-Joseph (Pao Pao)', detail: 'Déjeuner Pura Vida (tlj 10h30–14h) ou Snack Mahana (Papetoai, mar–sam) + fresque 1946.', lat: -17.51863, lng: -149.82193, dir: 'alt-bottom' },
        { time: '16h30', name: 'Maharepa / Caramel’in & Ke’iki', detail: 'Pause sucrée, apéro Cook’s ou Toatea Crêperie (Sofitel).', lat: -17.48531, lng: -149.79875, dir: 'alt-top' },
        { time: '19h30', name: 'Casa Vincenzo (PK 27) ou Ke’iki', detail: 'Dîner italien au feu de bois (résa indispensable, fermé dim–lun) ou Ke’iki.', lat: -17.49352, lng: -149.89917, dir: 'alt-left' }
      ]
    },
    {
      id: 'j3', num: 3, island: 'Moorea', stayLabel: 'Moorea · J2/5 (✓ Détaillé)', shortLabel: 'J2/5 Dim. 23 · 3 Cocotiers, Ta’ahiamanu & Lézard Jaune',
      date: 'Dim. 23 mai 2027', title: 'Caldeira d’Opunohu, Montagne Magique & Lézard Jaune', color: '#2f7d4f',
      stops: [
        { time: '07h30', name: 'Belvédère & Trois Cocotiers / Trois Pinus', detail: 'Rando Col des 3 Cocotiers (3h30 A/R, forêt de mape) ou 3 Pinus (2h, balançoire).', lat: -17.54038, lng: -149.82682, dir: 'alt-bottom' },
        { time: '12h30', name: 'Moorea Tropical Garden (ou Coco Beach)', detail: 'Ma’a Tahiti du dimanche (9h–16h) ou bateau vers Coco Beach (mer–dim midi).', lat: -17.50005, lng: -149.85157, dir: '' },
        { time: '14h30', name: 'Plage de Ta’ahiamanu', detail: 'Snorkeling coraux, raies léopards et requins-citrons sur le tombant.', lat: -17.49173, lng: -149.85081, dir: 'alt-top' },
        { time: '16h30', name: 'Montagne Magique (209 m)', detail: 'Montée 40 min à pied pour le panorama (200 CFP/pers en espèces + fruits).', lat: -17.49827, lng: -149.86832, dir: 'alt-bottom' },
        { time: '19h30', name: 'Le Lézard Jaune Café (PK 27,3)', detail: 'Dîner lune de miel (mer–dim soir, réservation indispensable ; fermé lun–mar).', lat: -17.49352, lng: -149.89917, dir: 'alt-left' }
      ]
    },
    {
      id: 'j4', num: 4, island: 'Moorea', stayLabel: 'Moorea · J3/5 (✓ Détaillé)', shortLabel: 'J3/5 Lun. 24 · 2 Plongées Pass & Côte Ouest',
      date: 'Lun. 24 mai 2027', title: '2 plongées Pass (Tiki & Aquarium) et côte ouest', color: '#2f7d4f',
      stops: [
        { time: '07h30', name: 'Plage des Tipaniers (Scubapiti / Fun Dive)', detail: '2 plongées successives 7h30 & 9h30 (ou Moorea Blue Diving côté Manava Maharepa).', lat: -17.49204, lng: -149.90562, dir: 'alt-left' },
        { time: '08h00', name: 'Sites Tiki & Aquarium', detail: 'Requins citrons, gris, pointes noires (limite interne 20 m N1 chez Scubapiti).', lat: -17.48737, lng: -149.91210, dir: 'alt-top' },
        { time: '12h30', name: 'À l’Heure du Sud (Hauru) ou Pura Vida', detail: 'Ouverts le lundi midi (attention : Coco Beach & Snack Mahana fermés le lundi).', lat: -17.49291, lng: -149.89705, dir: 'alt-bottom' },
        { time: '14h30', name: 'Temple octogonal de Papetoai (1822)', detail: 'Édifice historique au bord de la baie.', lat: -17.49454, lng: -149.87211, dir: 'alt-top' },
        { time: '16h00', name: 'Église Ste-Famille (Haapiti) & Baie d’Atiha', detail: 'Balade côte ouest et sud (+ option Coral Gardeners / Woody’s / spa).', lat: -17.55918, lng: -149.86956, dir: 'alt-left' },
        { time: '19h30', name: 'Chez Irène (PK 26,5) ou La Grand Voile', detail: 'Ouverts le lundi soir ! Kaveu chez Irène ou La Grand Voile à Maharepa (pas de CB).', lat: -17.58475, lng: -149.83965, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j5', num: 5, island: 'Moorea', stayLabel: 'Moorea · J4/5 (✓ Détaillé)', shortLabel: 'J4/5 Mar. 25 · Pirogue Vaapiti & Motu Ahi',
      date: 'Mar. 25 mai 2027', title: 'Lagon à la voile (sans nourrissage) & Motu Ahi', color: '#2f7d4f',
      stops: [
        { time: '08h30', name: 'Motus Tiahura, Fareone & Irioa', detail: 'Sortie pirogue à voile Vaapiti / Moorea Maori Tours ou kayak (jamais à la nage : courants !).', lat: -17.48737, lng: -149.91210, dir: 'alt-left' },
        { time: '12h30', name: 'Poissonnerie-snack Autea (Baie d’Atiha)', detail: 'Poisson ultra-frais (mar–sam) ou Snack Mahana (Coco Beach fermé le mardi).', lat: -17.58475, lng: -149.83965, dir: 'alt-bottom' },
        { time: '14h30', name: 'Afareaitu (PK 8) · Jardin corail Motu Ahi', detail: 'Navette 3 800 CFP A/R (9h–16h tlj) ou cascades d’Afareaitu (30–45 min).', lat: -17.55000, lng: -149.78333, dir: '' },
        { time: '19h30', name: 'Maharepa (Ke’iki / Roulotte Tehanaei)', detail: 'Dîner Ke’iki, Casa Vincenzo ou soirée danse Tiki Village / hôtels.', lat: -17.48531, lng: -149.79875, dir: 'alt-top' }
      ]
    },
    {
      id: 'j6', num: 6, island: 'Huahine', stayLabel: 'Moorea J5 → Huahine J1/3', shortLabel: 'J6 Mer. 26 · Temae → 1er vol Pass Huahine',
      date: 'Mer. 26 mai 2027', title: 'Matinée douceur à Moorea puis vol vers Huahine', color: '#6b7a25',
      stops: [
        { time: '09h00', name: 'Plage de Temae & achats Moorea', detail: 'Dernière baignade (voiture vide) + Le Ma’a dans le Bocal / lycée agricole Opunohu.', lat: -17.49819, lng: -149.76065, dir: 'alt-bottom' },
        { time: 'Départ', name: 'Aéroport de Moorea-Temae', detail: 'Restitution voiture et 1er vol du Pass Maupiti (< 1er juin = tarif basse saison verrouillé).', lat: -17.48984, lng: -149.76134, dir: '' },
        { time: 'Arrivée', name: 'Aéroport de Huahine-Fare', detail: '[Provisoire] Atterrissage à Huahine Nui et location voiture.', lat: -16.68720, lng: -151.02200, dir: 'alt-top' },
        { time: 'Après-midi', name: 'Village & Plage de Fare', detail: '[Provisoire] Installation, marché et snorkeling au jardin de corail.', lat: -16.70470, lng: -151.03330, dir: 'alt-left' }
      ]
    },
    {
      id: 'j7', num: 7, island: 'Huahine', stayLabel: 'Huahine · Jour 2/3', shortLabel: 'Jour 2/3 (J7) · Maeva & Dîner au Mahana',
      date: 'Jeu. 27 mai 2027', title: 'Maeva archéologique et sud de Huahine Iti', color: '#6b7a25',
      stops: [
        { time: '08h30', name: 'Village & Marae de Maeva', detail: 'Marae au bord du lac, pièges à poissons en pierre et Mont Pohu Rahi.', lat: -16.70020, lng: -150.98738, dir: 'alt-top' },
        { time: '19h30', name: 'Restaurant de l’Hôtel Le Mahana', detail: 'Table face au lagon tout au sud de Huahine Iti (baie d’Avea).', lat: -16.81248, lng: -150.98891, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j8', num: 8, island: 'Huahine', stayLabel: 'Huahine · Jour 3/3', shortLabel: 'Jour 3/3 (J8) · Bourayne, Faie & Sud',
      date: 'Ven. 28 mai 2027', title: 'Tour de Huahine, anguilles de Faie et vanille', color: '#6b7a25',
      stops: [
        { time: '08h30', name: 'Baie de Bourayne', detail: 'Panoramas entre Huahine Nui et Huahine Iti.', lat: -16.74641, lng: -151.00384, dir: 'alt-left' },
        { time: '10h30', name: 'Village de Faie', detail: 'Anguilles sacrées aux yeux bleus et visite de vanilleraie.', lat: -16.72168, lng: -150.98734, dir: '' },
        { time: '14h00', name: 'Plage d’Avea (Sud Huahine Iti)', detail: 'Baignade et farniente au lagon sud avant de préparer le départ.', lat: -16.81248, lng: -150.98891, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j9', num: 9, island: 'Raiatea', stayLabel: 'Raiatea · Jour 1/3', shortLabel: 'Jour 1/3 (J9) · Uturoa & Taputapuatea',
      date: 'Sam. 29 mai 2027', title: 'Arrivée à Raiatea et Marae Taputapuatea (UNESCO)', color: '#3d6392',
      stops: [
        { time: '08h30', name: 'Aéroport de Raiatea', detail: 'Arrivée du vol depuis Huahine et récupération de la voiture.', lat: -16.72520, lng: -151.46682, dir: 'alt-left' },
        { time: '11h00', name: 'Centre et Quai d’Uturoa', detail: 'Marché couvert d’Uturoa et front de mer.', lat: -16.73330, lng: -151.43330, dir: 'alt-top' },
        { time: '14h00', name: 'Marae Taputapuatea (UNESCO)', detail: 'Haut lieu sacré polynésien face à la passe Teavamoa.', lat: -16.84140, lng: -151.37240, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j10', num: 10, island: 'Raiatea', stayLabel: 'Raiatea · Jour 2/3', shortLabel: 'Jour 2/3 (J10) · Teavapiti & Cascades',
      date: 'Dim. 30 mai 2027', title: 'Plongée Teavapiti et Trois Cascades', color: '#3d6392',
      stops: [
        { time: '08h00', name: 'Passe de Teavapiti', detail: 'Deux plongées (0–27 m) : requins, raies léopards, barracudas, napoléons.', lat: -16.75000, lng: -151.41667, dir: '' },
        { time: '14h00', name: 'Baie de Fa’aroa / Secteur Hamoa', detail: 'Randonnée des Trois Cascades en forêt de bambous et baignade.', lat: -16.80535, lng: -151.40471, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j11', num: 11, island: 'Raiatea', stayLabel: 'Raiatea · Jour 3/3 (Taha’a)', shortLabel: 'Jour 3/3 (J11) · Excursion île de Taha’a',
      date: 'Lun. 31 mai 2027', title: 'Journée complète en bateau à Taha’a', color: '#3d6392',
      stops: [
        { time: '08h00', name: 'Quai d’Uturoa (Raiatea)', detail: 'Départ en bateau à travers le lagon partagé vers Taha’a.', lat: -16.73330, lng: -151.43330, dir: 'alt-bottom' },
        { time: '10h00', name: 'Baie de Ha’amene (Taha’a)', detail: 'Dégustation de vanille et visite de ferme perlière.', lat: -16.63580, lng: -151.49148, dir: '' },
        { time: '13h00', name: 'Secteur nord-ouest / Jardin de corail', detail: 'Dérive en snorkeling au jardin de corail et Ma’a Tahiti sur motu.', lat: -16.58430, lng: -151.49088, dir: 'alt-top' }
      ]
    },
    {
      id: 'j12', num: 12, island: 'Maupiti', stayLabel: 'Maupiti · Jour 1/3', shortLabel: 'Jour 1/3 (J12) · Motu aéroport & Vélo',
      date: 'Mar. 1 juin 2027', title: 'Arrivée à Maupiti et tour de l’île à vélo', color: '#b45b3e',
      stops: [
        { time: '09h15', name: 'Aérodrome du Motu Tuanai', detail: 'Atterrissage sur le motu et navette bateau de la pension (3 500 XPF A/R).', lat: -16.43388, lng: -152.23509, dir: '' },
        { time: '11h00', name: 'Village principal (Côte est)', detail: 'Installation en demi-pension sur l’île centrale.', lat: -16.44798, lng: -152.24827, dir: 'alt-bottom' },
        { time: '15h00', name: 'Vaitia & route côtière (9 km à vélo)', detail: 'Tour complet de l’île à vélo en fin d’après-midi.', lat: -16.43999, lng: -152.26255, dir: 'alt-left' }
      ]
    },
    {
      id: 'j13', num: 13, island: 'Maupiti', stayLabel: 'Maupiti · Jour 2/3', shortLabel: 'Jour 2/3 (J13) · Mont Teurafaatiu & Tereia',
      date: 'Mer. 2 juin 2027', title: 'Ascension du Mont Teurafaatiu et plage de Tereia', color: '#b45b3e',
      stops: [
        { time: '06h30', name: 'Sommet du Mont Teurafaatiu (372 m)', detail: 'Ascension matinale (3 km A/R, 330 m D+) pour la vue à 360° sur le lagon.', lat: -16.44670, lng: -152.25553, dir: 'alt-top' },
        { time: '14h00', name: 'Plage & Pointe de Terei’a', detail: 'Sable blanc et traversée à pied dans l’eau turquoise vers le Motu Auira.', lat: -16.44851, lng: -152.27474, dir: 'alt-left' }
      ]
    },
    {
      id: 'j14', num: 14, island: 'Maupiti', stayLabel: 'Maupiti · Jour 3/3', shortLabel: 'Jour 3/3 (J14) · Raies mantas & Lagon sud',
      date: 'Jeu. 3 juin 2027', title: 'Station des raies mantas et jardin de corail', color: '#b45b3e',
      stops: [
        { time: '08h30', name: 'Passe Onoiau (Station des mantas)', detail: 'Observation et plongée intime avec les raies mantas (10–12 m).', lat: -16.48402, lng: -152.24566, dir: 'alt-bottom' },
        { time: '11h30', name: 'Jardin de corail (Motu Tiapaa)', detail: 'Snorkeling dans le lagon sud de Maupiti.', lat: -16.47003, lng: -152.24035, dir: '' },
        { time: '14h30', name: 'Plage de Terei’a', detail: 'Dernier après-midi douceur face au lagon.', lat: -16.44851, lng: -152.27474, dir: 'alt-left' }
      ]
    },
    {
      id: 'j15', num: 15, island: 'Bora Bora', stayLabel: 'Bora Bora · Jour 1/4', shortLabel: 'Jour 1/4 (J15) · Motu Mute, Vaitape & Matira',
      date: 'Ven. 4 juin 2027', title: 'Arrivée à Bora Bora et plage de Matira', color: '#b07a2c',
      stops: [
        { time: '09h30', name: 'Aéroport de Bora Bora (Motu Mute)', detail: 'Atterrissage sur le motu nord et navette bateau Air Tahiti gratuite.', lat: -16.44438, lng: -151.75129, dir: 'alt-top' },
        { time: '10h15', name: 'Quai de Vaitape', detail: 'Débarquement sur l’île principale.', lat: -16.50652, lng: -151.74360, dir: 'alt-left' },
        { time: '14h00', name: 'Plage de Matira', detail: 'Installation au sud et coucher de soleil au bord du lagon.', lat: -16.53766, lng: -151.73948, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j16', num: 16, island: 'Bora Bora', stayLabel: 'Bora Bora · Jour 2/4', shortLabel: 'Jour 2/4 (J16) · Plongée Anau & Toopua',
      date: 'Sam. 5 juin 2027', title: 'Plongée Anau (mantas) et jardin de Toopua', color: '#b07a2c',
      stops: [
        { time: '08h00', name: 'Lagon d’Anau (Est Otemanu)', detail: 'Station de nettoyage et ballet des raies mantas en plongée.', lat: -16.50588, lng: -151.72369, dir: '' },
        { time: '14h00', name: 'Îlot Toopua (Lagon sud-ouest)', detail: 'Snorkeling au jardin de corail et raies léopards.', lat: -16.51667, lng: -151.76667, dir: 'alt-left' },
        { time: '16h00', name: 'Motu Tapu', detail: 'Eaux cristallines à l’entrée de la passe Teavanui.', lat: -16.50490, lng: -151.77672, dir: 'alt-left' }
      ]
    },
    {
      id: 'j17', num: 17, island: 'Bora Bora', stayLabel: 'Bora Bora · Jour 3/4', shortLabel: 'Jour 3/4 (J17) · Hélico Tupai & Mont Popoti',
      date: 'Dim. 6 juin 2027', title: 'Survol hélicoptère de Tupai et randonnée Mont Popoti', color: '#b07a2c',
      stops: [
        { time: '08h30', name: 'Survol du Mont Otemanu (727 m)', detail: 'Décollage pour 30 min au-dessus du lagon de Bora Bora.', lat: -16.50161, lng: -151.73327, dir: '' },
        { time: '08h45', name: 'Atoll de Tupai (20 km au nord)', detail: 'Survol de l’atoll sauvage en forme de cœur.', lat: -16.25764, lng: -151.81804, dir: 'alt-top' },
        { time: '13h00', name: 'Plage de Matira', detail: 'Déjeuner et pause lagon.', lat: -16.53766, lng: -151.73948, dir: 'alt-bottom' },
        { time: '16h00', name: 'Crête du Mont Popoti (210 m)', detail: 'Randonnée panoramique de 2 h A/R sur l’ensemble du lagon.', lat: -16.48007, lng: -151.74499, dir: 'alt-left' }
      ]
    },
    {
      id: 'j18', num: 18, island: 'Bora Bora', stayLabel: 'Bora Bora · Jour 4/4', shortLabel: 'Jour 4/4 (J18) · Tour de l’île & Matira',
      date: 'Lun. 7 juin 2027', title: 'Journée tampon sans plongée, perles et Matira', color: '#b07a2c',
      stops: [
        { time: '09h00', name: 'Village de Vaitape', detail: 'Départ du tour de l’île (32 km) et achat de perles.', lat: -16.50652, lng: -151.74360, dir: 'alt-left' },
        { time: '10h30', name: 'Baie de Faanui', detail: 'Points de vue côtiers au nord-ouest de Bora Bora.', lat: -16.48679, lng: -151.74102, dir: 'alt-top' },
        { time: '14h00', name: 'Plage de Matira', detail: 'Dernier après-midi plage et dîner d’adieu au lagon.', lat: -16.53766, lng: -151.73948, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j19', num: 19, island: 'Tahiti', stayLabel: 'Tahiti retour · Jour 1/2', shortLabel: 'Retour J1/2 (J19) · Faaurumai & Teahupo’o',
      date: 'Mar. 8 juin 2027', title: 'Retour à Tahiti, cascades et presqu’île de Teahupo’o', color: '#0b6f72',
      stops: [
        { time: '08h50', name: 'Aéroport de Tahiti-Faa’a', detail: 'Arrivée du dernier vol du Pass Maupiti depuis Bora Bora.', lat: -17.55959, lng: -149.61078, dir: 'alt-left' },
        { time: '11h00', name: 'Cascades de Faaurumai (Tiarei)', detail: 'Balade vers la cascade Vaimahuta sur la côte nord-est.', lat: -17.52838, lng: -149.39536, dir: 'alt-top' },
        { time: '14h00', name: 'Teahupo’o (Tahiti Iti)', detail: 'Bout de la route sur la presqu’île et vue sur la vague mythique.', lat: -17.85742, lng: -149.25099, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j20', num: 20, island: 'Tahiti', stayLabel: 'Tahiti retour · Jour 2/2', shortLabel: 'Retour J2/2 (J20) · Croisière Tetiaroa',
      date: 'Mer. 9 juin 2027', title: 'Croisière journée en catamaran à Tetiaroa', color: '#0b6f72',
      stops: [
        { time: '07h00', name: 'Port de Papeete', detail: 'Embarquement sur le catamaran pour la traversée vers le nord.', lat: -17.53730, lng: -149.56650, dir: '' },
        { time: '10h00', name: 'Atoll de Tetiaroa', detail: 'Île aux oiseaux, lagon préservé et déjeuner sur motu.', lat: -17.00584, lng: -149.56121, dir: 'alt-top' },
        { time: '19h00', name: 'Hôtel près de Faa’a', detail: 'Dîner tôt, bouclage des valises et dernière nuit à Tahiti.', lat: -17.55959, lng: -149.61078, dir: 'alt-left' }
      ]
    },
    {
      id: 'j21', num: 21, island: 'Vol retour', stayLabel: 'Départ 07h40', shortLabel: 'J21 · Départ Faa’a 07h40 (AF019)',
      date: 'Jeu. 10 juin 2027', title: 'Vol retour AF019 Papeete → LAX → Paris → Bordeaux', color: '#6a5086',
      stops: [
        { time: '05h15', name: 'Aéroport international de Tahiti-Faa’a', detail: 'Enregistrement Terminal 1 et décollage AF019 à 07h40.', lat: -17.55959, lng: -149.61078, dir: 'alt-top' }
      ]
    }
  ];
  const DAY_ROUTE_BY_ID = {};
  DAY_ROUTES.forEach(d => { DAY_ROUTE_BY_ID[d.id] = d; });

  // Secondary Excursion Spots (verified coordinates)
  const EXCURSION_SPOTS = [
    { name: 'Île de Taha’a', day: 'J11', desc: 'Excursion bateau depuis Raiatea : jardin de corail, vanille, ferme perlière.', lat: -16.6167, lng: -151.5000, fromLat: -16.7333, fromLng: -151.4333 },
    { name: 'Marae Taputapuatea', day: 'J9', desc: 'Site sacré classé UNESCO au sud-est de Raiatea.', lat: -16.8414, lng: -151.3724, fromLat: null, fromLng: null },
    { name: 'Atoll de Tupai', day: 'J17', desc: 'Atoll en forme de cœur survolé en hélicoptère (30 min depuis Bora Bora).', lat: -16.2576, lng: -151.8180, fromLat: -16.5033, fromLng: -151.7417 },
    { name: 'Teahupo’o', day: 'J19', desc: 'Presqu’île de Tahiti Iti et vague mythique.', lat: -17.8574, lng: -149.2510, fromLat: -17.5373, fromLng: -149.5665 },
    { name: 'Atoll de Tetiaroa', day: 'J20', desc: 'Croisière catamaran à la journée au départ de Tahiti.', lat: -17.0058, lng: -149.5612, fromLat: -17.5373, fromLng: -149.5665 }
  ];

  // Main transport legs with curve offsets so Raiatea -> Maupiti -> Bora Bora -> Tahiti never overlap
  const CIRCUIT_LEGS = [
    { from: 0, to: 1, mode: 'ferry', badge: '⛴️',   curve: -0.45, color: '#0ea5a4', dash: null,  label: 'J2 · Ferry Papeete → Moorea (30–45 min, ~9–11 €/pers)' },
    { from: 1, to: 2, mode: 'air',   badge: '✈️1',  curve: -0.18, color: '#083b3d', dash: '7 5', label: 'J6 · Vol 1 Pass Maupiti : Moorea → Huahine (verrouille le tarif basse saison)' },
    { from: 2, to: 3, mode: 'air',   badge: '✈️2',  curve: -0.45, color: '#083b3d', dash: '7 5', label: 'J9 · Vol 2 Pass : Huahine → Raiatea' },
    { from: 3, to: 4, mode: 'air',   badge: '✈️3',  curve: -0.42, color: '#083b3d', dash: '7 5', label: 'J12 · Vol 3 Pass : Raiatea → Maupiti (piste sur motu)' },
    { from: 4, to: 5, mode: 'air',   badge: '✈️4',  curve:  0.52, color: '#083b3d', dash: '7 5', label: 'J15 · Vol 4 Pass : Maupiti → Bora Bora (navette Vaitape incluse)' },
    { from: 5, to: 0, mode: 'retour',badge: '✈️5',  curve:  0.24, color: '#b45b3e', dash: '8 6', label: 'J19 · Vol 5 Pass : Bora Bora → Tahiti (2 dernières nuits à Tahiti)' }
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
    if (budSub) budSub.textContent = 'Scénario ' + appState.budgetScenario + ' (+' + scen.margin + ' € marge)';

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
    if (elMargin) elMargin.textContent = '+' + fmtEur(scen.margin);
    if (elMarginDesc) elMarginDesc.textContent = 'sur l’enveloppe de 10 800 €';
    if (elGrand) elGrand.textContent = fmtEur(grandTotal);
    if (elGrandSub) elGrandSub.textContent = 'Terrain + Pass Maupiti (1 168 €) + ' + dive.name.split('·')[0].trim() + ' (' + fmtEur(dive.cost) + ')';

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

    const cnt = document.getElementById('prog-match-count');
    if (cnt) cnt.textContent = shown + (shown > 1 ? ' journées affichées' : ' journée affichée');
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
        collapseAllBtn.textContent = allCollapsed ? 'Tout déplier' : 'Vue condensée';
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
        document.getElementById('carte')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
  
  // --- Google Maps Embed, Multi-Stop Directions URLs & KML Export ---
  let mainGmapType = 'h'; // 'm' = Google Maps Plan, 'h' = Google Maps Satellite Hybrid
  let activeMapEngine = 'gmap'; // 'gmap' or 'loop'

  function buildGoogleMapsEmbedUrl(query, lat, lng, zoom, mapType) {
    const t = mapType === 'h' ? 'h' : 'm';
    const z = zoom || 12;
    const q = query ? encodeURIComponent(query) : (lat.toFixed(5) + ',' + lng.toFixed(5));
    const ll = (typeof lat === 'number' && typeof lng === 'number') ? ('&ll=' + lat.toFixed(5) + ',' + lng.toFixed(5)) : '';
    return 'https://maps.google.com/maps?q=' + q + ll + '&t=' + t + '&z=' + z + '&hl=fr&output=embed';
  }

  // Filters stops to road-connected terrestrial points on the same island so Google Maps Directions never crosses open ocean
  function getRoadConnectedStops(dayObj) {
    if (!dayObj || !dayObj.stops || !dayObj.stops.length) return [];
    const id = dayObj.id;
    // Special exclusions for offshore reefs/atolls or inter-island flights
    if (id === 'j4') {
      // Exclude offshore Tiki dive buoy (-17.48737, -149.91210), keep all Moorea coastal stops
      return dayObj.stops.filter((_, idx) => idx !== 1);
    }
    if (id === 'j5') {
      // Replace offshore Motu Tiahura with coastal Tiahura departure point so Moorea coastal route works
      return [{ lat: -17.49291, lng: -149.89705, name: 'Plage Tiahura' }].concat(dayObj.stops.slice(1));
    }
    if (id === 'j6') {
      // Inter-island flight Moorea -> Huahine: return Huahine terrestrial stops
      return dayObj.stops.slice(2);
    }
    if (id === 'j11' || id === 'j14' || id === 'j16' || id === 'j20') {
      // Boat / lagoon excursion days: open primary stop rather than car directions across water
      return [dayObj.stops[1] || dayObj.stops[0]];
    }
    if (id === 'j17') {
      // Bora Bora: exclude Tupai atoll helicopter flyover (idx 1) from ground route
      return dayObj.stops.filter((_, idx) => idx !== 1);
    }
    return dayObj.stops;
  }

  function buildDayGoogleMapsActionUrl(dayObj) {
    const pts = getRoadConnectedStops(dayObj);
    if (!pts.length) return 'https://www.google.com/maps';
    if (pts.length === 1) {
      const p = pts[0];
      return 'https://www.google.com/maps/search/?api=1&query=' + p.lat.toFixed(5) + '%2C' + p.lng.toFixed(5);
    }
    const first = pts[0];
    const last = pts[pts.length - 1];
    const origin = first.lat.toFixed(5) + '%2C' + first.lng.toFixed(5);
    const dest = last.lat.toFixed(5) + '%2C' + last.lng.toFixed(5);
    const mode = (dayObj.island === 'Maupiti') ? 'walking' : 'driving';
    let url = 'https://www.google.com/maps/dir/?api=1&origin=' + origin + '&destination=' + dest + '&travelmode=' + mode;
    if (pts.length > 2) {
      const mids = pts.slice(1, -1).map(p => p.lat.toFixed(5) + '%2C' + p.lng.toFixed(5)).join('%7C');
      url += '&waypoints=' + mids;
    }
    return url;
  }

  function normalizeMyMapsEmbedUrl(raw) {
    const u = (raw || '').trim();
    if (!u) return '';
    if (u.includes('google.com/maps/d/')) {
      const m = u.match(/[?&]mid=([^&]+)/);
      if (m) return 'https://www.google.com/maps/d/embed?mid=' + encodeURIComponent(m[1]) + '&hl=fr';
      return u.replace('/edit', '/embed').replace('/viewer', '/embed');
    }
    return '';
  }

  function updateMainGoogleMap(opts) {
    const frame = document.getElementById('gmap-main-frame');
    const lbl = document.getElementById('gmap-now-lbl');
    const btn = document.getElementById('gmap-open-route');
    if (!frame) return;

    const customEmbed = normalizeMyMapsEmbedUrl(appState.myMapsUrl);
    if (customEmbed && opts.useMyMapsIfSet) {
      if (frame.src !== customEmbed) frame.src = customEmbed;
      if (lbl) lbl.innerHTML = 'Vue Google My Maps personnalisée : <b>Circuit complet Polynésie 2027</b>';
      if (btn) {
        btn.href = appState.myMapsUrl;
        btn.textContent = '🗺️ Ouvrir ma carte My Maps ↗';
      }
      return;
    }

    const nextSrc = buildGoogleMapsEmbedUrl(opts.query, opts.lat, opts.lng, opts.zoom, mainGmapType);
    if (frame.src !== nextSrc) frame.src = nextSrc;
    if (lbl && opts.caption) lbl.innerHTML = 'Vue Google Maps : <b>' + escapeHtml(opts.caption) + '</b>';
    if (btn && opts.actionUrl) {
      btn.href = opts.actionUrl;
      btn.textContent = opts.actionLabel || '🚗 Ouvrir dans Google Maps ↗';
    }
  }

  function buildFullTripKml() {
    const xmlEsc = (str) => String(str || '').replace(/[<>&'"]/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;',"'":'&apos;','"':'&quot;'}[c]));
    const lines = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<kml xmlns="http://www.opengis.net/kml/2.2">',
      '<Document>',
      '  <name>Lune de miel Polynésie 2027 (21 mai – 10 juin)</name>',
      '  <description>6 îles, itinéraire jour par jour (J1 à J21) et adresses Moorea consolidées.</description>',
      '  <Folder><name>1. Les 6 escales du circuit</name>'
    ];
    ESCALES.forEach(e => {
      lines.push('    <Placemark><name>' + xmlEsc(e.label + ' (' + e.nights + ')') + '</name><description>' + xmlEsc(e.dates + ' — ' + e.highlights) + '</description><Point><coordinates>' + e.lng + ',' + e.lat + ',0</coordinates></Point></Placemark>');
    });
    const loopCoords = ESCALES.concat([ESCALES[0]]).map(e => e.lng + ',' + e.lat + ',0').join(' ');
    lines.push('    <Placemark><name>Boucle aérienne &amp; ferry</name><LineString><tessellate>1</tessellate><coordinates>' + loopCoords + '</coordinates></LineString></Placemark>');
    lines.push('  </Folder>');
    lines.push('  <Folder><name>2. Étapes jour par jour (J1 à J21)</name>');
    DAY_ROUTES.forEach(d => {
      d.stops.forEach((st, idx) => {
        lines.push('    <Placemark><name>' + xmlEsc('J' + d.num + ' (' + (idx + 1) + ') · ' + st.name) + '</name><description>' + xmlEsc(d.date + ' ' + st.time + ' — ' + st.detail) + '</description><Point><coordinates>' + st.lng + ',' + st.lat + ',0</coordinates></Point></Placemark>');
      });
    });
    lines.push('  </Folder>');
    lines.push('</Document>');
    lines.push('</kml>');
    return lines.join(String.fromCharCode(10));
  }

  function setMapEngineMode(mode) {
    const gWrap = document.getElementById('gmap-wrapper');
    const lWrap = document.getElementById('loop-map-wrapper');
    document.querySelectorAll('[data-gmap-mode]').forEach(b => {
      b.classList.toggle('on', b.dataset.gmapMode === mode);
    });
    if (mode === 'loop') {
      activeMapEngine = 'loop';
      if (gWrap) gWrap.setAttribute('hidden', '');
      if (lWrap) lWrap.removeAttribute('hidden');
      if (window.__ldmMap) setTimeout(() => window.__ldmMap.invalidateSize(), 120);
      return;
    }
    activeMapEngine = 'gmap';
    mainGmapType = (mode === 'gmap-sat') ? 'h' : 'm';
    if (lWrap) lWrap.setAttribute('hidden', '');
    if (gWrap) gWrap.removeAttribute('hidden');

    // Re-sync current Google Map view with new plan/satellite type
    if (currentDayMapId && DAY_ROUTE_BY_ID[currentDayMapId]) {
      const d = DAY_ROUTE_BY_ID[currentDayMapId];
      const st0 = d.stops[0];
      updateMainGoogleMap({
        query: st0.lat.toFixed(5) + ',' + st0.lng.toFixed(5),
        lat: st0.lat, lng: st0.lng, zoom: 12,
        caption: 'J' + d.num + ' · ' + d.island + ' — ' + d.title,
        actionUrl: buildDayGoogleMapsActionUrl(d),
        actionLabel: d.stops.length > 1 ? '🚗 Itinéraire J' + d.num + ' dans Google Maps ↗' : '📍 Ouvrir dans Google Maps ↗'
      });
    } else if (currentEscaleKey && currentEscaleKey !== 'all') {
      const esc = ESCALES.find(x => x.key === currentEscaleKey);
      if (esc) {
        updateMainGoogleMap({
          query: esc.key + ', Polynésie française',
          lat: esc.lat, lng: esc.lng, zoom: esc.zoom,
          caption: esc.label + ' (' + esc.nights + ')',
          actionUrl: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(esc.key + ' Polynésie française'),
          actionLabel: '📍 Explorer ' + esc.key + ' dans Google Maps ↗'
        });
      }
    } else {
      updateMainGoogleMap({
        useMyMapsIfSet: true,
        query: 'Moorea, Polynésie française',
        lat: -17.5333, lng: -149.8333, zoom: 11,
        caption: 'Moorea (section consolidée) — choisissez une île ou un jour ci-dessous',
        actionUrl: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent('Moorea Polynésie française'),
        actionLabel: '🗺️ Ouvrir Moorea dans Google Maps ↗'
      });
    }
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
            '<div class="escale-meta">Boucle complète · 21 mai – 10 juin 2027 (20 nuits)</div>' +
            '<h3>6 îles principales, 1 ferry, 5 vols Pass Maupiti & 3 excursions bateau/hélico</h3>' +
          '</div>' +
          '<button type="button" class="btn-sm primary" data-escale-filter="Tout">Afficher les 21 jours</button>' +
        '</div>' +
        '<div class="escale-grid">' +
          '<div class="escale-box"><b>Carte jour par jour</b>Touchez une île ci-dessus (ex. 2 · Moorea) pour découper la carte jour 1, jour 2, jour 3, jour 4 — ou ouvrez « 🗺️ Carte du jour » directement dans chaque journée.</div>' +
          '<div class="escale-box"><b>Pourquoi cet ordre ?</b>Moorea au début en ferry, premier vol le 26 mai pour verrouiller le Pass Maupiti au tarif basse saison (584 €/pers), et 2 nuits finales à Tahiti avant le vol de 07h40.</div>' +
          '<div class="escale-box"><b>Sécurité plongée</b>18 à 24 h sans plongée respectées avant chaque vol Air Tahiti et une journée tampon complète (J18) à Bora Bora.</div>' +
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
    const minLng = -152.45, maxLng = -149.05;
    const minLat = -18.00, maxLat = -16.10;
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

  // Open or toggle an inline Google Map right inside a Day Card (#j1..#j21)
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

    const routeLink = document.getElementById('day-groute-' + dayId);
    if (routeLink) {
      routeLink.href = buildDayGoogleMapsActionUrl(dayObj);
      routeLink.textContent = dayObj.stops.length > 1
        ? '🚗 Itinéraire des ' + dayObj.stops.length + ' étapes dans Google Maps ↗'
        : '📍 Ouvrir dans Google Maps ↗';
    }

    const mapEl = document.getElementById('daymap-' + dayId);
    if (!mapEl) return;

    if (!navigator.onLine) {
      renderOfflineSvgStops(mapEl, dayObj.stops, dayObj.color);
      return;
    }
    if (IS_CANVAS && window.L) {
      if (!miniMaps[dayId]) {
        const m = L.map(mapEl, { scrollWheelZoom: false, zoomControl: true });
        const sImg = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 17 });
        const sLbl = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', { maxZoom: 17 });
        const satG = L.layerGroup([sImg, sLbl]).addTo(m);
        const strG = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 17 });
        const coords = dayObj.stops.map(st => [st.lat, st.lng]);
        if (coords.length > 1) {
          L.polyline(coords, { color: '#ffffff', weight: 6, opacity: 0.9 }).addTo(m);
          L.polyline(coords, { color: '#1a73e8', weight: 3.8, opacity: 0.98 }).addTo(m);
        }
        const markers = dayObj.stops.map((st, idx) => {
          const ic = L.divIcon({
            className: '',
            html: '<div class="dstop-node ' + (st.dir || '') + '" style="--stop-color:#1a73e8"><span class="dstop-dot">' + (idx + 1) + '</span><span class="dstop-tag">' + escapeHtml(st.time) + ' · ' + escapeHtml(st.name) + '</span></div>',
            iconSize: [24, 24], iconAnchor: [12, 12]
          });
          return L.marker([st.lat, st.lng], { icon: ic }).bindPopup('<b>' + (idx + 1) + '. ' + escapeHtml(st.name) + '</b><br>' + escapeHtml(st.detail)).addTo(m);
        });
        if (coords.length === 1) m.setView(coords[0], 13);
        else m.fitBounds(L.latLngBounds(coords), { padding: [46, 46], maxZoom: 13 });
        miniMaps[dayId] = { map: m, satG, strG, isSat: true, markers };
        setTimeout(() => m.invalidateSize(), 120);
      } else if (miniMaps[dayId].map) {
        setTimeout(() => miniMaps[dayId].map.invalidateSize(), 80);
      }
      const stopsHostC = document.getElementById('daystops-' + dayId);
      if (stopsHostC && !stopsHostC.children.length) {
        dayObj.stops.forEach((st, idx) => {
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = 'stop-chip' + (idx === 0 ? ' active' : '');
          chip.innerHTML = '<span class="snum" style="background:#1a73e8">' + (idx + 1) + '</span><span><span class="stime">' + escapeHtml(st.time) + '</span> · <b>' + escapeHtml(st.name) + '</b></span>';
          chip.addEventListener('click', () => {
            stopsHostC.querySelectorAll('.stop-chip').forEach(c => c.classList.remove('active'));
            chip.classList.add('active');
            const inst = miniMaps[dayId];
            if (inst && inst.map) {
              inst.map.flyTo([st.lat, st.lng], 14, { duration: 0.45 });
              if (inst.markers[idx]) inst.markers[idx].openPopup();
            }
          });
          stopsHostC.appendChild(chip);
        });
      }
      return;
    }

    if (!miniMaps[dayId]) {
      const st0 = dayObj.stops[0];
      const iframe = document.createElement('iframe');
      iframe.className = 'day-gmap-frame';
      iframe.title = 'Google Maps J' + dayObj.num;
      iframe.loading = 'lazy';
      iframe.referrerPolicy = 'no-referrer-when-downgrade';
      iframe.allowFullscreen = true;
      iframe.src = buildGoogleMapsEmbedUrl(st0.lat.toFixed(5) + ',' + st0.lng.toFixed(5), st0.lat, st0.lng, 13, 'm');
      mapEl.innerHTML = '';
      mapEl.appendChild(iframe);
      miniMaps[dayId] = { iframe, isSat: false, activeIdx: 0 };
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
          const inst = miniMaps[dayId];
          stopsHost.querySelectorAll('.stop-chip').forEach(c => c.classList.remove('active'));
          chip.classList.add('active');
          if (inst && inst.iframe) {
            inst.activeIdx = idx;
            inst.iframe.src = buildGoogleMapsEmbedUrl(
              st.lat.toFixed(5) + ',' + st.lng.toFixed(5),
              st.lat, st.lng, 15, inst.isSat ? 'h' : 'm'
            );
          }
        });
        stopsHost.appendChild(chip);
      });
    }
  }

  function initMap() {
    const el = document.getElementById('map');
    if (!el) return;
    populateDaySelect();
    renderEscaleCard('all');
    // KML export for Google My Maps
    document.getElementById('btn-download-kml')?.addEventListener('click', () => {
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
      showToast('Fichier .KML téléchargé : importez-le dans Google My Maps !');
    });

    // Optional Google My Maps custom embed link
    const myMapsBox = document.getElementById('mymaps-config-box');
    const myMapsInp = document.getElementById('mymaps-url-input');
    if (myMapsInp && appState.myMapsUrl) myMapsInp.value = appState.myMapsUrl;

    document.getElementById('btn-mymaps-setup')?.addEventListener('click', () => {
      if (!myMapsBox) return;
      if (myMapsBox.hasAttribute('hidden')) {
        myMapsBox.removeAttribute('hidden');
        if (myMapsInp) { myMapsInp.value = appState.myMapsUrl || ''; myMapsInp.focus(); }
      } else {
        myMapsBox.setAttribute('hidden', '');
      }
    });

    document.getElementById('btn-mymaps-save')?.addEventListener('click', () => {
      const val = (myMapsInp?.value || '').trim();
      const norm = normalizeMyMapsEmbedUrl(val);
      if (!norm) {
        showToast('Collez un lien Google My Maps valide (google.com/maps/d/...).');
        return;
      }
      appState.myMapsUrl = val;
      persistFromUserAction();
      myMapsBox?.setAttribute('hidden', '');
      setMapEngineMode('gmap-plan');
      showToast('Carte Google My Maps liée au carnet !');
    });

    document.getElementById('btn-mymaps-clear')?.addEventListener('click', () => {
      appState.myMapsUrl = '';
      if (myMapsInp) myMapsInp.value = '';
      persistFromUserAction();
      setMapEngineMode('gmap-plan');
      showToast('Retour à la vue Google Maps standard.');
    });

    // On GitHub Pages, open directly in real Google Maps Satellite; in Canvas sandboxed iframe or Airplane Mode, open Satellite Hybrid multi-pin view focused on Moorea!
    if (!navigator.onLine || IS_CANVAS) {
      setMapEngineMode('loop');
      setTimeout(() => { if (window.__focusMapDay) window.__focusMapDay('j2', true); }, 80);
    } else {
      setMapEngineMode('gmap-sat');
    }


    let mainDayStopMarkers = [];

    document.addEventListener('click', (e) => {
      const toggleDmap = e.target.closest('[data-toggle-daymap]');
      if (toggleDmap) {
        toggleInlineDayMiniMap(toggleDmap.dataset.toggleDaymap);
        return;
      }

      const gModeBtn = e.target.closest('[data-gmap-mode]');
      if (gModeBtn) {
        setMapEngineMode(gModeBtn.dataset.gmapMode);
        return;
      }

      const satToggle = e.target.closest('[data-minimap-sat]');
      if (satToggle) {
        const dayId = satToggle.dataset.minimapSat;
        const inst = miniMaps[dayId];
        const dayObj = DAY_ROUTE_BY_ID[dayId];
        if (inst && inst.iframe && dayObj) {
          inst.isSat = !inst.isSat;
          satToggle.classList.toggle('on', inst.isSat);
          satToggle.textContent = inst.isSat ? 'Vue Plan Google Maps' : 'Vue Satellite & Lagon';
          const st = dayObj.stops[inst.activeIdx || 0] || dayObj.stops[0];
          inst.iframe.src = buildGoogleMapsEmbedUrl(
            st.lat.toFixed(5) + ',' + st.lng.toFixed(5),
            st.lat, st.lng, 14, inst.isSat ? 'h' : 'm'
          );
        }
        return;
      }

      const focusBig = e.target.closest('[data-focus-daymap]');
      if (focusBig && window.__focusMapDay) {
        window.__focusMapDay(focusBig.dataset.focusDaymap, true);
        document.getElementById('carte')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
        if (currentDayMapId && DAY_ROUTE_BY_ID[currentDayMapId]) {
          const d = DAY_ROUTE_BY_ID[currentDayMapId];
          const st = d.stops[idx];
          if (st) {
            updateMainGoogleMap({
              query: st.lat.toFixed(5) + ',' + st.lng.toFixed(5),
              lat: st.lat, lng: st.lng, zoom: 15,
              caption: 'J' + d.num + ' · Étape ' + (idx + 1) + ' — ' + st.name + ' (' + st.time + ')',
              actionUrl: 'https://www.google.com/maps/search/?api=1&query=' + st.lat.toFixed(5) + '%2C' + st.lng.toFixed(5),
              actionLabel: '📍 ' + st.name + ' dans Google Maps ↗'
            });
          }
        }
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
    map.fitBounds(fullBounds, { paddingTopLeft: [115, 58], paddingBottomRight: [120, 52] });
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
          // Skip departure airports on another island (e.g. Papeete ferry on Moorea J2 or Temae on Huahine J6) when framing the island itself
          if (islandKey === 'Moorea' && st.lng > -149.65) return;
          if (islandKey === 'Huahine' && st.lng > -150.5) return;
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
      if (key === 'all') {
        updateMainGoogleMap({
          useMyMapsIfSet: true,
          query: 'Îles de la Société, Polynésie française',
          lat: -17.10, lng: -150.85, zoom: 8,
          caption: 'Archipel de la Société (6 îles)',
          actionUrl: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent('Îles de la Société Polynésie française'),
          actionLabel: '🗺️ Ouvrir l’archipel dans Google Maps ↗'
        });
      } else {
        const escObj = ESCALES.find(x => x.key === key);
        if (escObj) {
          updateMainGoogleMap({
            query: escObj.key + ', Polynésie française',
            lat: escObj.lat, lng: escObj.lng, zoom: escObj.zoom,
            caption: escObj.label + ' (' + escObj.nights + ')',
            actionUrl: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(escObj.key + ' Polynésie française'),
            actionLabel: '📍 Explorer ' + escObj.key + ' dans Google Maps ↗'
          });
        }
      }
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
      const st0 = dayObj.stops[0];
      updateMainGoogleMap({
        query: st0.lat.toFixed(5) + ',' + st0.lng.toFixed(5),
        lat: st0.lat, lng: st0.lng, zoom: dayObj.stops.length === 1 ? 14 : 12,
        caption: 'J' + dayObj.num + ' · ' + dayObj.stayLabel + ' — ' + dayObj.title,
        actionUrl: buildDayGoogleMapsActionUrl(dayObj),
        actionLabel: dayObj.stops.length > 1 ? '🚗 Itinéraire des ' + dayObj.stops.length + ' étapes dans Google Maps ↗' : '📍 Ouvrir dans Google Maps ↗'
      });
      restoreArchipelagoLayers(false);
      dailyFocusGroup.clearLayers();
      mainDayStopMarkers = [];

      const coords = dayObj.stops.map(st => [st.lat, st.lng]);
      if (coords.length > 1) {
        L.polyline(coords, { color: '#ffffff', weight: 7, opacity: 0.92 }).addTo(dailyFocusGroup);
        L.polyline(coords, { color: '#1a73e8', weight: 4.2, opacity: 0.98 }).addTo(dailyFocusGroup);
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
      reserver:  { h1: 'À réserver', sub: 'Les vingt réservations, dans l’ordre, du plus urgent au dernier moment.' },
      hotels:    { h1: 'Hôtels à réserver', sub: 'Vos 20 nuits île par île : options repérées, règle d’un seul hôtel par île, arbitrages pilotis et suivi des devis.' },
      programme: { h1: 'Carte & programme', sub: 'Les six escales sur Google Maps et vos 21 journées détaillées.' },
      savoir:    { h1: 'À savoir & budget', sub: 'Simulateur budget EUR/XPF, vols et pass, plongée, météo et achats avant départ.' },
      bagage:    { h1: 'Check-list bagage', sub: 'Trois semaines, 1 ferry et 5 vols intérieurs Air Tahiti : cabine (5 kg), soute (23 kg) et sac plongée.' }
    };
    const meta = titles[tabId];
    if (meta) {
      const h1 = document.getElementById('hero-title');
      const sub = document.getElementById('hero-sub');
      if (h1) h1.textContent = meta.h1;
      if (sub) sub.textContent = meta.sub;
    }
    if (tabId === 'programme' && window.__ldmMap) {
      setTimeout(() => window.__ldmMap.invalidateSize(), 120);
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
    setActiveTab(appState.activeTab || 'hotels', false);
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


  // --- Grounded Hotel Options Across the 7 Stages (20 Nights Total) ---
  const HOTEL_SCENARIO_TARGETS = { 1: 5156, 2: 5096, 3: 6364 };
  const HOTEL_STAGES = [
    {
      id: 'tahiti_aller',
      step: 'Étape 1 · Ven. 21 → Sam. 22 mai 2027',
      title: 'Tahiti (arrivée) — 1 nuit',
      nights: 1,
      pillClass: 'tahiti',
      islandStatus: 'Provisoire',
      advice: '1 nuit de récupération après 31h40 de voyage (arrivée 05h30) et avant le ferry du samedi matin vers Moorea. Budget repère dossier : ~220 €.',
      defaultCostByScen: { 1: 220, 2: 220, 3: 220 },
      defaultOptByScen: { 1: 'tah1_centre', 2: 'tah1_centre', 3: 'tah1_centre' },
      options: [
        {
          id: 'tah1_centre',
          name: 'Hôtel front de mer / centre Papeete',
          zone: 'Papeete (proche gare maritime & marché)',
          price: '~220 € / nuit',
          estTotal: 220,
          gmaps: 'Hotels+front+de+mer+Papeete+Tahiti',
          desc: 'Idéal pour aller à pied au marché de Papeete, faire la sieste dès le check-in, dîner aux roulottes de Vaiete et embarquer sur le ferry Tauati/Terevau le samedi matin.'
        },
        {
          id: 'tah1_resort',
          name: 'Resort bord de lagon Faa’a (type InterContinental)',
          zone: 'Faa’a (5 min aéroport)',
          price: '250–380 € + taxes ~18 %',
          estTotal: 320,
          gmaps: 'InterContinental+Tahiti+Resort+Faaa',
          desc: 'Grand lagon-piscine pour récupérer dès l’atterrissage. Attention aux ~17,6–18 % de taxes/service en sus et prévoir taxi vers le quai ferry le samedi.'
        }
      ]
    },
    {
      id: 'moorea',
      step: 'Étape 2 · Sam. 22 → Mer. 26 mai 2027',
      title: 'Moorea — 4 nuits (section consolidée)',
      nights: 4,
      pillClass: 'moorea',
      islandStatus: '✓ Détaillé · à choisir',
      advice: 'Restez sur 1 seul établissement pour les 4 nuits ! En Scénario 1 (pilotis à Moorea, cible ~1 520 €), combinez 2n jardin/plage + 2n pilotis dans le même hôtel. En Scénarios 2 & 3 (cible ~840 €), prenez 4 nuits plage/charme.',
      defaultCostByScen: { 1: 1520, 2: 840, 3: 840 },
      defaultOptByScen: { 1: 'moo_manava', 2: 'moo_tipaniers', 3: 'moo_tipaniers' },
      options: [
        {
          id: 'moo_manava',
          name: 'Manava Beach Resort & Spa (2n jardin + 2n pilotis ou 4n)',
          zone: 'Nord-Est · Maharepa',
          price: 'Pilotis 450–600 € basse / 550–700 € haute',
          estTotal: 1520,
          gmaps: 'Manava+Beach+Resort+and+Spa+Moorea',
          desc: 'Club Moorea Blue Diving directement sur place ! À pied des adresses de Maharepa (Ke’iki, La Grand Voile, Caramel’in, Roulotte Tehanaei). Top pour le Scénario 1 sans changer d’hôtel.'
        },
        {
          id: 'moo_tipaniers',
          name: 'Hôtel Les Tipaniers / Charme plage Pointe Hauru (4 nuits)',
          zone: 'Nord-Ouest · Haapiti / Tiahura',
          price: '~180–240 € / nuit (~840 € les 4n)',
          estTotal: 840,
          gmaps: 'Hotel+Les+Tipaniers+Moorea',
          desc: 'Socle idéal des Scénarios 2 & 3 : plage superbe, club Scubapiti sur place (+ Moorea Fun Dive à côté), kayak vers les motus Tiahura/Fareone et proche Lézard Jaune, Casa Vincenzo & Chez Irène.'
        },
        {
          id: 'moo_hilton',
          name: 'Hilton Moorea Lagoon Resort & Spa',
          zone: 'Nord · Entre les baies de Cook et d’Opunohu',
          price: 'Pilotis 500–900 € (pics 1 240 €)',
          estTotal: 1680,
          gmaps: 'Hilton+Moorea+Lagoon+Resort+and+Spa',
          desc: 'L’un des plus beaux jardins de corail de Moorea sous les pilotis, proche plage de Ta’ahiamanu et Belvédère. Pick-up gratuit assuré par Scubapiti et Moorea Blue Diving.'
        },
        {
          id: 'moo_sofitel',
          name: 'Sofitel Kia Ora Moorea Beach Resort',
          zone: 'Nord-Est · Plage de Temae',
          price: 'Pilotis 600–950 € / nuit',
          estTotal: 1750,
          gmaps: 'Sofitel+Kia+Ora+Moorea+Beach+Resort',
          desc: 'Sur la plus grande plage de sable blanc face à Tahiti, bar pilotis Toatea (requins pointes noires), à 5 min du ferry de Vaiare et de l’aéroport de Temae (Ia Ora Diving sur eDivingPass).'
        }
      ]
    },
    {
      id: 'huahine',
      step: 'Étape 3 · Mer. 26 → Sam. 29 mai 2027',
      title: 'Huahine — 3 nuits',
      nights: 3,
      pillClass: 'huahine',
      islandStatus: 'Provisoire',
      advice: '1 seul hôtel pour les 3 nuits (cible dossier : ~720 € soit ~240 €/nuit). Voiture conseillée pour relier Fare, Maeva, Faie et le sud de Huahine Iti.',
      defaultCostByScen: { 1: 720, 2: 720, 3: 720 },
      defaultOptByScen: { 1: 'hua_mahana', 2: 'hua_mahana', 3: 'hua_mahana' },
      options: [
        {
          id: 'hua_mahana',
          name: 'Hôtel Le Mahana Huahine',
          zone: 'Sud Huahine Iti · Baie d’Avea',
          price: '191 € (jardin) à 230–275 € (lagon/plage)',
          estTotal: 720,
          gmaps: 'Hotel+Le+Mahana+Huahine',
          desc: 'Plage de sable blanc protégée, jardin de corail au pied des bungalows et excellente table face au coucher de soleil (déjà retenue pour votre dîner J7).'
        },
        {
          id: 'hua_lapita',
          name: 'Maitai Lapita Village Huahine',
          zone: 'Nord-Ouest · À 2 pas du village de Fare',
          price: '~319 € / nuit (~957 € les 3n)',
          estTotal: 957,
          gmaps: 'Maitai+Lapita+Village+Huahine',
          desc: 'Grands bungalows inspirés des fare anciens autour d’un lac fleuri, musée archéologique, plage et proximité immédiate des roulottes/marché de Fare et de l’aéroport.'
        }
      ]
    },
    {
      id: 'raiatea',
      step: 'Étape 4 · Sam. 29 mai → Mar. 1er juin 2027',
      title: 'Raiatea (& excursion Taha’a) — 3 nuits',
      nights: 3,
      pillClass: 'raiatea',
      islandStatus: 'Provisoire',
      advice: '1 seul hébergement basé sur Raiatea (cible dossier : ~690 € les 3 nuits) : bien plus économique qu’un motu à Taha’a, tout en visitant Taha’a à la journée en bateau.',
      defaultCostByScen: { 1: 690, 2: 690, 3: 690 },
      defaultOptByScen: { 1: 'rai_surmer', 2: 'rai_surmer', 3: 'rai_surmer' },
      options: [
        {
          id: 'rai_surmer',
          name: 'Pension / Lodge Raiatea sur Mer',
          zone: 'Raiatea',
          price: 'dès ~220 € / nuit (~660–690 € les 3n)',
          estTotal: 690,
          gmaps: 'Raiatea+sur+Mer+Polynesie',
          desc: 'Pile dans le budget cible du dossier préparatoire, cadre soigné face au lagon et pratique pour la passe Teavapiti et Taputapuatea.'
        },
        {
          id: 'rai_mahimahi',
          name: 'Faré Mahi Mahi',
          zone: 'Raiatea',
          price: 'dès ~116 € / nuit (~350–420 € les 3n)',
          estTotal: 390,
          gmaps: 'Fare+Mahi+Mahi+Raiatea',
          desc: 'Option charme très douce pour le budget, dégageant ~300 € de marge supplémentaire pour vos restaurants ou surclassements pilotis.'
        },
        {
          id: 'rai_lodge',
          name: 'Raiatea Lodge Hotel',
          zone: 'Côte ouest Raiatea (face à Bora Bora)',
          price: 'jusqu’à ~437 € / nuit',
          estTotal: 1100,
          gmaps: 'Raiatea+Lodge+Hotel',
          desc: 'Belle demeure coloniale avec piscine, parc tropical et table réputée face au lagon.'
        },
        {
          id: 'rai_tahaa_pearl',
          name: 'Le Taha’a by Pearl Resorts (Hors socle · Prestige)',
          zone: 'Motu Tautau · Taha’a',
          price: '1 000–1 800 €/n + 126 €/pers bateau',
          estTotal: 3250,
          gmaps: 'Le+Tahaa+by+Pearl+Resorts',
          desc: 'Relais & Châteaux posé sur le jardin de corail de Tautau face à Bora Bora (incompatible avec l’enveloppe 10 800 € sauf arbitrage majeur).'
        }
      ]
    },
    {
      id: 'maupiti',
      step: 'Étape 5 · Mar. 1er → Ven. 4 juin 2027',
      title: 'Maupiti — 3 nuits (demi-pension impérative)',
      nights: 3,
      pillClass: 'maupiti',
      islandStatus: 'Provisoire',
      advice: '1 seule pension familiale en demi-pension obligatoire (aucun hôtel/pilotis sur Maupiti et restaurants fermés le soir). Cible dossier : ~606 € les 3 nuits (+ navette motu ~59 € à deux).',
      defaultCostByScen: { 1: 606, 2: 606, 3: 606 },
      defaultOptByScen: { 1: 'mau_paeao', 2: 'mau_paeao', 3: 'mau_paeao' },
      options: [
        {
          id: 'mau_paeao',
          name: 'Pension Fare Pae Ao (sur motu)',
          zone: 'Motu · Maupiti',
          price: '12 000 XPF/pers en demi-pension (~201 €/n à 2)',
          estTotal: 606,
          gmaps: 'Pension+Fare+Pae+Ao+Maupiti',
          desc: 'Référence chiffrée du dossier (603–606 € les 3 nuits repas du soir/petit-déj inclus ; prévoir transfert bateau aéroport-motu 3 500 XPF / ~29 € A/R par personne).'
        },
        {
          id: 'mau_tereia',
          name: 'Pension sur l’île principale (secteur Tereia / Vaiea)',
          zone: 'Île centrale · Plage de Tereia',
          price: 'dès 109 € chambre seule (~190–220 € avec DP)',
          estTotal: 600,
          gmaps: 'Plage+Tereia+Maupiti+Pension',
          desc: 'Permet de partir à pied dès 06h30 au Mont Teurafaatiu et de rayonner librement à vélo sur les 9 km de route côtière.'
        }
      ]
    },
    {
      id: 'borabora',
      step: 'Étape 6 · Ven. 4 → Mar. 8 juin 2027',
      title: 'Bora Bora — 4 nuits (la seule île où couper 2n + 2n a du sens)',
      nights: 4,
      pillClass: 'bora',
      islandStatus: 'Provisoire',
      advice: 'Scénario 1 : 4 nuits fixes à Matira (~960 €). Scénario 2 : 2n plage + 2n pilotis au Maitai (~1 580 €, même hôtel = zéro frais transfert !). Scénario 3 : 2n Matira + 2n pilotis 4–5★ sur motu (~2 848 € bateau inclus).',
      defaultCostByScen: { 1: 960, 2: 1580, 3: 2848 },
      defaultOptByScen: { 1: 'bor_matira4', 2: 'bor_maitai_split', 3: 'bor_motu_split' },
      options: [
        {
          id: 'bor_matira4',
          name: '4 nuits fixes Île principale · Secteur Matira (Scénario 1)',
          zone: 'Pointe Matira (Oa Oa Lodge, Temanuata ou Maitai plage)',
          price: '150–350 € / nuit (~960 € les 4n)',
          estTotal: 960,
          gmaps: 'Plage+de+Matira+Bora+Bora',
          desc: 'Navette bateau Air Tahiti gratuite jusqu’à Vaitape, accès direct à la plage de Matira, snacks et tour de l’île sans payer de bateau-navette d’hôtel.'
        },
        {
          id: 'bor_maitai_split',
          name: 'Combo Maitai Polynesia : 2n vue lagon + 2n Pilotis (Scénario 2)',
          zone: 'Sud Île principale · Près de Matira',
          price: '2n plage (~480 €) + 2n pilotis (450–750 €/n)',
          estTotal: 1580,
          gmaps: 'Hotel+Maitai+Polynesia+Bora+Bora',
          desc: 'Zéro changement d’établissement (l’hôtel transfère juste vos sacs au bungalow sur pilotis à J17 !) et zéro navette motu payante. Privilégier les tarifs repas inclus.'
        },
        {
          id: 'bor_motu_split',
          name: 'Split 2n Matira + 2n Motu 4–5★ (Le Bora Bora by Pearl ou IC Le Moana)',
          zone: 'Matira puis Motu Tevairoa (Pearl) ou Pointe Matira (IC)',
          price: '2n Matira (480 €) + 2n Pilotis 4–5★ (~2 200 € + 168 € bateau)',
          estTotal: 2848,
          gmaps: 'Le+Bora+Bora+by+Pearl+Resorts',
          desc: 'Le grand final carte postale face au Mont Otemanu pour les 2 dernières nuits à Bora Bora (Scénario 3 : rentre dans les 10 800 € en arbitrant l’hélicoptère).'
        },
        {
          id: 'bor_ultraluxe',
          name: 'Palaces Motu 5★ (Conrad / Four Seasons / St. Regis · Hors budget)',
          zone: 'Motus privés Bora Bora',
          price: '1 500–3 800 €+/nuit + jusqu’à 151 € A/R/pers bateau',
          estTotal: 4500,
          gmaps: 'Conrad+Bora+Bora+Nui',
          desc: 'Repère prestige du dossier : dépasse l’enveloppe terrain de 10 800 € même sur 2 nuits (+ taxes ~18 % et restauration captive sur motu).'
        }
      ]
    },
    {
      id: 'tahiti_retour',
      step: 'Étape 7 · Mar. 8 → Jeu. 10 juin 2027',
      title: 'Tahiti (fin de séjour) — 2 nuits',
      nights: 2,
      pillClass: 'tahiti',
      islandStatus: 'Provisoire',
      advice: 'Gardez 1 seul hôtel pour ces 2 dernières nuits près de Papeete / Faa’a (~440 €) : vous rayonnez vers Teahupo’o (J19) et Tetiaroa (J20) sans refaire les valises avant le réveil à 04h30 pour AF019 (07h40).',
      defaultCostByScen: { 1: 440, 2: 440, 3: 440 },
      defaultOptByScen: { 1: 'tah2_papeete', 2: 'tah2_papeete', 3: 'tah2_papeete' },
      options: [
        {
          id: 'tah2_papeete',
          name: '2 nuits fixes secteur Papeete / Faa’a (~10 min aéroport)',
          zone: 'Entre Marina de Papeete et Aéroport Faa’a',
          price: '~220 € / nuit (~440 € les 2n)',
          estTotal: 440,
          gmaps: 'Hotels+Faaa+Papeete+Tahiti',
          desc: 'Emplacement stratégique : à 5–10 min du quai de Papeete pour l’embarquement catamaran Tetiaroa à 07h00 le 9 juin, et à 10 min du Terminal 1 le 10 juin à 05h15.'
        }
      ]
    }
  ];

  function getStageState(stage) {
    const scen = appState.budgetScenario || 1;
    const saved = (appState.hotels && appState.hotels[stage.id]) || {};
    return {
      selectedOpt: saved.selectedOpt || stage.defaultOptByScen[scen] || stage.options[0].id,
      status: ['todo', 'quote', 'booked'].includes(saved.status) ? saved.status : 'todo',
      cost: (saved.cost !== undefined && saved.cost !== '') ? saved.cost : '',
      ref: saved.ref || ''
    };
  }

  function computeHotelsTotals() {
    const scen = appState.budgetScenario || 1;
    let bookedStages = 0;
    let bookedNights = 0;
    let estimatedSum = 0;

    HOTEL_STAGES.forEach(st => {
      const stState = getStageState(st);
      if (stState.status === 'booked') {
        bookedStages++;
        bookedNights += st.nights;
      }
      const typed = parseFloat(stState.cost);
      if (Number.isFinite(typed) && typed >= 0) {
        estimatedSum += typed;
      } else if (appState.hotels && appState.hotels[st.id] && appState.hotels[st.id].selectedOpt) {
        const opt = st.options.find(o => o.id === stState.selectedOpt);
        estimatedSum += opt ? opt.estTotal : (st.defaultCostByScen[scen] || 0);
      } else {
        estimatedSum += (st.defaultCostByScen[scen] || 0);
      }
    });

    return { bookedStages, bookedNights, estimatedSum, targetSum: HOTEL_SCENARIO_TARGETS[scen] || 5156 };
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

    if (elBooked) elBooked.textContent = totals.bookedStages + ' / ' + HOTEL_STAGES.length + ' étapes';
    if (elNights) elNights.textContent = totals.bookedNights + ' / 20 nuits confirmées';
    if (elTarget) elTarget.textContent = fmtEur(totals.targetSum);
    if (elScenLbl) elScenLbl.textContent = scenInfo.name;
    if (elCurr) elCurr.textContent = fmtEur(totals.estimatedSum);
    if (elDelta) {
      const diff = totals.targetSum - totals.estimatedSum;
      if (Math.abs(diff) < 5) elDelta.textContent = 'Aligné sur l’enveloppe hébergement du scénario';
      else if (diff > 0) elDelta.textContent = '+' + fmtEur(diff) + ' d’économie face à la cible hébergement';
      else elDelta.textContent = fmtEur(Math.abs(diff)) + ' au-dessus de la cible hébergement';
    }

    // Preserve focus if user is currently typing inside cost or ref input
    const activeEl = document.activeElement;
    if (activeEl && host.contains(activeEl) && activeEl.tagName === 'INPUT') {
      return;
    }

    let html = '';
    HOTEL_STAGES.forEach(st => {
      const stState = getStageState(st);
      const isBooked = stState.status === 'booked';
      const optChosen = st.options.find(o => o.id === stState.selectedOpt) || st.options[0];
      const placeholderCost = optChosen ? optChosen.estTotal : st.defaultCostByScen[scen];

      let optsHtml = '';
      st.options.forEach(opt => {
        const sel = opt.id === stState.selectedOpt;
        optsHtml +=
          '<div class="hopt-card' + (sel ? ' selected' : '') + '">' +
            '<div>' +
              '<div class="hopt-top">' +
                '<b>' + escapeHtml(opt.name) + '</b>' +
                '<span class="hopt-price">' + escapeHtml(opt.price) + '</span>' +
              '</div>' +
              '<div class="hopt-zone">' + escapeHtml(opt.zone) + '</div>' +
              '<p class="hopt-desc">' + escapeHtml(opt.desc) + '</p>' +
            '</div>' +
            '<div class="hopt-foot">' +
              '<button type="button" class="hopt-pick" data-pick-hotel="' + st.id + ':' + opt.id + '">' +
                (sel ? '★ Option retenue' : 'Choisir cette option') +
              '</button>' +
              '<a class="resto-gmap-link" href="https://www.google.com/maps/search/?api=1&amp;query=' + opt.gmaps + '" target="_blank" rel="noopener">📍 Google Maps ↗</a>' +
            '</div>' +
          '</div>';
      });

      html +=
        '<article class="hstage-card' + (isBooked ? ' is-booked' : '') + '" id="hstage-' + st.id + '">' +
          '<div class="hstage-head">' +
            '<div>' +
              '<div class="day-meta">' +
                '<span class="pill ' + st.pillClass + '">' + escapeHtml(st.step) + '</span>' +
                '<span class="stay-pill' + (st.id === 'moorea' ? ' confirmed' : '') + '">' + escapeHtml(st.islandStatus) + '</span>' +
              '</div>' +
              '<h3>' + escapeHtml(st.title) + '</h3>' +
              '<div class="hstage-sub">' + escapeHtml(st.advice) + '</div>' +
            '</div>' +
            '<div class="hstatus-group" role="group" aria-label="Statut réservation">' +
              '<button type="button" class="hstatus-btn' + (stState.status === 'todo' ? ' on' : '') + '" data-set-hstatus="' + st.id + ':todo" data-hstatus-val="todo">À choisir</button>' +
              '<button type="button" class="hstatus-btn' + (stState.status === 'quote' ? ' on' : '') + '" data-set-hstatus="' + st.id + ':quote" data-hstatus-val="quote">Devis Lune de miel</button>' +
              '<button type="button" class="hstatus-btn' + (stState.status === 'booked' ? ' on' : '') + '" data-set-hstatus="' + st.id + ':booked" data-hstatus-val="booked">✓ Réservé</button>' +
            '</div>' +
          '</div>' +
          '<div class="hoptions-grid">' + optsHtml + '</div>' +
          '<div class="hstage-tracker">' +
            '<div class="htrack-field">' +
              '<label for="hcost-' + st.id + '">Coût total étape (€)</label>' +
              '<input id="hcost-' + st.id + '" type="number" inputmode="decimal" data-hotel-cost="' + st.id + '" placeholder="Estimé : ' + placeholderCost + ' €" value="' + escapeHtml(stState.cost) + '">' +
            '</div>' +
            '<div class="htrack-field">' +
              '<label for="href-' + st.id + '">Hôtel confirmé, offre Lune de miel &amp; n° de réservation</label>' +
              '<input id="href-' + st.id + '" type="text" data-hotel-ref="' + st.id + '" placeholder="Ex : Devis demandé avec certificat mariage, réf #…, demi-pension incluse…" value="' + escapeHtml(stState.ref) + '">' +
            '</div>' +
          '</div>' +
        '</article>';
    });
    host.innerHTML = html;
  }

  function initHotelsControls() {
    document.addEventListener('click', (e) => {
      const pickBtn = e.target.closest('[data-pick-hotel]');
      if (pickBtn) {
        const [stageId, optId] = pickBtn.dataset.pickHotel.split(':');
        if (!appState.hotels) appState.hotels = {};
        appState.hotels[stageId] = Object.assign({}, appState.hotels[stageId] || {}, { selectedOpt: optId });
        persistFromUserAction();
        renderAll();
        showToast('Option hébergement sélectionnée !');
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
