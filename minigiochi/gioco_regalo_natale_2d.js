/**
 * Wrapper per integrare "Il Magico Natale del Maestro" (natale_2d_pro.html)
 * nel costruttore e nel runner Arcade del Quaderno Docenti.
 *
 * Registrazione: window.QUADERNO_ARCADE_GAMES['regalo_natale_piero']
 *
 * Come funziona:
 * - Monta un <iframe> a schermo intero dentro il container del minigioco
 *   puntando a `natale_2d_pro.html`.
 * - Collega le risposte esatte delle schede reali del Quaderno a
 *   `iframe.contentWindow.NATALE_2D_BRIDGE.grantReward(...)` così si sbloccano
 *   minuti/mosse e pacchi regalo direttamente nel gioco.
 * - Ascolta il messaggio `{ type: 'NATALE_RETURN_TO_EXERCISES' }` per
 *   riportare il bambino alle operazioni quando finisce il tempo/mosse
 *   o quando preme "↩ Torna alle operazioni".
 */
(function () {
  'use strict';

  window.QUADERNO_ARCADE_GAMES = window.QUADERNO_ARCADE_GAMES || {};

  const GAME_ID = 'regalo_natale_piero';
  const IFRAME_SRC = 'natale_2d_pro.html';

  const NATALE_GAMES = [
    { key: 'puzzle',  icon: '🧩', title: 'Il Puzzle 4×4',              bonus: '+80 mosse' },
    { key: 'whack',   icon: '🔨', title: 'Colpisci il Maestro',        bonus: '+1 min' },
    { key: 'surgery', icon: '🏥', title: 'Opera il Maestro',           bonus: '+1 min' },
    { key: 'guess',   icon: '❓', title: 'Indovina chi è il Maestro?', bonus: '+1 min' },
    { key: 'baby',    icon: '👶', title: 'Pierino Bellino',            bonus: '+1 min' },
    { key: 'dress',   icon: '👗', title: 'Vesti il Maestro',           bonus: '+1 min' }
  ];

  let containerEl = null;
  let iframeEl = null;
  let chooserEl = null;
  let returnBtnEl = null;
  let exitConfirmEl = null;
  let exitClickGuard = null;
  let hudStyleEl = null;
  let messageHandler = null;
  let callbacks = {};
  let pendingRewards = [];
  let iframeReady = false;
  let correctCount = 0;
  let isPlayingReward = false;
  let cardGuardObserver = null;
  let unlockedGames = [];
  let lastPlayedGame = null;
  let pendingChoiceInfo = null;
  let autoOpenTimer = null;
  let returnHandler = null;
  let portraitStyleEl = null;

  /**
   * Applica stili responsivi per schermi verticali: zoom sulla stanza
   * spostato verso destra con scorrimento fluido a dita (zero avvisi).
   */
  function ensurePortraitStyle() {
    if (portraitStyleEl || typeof document === 'undefined') return;
    portraitStyleEl = document.createElement('style');
    portraitStyleEl.id = 'natale-portrait-pan-style';
    portraitStyleEl.textContent = [
      '@media (max-width: 768px) and (orientation: portrait) {',
      '  #natale-portrait-scroller {',
      '    position: absolute;',
      '    inset: 0;',
      '    overflow-x: auto;',
      '    overflow-y: auto;',
      '    -webkit-overflow-scrolling: touch;',
      '    overscroll-behavior: contain;',
      '    background: #160c07;',
      '    z-index: 1;',
      '  }',
      '  #natale-portrait-scroller > iframe {',
      '    position: relative !important;',
      '    inset: auto !important;',
      '    width: 195% !important;',
      '    min-width: 760px !important;',
      '    height: 100% !important;',
      '    min-height: 100% !important;',
      '    max-width: none !important;',
      '    display: block !important;',
      '  }',
      '}'
    ].join('\n');
    document.head.appendChild(portraitStyleEl);
  }

  /**
   * In orientamento verticale posiziona lo scroll tutto a destra per inquadrare
   * l'area dei pacchi, della palla di neve e di Piero-LEGO.
   */
  function scrollPortraitToRight() {
    const scroller = containerEl && containerEl.querySelector('#natale-portrait-scroller');
    if (!scroller) return;
    const isPortrait = window.matchMedia && window.matchMedia('(max-width: 768px) and (orientation: portrait)').matches;
    if (!isPortrait) return;
    scroller.scrollLeft = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
  }

  /**
   * Richiama il ritorno alle operazioni salvando prima i progressi del minigioco attivo.
   */
  function triggerReturnToExercises(reason = 'user_return_btn') {
    try {
      const bridge = iframeEl && iframeEl.contentWindow && iframeEl.contentWindow.NATALE_2D_BRIDGE;
      if (bridge && typeof bridge.returnToExercises === 'function') {
        bridge.returnToExercises({ reason });
      }
    } catch (e) {
      // Fallback diretto se su file:// l'accesso all'iframe è ristretto
    }
    if (isPlayingReward && typeof returnHandler === 'function') {
      returnHandler({ type: 'NATALE_RETURN_TO_EXERCISES', reason });
    }
  }

  /**
   * Mostra il pulsante galleggiante "↩ Torna alle operazioni" mentre il bambino gioca.
   */
  function showReturnButton() {
    if (!containerEl) return;
    hideReturnButton();
    returnBtnEl = document.createElement('button');
    returnBtnEl.type = 'button';
    returnBtnEl.id = 'natale-return-exercises-btn';
    returnBtnEl.textContent = '↩ Torna alle operazioni';
    returnBtnEl.style.cssText = [
      'position:absolute',
      'left:14px',
      'bottom:14px',
      'z-index:46',
      'padding:10px 16px',
      'border-radius:999px',
      'border:2px solid #f6cd6d',
      'background:linear-gradient(160deg, #9f1d27, #6f1118)',
      'color:#fff8ec',
      'font-family:"Fredoka","Nunito",system-ui,sans-serif',
      'font-size:0.95rem',
      'font-weight:800',
      'cursor:pointer',
      'box-shadow:0 8px 24px rgba(0,0,0,0.55)',
      'display:inline-flex',
      'align-items:center',
      'gap:6px'
    ].join(';');
    returnBtnEl.addEventListener('click', () => triggerReturnToExercises('user_return_btn'));
    containerEl.appendChild(returnBtnEl);
  }

  function hideReturnButton() {
    if (returnBtnEl && returnBtnEl.parentNode) {
      returnBtnEl.parentNode.removeChild(returnBtnEl);
    }
    returnBtnEl = null;
  }

  /**
   * Chiude la finestra di conferma abbandono sfida.
   */
  function hideExitConfirmModal() {
    if (exitConfirmEl && exitConfirmEl.parentNode) {
      exitConfirmEl.parentNode.removeChild(exitConfirmEl);
    }
    exitConfirmEl = null;
  }

  /**
   * Mostra una finestra di conferma personalizzata prima di abbandonare la sfida.
   */
  function showExitConfirmModal() {
    if (exitConfirmEl) return;

    exitConfirmEl = document.createElement('div');
    exitConfirmEl.id = 'natale-exit-confirm-modal';
    exitConfirmEl.style.cssText = [
      'position:fixed',
      'inset:0',
      'z-index:99999',
      'display:flex',
      'align-items:center',
      'justify-content:center',
      'padding:16px',
      'background:rgba(15,23,42,0.72)',
      'backdrop-filter:blur(6px)',
      '-webkit-backdrop-filter:blur(6px)',
      'font-family:"Fredoka","Nunito",system-ui,sans-serif'
    ].join(';');

    const card = document.createElement('div');
    card.style.cssText = [
      'width:min(400px, 94%)',
      'border-radius:24px',
      'padding:22px 20px',
      'background:linear-gradient(155deg, rgba(255,250,238,0.98), rgba(246,231,204,0.96))',
      'border:2.5px solid #e11d48',
      'box-shadow:0 24px 60px rgba(0,0,0,0.6)',
      'color:#341f12',
      'text-align:center'
    ].join(';');

    card.innerHTML =
      '<div style="font-size:2.4rem;line-height:1;margin-bottom:8px;">⚠️</div>' +
      '<h3 style="margin:0 0 8px;font-size:1.25rem;font-weight:800;color:#9f1239;">Vuoi uscire dalla sfida?</h3>' +
      '<p style="margin:0 0 18px;font-size:0.92rem;color:#5b341b;font-weight:700;line-height:1.4;">Eventuali medaglie già conquistate verranno salvate. Se vuoi continuare con gli esercizi, usa <strong>↩ Torna alle operazioni</strong>.</p>';

    const actions = document.createElement('div');
    actions.style.cssText = 'display:flex;gap:10px;justify-content:center;flex-wrap:wrap;';

    const stayBtn = document.createElement('button');
    stayBtn.type = 'button';
    stayBtn.textContent = 'Rimani nella sfida';
    stayBtn.style.cssText = [
      'flex:1',
      'min-width:130px',
      'padding:10px 14px',
      'border-radius:14px',
      'border:2px solid #059669',
      'background:linear-gradient(160deg,#10b981,#059669)',
      'color:#ffffff',
      'font-size:0.92rem',
      'font-weight:800',
      'cursor:pointer'
    ].join(';');
    stayBtn.addEventListener('click', () => hideExitConfirmModal());

    const leaveBtn = document.createElement('button');
    leaveBtn.type = 'button';
    leaveBtn.textContent = 'Sì, esci';
    leaveBtn.style.cssText = [
      'flex:1',
      'min-width:130px',
      'padding:10px 14px',
      'border-radius:14px',
      'border:2px solid #be123c',
      'background:linear-gradient(160deg,#f43f5e,#be123c)',
      'color:#ffffff',
      'font-size:0.92rem',
      'font-weight:800',
      'cursor:pointer'
    ].join(';');
    leaveBtn.addEventListener('click', () => {
      hideExitConfirmModal();
      if (window.Quaderno && typeof window.Quaderno.finishChallengeNow === 'function') {
        window.Quaderno.finishChallengeNow();
      } else if (window.Quaderno && typeof window.Quaderno.exitChallenge === 'function') {
        window.Quaderno.exitChallenge();
      }
    });

    actions.appendChild(stayBtn);
    actions.appendChild(leaveBtn);
    card.appendChild(actions);
    exitConfirmEl.appendChild(card);
    document.body.appendChild(exitConfirmEl);
  }

  /**
   * Impedisce al watchdog del Quaderno di far riapparire la domanda
   * mentre il bambino sta ancora giocando nella stanza di Natale.
   */
  function startCardGuard() {
    stopCardGuard();
    document.body.classList.add('quaderno-game-card-hidden');
    if (typeof MutationObserver === 'undefined') return;
    cardGuardObserver = new MutationObserver(() => {
      if (isPlayingReward && !document.body.classList.contains('quaderno-game-card-hidden')) {
        document.body.classList.add('quaderno-game-card-hidden');
      }
      const nextBtn = document.getElementById('arcade-mobile-next-btn');
      if (isPlayingReward && nextBtn && !nextBtn.classList.contains('hidden')) {
        nextBtn.classList.add('hidden');
      }
    });
    cardGuardObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }

  function stopCardGuard() {
    if (cardGuardObserver) {
      cardGuardObserver.disconnect();
      cardGuardObserver = null;
    }
  }

  /**
   * Invia un premio al bridge interno di natale_2d_pro.html
   * (se l'iframe non è ancora caricato, lo mette in coda).
   */
  function dispatchReward(payload) {
    if (!iframeEl || !iframeEl.contentWindow) {
      pendingRewards.push(payload);
      return;
    }
    try {
      const bridge = iframeEl.contentWindow.NATALE_2D_BRIDGE;
      if (bridge && typeof bridge.grantReward === 'function') {
        bridge.grantReward(payload);
        return;
      }
    } catch (e) {
      // Fallback via postMessage se su protocollo file:// l'accesso diretto è ristretto
    }
    try {
      iframeEl.contentWindow.postMessage(
        Object.assign({ type: 'NATALE_GRANT_REWARD' }, payload),
        '*'
      );
    } catch (e) {
      pendingRewards.push(payload);
    }
  }

  /**
   * Svuota eventuali premi in attesa appena l'iframe termina il caricamento.
   */
  function flushPendingRewards() {
    if (!pendingRewards.length) return;
    const queue = pendingRewards.slice();
    pendingRewards = [];
    queue.forEach((p) => dispatchReward(p));
  }

  /**
   * Sincronizza la lista dei giochi già sbloccati leggendo lo stato dell'iframe (se same-origin).
   */
  function syncUnlockedFromIframe() {
    try {
      const bridge = iframeEl && iframeEl.contentWindow && iframeEl.contentWindow.NATALE_2D_BRIDGE;
      if (bridge && typeof bridge.getState === 'function') {
        const st = bridge.getState();
        if (st && st.unlocked) {
          NATALE_GAMES.forEach((g) => {
            if ((st.unlocked[g.key] || 0) > 0 && !unlockedGames.includes(g.key)) {
              unlockedGames.push(g.key);
            }
          });
        }
      }
    } catch (e) {
      // Su file:// usa la lista tracciata localmente in unlockedGames
    }
  }

  /**
   * Tenta di aprire automaticamente il gioco scelto cliccando il relativo pacco nell'iframe.
   */
  function openGameInIframe(gameKey, delayMs = 250) {
    if (autoOpenTimer) {
      clearTimeout(autoOpenTimer);
      autoOpenTimer = null;
    }
    autoOpenTimer = setTimeout(() => {
      autoOpenTimer = null;
      try {
        const doc = iframeEl && iframeEl.contentDocument;
        const packBtn = doc && doc.querySelector(`.game-pack[data-game="${gameKey}"]`);
        if (packBtn) packBtn.click();
      } catch (e) {
        // Su file:// cross-origin il bambino può cliccare direttamente il pacco illuminato nella stanza
      }
    }, delayMs);
  }

  /**
   * Nasconde e rimuove il pannello di scelta premio.
   */
  function hideRewardChooser() {
    if (chooserEl && chooserEl.parentNode) {
      chooserEl.parentNode.removeChild(chooserEl);
    }
    chooserEl = null;
  }

  /**
   * Applica la scelta del bambino (apri nuovo pacco oppure gioca a un gioco già sbloccato).
   */
  function applyRewardChoice(gameKey, isNewPack) {
    const info = pendingChoiceInfo || {};
    pendingChoiceInfo = null;
    hideRewardChooser();

    if (!unlockedGames.includes(gameKey)) {
      unlockedGames.push(gameKey);
    }
    lastPlayedGame = gameKey;

    const payload = {
      correct: typeof info.correct === 'number' ? info.correct : correctCount,
      total: typeof info.total === 'number' ? info.total : undefined,
      minutes: typeof info.minutes === 'number' ? info.minutes : 1,
      moves: typeof info.moves === 'number' ? info.moves : 80,
      game: gameKey,
      unlockNew: false
    };

    if (iframeReady) dispatchReward(payload);
    else pendingRewards.push(payload);

    // Se è un nuovo pacco lascia un attimo per vedere le scintille sull'albero, poi apre il gioco
    openGameInIframe(gameKey, isNewPack ? 650 : 180);
  }

  /**
   * Mostra l'overlay di scelta tra "Apri il pacco" e "Gioca a: [giochi già sbloccati]".
   */
  function showRewardChooser(info = {}) {
    if (!containerEl) return;
    hideRewardChooser();
    syncUnlockedFromIframe();
    pendingChoiceInfo = info;

    const lockedGames = NATALE_GAMES.filter((g) => !unlockedGames.includes(g.key));
    const nextLocked = lockedGames.length > 0 ? lockedGames[0] : null;
    const unlockedDefs = NATALE_GAMES.filter((g) => unlockedGames.includes(g.key));

    // Porta l'ultimo gioco usato in cima all'elenco per riprenderlo con un solo tap
    unlockedDefs.sort((a, b) => {
      if (a.key === lastPlayedGame) return -1;
      if (b.key === lastPlayedGame) return 1;
      return 0;
    });

    chooserEl = document.createElement('div');
    chooserEl.id = 'natale-reward-chooser';
    chooserEl.style.cssText = [
      'position:absolute',
      'inset:0',
      'z-index:45',
      'display:flex',
      'align-items:center',
      'justify-content:center',
      'padding:16px',
      'background:rgba(18,9,4,0.68)',
      'backdrop-filter:blur(6px)',
      '-webkit-backdrop-filter:blur(6px)',
      'font-family:"Fredoka","Nunito",system-ui,sans-serif'
    ].join(';');

    const card = document.createElement('div');
    card.style.cssText = [
      'width:min(460px, 96%)',
      'max-height:86vh',
      'overflow-y:auto',
      'border-radius:26px',
      'padding:20px 18px',
      'background:linear-gradient(155deg, rgba(255,250,238,0.98), rgba(246,231,204,0.96))',
      'border:2.5px solid #d4a147',
      'box-shadow:0 24px 60px rgba(0,0,0,0.65), inset 0 1px 0 rgba(255,255,255,0.9)',
      'color:#341f12',
      'text-align:center'
    ].join(';');

    const header = document.createElement('div');
    header.innerHTML =
      '<div style="font-size:2.2rem;line-height:1;margin-bottom:6px;">⭐🎁</div>' +
      '<h3 style="margin:0 0 4px;font-size:1.35rem;font-weight:800;color:#6f1d1f;">Risposta esatta! Scegli il premio</h3>' +
      '<p style="margin:0 0 14px;font-size:0.9rem;color:#6a4a33;font-weight:700;">Vuoi scartare un nuovo pacco regalo o continuare un gioco già aperto?</p>';
    card.appendChild(header);

    // 1. Opzione "Apri il pacco" (visibile finché ci sono pacchi chiusi)
    if (nextLocked) {
      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.style.cssText = [
        'width:100%',
        'padding:13px 16px',
        'margin-bottom:14px',
        'border-radius:18px',
        'border:2px solid #941922',
        'background:linear-gradient(160deg, #d63842, #9f1d27)',
        'color:#fff8ec',
        'font-size:1.05rem',
        'font-weight:800',
        'cursor:pointer',
        'box-shadow:0 6px 18px rgba(159,29,39,0.35)',
        'display:flex',
        'align-items:center',
        'justify-content:center',
        'gap:8px'
      ].join(';');
      openBtn.innerHTML = `<span>🎁 Apri un nuovo pacco</span><span style="font-size:0.8rem;opacity:0.92;background:rgba(0,0,0,0.2);padding:2px 8px;border-radius:999px;">${lockedGames.length} rimasti</span>`;
      openBtn.addEventListener('click', () => applyRewardChoice(nextLocked.key, true));
      card.appendChild(openBtn);
    }

    // 2. Opzione "Gioca a:" con l'elenco dei giochi già sbloccati
    if (unlockedDefs.length > 0) {
      const listTitle = document.createElement('div');
      listTitle.textContent = '🎮 Oppure gioca a:';
      listTitle.style.cssText = 'text-align:left;font-size:0.92rem;font-weight:800;color:#5b341b;margin:4px 2px 8px;';
      card.appendChild(listTitle);

      const listWrap = document.createElement('div');
      listWrap.style.cssText = 'display:flex;flex-direction:column;gap:8px;';

      unlockedDefs.forEach((g) => {
        const isLast = g.key === lastPlayedGame;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.style.cssText = [
          'width:100%',
          'padding:10px 14px',
          'border-radius:16px',
          'border:2px solid ' + (isLast ? '#d97706' : 'rgba(184,123,34,0.45)'),
          'background:' + (isLast ? 'linear-gradient(160deg,#fef3c7,#fde68a)' : 'rgba(255,255,255,0.92)'),
          'color:#341f12',
          'font-size:0.96rem',
          'font-weight:800',
          'cursor:pointer',
          'display:flex',
          'align-items:center',
          'justify-content:space-between',
          'gap:8px',
          'box-shadow:0 3px 10px rgba(60,30,8,0.1)'
        ].join(';');
        btn.innerHTML =
          `<span style="display:flex;align-items:center;gap:8px;">` +
            `<span style="font-size:1.25rem;">${g.icon}</span>` +
            `<span>${g.title}</span>` +
          `</span>` +
          `<span style="display:flex;align-items:center;gap:6px;">` +
            (isLast ? `<span style="font-size:0.72rem;background:#d97706;color:#fff;padding:2px 7px;border-radius:999px;">Ultimo</span>` : '') +
            `<span style="font-size:0.78rem;color:#166534;background:#dcfce7;border:1px solid #86efac;padding:2px 8px;border-radius:999px;">${g.bonus}</span>` +
          `</span>`;
        btn.addEventListener('click', () => applyRewardChoice(g.key, false));
        listWrap.appendChild(btn);
      });

      card.appendChild(listWrap);
    }

    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.textContent = '↩ Torna subito alle operazioni';
    backBtn.style.cssText = [
      'width:100%',
      'margin-top:14px',
      'padding:9px 14px',
      'border-radius:14px',
      'border:1.5px solid rgba(184,123,34,0.45)',
      'background:rgba(255,255,255,0.82)',
      'color:#5b341b',
      'font-size:0.88rem',
      'font-weight:800',
      'cursor:pointer'
    ].join(';');
    backBtn.addEventListener('click', () => triggerReturnToExercises('chooser_skip'));
    card.appendChild(backBtn);
    chooserEl.appendChild(card);
    containerEl.appendChild(chooserEl);
  }

  window.QUADERNO_ARCADE_GAMES[GAME_ID] = {
    id: GAME_ID,
    title: 'Il Regalo di Natale di Piero',
    icon: '🎁',
    description: 'Stanza natalizia interattiva con 6 pacchi gioco e Piero-LEGO.',

    /**
     * Alias richiesto dal runner Arcade del Quaderno v3 (`game.mount(...)`).
     */
    mount(container, opts = {}) {
      return this.init(container, opts);
    },

    /**
     * Inizializza il minigioco dentro il contenitore fornito dal Quaderno.
     * @param {HTMLElement} container
     * @param {Object} opts - Callback opzionali: onReturnToExercises, onClose, onComplete, iframeSrc
     */
    init(container, opts = {}) {
      this.destroy();

      containerEl = container;
      callbacks = opts || {};
      iframeReady = false;
      correctCount = 0;

      // Assicura che il container possa ospitare l'iframe a tutta area
      // senza sovrascrivere `position: fixed` (es. `#arcade-bg-layer` del Quaderno v3)
      if (containerEl && containerEl.style) {
        containerEl.innerHTML = '';
        const computedPos = window.getComputedStyle(containerEl).position;
        if (!computedPos || computedPos === 'static') {
          containerEl.style.position = 'relative';
        }
        if (computedPos !== 'fixed' && computedPos !== 'absolute') {
          if (!containerEl.style.width) containerEl.style.width = '100%';
          if (!containerEl.style.height) containerEl.style.height = '100%';
        }
      }

      // Segnaposto invisibile per superare il controllo `host.querySelector('canvas')` del Quaderno v3
      const compatCanvas = document.createElement('canvas');
      compatCanvas.width = 1;
      compatCanvas.height = 1;
      compatCanvas.setAttribute('aria-hidden', 'true');
      compatCanvas.style.cssText = 'position:absolute;width:1px;height:1px;opacity:0;pointer-events:none;';
      containerEl.appendChild(compatCanvas);

      ensurePortraitStyle();

      const scrollerEl = document.createElement('div');
      scrollerEl.id = 'natale-portrait-scroller';
      scrollerEl.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;overflow:auto;-webkit-overflow-scrolling:touch;background:#160c07;';

      iframeEl = document.createElement('iframe');
      iframeEl.src = opts.iframeSrc || IFRAME_SRC;
      iframeEl.title = 'Il Magico Natale del Maestro';
      iframeEl.setAttribute('allow', 'autoplay; fullscreen');
      iframeEl.setAttribute('allowfullscreen', 'true');
      iframeEl.style.cssText = [
        'position:absolute',
        'inset:0',
        'width:100%',
        'height:100%',
        'border:0',
        'display:block',
        'background:#160c07'
      ].join(';');

      const handleReturnToExercises = (payload) => {
        isPlayingReward = false;
        stopCardGuard();
        hideRewardChooser();
        hideReturnButton();
        document.body.classList.remove('quaderno-game-card-hidden');
        if (typeof callbacks.onRequestShowExercise === 'function') {
          callbacks.onRequestShowExercise(payload);
        } else if (typeof callbacks.onReturnToExercises === 'function') {
          callbacks.onReturnToExercises(payload);
        } else if (typeof callbacks.onClose === 'function') {
          callbacks.onClose(payload);
        }
      };
      returnHandler = handleReturnToExercises;

      iframeEl.addEventListener('load', () => {
        iframeReady = true;
        try {
          const bridge = iframeEl.contentWindow && iframeEl.contentWindow.NATALE_2D_BRIDGE;
          if (bridge) {
            bridge.onReturnToExercises = handleReturnToExercises;
          }
        } catch (e) {
          // Gestito dal listener postMessage qui sotto
        }
        flushPendingRewards();
        requestAnimationFrame(() => {
          scrollPortraitToRight();
          setTimeout(scrollPortraitToRight, 180);
        });
      });

      scrollerEl.appendChild(iframeEl);
      containerEl.appendChild(scrollerEl);

      // Ascolta il messaggio di ritorno alle operazioni inviato da natale_2d_pro.html
      messageHandler = (event) => {
        const data = event && event.data;
        if (!data || typeof data !== 'object') return;
        if (data.type === 'NATALE_RETURN_TO_EXERCISES') {
          handleReturnToExercises(data);
        }
      };
      window.addEventListener('message', messageHandler);

      // Intercetta il click su "✕ Esci" del Quaderno per chiedere conferma e salvare la medaglia
      exitClickGuard = (event) => {
        const btn = event.target && event.target.closest && event.target.closest('button[onclick*="exitChallenge"]');
        if (!btn) return;
        event.preventDefault();
        event.stopPropagation();
        showExitConfirmModal();
      };
      document.addEventListener('click', exitClickGuard, true);

      // Nasconde il pulsante duplicato "Termina" lasciando solo "✕ Esci"
      hudStyleEl = document.createElement('style');
      hudStyleEl.id = 'natale-hud-cleanup-style';
      hudStyleEl.textContent = '#arcade-hud-finish-btn, #challenge-finish-btn { display: none !important; }';
      document.head.appendChild(hudStyleEl);
    },

    /**
     * Richiamato dal Quaderno ad ogni risposta esatta.
     * Nasconde la card dell'esercizio e mostra la scelta tra aprire un nuovo pacco
     * o continuare uno dei giochi già sbloccati.
     */
    onCorrectAnswer(info = {}) {
      correctCount++;
      isPlayingReward = true;
      startCardGuard();

      if (typeof callbacks.onRequestHideExercise === 'function') {
        callbacks.onRequestHideExercise(0);
      }

      showReturnButton();
      showRewardChooser(info);
      return { waitForCallback: true };
    },

    /**
     * Segnala al watchdog del Quaderno che il giocatore sta interagendo
     * nel minigioco e NON deve far riapparire l'esercizio prima del tempo.
     */
    getCurrentGagRemainingMs() {
      return isPlayingReward ? -1 : 0;
    },

    /**
     * Richiamato dal Quaderno ad ogni risposta errata (nessuna penalità).
     */
    onWrongAnswer() {
      // Zero derisione / nessuna penalità nel gioco
    },

    /**
     * Richiamato al termine di una serie completa di esercizi del Quaderno.
     * Sblocca un premio grande (più minuti e mosse).
     */
    triggerGrandFinale(onComplete, info = {}) {
      hideRewardChooser();
      hideReturnButton();
      const payload = {
        correct: typeof info.correct === 'number' ? info.correct : Math.max(1, correctCount),
        total: typeof info.total === 'number' ? info.total : Math.max(1, correctCount),
        minutes: typeof info.minutes === 'number' ? info.minutes : 2,
        moves: typeof info.moves === 'number' ? info.moves : 80,
        unlockNew: true
      };
      if (iframeReady) dispatchReward(payload);
      else pendingRewards.push(payload);

      if (typeof onComplete === 'function') {
        try { onComplete(); } catch (e) {}
      }
    },

    /**
     * Pulizia risorse e listener alla chiusura del minigioco.
     */
    destroy() {
      isPlayingReward = false;
      stopCardGuard();
      hideRewardChooser();
      hideReturnButton();
      hideExitConfirmModal();
      returnHandler = null;
      if (exitClickGuard) {
        document.removeEventListener('click', exitClickGuard, true);
        exitClickGuard = null;
      }
      if (hudStyleEl && hudStyleEl.parentNode) {
        hudStyleEl.parentNode.removeChild(hudStyleEl);
      }
      hudStyleEl = null;
      if (autoOpenTimer) {
        clearTimeout(autoOpenTimer);
        autoOpenTimer = null;
      }
      if (messageHandler) {
        window.removeEventListener('message', messageHandler);
        messageHandler = null;
      }
      const scrollerEl = containerEl && containerEl.querySelector && containerEl.querySelector('#natale-portrait-scroller');
      if (scrollerEl && scrollerEl.parentNode) {
        scrollerEl.parentNode.removeChild(scrollerEl);
      } else if (iframeEl && iframeEl.parentNode) {
        iframeEl.parentNode.removeChild(iframeEl);
      }
      iframeEl = null;
      containerEl = null;
      pendingRewards = [];
      pendingChoiceInfo = null;
      unlockedGames = [];
      lastPlayedGame = null;
      iframeReady = false;
      callbacks = {};
    }
  };
})();
