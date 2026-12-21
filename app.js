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
    1: { name: '1 · Fare Tiaia + Pilotis Maitai', total: 10264, margin: 536, desc: 'Fare Tiaia Beach (1 288 €) + 2n Pilotis Maitai Bora (2 030 €) + Reef Lodge (✓) + Takava (✓) + hélico 20 min & Tetiaroa.' },
    2: { name: '2 · Temanoha + Pearl 5★ (-25 %)', total: 10686, margin: 114, desc: 'Village Temanoha (580 €) + 2n Pilotis Le Bora Bora Pearl -25 % (3 160 €) + Le Tahiti -25 % + Reef Lodge (✓) & Takava (✓).' },
    3: { name: '3 · Confort Plage (hors pilotis)', total: 8984, margin: 1816, desc: 'Fare Tiaia Beach (1 288 €) + 3n Matira Bora (750 €) + Reef Lodge (✓) & Takava (✓) — ou 8 276 € (+2 524 €) avec Temanoha !' }
  };
  const DIVE_OPTIONS = {
    'A': { name: 'Option A · 5 plongées/pers', cost: 746, detail: '1 Pass Te Moana (10 pl. concentrées sur Tiputa, Garuae & Tumakohua)' },
    'B': { name: 'Option B · 7–8 plongées/pers', cost: 1173, detail: 'Pass Te Moana (746 €) + appoint 4–6 pl. (échauffement Moorea + passes Tuamotu)' },
    'C': { name: 'Option C · 10 plongées/pers', cost: 1492, detail: '2 × Pass Te Moana (20 plongées : Moorea + Tiputa + 4 pl. Garuae + 4 pl. Tumakohua)' }
  };
  const PASS_AIR_TAHITI_EUR = 1460; // Pass Fenua 4 îles basse saison (~730 € × 2)

  // Verified island coordinates & Société + Tuamotu circuit metadata
  const ESCALES = [
    {
      key: 'Moorea',
      labelDir: 'dir-sw',
      step: 1,
      status: '⚖️ 2 finalistes : Temanoha (580 €) vs Fare Tiaia (1 288 €)',
      label: '1 · Moorea',
      nights: '4 nuits',
      dates: 'Ven. 21 → Mar. 25 mai (J1–J5)',
      color: '#2f7d4f',
      lat: -17.5333,
      lng: -149.8333,
      zoom: 11,
      transport: 'Arrivée AF026 (21 mai 05h30) → taxi port + ferry piéton Aremiti / Vaeara’i / Tauati (30–55 min) · Voiture prise à Vaiare & rendue à Temae J5',
      highlights: 'Vallée d’Opunohu (Te Fare Natura, Lycée agricole, marae, Col des 3 Pinus), Toatea & Temae, Vaapiti / Captain Taina, Coco Beach, Montagne Magique & Lézard Jaune.',
      vigilance: 'Route des Ananas exclue par les loueurs ! Permis physique original obligatoire. Vérifier conditions « Offre flexible » de Fare Tiaia (pénalités J-90 en direct).'
    },
    {
      key: 'Raiatea',
      labelDir: 'dir-sw',
      step: 2,
      status: '📞 À appeler : Sunset Beach (+689 40 66 33 47 · ~830 €) ou Atiapiti',
      label: '2 · Raiatea & Taha’a',
      nights: '3 nuits',
      dates: 'Mar. 25 → Ven. 28 mai (J5–J8)',
      color: '#3d6392',
      lat: -16.7333,
      lng: -151.4333,
      zoom: 10,
      transport: 'Vol 1 Pass Fenua : Moorea → Raiatea (< 1er juin = tarif basse saison verrouillé ~1 460 € à deux) · Excursion bateau A/R Taha’a · Vol 2 Bora J8',
      highlights: 'Kayak rivière Faaroa (Are Tour), ferme familiale Vairua Perles (~2× moins chère que Bora), Marae Taputapuatea (UNESCO) et journée Taha’a (Vallée de la Vanille + Pari Pari + jardin de corail).',
      vigilance: 'Appeler Sunset Beach entre 19h30 et 21h30 (FR) lun–ven ; fin mai = haute saison sur plusieurs grilles. Toutes les fermes perlières sont ouvertes du mardi au vendredi.'
    },
    {
      key: 'Bora Bora',
      labelDir: 'dir-n',
      step: 3,
      status: '✉️ Devis Pearl (-25 %) envoyé · Maitai ou Matira en plan B',
      label: '3 · Bora Bora',
      nights: '3 nuits',
      dates: 'Ven. 28 → Lun. 31 mai (J8–J11)',
      color: '#b07a2c',
      lat: -16.5033,
      lng: -151.7417,
      zoom: 11,
      transport: 'Vol 2 Pass Fenua : Raiatea → Bora Bora (20 min, navette bateau Air Tahiti Vaitape incluse ; bateau motu ~168 € A/R pour 2 si Pearl)',
      highlights: 'Plage de Matira, 2 nuits pilotis (Le Bora Bora by Pearl -25 % ou Maitai Pilotis Premium), raies mantas d’Anau & jardin de Toopua, Mont Popoti (2 h) et hélicoptère Bora / Tupai.',
      vigilance: 'Eau 100 % potable. IC Thalasso (futur Regent) et Sofitel fermés en 2027. Taxe de séjour 2027 relevée à 13 €/pers/nuit en 5★.'
    },
    {
      key: 'Rangiroa',
      labelDir: 'dir-n',
      step: 4,
      status: '✓ Réservé : Rangiroa Reef Lodge (387 € annulable · espèces)',
      label: '4 · Rangiroa',
      nights: '3 nuits',
      dates: 'Lun. 31 mai → Jeu. 3 juin (J11–J14)',
      color: '#0a6c8c',
      lat: -14.9650,
      lng: -147.6550,
      zoom: 10,
      transport: 'Vol 3 Pass Fenua : Bora Bora → Rangiroa (~1h10, cap sur les Tuamotu) · Vol 4 vers Fakarava J14 (40 min)',
      highlights: 'Studio 25 m² climatisé réservé au Rangiroa Reef Lodge ! Dauphins et plongées dérivantes à Tiputa, journée « Le Triangle » (Lagon Bleu + Île aux Récifs), Gauguin’s Pearl & Vin de Tahiti.',
      vigilance: 'Paiement du Rangiroa Reef Lodge (387 €) et d’Orava Excursions en ESPÈCES uniquement ! Eau 0 % potable (gourdes filtrantes). Hotel Kia Ora fermé.'
    },
    {
      key: 'Fakarava',
      labelDir: 'dir-e',
      step: 5,
      status: '✓ Tampon réservé : Takava Lodge (~971 €) + Havaiki / Fafapiti',
      label: '5 · Fakarava',
      nights: '5 nuits',
      dates: 'Jeu. 3 → Mar. 8 juin (J14–J19)',
      color: '#a63a64',
      lat: -16.2200,
      lng: -145.5600,
      zoom: 9,
      transport: 'Vol 4 Pass Fenua : Rangiroa → Fakarava (40 min) · Vélos gratuits & bateaux lagon Nord / Passe Sud · Vol 5 retour Tahiti J19 (~1h10)',
      highlights: 'Takava Lodge sécurisé (plage privée, clim, PDJ & vélos). Plage du PK 9 & phare Topaka, loterie perle Havaiki (ven. 9h), Passe Nord Garuae, Lagon Bleu (Tehatea), Passe Sud Tumakohua & Sables Roses.',
      vigilance: 'Appeler Havaiki (+689 40 93 40 15, 19h30–21h30 FR) et relancer Fafapiti du 16 au 20 janv. (fermé jusqu’au 15/01, apporter serviettes de plage + kit PMT personnel).'
    },
    {
      key: 'Tahiti',
      labelDir: 'dir-se',
      step: 6,
      status: '✉️ Devis Le Tahiti Pearl (-25 %) envoyé + dernière nuit Faa’a',
      label: '6 · Tahiti',
      nights: '2 nuits fin',
      dates: 'Transit J1 + Mar. 8 → Jeu. 10 juin (J19–J21)',
      color: '#0b6f72',
      lat: -17.5373,
      lng: -149.5665,
      zoom: 10,
      transport: 'Transit ferry J1 matin · Vol 5 Pass Fenua : Fakarava → Tahiti le 8 juin · Départ international AF019 le 10 juin à 07h40',
      highlights: 'Marché couvert de Papeete, cascades de Faaurumai, nuit détente au Le Tahiti by Pearl Resorts (Arue, débloque les -25 % à Bora !), roulottes de Vaiete et catamaran Tetiaroa le 9 juin.',
      vigilance: 'Nuit du 9 → 10 juin proche de Faa’a recommandée (Tahiti Airport Motel ~119 € ou Fare Suisse ~99 €) avant l’enregistrement de 05h15.'
    }
  ];

  // Verified Day-by-Day Stops (J1..J21) — 100% tool-verified WGS84 coordinates
  const DAY_ROUTES = [
    {
      id: 'j1', num: 1, island: 'Moorea', stayLabel: 'Moorea · Nuit 1/4 (✓ Ferry direct)', shortLabel: 'J1 Ven. 21 · Arrivée 05h30 → Ferry Moorea',
      date: 'Ven. 21 mai 2027', title: 'Atterrissage 05h30 & ferry direct vers Moorea', color: '#2f7d4f',
      stops: [
        { time: '05h30', name: 'Aéroport de Tahiti-Faa’a', detail: 'Atterrissage AF026, formalités et taxi vers le port (~20 min).', lat: -17.55959, lng: -149.61078, dir: 'alt-left' },
        { time: '07h00', name: 'Gare maritime de Papeete', detail: 'Embarquement ferry piéton Aremiti (30 min) / Vaeara’i / Tauati (le Terevau n’opère plus).', lat: -17.53730, lng: -149.56650, dir: 'alt-top' },
        { time: '08h30', name: 'Quai de Vaiare (Moorea)', detail: 'Arrivée à Moorea et prise de la voiture louée sur place (dépose prévue à Temae J5).', lat: -17.52000, lng: -149.77879, dir: 'alt-bottom' },
        { time: '10h00', name: 'Belvédère Toatea & Plage de Temae', detail: 'Premier lagon (voiture vide !), puis dépôt bagages, sieste et soirée douce (Vaiaare Pizza open mic).', lat: -17.49819, lng: -149.76065, dir: '' }
      ]
    },
    {
      id: 'j2', num: 2, island: 'Moorea', stayLabel: 'Moorea · Nuit 2/4 (✓ Opunohu)', shortLabel: 'J2 Sam. 22 · Vallée d’Opunohu & 3 Pinus',
      date: 'Sam. 22 mai 2027', title: 'Vallée d’Opunohu complète & Col des Trois Pinus', color: '#2f7d4f',
      stops: [
        { time: '07h30', name: 'Belvédère & Col des Trois Pinus', detail: 'Rando 3 Pinus (2 h, balançoire panoramique) ou 3 Cocotiers (3h30 A/R).', lat: -17.54038, lng: -149.82682, dir: 'alt-bottom' },
        { time: '10h30', name: 'Marae Titiroa & Lycée agricole d’Opunohu', detail: 'Marae sous les mape + glaces/confitures (lun–sam 9h–16h ; éviter la route des Ananas !).', lat: -17.53633, lng: -149.82950, dir: 'alt-left' },
        { time: '12h00', name: 'Te Fare Natura & Snack Mahana', detail: 'Écomusée (mer–dim 9h–16h) et déjeuner Snack Mahana (mar–sam) ou Pura Vida.', lat: -17.50005, lng: -149.85157, dir: '' },
        { time: '15h00', name: 'Plage de Ta’ahiamanu', detail: 'Snorkeling raies et requins-citrons sur le tombant.', lat: -17.49173, lng: -149.85081, dir: 'alt-top' },
        { time: '19h30', name: 'Casa Vincenzo (PK 27) ou Manava', detail: 'Dîner réservé chez Casa Vincenzo (mar–sam soir) ou spectacle danse samedi.', lat: -17.49352, lng: -149.89917, dir: 'alt-left' }
      ]
    },
    {
      id: 'j3', num: 3, island: 'Moorea', stayLabel: 'Moorea · Nuit 3/4 (✓ Lagon)', shortLabel: 'J3 Dim. 23 · Pirogue/Kayak, Coco Beach & Lézard Jaune',
      date: 'Dim. 23 mai 2027', title: 'Sortie lagon, Coco Beach & Montagne Magique', color: '#2f7d4f',
      stops: [
        { time: '08h30', name: 'Motus Tiahura & Fareone', detail: 'Pirogue à voile Vaapiti / Captain Taina ou kayak Tipaniers (jamais à la nage : courants !).', lat: -17.48737, lng: -149.91210, dir: 'alt-top' },
        { time: '12h30', name: 'Coco Beach (ou Ma’a Tahiti)', detail: 'Déjeuner pieds dans l’eau sur le motu (réserver des mois à l’avance !) ou Moorea Tropical Garden.', lat: -17.49204, lng: -149.90562, dir: 'alt-left' },
        { time: '16h30', name: 'Montagne Magique (209 m)', detail: 'Montée 40 min (200 CFP espèces + fruits) ou massage Aux Colorées.', lat: -17.49827, lng: -149.86832, dir: 'alt-bottom' },
        { time: '19h30', name: 'Le Lézard Jaune Café (PK 27,3)', detail: 'Dîner romantique réservé (ouvert mer–dim soir).', lat: -17.49352, lng: -149.89917, dir: 'alt-left' }
      ]
    },
    {
      id: 'j4', num: 4, island: 'Moorea', stayLabel: 'Moorea · Nuit 4/4 (✓ Lundi)', shortLabel: 'J4 Lun. 24 · Plongées ou Motu Ahi & Côte Ouest',
      date: 'Lun. 24 mai 2027', title: 'Plongées d’échauffement (ou Motu Ahi), paréo & côte sud-ouest', color: '#2f7d4f',
      stops: [
        { time: '07h30', name: 'Tiki & Aquarium (ou Motu Ahi)', detail: '2 plongées d’échauffement (Blue Diving / Scubapiti / Fun Dive) ou snorkeling Motu Ahi.', lat: -17.48737, lng: -149.91210, dir: 'alt-top' },
        { time: '12h30', name: 'Pura Vida ou À l’Heure du Sud', detail: 'Tables ouvertes le lundi midi.', lat: -17.51863, lng: -149.82193, dir: 'alt-bottom' },
        { time: '14h00', name: 'Temple de Papetoai & Pareomana', detail: 'Atelier paréo peint (avant 14h) et temple octogonal de 1822.', lat: -17.49454, lng: -149.87211, dir: 'alt-top' },
        { time: '17h00', name: 'Toatea Crêperie & Bar (Sofitel)', detail: 'Apéro sur pilotis au-dessus des requins pointes noires.', lat: -17.49819, lng: -149.76065, dir: '' },
        { time: '19h30', name: 'Chez Irène ou La Grand Voile', detail: 'Ouverts le lundi soir (kaveu chez Irène ; espèces uniquement à La Grand Voile).', lat: -17.48531, lng: -149.79875, dir: 'alt-top' }
      ]
    },
    {
      id: 'j5', num: 5, island: 'Raiatea', stayLabel: 'Moorea → Raiatea · Nuit 1/3', shortLabel: 'J5 Mar. 25 · Vol 1 Pass Fenua → Raiatea',
      date: 'Mar. 25 mai 2027', title: '1er vol du Pass Fenua 4 îles vers Raiatea', color: '#3d6392',
      stops: [
        { time: '09h00', name: 'Plage de Temae (Moorea)', detail: 'Dernier bain matinal sans plongée.', lat: -17.49819, lng: -149.76065, dir: 'alt-bottom' },
        { time: 'Départ', name: 'Aéroport de Moorea-Temae', detail: 'Vol 1 du Pass Fenua (< 1er juin = tarif basse saison verrouillé sur tout le pass !).', lat: -17.48984, lng: -149.76134, dir: '' },
        { time: 'Arrivée', name: 'Aéroport de Raiatea', detail: 'Atterrissage et voiture de location.', lat: -16.72520, lng: -151.46682, dir: 'alt-left' },
        { time: '15h00', name: 'Quai & Marché d’Uturoa', detail: 'Installation 3 nuits fixes (Sunset Beach Motel ~830 € à appeler, ou Hôtel Atiapiti ~894 €).', lat: -16.73330, lng: -151.43330, dir: 'alt-top' }
      ]
    },
    {
      id: 'j6', num: 6, island: 'Raiatea', stayLabel: 'Raiatea · Nuit 2/3', shortLabel: 'J6 Mer. 26 · Kayak Faaroa, Vairua Perles & Taputapuatea',
      date: 'Mer. 26 mai 2027', title: 'Rivière Faaroa, ferme Vairua Perles & Marae Taputapuatea', color: '#3d6392',
      stops: [
        { time: '08h30', name: 'Baie & Rivière de Faaroa', detail: 'Descente en kayak/canoë de la seule rivière navigable de Polynésie (Are Tour).', lat: -16.81667, lng: -151.41667, dir: 'alt-left' },
        { time: '11h00', name: 'Vairua Perles (Taputapuatea)', detail: 'Visite guidée en semaine et perles direct producteur (~2× moins chères qu’à Bora).', lat: -16.83525, lng: -151.38500, dir: 'alt-top' },
        { time: '14h00', name: 'Marae Taputapuatea (UNESCO)', detail: 'Plus grand centre sacré historique de Polynésie face à la passe.', lat: -16.84140, lng: -151.37240, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j7', num: 7, island: 'Raiatea', stayLabel: 'Raiatea · Nuit 3/3 (Taha’a)', shortLabel: 'J7 Jeu. 27 · Excursion Taha’a (Vanille & Jardin corail)',
      date: 'Jeu. 27 mai 2027', title: 'Journée complète en bateau sur Taha’a (vanille, perles & corail)', color: '#3d6392',
      stops: [
        { time: '08h15', name: 'Quai d’Uturoa (Raiatea)', detail: 'Départ bateau petit groupe avec Are Tour ou Destination Lagon.', lat: -16.73330, lng: -151.43330, dir: 'alt-bottom' },
        { time: '09h30', name: 'Vallée de la Vanille (Faaaha)', detail: 'Visite guidée gratuite des lianes & séchage + achat direct gousses.', lat: -16.62472, lng: -151.45972, dir: 'alt-right' },
        { time: '11h30', name: 'Ha’amene / Ferme perlière & Pari Pari', detail: 'Distillerie Pari Pari et ferme perlière familiale (Champon / Iaorana).', lat: -16.63580, lng: -151.49148, dir: 'alt-left' },
        { time: '14h00', name: 'Jardin de corail de Tautau', detail: 'Déjeuner motu et dérive snorkeling face à Bora Bora.', lat: -16.58430, lng: -151.49088, dir: 'alt-top' }
      ]
    },
    {
      id: 'j8', num: 8, island: 'Bora Bora', stayLabel: 'Bora Bora · Nuit 1/3', shortLabel: 'J8 Ven. 28 · Vol 2 Bora Bora & Plage de Matira',
      date: 'Ven. 28 mai 2027', title: 'Vol 2 vers Bora Bora (20 min) & coucher de soleil à Matira', color: '#b07a2c',
      stops: [
        { time: '09h30', name: 'Aéroport de Bora Bora (Motu Mute)', detail: 'Atterrissage sur le motu nord et navette bateau Air Tahiti gratuite.', lat: -16.44438, lng: -151.75129, dir: 'alt-top' },
        { time: '10h15', name: 'Quai de Vaitape', detail: 'Débarquement sur l’île principale.', lat: -16.50652, lng: -151.74360, dir: 'alt-left' },
        { time: '14h00', name: 'Plage de Matira', detail: 'Plage de Matira & installation (devis Le Bora Bora Pearl -25 %, Maitai Pilotis ou Temanuata/Le Royal).', lat: -16.53766, lng: -151.73948, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j9', num: 9, island: 'Bora Bora', stayLabel: 'Bora Bora · Nuit 2/3', shortLabel: 'J9 Sam. 29 · Mantas Anau, Toopua & Mont Popoti',
      date: 'Sam. 29 mai 2027', title: 'Lagon de Bora Bora (Anau & Toopua) et randonnée Mont Popoti', color: '#b07a2c',
      stops: [
        { time: '08h30', name: 'Lagon d’Anau (Raies mantas)', detail: 'Sortie lagon (ou bateau sans permis) vers la station des mantas.', lat: -16.50588, lng: -151.72369, dir: '' },
        { time: '11h00', name: 'Îlot Toopua (Jardin de corail)', detail: 'Snorkeling jardin de corail et raies léopards.', lat: -16.51667, lng: -151.76667, dir: 'alt-left' },
        { time: '13h00', name: 'Plage de Matira', detail: 'Déjeuner bord de plage.', lat: -16.53766, lng: -151.73948, dir: 'alt-bottom' },
        { time: '16h00', name: 'Crête du Mont Popoti (210 m)', detail: 'Randonnée accessible 2 h A/R pour la vue à 360° sur Otemanu.', lat: -16.48007, lng: -151.74499, dir: 'alt-top' }
      ]
    },
    {
      id: 'j10', num: 10, island: 'Bora Bora', stayLabel: 'Bora Bora · Nuit 3/3', shortLabel: 'J10 Dim. 30 · Hélicoptère Tupai & Tour à vélo',
      date: 'Dim. 30 mai 2027', title: 'Survol hélicoptère (Bora & Tupai) et tour de l’île à vélo', color: '#b07a2c',
      stops: [
        { time: '08h30', name: 'Survol du Mont Otemanu (727 m)', detail: 'Décollage hélicoptère (20 min lagon ou 30 min avec Tupai).', lat: -16.50161, lng: -151.73327, dir: '' },
        { time: '08h45', name: 'Atoll de Tupai (cœur corallien)', detail: 'Survol de l’atoll en forme de cœur à 20 km au nord.', lat: -16.25764, lng: -151.81804, dir: 'alt-top' },
        { time: '14h00', name: 'Pointe Matira (32 km à vélo)', detail: 'Tour côtier à vélo/scooter et farniente (zéro plongée avant vol J11).', lat: -16.53766, lng: -151.73948, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j11', num: 11, island: 'Rangiroa', stayLabel: 'Rangiroa · Nuit 1/3', shortLabel: 'J11 Lun. 31 · Vol 3 Rangiroa & Dauphins Tiputa',
      date: 'Lun. 31 mai 2027', title: 'Arrivée aux Tuamotu (Rangiroa) & dauphins de Tiputa', color: '#0a6c8c',
      stops: [
        { time: 'Arrivée', name: 'Aéroport de Rangiroa', detail: 'Vol 3 du Pass Fenua depuis Bora Bora (~1h10).', lat: -14.95325, lng: -147.66446, dir: 'alt-left' },
        { time: '13h00', name: 'Secteur Lagon / Tevaiohie', detail: '✓ Réservé : Rangiroa Reef Lodge (387 € les 3n, studio 25 m² climatisé, espèces sur place).', lat: -14.95319, lng: -147.66958, dir: 'alt-bottom' },
        { time: '16h30', name: 'Passe de Tiputa (Dauphins)', detail: 'Observation des grands dauphins sautant dans les vagues du courant rentrant.', lat: -14.97118, lng: -147.62856, dir: 'alt-top' }
      ]
    },
    {
      id: 'j12', num: 12, island: 'Rangiroa', stayLabel: 'Rangiroa · Nuit 2/3', shortLabel: 'J12 Mar. 1er · Plongées Tiputa, Perles & Vin de Tahiti',
      date: 'Mar. 1er juin 2027', title: 'Plongées dérivantes à Tiputa, Gauguin’s Pearl & Vin de Tahiti', color: '#0a6c8c',
      stops: [
        { time: '07h30', name: 'Passe de Tiputa (2 plongées)', detail: 'Plongées dérivantes mythiques avec dauphins et requins gris (adaptées N1).', lat: -14.97118, lng: -147.62856, dir: 'alt-top' },
        { time: '14h00', name: 'Gauguin’s Pearl', detail: 'Visite guidée en semaine (lun–ven 9h30/14h, 1 000 XPF/pers).', lat: -14.95319, lng: -147.66958, dir: 'alt-bottom' },
        { time: '16h30', name: 'Cave Vin de Tahiti & Rhum Mana’o', detail: 'Dégustation 4 vins de corail + rhum blanc (2 500 XPF, fermé dimanche).', lat: -14.94678, lng: -147.68879, dir: 'alt-top' },
        { time: '18h00', name: 'Port & Village d’Avatoru', detail: 'Requins dormeurs au quai et retrait DAB Socredo.', lat: -14.94581, lng: -147.70594, dir: 'alt-left' }
      ]
    },
    {
      id: 'j13', num: 13, island: 'Rangiroa', stayLabel: 'Rangiroa · Nuit 3/3', shortLabel: 'J13 Mer. 2 · Le Triangle (Lagon Bleu & Île aux Récifs)',
      date: 'Mer. 2 juin 2027', title: 'Excursion « Le Triangle » : Lagon Bleu, Île aux Récifs & Tiputa', color: '#0a6c8c',
      stops: [
        { time: '08h00', name: 'Départ Quai Ohotu / Tiputa', detail: 'Embarquement journée complète (~16 000–18 000 XPF, prévoir espèces).', lat: -14.97118, lng: -147.62856, dir: 'alt-top' },
        { time: '09h30', name: 'Lagon Bleu de Rangiroa', detail: 'Lagune turquoise et pouponnière de requins pointes noires.', lat: -15.10019, lng: -147.92793, dir: 'alt-left' },
        { time: '13h30', name: 'Île aux Récifs (feo) & Otepipi', detail: 'Barbecue motu, coraux fossilisés lunaires et piscines naturelles (0 plongée >24 h avant vol).', lat: -15.12500, lng: -147.64500, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j14', num: 14, island: 'Fakarava', stayLabel: 'Fakarava · Nuit 1/5 (✓ Consolidé)', shortLabel: 'J14 Jeu. 3 · Vol 4 Fakarava, Phare Topaka & PK 9',
      date: 'Jeu. 3 juin 2027', title: 'Arrivée à Fakarava (5 nuits !), phare de Topaka & plage du PK 9', color: '#a63a64',
      stops: [
        { time: 'Matin', name: 'Aéroport de Fakarava', detail: 'Vol 4 Pass Fenua depuis Rangiroa (40 min).', lat: -16.05407, lng: -145.65642, dir: 'alt-left' },
        { time: '11h30', name: 'Village de Rotoava', detail: '✓ Réservé en tampon : Takava Lodge (~971 € PDJ & vélos inclus ; suivi Havaiki & Fafapiti).', lat: -16.05638, lng: -145.61859, dir: 'alt-right' },
        { time: '15h00', name: 'Ancien phare pyramidal de Topaka', detail: 'Balade à vélo vers ce phare historique en corail.', lat: -16.04861, lng: -145.64222, dir: 'alt-top' },
        { time: '16h00', name: 'Secteur Nord / Plage du PK 9', detail: 'Sable corallien blanc abrité, désert en semaine ! Dîner O2 Coco ou Rotoava Grill.', lat: -16.06429, lng: -145.68220, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j15', num: 15, island: 'Fakarava', stayLabel: 'Fakarava · Nuit 2/5 (✓ Consolidé)', shortLabel: 'J15 Ven. 4 · Loterie perle Havaiki & Passe Nord Garuae',
      date: 'Ven. 4 juin 2027', title: 'Loterie de la perle Havaiki (9h) & 2 plongées Passe Nord (Garuae)', color: '#a63a64',
      stops: [
        { time: '09h00', name: 'Ferme perlière Havaiki (Rotoava)', detail: 'Démonstration lun/mer/ven 9h + loterie de l’huître à 3 700 XPF (~31 €).', lat: -16.05638, lng: -145.61859, dir: 'alt-right' },
        { time: '10h30', name: 'Passe Nord de Garuae (1,6 km)', detail: '2 plongées dans la plus large passe de Polynésie (requins gris, mantas, canyon Ali Baba).', lat: -16.06429, lng: -145.68220, dir: 'alt-left' },
        { time: '15h00', name: 'Plage & Lagon de Rotoava', detail: 'Après-midi hamac, lecture et snorkeling libre devant la pension.', lat: -16.05638, lng: -145.61859, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j16', num: 16, island: 'Fakarava', stayLabel: 'Fakarava · Nuit 3/5 (✓ Consolidé)', shortLabel: 'J16 Sam. 5 · Lagon Bleu (Tehatea) & Lagon Vert',
      date: 'Sam. 5 juin 2027', title: 'Excursion Lagon Bleu (motu Tehatea), Lagon Vert & île aux Oiseaux', color: '#a63a64',
      stops: [
        { time: '08h30', name: 'Quai de Rotoava', detail: 'Départ bateau petit groupe (≤ 12 pers., emporter ses propres palmes/masque/tuba !).', lat: -16.05638, lng: -145.61859, dir: 'alt-right' },
        { time: '09h15', name: 'Lagon Bleu (Motu Tehatea) & Lagon Vert', detail: '30 min de traversée : île aux Oiseaux, baignade émeraude et pique-nique sous les cocotiers.', lat: -16.06429, lng: -145.68220, dir: 'alt-left' },
        { time: '16h00', name: 'Retour Rotoava (ou bascule Sud)', detail: 'Soirée calme au Nord (ou transfert pension Sud si option 3n Nord + 2n Sud).', lat: -16.05638, lng: -145.61859, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j17', num: 17, island: 'Fakarava', stayLabel: 'Fakarava · Nuit 4/5 (✓ Consolidé)', shortLabel: 'J17 Dim. 6 · Passe Sud Tumakohua, Tetamanu & Sables Roses',
      date: 'Dim. 6 juin 2027', title: 'Passe Sud (mur de requins gris), Tetamanu & Sables Roses / Hirifa', color: '#a63a64',
      stops: [
        { time: '08h00', name: 'Départ Rotoava (ou sur place Sud)', detail: 'Traversée du grand lagon vers le Sud (~1h30 depuis Rotoava).', lat: -16.05638, lng: -145.61859, dir: 'alt-top' },
        { time: '10h00', name: 'Passe Sud Tumakohua & Tetamanu', detail: '2 plongées (ou snorkeling) face au mur de requins gris (accessible N1) + église en corail de 1874.', lat: -16.51431, lng: -145.45958, dir: 'alt-bottom' },
        { time: '13h00', name: 'Sables Roses & Plage d’Hirifa', detail: 'Pique-nique et baignade sur les langues de sable rose bordées de cocotiers (dernière plongée du voyage !).', lat: -16.44966, lng: -145.36670, dir: 'alt-right' }
      ]
    },
    {
      id: 'j18', num: 18, island: 'Fakarava', stayLabel: 'Fakarava · Nuit 5/5 (✓ Tampon)', shortLabel: 'J18 Lun. 7 · Journée tampon farniente & Zéro plongée',
      date: 'Lun. 7 juin 2027', title: 'Journée tampon Robinson sans plongée (marge 24 h & joker météo)', color: '#a63a64',
      stops: [
        { time: 'Matin', name: 'Plages & Lagon de Rotoava', detail: 'Grasse matinée, kayak/snorkeling doux et zéro plongée bouteille avant le vol de demain.', lat: -16.05638, lng: -145.61859, dir: 'alt-right' },
        { time: '16h30', name: 'Côte Nord / Phare de Topaka', detail: 'Dernier tour à vélo et coucher de soleil face à l’horizon des Tuamotu.', lat: -16.04861, lng: -145.64222, dir: 'alt-left' }
      ]
    },
    {
      id: 'j19', num: 19, island: 'Tahiti', stayLabel: 'Tahiti fin · Nuit 1/2', shortLabel: 'J19 Mar. 8 · Vol 5 Tahiti, Marché, Côte & Roulottes',
      date: 'Mar. 8 juin 2027', title: 'Retour à Tahiti, marché de Papeete, cascades & roulottes', color: '#0b6f72',
      stops: [
        { time: 'Matin', name: 'Aéroport de Tahiti-Faa’a', detail: 'Arrivée du Vol 5 (Fakarava → Tahiti) · Nuit 1 en devis au Le Tahiti by Pearl Resorts (-25 %).', lat: -17.55959, lng: -149.61078, dir: 'alt-left' },
        { time: '11h00', name: 'Marché de Papeete & Vaiete', detail: 'Achats vanille/monoï/souvenirs et dîner le soir aux roulottes.', lat: -17.53730, lng: -149.56650, dir: 'alt-top' },
        { time: '14h00', name: 'Cascades de Faaurumai (Tiarei)', detail: 'Balade fraîcheur vers la cascade Vaimahuta.', lat: -17.52838, lng: -149.39536, dir: 'alt-top' },
        { time: '16h00', name: 'Teahupo’o (ou Plage PK18)', detail: 'Presqu’île sauvage de Tahiti Iti (ou baignade sable noir au PK18).', lat: -17.85742, lng: -149.25099, dir: 'alt-bottom' }
      ]
    },
    {
      id: 'j20', num: 20, island: 'Tahiti', stayLabel: 'Tahiti fin · Nuit 2/2', shortLabel: 'J20 Mer. 9 · Croisière catamaran Tetiaroa',
      date: 'Mer. 9 juin 2027', title: 'Croisière journée en catamaran à l’atoll de Tetiaroa', color: '#0b6f72',
      stops: [
        { time: '07h00', name: 'Port de Papeete', detail: 'Embarquement catamaran pour la journée (~209–221 €/pers).', lat: -17.53730, lng: -149.56650, dir: '' },
        { time: '10h00', name: 'Atoll de Tetiaroa', detail: 'Île aux Oiseaux, lagon cristallin et déjeuner sur motu.', lat: -17.00584, lng: -149.56121, dir: 'alt-top' },
        { time: '19h00', name: 'Hôtel proche Faa’a', detail: 'Nuit 2 à 5 min du Terminal 1 (Tahiti Airport Motel ~119 € ou Fare Suisse ~99 €).', lat: -17.55959, lng: -149.61078, dir: 'alt-left' }
      ]
    },
    {
      id: 'j21', num: 21, island: 'Vol retour', stayLabel: 'Départ 07h40', shortLabel: 'J21 Jeu. 10 · Départ AF019 07h40 → Paris → Bordeaux',
      date: 'Jeu. 10 juin 2027', title: 'Vol retour AF019 Papeete → LAX → Paris-CDG T5 → Bordeaux', color: '#6a5086',
      stops: [
        { time: '05h15', name: 'Aéroport international de Tahiti-Faa’a', detail: 'Enregistrement Terminal 1 et décollage AF019 à 07h40 (arrivée ven. 11 juin 16h45).', lat: -17.55959, lng: -149.61078, dir: 'alt-top' }
      ]
    }
  ];
  const DAY_ROUTE_BY_ID = {};
  DAY_ROUTES.forEach(d => { DAY_ROUTE_BY_ID[d.id] = d; });

  // Secondary Excursion Spots (100% tool-verified coordinates across Société & Tuamotu)
  const EXCURSION_SPOTS = [
    { name: 'Taha’a & Vallée de la Vanille', day: 'J7', desc: 'Excursion bateau depuis Raiatea : vanilleraie Faaaha, perles & jardin de corail.', lat: -16.6247, lng: -151.4597, fromLat: -16.7333, fromLng: -151.4333 },
    { name: 'Atoll de Tupai', day: 'J10', desc: 'Atoll en forme de cœur survolé en hélicoptère depuis Bora Bora.', lat: -16.2576, lng: -151.8180, fromLat: -16.5033, fromLng: -151.7417 },
    { name: 'Lagon Bleu (Rangiroa)', day: 'J13', desc: 'Combiné Le Triangle : Lagon Bleu + Île aux Récifs (feo) + Tiputa.', lat: -15.1002, lng: -147.9279, fromLat: -14.9650, fromLng: -147.6550 },
    { name: 'Passe Sud & Sables Roses (Hirifa)', day: 'J17', desc: 'Tumakohua (mur de requins gris), Tetamanu & Sables Roses au sud de Fakarava.', lat: -16.5143, lng: -145.4596, fromLat: -16.2200, fromLng: -145.5600 },
    { name: 'Atoll de Tetiaroa', day: 'J20', desc: 'Croisière catamaran à la journée au départ de Papeete.', lat: -17.0058, lng: -149.5612, fromLat: -17.5373, fromLng: -149.5665 }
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
      reserver:  { h1: 'À réserver', sub: 'Les vingt réservations, dans l’ordre, du plus urgent au dernier moment.' },
      hotels:    { h1: 'Hôtels à réserver', sub: 'Vos 20 nuits île par île : options repérées, règle d’un seul hôtel par île, arbitrages pilotis et suivi des devis.' },
      programme: { h1: 'Carte & programme', sub: 'Parcours complet des 6 îles, cartes jour par jour et 21 journées détaillées.' },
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
      setTimeout(() => {
        window.__ldmMap.invalidateSize();
        if (window.__ldmEnsureFitted) window.__ldmEnsureFitted();
      }, 120);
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


  // --- Grounded Hotel & Pension Bookings, Pending Quotes & Options (Updated Dec 21, 2026) ---
  const HOTEL_SCENARIO_TARGETS = { 1: 5914, 2: 6336, 3: 4634 };
  const HOTEL_STAGE_BY_ISLAND = {
    'Moorea': 'moorea',
    'Raiatea': 'raiatea',
    'Bora Bora': 'borabora',
    'Rangiroa': 'rangiroa',
    'Fakarava': 'fakarava',
    'Tahiti': 'tahiti_retour'
  };
  const HOTEL_STAGES = [
    {
      id: 'moorea',
      step: 'Étape 1 · Ven. 21 → Mar. 25 mai 2027',
      title: 'Moorea — 4 nuits (duo finaliste Temanoha vs Fare Tiaia Beach)',
      nights: 4,
      pillClass: 'moorea',
      statusBadgeClass: 'todo',
      islandStatus: '⚖️ 2 finalistes (selon devis Pearl)',
      defaultStatus: 'todo',
      defaultRef: 'Arbitrage lié au retour Pearl Bora : Temanoha (580 €) si Pearl retenu, ou Fare Tiaia Beach (1 288 €) si Maitai / Matira. (Beach Lodge & Fare Edith–Fare Miti épuisés)',
      advice: 'Le choix de Moorea commande directement vos pilotis à Bora Bora dans les 10 800 € ! Arrivée à Vaiare vers 08h30 le 21 mai : louez la voiture directement sur Moorea (prise Vaiare → dépose aéroport Temae). Taxe de séjour Moorea 2027 : 600 XPF (~5 €)/pers/nuit (~40 € à deux).',
      defaultCostByScen: { 1: 1288, 2: 580, 3: 1288 },
      defaultOptByScen: { 1: 'moo_tiaia', 2: 'moo_temanoha', 3: 'moo_tiaia' },
      options: [
        {
          id: 'moo_temanoha',
          name: 'Eco Lodge Village Temanoha (Choix rationnel vallée · 9,3/10 Booking)',
          zone: 'Vallée de Paopao (baie de Cook · ~7 km plage Ta’ahiamanu · ~26 min ferry Vaiare)',
          price: '145 € / nuit (580 € les 4 nuits)',
          estTotal: 580,
          desc: 'Bungalow bois 45 m² avec kitchenette, terrasse montagne et piscine. Libère ~1 420 € pour financer Le Bora Bora by Pearl (-25 %) ! Voiture indispensable dès J1 ; vérifier clim vs ventilateur, petit-déjeuner, taxe (~40 €) et dépôt bagages/piscine le 21 mai matin.'
        },
        {
          id: 'moo_tiaia',
          name: 'Fare Tiaia Beach — Bungalow Tropical Poeiti (Coup de cœur LP « Robinsons amoureux »)',
          zone: 'Teavaro · Domaine privé 2 ha sur plage de sable blanc (~5 km ferry · ~2 km aéroport)',
          price: '~322 € / nuit (1 288 € les 4 nuits)',
          estTotal: 1288,
          desc: 'Plage privée, clim, Wi-Fi, vélos, kayaks, paddles et cuisine partagée gratuits (4,9/5). ⚠️ Vérifier le détail de l’« Offre flexible » avant paiement (en direct : acompte 50 %, pénalités 30 % dès J-90, 60 % J-60, 100 % J-30 ; PDJ optionnel 2 500 XPF/pers ≈ 168 € ; caution espèces 10 000 XPF ; retard >17h : 8 000 XPF).'
        },
        {
          id: 'moo_maatea',
          name: 'Moorea Maatea Tahatai Lodge (Meilleure piste plage LP €€ encore ouverte)',
          zone: 'Côte sud-ouest · Plage privée de sable (4,8/5)',
          price: '~222 € / nuit (~889 € les 4 nuits)',
          estTotal: 889,
          desc: 'Compromis plage privée + recommandation Lonely Planet + budget maîtrisé. Autres pistes encore ouvertes : Tema’e Beach House (~522 €), Moorea Tiki Lodge (~1 110 €), Moorea Sunset Beach (~1 152 €), Poerani Moorea (~1 163 €). (Moorea Beach Lodge et Fare Edith – Fare Miti sont épuisés).'
        }
      ]
    },
    {
      id: 'raiatea',
      step: 'Étape 2 · Mar. 25 → Ven. 28 mai 2027',
      title: 'Raiatea (& journée Taha’a) — 3 nuits (seule étape sans tampon)',
      nights: 3,
      pillClass: 'raiatea',
      statusBadgeClass: 'quote',
      islandStatus: '📞 À appeler (19h30–21h30 FR)',
      defaultStatus: 'quote',
      defaultRef: 'Appeler Sunset Beach Motel au +689 40 66 33 47 (resa@sunset-raiatea.com, ~830 €) lun–ven entre 19h30 et 21h30 heure de France. Alternative sable fin : Hôtel Atiapiti (~894 €).',
      advice: 'Attention : fin mai est classée en haute saison sur plusieurs grilles de Raiatea (et plus aucun hôtel de Raiatea n’a de pilotis). Bloquez 1 adresse fixe en annulable pour rayonner en voiture et faire Taha’a en bateau à la journée.',
      defaultCostByScen: { 1: 894, 2: 894, 3: 894 },
      defaultOptByScen: { 1: 'rai_sunset', 2: 'rai_sunset', 3: 'rai_sunset' },
      options: [
        {
          id: 'rai_sunset',
          name: 'Sunset Beach Motel — Bungalow Plage (Priorité appel · +689 40 66 33 47)',
          zone: 'Côte ouest · Couchers de soleil & long ponton (sans plage de sable)',
          price: '33 000 XPF / nuit HS mai (~830 € les 3n)',
          estTotal: 830,
          desc: 'Grille officielle 2027 (99 000 XPF les 3n en mai), cuisine équipée, kayaks et snorkeling gratuits ; petit-déjeuner optionnel à 3 200 XPF (~27 €)/pers. Bureau fermé sam–dim : appeler en semaine entre 19h30 et 21h30 (heure de France).'
        },
        {
          id: 'rai_atiapiti',
          name: 'Hôtel Atiapiti — Bungalow Plage 52 m² (Plage de sable fin · PK 32)',
          zone: 'Côte est · Proche Marae Taputapuatea & passe Teavapiti',
          price: '35 600 XPF / nuit (~894 € les 3n)',
          estTotal: 894,
          desc: 'Conseil LP : 5 des 6 bungalows donnent directement sur une vraie plage de sable fin (cuisine équipée, ventilateur sans clim ; ou Jardin Luxe climatisé à ~1 128 €). Petit-déj dès 2 240 XPF (19 €)/pers, kayaks 2 000 CFP.'
        },
        {
          id: 'rai_opoa',
          name: 'Opoa Beach Hotel 3★ (Demi-pension gastronomique incluse)',
          zone: 'Sud-Est · Plage privée & ponton lagon (resa@opoabeach.com)',
          price: '64 000 XPF / nuit HS (~1 609 € les 3n DP incluse)',
          estTotal: 1609,
          desc: 'Inclut 3 petits-déjeuners + 3 dîners 3 plats pour deux (équivaut à ~1 050–1 150 € hors repas). Conseil LP : demander l’un des 3 bungalows vue lagon et tester Booking Genius 3. (Aussi : Apatoa Beach 4★ ~1 956 € DP ; Raiatea Lodge ~1 494 € DP n°1/n°2).'
        },
        {
          id: 'rai_irivai',
          name: 'Pistes amis (Pension Irivai / Fare Vai Uteute) & option 1n Le Taha’a',
          zone: 'Raiatea (~618–795 €) · ou Motu Tautau (nuit du jeu. 27 → ven. 28 mai)',
          price: '~690 € (pension) · ou 1 993 € Genius (1n pilotis Le Taha’a)',
          estTotal: 690,
          desc: 'Pensions simples saluées par vos amis (Irivai, Fare Vai Uteute, Le Neliza). Si folie d’une nuit pilotis 90 m² au Le Taha’a by Pearl (+ ~251 € bateau A/R), viser la dernière nuit (27–28 mai) — ou déjeuner simplement pieds dans le sable à son restaurant Titiraina !'
        }
      ]
    },
    {
      id: 'borabora',
      step: 'Étape 3 · Ven. 28 → Lun. 31 mai 2027',
      title: 'Bora Bora — 3 nuits (devis Pearl -25 % en cours vs Maitai vs Matira)',
      nights: 3,
      pillClass: 'bora',
      statusBadgeClass: 'quote',
      islandStatus: '✉️ Devis Pearl (-25 %) envoyé',
      defaultStatus: 'quote',
      defaultRef: 'Mail envoyé à reservations@pearlresorts.com : offre Island Dream (-25 %) pour 2n pilotis (29–31 mai) vs 3n Stay Longer & Save + souplesse Air Tahiti + célébration juin 2026.',
      advice: 'Idéal sur 3 nuits : 1re nuit le vendredi 28 mai à Matira (~240 €) puis 2 nuits sur pilotis (sam. 29 → lun. 31 mai), ou 3 nuits au même endroit. Adresses fermées en 2027 : IC Thalasso (futur Regent fin 2027) et Sofitel Marara / Private Island. Taxe 2027 : 13 €/pers/n en 5★.',
      defaultCostByScen: { 1: 2030, 2: 3160, 3: 750 },
      defaultOptByScen: { 1: 'bor_maitai_combo', 2: 'bor_motu_pearl', 3: 'bor_matira3' },
      options: [
        {
          id: 'bor_maitai_combo',
          name: 'Maitai Polynesia : 1n plage/jardin + 2n Pilotis Premium (Scénario 1)',
          zone: 'Sud Île principale · Proche Matira (zéro navette bateau payante)',
          price: '1n (~250 €) + 2n pilotis (~889 €/n) ≈ 2 030 €',
          estTotal: 2030,
          desc: 'Les pilotis les plus accessibles de Bora Bora, au sein du même hôtel sans bateau motu payant : viser les Pilotis Premium (conseil LP). Tient confortablement sous les 10 800 € même avec Fare Tiaia à Moorea (+536 € de marge) !'
        },
        {
          id: 'bor_motu_pearl',
          name: 'Le Bora Bora by Pearl Resorts 5★ — Offre Island Dream -25 % (Devis envoyé)',
          zone: 'Motu Tevairoa · Relais & Châteaux face au Mont Otemanu (n°1 LP)',
          price: '1n Matira (~240 €) + 2n pilotis -25 % + bateau/taxes ≈ 3 160 €',
          estTotal: 3160,
          desc: 'Pilotis ≥ 79 m², petit-déjeuner américain et minibar sans alcool quotidien inclus, navette journée gratuite vers l’île principale (bateau aéroport ~168 € A/R à deux + taxe 5★ 25 €/n ; annulable J-15). Rentre dans les 10 800 € en gardant Temanoha à Moorea (10 686 € hors dîners motu).'
        },
        {
          id: 'bor_matira3',
          name: '3 nuits 100 % Hors Pilotis à Matira (Temanuata n°1/n°6 ou Le Royal · Scénario 3)',
          zone: 'Pointe Matira · Navette Air Tahiti Vaitape gratuite',
          price: '~205–344 € / nuit (~750 à 990 € les 3n)',
          estTotal: 750,
          desc: 'Conseil LP précis : au Village Temanuata (~226–268 €/n), demander uniquement les bungalows n°1 ou n°6 sur le sable ; sinon Le Royal Bora Bora (~319–344 €/n, piscine plage, route à traverser) ou Chez Nono. (Éviter Hôtel Matira sans clim ni porte SDB). Option Day Pass St. Regis (22 000 XPF) ou Westin (15 000 XPF).'
        },
        {
          id: 'bor_moana_amb',
          name: 'InterContinental Le Moana 4★ (Piste week-end Ambassador) ou Bloody Mary’s',
          zone: 'Pointe Matira (Le Moana) ou Baie de Povai (Bloody Mary’s 4★, sept. 2026)',
          price: 'Le Moana ~1 846 € (si 2e nuit Ambassador) / Bloody Mary’s ~1 173 €/n',
          estTotal: 2100,
          desc: 'IC Le Moana (1 635 €/n brut) n’est rentable que si le certificat Complimentary Weekend Night (adhésion Ambassador ~211 €) passe du ven. 28 au dim. 30 mai. Nouveau Bloody Mary’s Hotel ouvert en sept. 2026 (pilotis 140 000 XPF/n + resort fee).'
        }
      ]
    },
    {
      id: 'rangiroa',
      step: 'Étape 4 · Lun. 31 mai → Jeu. 3 juin 2027',
      title: 'Rangiroa — 3 nuits (✓ Rangiroa Reef Lodge réservé à 387 €)',
      nights: 3,
      pillClass: 'rangiroa',
      statusBadgeClass: 'booked',
      islandStatus: '✓ Réservé annulable (387 €)',
      defaultStatus: 'booked',
      defaultCost: 387,
      defaultRef: '✓ Réservé sur Booking : Rangiroa Reef Lodge (387 € les 3n, studio 25 m² climatisé) · Annulation gratuite avant le 30/05/2027 · Paiement ESPÈCES uniquement sur place (repas en sus).',
      advice: 'Étape verrouillée sans aucun risque (annulation gratuite jusqu’au 30 mai 2027, zéro prépaiement) : économise ~393 € face à la cible initiale de 780 € malgré la fermeture de l’Hotel Kia Ora depuis le 1er nov. 2026 ! Pensez à retirer les espèces XPF.',
      defaultCostByScen: { 1: 387, 2: 387, 3: 387 },
      defaultOptByScen: { 1: 'rgi_reef', 2: 'rgi_reef', 3: 'rgi_reef' },
      options: [
        {
          id: 'rgi_reef',
          name: 'Rangiroa Reef Lodge — Studio 25 m² climatisé (✓ Réservé en annulable)',
          zone: 'Rangiroa · Annulable sans frais jusqu’au 30 mai 2027',
          price: '129 € / nuit (387 € les 3n · espèces uniquement)',
          estTotal: 387,
          desc: 'Sécurisé sans prépaiement : climatisation incluse, facile à décaler d’un jour si nécessaire à la sortie des vols Air Tahiti été 2027. Prévoir le règlement en espèces sur place et les petits-déjeuners/repas en sus.'
        },
        {
          id: 'rgi_pension',
          name: 'Pistes pensions de secours (Pension Bounty, Raira Lagon, Tiputa Lodge)',
          zone: 'Entre Avatoru et la passe de Tiputa',
          price: '~503 € (Bounty PDJ, sans clim) à 1 140 € (Tiputa Lodge)',
          estTotal: 660,
          desc: 'Pour mémoire uniquement : Pension Bounty (~503 € tarif non-résident avec petit-déjeuner, sans clim), Raira Lagon (~624–885 €), Tiputa Lodge (1 140 € PDJ & transferts inclus).'
        },
        {
          id: 'rgi_maitai',
          name: 'Alternatives hôtelières 3★ (Le Maitai Rangiroa ou Le Coconut Lodge)',
          zone: 'Bord de lagon entre Avatoru et Tiputa',
          price: '~920 à 1 233 € les 3 nuits',
          estTotal: 980,
          desc: 'Le Maitai Rangiroa (~306–367 €/n, piscine et ponton lagon) ou Le Coconut Lodge (~1 233 € plage privée et petit-déjeuner inclus).'
        }
      ]
    },
    {
      id: 'fakarava',
      step: 'Étape 5 · Jeu. 3 → Mar. 8 juin 2027',
      title: 'Fakarava Nord — 5 nuits (✓ Takava réservé en tampon + 2 demandes DP)',
      nights: 5,
      pillClass: 'fakarava',
      statusBadgeClass: 'booked',
      islandStatus: '✓ Tampon réservé + 2 demandes',
      defaultStatus: 'booked',
      defaultCost: 971,
      defaultRef: '✓ Takava Lodge réservé en tampon annulable (~971 € PDJ inclus). En suivi : appeler Havaiki (+689 40 93 40 15, 19h30–21h30 FR) & relancer Fafapiti du 16 au 20 janv. (fermé jusqu’au 15/01).',
      advice: 'Vos 5 nuits sont couvertes par Takava Lodge (~971 €, zéro pression !). Reste à comparer avec les retours en demi-pension d’Havaiki (tél. +689 40 93 40 15) et de Fafapiti (en congés annuels du 10 déc. au 15 janv.). Fareana Lodge a répondu complet du 3 au 7 juin.',
      defaultCostByScen: { 1: 971, 2: 971, 3: 971 },
      defaultOptByScen: { 1: 'fak_takava', 2: 'fak_takava', 3: 'fak_takava' },
      options: [
        {
          id: 'fak_takava',
          name: 'Takava Lodge — 5 nuits plage privée & clim (✓ Réservé en tampon annulable)',
          zone: 'Fakarava Nord (~9 km Rotoava / ~11 km aéroport) · 9,1/10 Booking',
          price: '~194 € / nuit (~971 € les 5n · PDJ inclus)',
          estTotal: 971,
          desc: 'Plage privée de sable blanc, climatisation, vue lagon, petit-déjeuner continental inclus, vélos gratuits et location de trottinettes électriques. Compter ~200–300 € pour les 5 dîners (~1 200–1 350 € tout compris).'
        },
        {
          id: 'fak_fafapiti',
          name: 'Fafapiti Lodge — 5 nuits Demi-Pension (Mail envoyé · Relance 16–20 janv.)',
          zone: 'Fakarava Nord · PK 15 (Valérie & René · +689 87 24 01 21)',
          price: '33 000 XPF / nuit DP (~1 383 € les 5n + taxe 100 XPF/p/n)',
          estTotal: 1383,
          desc: 'Demi-pension incluse (+412 € bruts vs Takava mais couvre 5 dîners !), navette aéroport, vélos, kayaks et Wi-Fi gratuits (sans clim ; apporter ses serviettes de plage). ⚠️ Fermé du 10 déc. au 15 janv. (fafapiticontact@gmail.com). Voisin Fareana Lodge (22 000 XPF/n) dispo uniquement la dernière nuit 7–8 juin.'
        },
        {
          id: 'fak_havaiki',
          name: 'Havaiki Lodge — 5 nuits Demi-Pension (Mail envoyé · Appeler +689 40 93 40 15)',
          zone: 'Fakarava Nord · Proche Rotoava & ferme perlière sur place (info@havaiki.com)',
          price: '~1 219 € (Jardin s/clim), ~1 489 € (Jardin clim) ou ~1 704 € (Plage clim)',
          estTotal: 1489,
          desc: 'Demi-pension incluse, plage corallienne blanche, loterie de la perle sur place (lun/mer/ven 9h) et clubs de plongée tout proches (+ transfert ~34 €). Appeler entre 19h30 et 21h30 FR. (Plan B autonome : Korikori house ~883 €).'
        }
      ]
    },
    {
      id: 'tahiti_retour',
      step: 'Étape 6 · Mar. 8 → Jeu. 10 juin 2027',
      title: 'Tahiti (fin de séjour) — 2 nuits (devis Le Tahiti Pearl -25 % + nuit Faa’a)',
      nights: 2,
      pillClass: 'tahiti',
      statusBadgeClass: 'quote',
      islandStatus: '✉️ Devis Pearl (-25 %) envoyé',
      defaultStatus: 'quote',
      defaultRef: 'Mail envoyé à reservations@pearlresorts.com : chiffrage 1n (8–9 juin, ~225 € -25 % qui débloque Bora) vs 2n (comparé aux 1 233 € Booking). Nuit 9–10 juin : Airport Motel (~119 €) ou Fare Suisse (~99 €).',
      advice: 'Astuce clé du devis Pearl : 1 nuit au Le Tahiti by Pearl Resorts (8 → 9 juin, ~225 €) suffit à débloquer les -25 % Island Dream à Bora Bora ! Pour la nuit du 9 → 10 juin avant le vol AF019 de 07h40, dormez à 5 min du Terminal 1 (sauf tarif direct Pearl 2n imbattable). Taxe Tahiti 2027 : 3,02 €/pers/n.',
      defaultCostByScen: { 1: 344, 2: 344, 3: 344 },
      defaultOptByScen: { 1: 'tah2_pearl_split', 2: 'tah2_pearl_split', 3: 'tah2_pearl_split' },
      options: [
        {
          id: 'tah2_pearl_split',
          name: 'Duo optimisé : 1n Le Tahiti by Pearl (-25 %) + 1n proche aéroport Faa’a',
          zone: '8–9 juin Arue (plage sable noir Lafayette) + 9–10 juin Faa’a (5 min T1)',
          price: '~225 € (Le Tahiti -25 %) + ~99–119 € (Fare Suisse / Airport Motel) ≈ 344 €',
          estTotal: 344,
          desc: 'Débloque la remise Island Dream (-25 %) sur Le Bora Bora tout en sécurisant un réveil serein à 5 min de l’aéroport le 10 juin matin (Tahiti Airport Motel ~119 € ou Fare Suisse ~99 €). Devis 2 nuits également demandé pour comparer aux 1 233 € vus sur Booking.'
        },
        {
          id: 'tah2_papeete',
          name: '2 nuits fixes secteur Faa’a / Papeete (InterContinental, Te Moana ou Kon Tiki)',
          zone: 'Entre marina Papeete (catamaran Tetiaroa) et aéroport Faa’a',
          price: '~220–324 € / nuit (~440–650 € les 2n)',
          estTotal: 480,
          desc: 'Option sans changement d’hôtel si l’offre Pearl n’est pas retenue à Bora Bora (Kon Tiki face au quai Tetiaroa et aux roulottes ; attention aux ~17,6 % de taxes + taxe de séjour chez InterContinental).'
        },
        {
          id: 'tah2_lagoon_pilotis',
          name: 'Alternative « Bouquet final Pilotis » : 1n Tahiti Lagoon Resort + 1n Faa’a',
          zone: '8–9 juin Punaauia face à Moorea + 9–10 juin Tahiti Airport Motel',
          price: '~754 € (1n pilotis 56 m² TTC) + ~119 € (Airport Motel) ≈ 873 €',
          estTotal: 873,
          desc: 'Si vous choisissez l’option hors pilotis à Bora Bora (~750 €, Scénario 3), permet de vivre 1 vraie nuit sur pilotis face au coucher de soleil sur Moorea le 8 juin tout en restant ~1 300 € sous le plafond de 10 800 € !'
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
      targetSum: HOTEL_SCENARIO_TARGETS[scen] || 5914
    };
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

    if (elBooked) elBooked.textContent = totals.bookedStages + ' / ' + HOTEL_STAGES.length + ' étapes réservées';
    if (elNights) {
      elNights.textContent =
        totals.bookedNights + ' / 20 nuits sécurisées · ' +
        totals.quoteStages + ' en devis/attente (' + totals.quoteNights + 'n)';
    }
    if (elTarget) elTarget.textContent = fmtEur(totals.targetSum);
    if (elScenLbl) elScenLbl.textContent = scenInfo.name;
    if (elCurr) elCurr.textContent = fmtEur(totals.estimatedSum);
    if (elDelta) {
      const terrainEst = totals.estimatedSum + 4350;
      const capMargin = 10800 - terrainEst;
      if (capMargin >= 0) {
        elDelta.textContent = 'Total terrain estimé : ' + fmtEur(terrainEst) + ' (+' + fmtEur(capMargin) + ' sous les 10 800 €)';
      } else {
        elDelta.textContent = 'Total terrain estimé : ' + fmtEur(terrainEst) + ' (-' + fmtEur(Math.abs(capMargin)) + ' vs 10 800 €)';
      }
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
      const isQuote = stState.status === 'quote';
      const optChosen = st.options.find(o => o.id === stState.selectedOpt) || st.options[0];
      const placeholderCost = optChosen ? optChosen.estTotal : st.defaultCostByScen[scen];
      const pillTone = isBooked ? ' booked' : (isQuote ? ' quote' : ' todo');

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
            '</div>' +
          '</div>';
      });

      html +=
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
              '<button type="button" class="hstatus-btn' + (stState.status === 'quote' ? ' on' : '') + '" data-set-hstatus="' + st.id + ':quote" data-hstatus-val="quote">⏳ Devis / Attente</button>' +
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
              '<label for="href-' + st.id + '">Statut, contact / relance &amp; conditions d’annulation</label>' +
              '<input id="href-' + st.id + '" type="text" data-hotel-ref="' + st.id + '" placeholder="Ex : Réservé annulable, tél. +689…, relance 16–20 janv.…" value="' + escapeHtml(stState.ref) + '">' +
            '</div>' +
          '</div>' +
        '</article>';
    });
    host.innerHTML = html;
  }

  function initHotelsControls() {
    document.addEventListener('click', (e) => {
      const jumpHotelBtn = e.target.closest('[data-jump-hotel-island]');
      if (jumpHotelBtn) {
        const isl = jumpHotelBtn.dataset.jumpHotelIsland;
        const stId = HOTEL_STAGE_BY_ISLAND[isl] || 'moorea';
        if (IS_CANVAS) {
          setActiveTab('hotels', true);
          setTimeout(() => {
            document.getElementById('hstage-' + stId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 120);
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
        else if (statusVal === 'quote') showToast('Étape marquée en devis / attente ⏳');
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
