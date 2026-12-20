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
    diveOption: 'B'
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
        diveOption: appState.diveOption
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
      navigator.serviceWorker.register('./sw.js').then((reg) => {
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
      label: '2 · Moorea',
      nights: '4 nuits',
      dates: 'J2 à J5 (22–25 mai)',
      color: '#2f7d4f',
      lat: -17.5333,
      lng: -149.8333,
      zoom: 11,
      transport: 'Arrivée en ferry Tauati/Terevau (30–45 min depuis Papeete) · Départ J6 sur le 1er vol du Pass Maupiti vers Huahine',
      highlights: 'Plage de Ta’ahiamanu, vallée d’Opunohu, Belvédère, randonnée Col des 3 Pinus, plongée Tiki (requins citrons/gris) & Aquarium, déjeuner sur motu.',
      vigilance: 'Snacks souvent fermés le dimanche (J3). Baleines hors saison en mai-juin. Plongées J4 → >24 h de marge avant le vol J6.'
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

  // --- Interactive Polynesia Circuit Map (Leaflet + Keyless ArcGIS + Offline SVG Fallback) ---
  function renderEscaleCard(key) {
    const box = document.getElementById('escale-detail-box');
    if (!box) return;
    document.querySelectorAll('[data-step-escale]').forEach(b => {
      b.classList.toggle('on', b.dataset.stepEscale === key);
    });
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
          '<div class="escale-box"><b>Sens de la boucle</b>Tahiti → ferry Moorea → vols Huahine → Raiatea (+ Taha’a) → crochet à l’ouest Maupiti → retour Bora Bora (+ Tupai) → Tahiti (+ Tetiaroa).</div>' +
          '<div class="escale-box"><b>Pourquoi cet ordre ?</b>Moorea au début en ferry, premier vol le 26 mai pour verrouiller le Pass Maupiti au tarif basse saison (584 €/pers), et 2 nuits finales à Tahiti avant le vol de 07h40.</div>' +
          '<div class="escale-box"><b>Sécurité plongée</b>18 à 24 h sans plongée respectées avant chaque vol Air Tahiti et une journée tampon complète (J18) à Bora Bora.</div>' +
        '</div>';
      box.style.borderLeftColor = '#0b6f72';
      return;
    }
    const esc = ESCALES.find(x => x.key === key);
    if (!esc) return;
    box.style.borderLeftColor = esc.color;
    box.innerHTML =
      '<div class="escale-detail-top">' +
        '<div>' +
          '<div class="escale-meta">' + escapeHtml(esc.dates) + ' · ' + escapeHtml(esc.nights) + '</div>' +
          '<h3>' + escapeHtml(esc.label) + '</h3>' +
        '</div>' +
        '<button type="button" class="btn-sm primary" data-escale-filter="' + escapeHtml(esc.key) + '">Filtrer les journées ' + escapeHtml(esc.key) + ' ↓</button>' +
      '</div>' +
      '<div class="escale-grid">' +
        '<div class="escale-box"><b>Accès & liaisons</b>' + escapeHtml(esc.transport) + '</div>' +
        '<div class="escale-box"><b>Temps forts prévus</b>' + escapeHtml(esc.highlights) + '</div>' +
        '<div class="escale-box"><b>À garder en tête</b>' + escapeHtml(esc.vigilance) + '</div>' +
      '</div>';
  }

  function renderOfflineSvgMap(el) {
    // Proportional geographic projection of Society Islands if offline without Leaflet CDN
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

  function initMap() {
    const el = document.getElementById('map');
    if (!el) return;
    renderEscaleCard('all');

    document.addEventListener('click', (e) => {
      const stepBtn = e.target.closest('[data-step-escale]');
      if (stepBtn && window.__focusMapEscale) {
        window.__focusMapEscale(stepBtn.dataset.stepEscale, true);
        return;
      }
      const fBtn = e.target.closest('[data-escale-filter]');
      if (fBtn) {
        setIslandFilter(fBtn.dataset.escaleFilter, true);
      }
    });

    if (!window.L) {
      renderOfflineSvgMap(el);
      window.__focusMapEscale = (key) => renderEscaleCard(key);
      return;
    }

    const map = L.map(el, { scrollWheelZoom: false, zoomControl: true });
    window.__ldmMap = map;

    const topoLayer = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 15, attribution: 'Tiles © Esri' }
    );
    const satLayer = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 16, attribution: 'Imagery © Esri' }
    );
    topoLayer.addTo(map);

    function syncZoomClass() {
      el.classList.toggle('zoom-low', map.getZoom() < 9);
    }
    map.on('zoomend', syncZoomClass);

    const boundsCoords = ESCALES.map(e => [e.lat, e.lng]).concat(EXCURSION_SPOTS.map(s => [s.lat, s.lng]));
    const fullBounds = L.latLngBounds(boundsCoords);
    map.fitBounds(fullBounds, { paddingTopLeft: [115, 58], paddingBottomRight: [120, 52] });
    syncZoomClass();

    // Draw curved route legs + midpoint transport badges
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

    // Draw Secondary Excursion Layer (compact ★ dots at overview zoom, full labels when zoomed >= 9)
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

    // Draw Numbered Main Island Markers anchored right on exact island coordinates
    const markerByKey = {};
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
      const m = L.marker([esc.lat, esc.lng], { icon })
        .addTo(map)
        .on('click', () => {
          window.__focusMapEscale(esc.key, true);
        });
      markerByKey[esc.key] = m;
    });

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
          topoLayer.addTo(map);
        }
      });
    });

    const btnExc = document.getElementById('btn-toggle-excursions');
    if (btnExc) {
      let showExc = true;
      btnExc.addEventListener('click', () => {
        showExc = !showExc;
        btnExc.classList.toggle('on', showExc);
        if (showExc) excursionsGroup.addTo(map);
        else map.removeLayer(excursionsGroup);
      });
    }

    window.__focusMapEscale = function(key, zoomMap) {
      renderEscaleCard(key);
      document.querySelectorAll('.isl-node').forEach(p => {
        p.classList.toggle('active', p.getAttribute('data-pin-key') === key);
      });
      if (!zoomMap) return;
      if (key === 'all') {
        map.fitBounds(fullBounds, { paddingTopLeft: [115, 58], paddingBottomRight: [120, 52] });
      } else {
        const esc = ESCALES.find(x => x.key === key);
        if (esc) map.flyTo([esc.lat, esc.lng], esc.zoom, { duration: 0.65 });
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
      programme: { h1: 'Carte & programme', sub: 'Les six escales sur la carte interactive et vos 21 journées détaillées.' },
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

  // --- Master Render ---
  function renderAll() {
    paintChecklist('reserver', 'data-k', 'resa', 'chkbar', 'chkcount');
    paintChecklist('acheter', 'data-buy', 'buy', 'buybar', 'buycount');
    paintChecklist('bagage', 'data-bag', 'bag', 'bagbar', 'bagcount');
    highlightActiveDeadlines();
    paintMemos();
    paintBudgetAndArbitrages();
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
