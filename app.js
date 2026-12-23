/**
 * QR-Shroud - Révélation par superposition & Clés scannables
 * 1. L'utilisateur saisit son texte secret.
 * 2. Un VRAI QR Code officiel est généré et affiché en aperçu direct (scannable immédiatement).
 * 3. Format de destination : Page Web Confidentielle (reveal.html) pour éviter la recherche Google sur iPhone, ou Texte brut.
 * 4. Découpage en 2, 3 ou 4 QR Codes :
 *    - Mode Clés 100% Scannables : Chaque QR code individuel est scannable et renvoie le statut (1/4, 2/4...) ou du vide.
 *    - Mode Calques Physiques purs : Découpage pour transparents et rétroéclairage.
 * 5. La superposition (dans le simulateur ou combinée) affiche le vrai QR code cible.
 */

(function () {
  'use strict';

  // =========================================================================
  // APPLICATION STATE
  // =========================================================================
  const state = {
    currentStep: 1,
    text: "CONFIDENTIEL : Bravo, vous avez combiné les QR codes avec succès !",
    sharesCount: 4, // 2, 3, 4
    qrLevel: 'M',

    // Destination format
    destMode: 'web', // 'web' (Page Web Confidentielle reveal.html) | 'text' (Texte brut)
    baseUrl: (typeof window !== 'undefined' && window.location?.origin && window.location.origin !== 'null' && window.location.protocol.startsWith('http')) ? new URL('reveal.html', window.location.href).href : 'https://je-tu-il.github.io/QR-Shroud/reveal.html',

    // Decomposition mode
    shareMode: 'scannable', // 'scannable' (Clés 100% scannables) | 'or' (Calques physiques transparents)

    vaultId: 'v_' + Math.random().toString(36).substring(2, 8),
    xorKeyShares: [],

    // Target QR Code Model
    targetQR: {
      matrix: null,
      G: 0,
      version: 0,
      canvas: null,
      payload: ""
    },

    // Decomposed Shares
    sharesData: [], // [{ canvas, matrix, G, label, shareIndex, payload, isScannable }]

    // Simulator
    sim: {
      offsetX: 28,
      offsetY: -24,
      isDragging: false,
      startX: 0,
      startY: 0,
      startOffsetX: 0,
      startOffsetY: 0,
      animating: false,
      rafId: null
    }
  };

  // =========================================================================
  // DOM REFERENCES
  // =========================================================================
  const dom = {
    stepIndicators: document.querySelectorAll('.step-indicator'),
    wizardSteps: document.querySelectorAll('.wizard-step'),

    // Step 1
    secretTextInput: document.getElementById('secret-text-input'),
    secretCharCount: document.getElementById('secret-char-count'),
    secretErrorMsg: document.getElementById('secret-error-msg'),
    qrVersionChip: document.getElementById('qr-version-chip'),
    qrModulesChip: document.getElementById('qr-modules-chip'),
    destinationModePills: document.querySelectorAll('#destination-mode-pills .pill-btn'),
    btnDestWeb: document.getElementById('btn-dest-web'),
    btnDestText: document.getElementById('btn-dest-text'),
    sharesCountPills: document.querySelectorAll('#shares-count-pills .pill-btn'),
    btnSharesCustom: document.getElementById('btn-shares-custom'),
    customSharesBox: document.getElementById('custom-shares-box'),
    customSharesInput: document.getElementById('custom-shares-input'),
    targetQrCanvas: document.getElementById('target-qr-canvas'),
    btnGotoStep2: document.getElementById('btn-goto-step-2'),

    // Step 2
    btnStep2ModeScannable: document.getElementById('btn-step2-mode-scannable'),
    btnStep2ModeOr: document.getElementById('btn-step2-mode-or'),
    btnBackToStep1: document.getElementById('btn-back-to-step-1'),
    btnGotoStep3: document.getElementById('btn-goto-step-3'),

    // Step 3
    step3Title: document.getElementById('step3-title'),
    step3Subtitle: document.getElementById('step3-subtitle'),
    step3SimulatorCard: document.getElementById('step3-simulator-card'),
    simCanvasContainer: document.getElementById('sim-canvas-container'),
    simCanvas: document.getElementById('sim-canvas'),
    simDragHint: document.getElementById('sim-drag-hint'),
    simStatusBadge: document.getElementById('sim-status-badge'),
    simCoords: document.getElementById('sim-coords'),
    btnSimReset: document.getElementById('btn-sim-reset'),
    btnSimSnap: document.getElementById('btn-sim-snap'),
    btnSimAnimate: document.getElementById('btn-sim-animate'),
    sharesGridTitle: document.getElementById('shares-grid-title'),
    sharesGrid: document.getElementById('shares-grid'),
    btnDownloadZip: document.getElementById('btn-download-zip'),
    btnPrintDialog: document.getElementById('btn-print-dialog'),
    btnBackToStep2: document.getElementById('btn-back-to-step-2'),
    btnRestart: document.getElementById('btn-restart'),

    // Print Modal
    printModal: document.getElementById('print-modal'),
    btnClosePrintModal: document.getElementById('btn-close-print-modal'),
    btnCancelPrint: document.getElementById('btn-cancel-print'),
    btnExecPrint: document.getElementById('btn-exec-print'),
    printSizeSelect: document.getElementById('print-size-select'),
    printContainer: document.getElementById('print-container')
  };

  // =========================================================================
  // CRYPTO & URL ENCODING HELPERS
  // =========================================================================
  function bytesToBase64Url(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function utf8ToBase64Url(str) {
    const encoder = new TextEncoder();
    return bytesToBase64Url(encoder.encode(str));
  }

  function getTargetPayload() {
    if (state.destMode === 'web') {
      const b64 = utf8ToBase64Url(state.text);
      const base = state.baseUrl.trim() || 'https://je-tu-il.github.io/QR-Shroud/reveal.html';
      return `${base}#msg=b64:${b64}`;
    }
    return state.text;
  }

  // =========================================================================
  // HELPER: GENERATE TARGET QR CODE
  // =========================================================================
  function generateTargetQR(text, level) {
    if (typeof qrcode === 'undefined') return null;

    let qr = null;
    let chosenVersion = 3;

    for (let v = 3; v <= 40; v++) {
      try {
        qr = qrcode(v, level);
        qr.addData(text);
        qr.make();
        chosenVersion = v;
        break;
      } catch (e) {
        // text too long for version v, try v+1
      }
    }

    if (!qr) return null;

    const G = qr.getModuleCount();
    const matrix = [];
    for (let y = 0; y < G; y++) {
      matrix[y] = new Uint8Array(G);
      for (let x = 0; x < G; x++) {
        matrix[y][x] = qr.isDark(y, x) ? 1 : 0;
      }
    }

    return {
      matrix,
      G,
      version: chosenVersion
    };
  }

  function isFinderPattern(x, y, G) {
    // Coins 7x7 avec bordure blanche 1 module = zone 8x8
    if (x < 8 && y < 8) return true; // Haut-gauche
    if (x >= G - 8 && y < 8) return true; // Haut-droite
    if (x < 8 && y >= G - 8) return true; // Bas-gauche
    return false;
  }

  // =========================================================================
  // RENDER TARGET QR PREVIEW (STEP 1)
  // =========================================================================
  function updateTargetQRPreview() {
    const rawText = dom.secretTextInput.value.trim();
    if (dom.secretCharCount) {
      const len = dom.secretTextInput.value.length;
      dom.secretCharCount.textContent = `${len} caractère${len > 1 ? 's' : ''}`;
    }
    if (rawText && dom.secretErrorMsg) {
      dom.secretErrorMsg.classList.remove('visible');
    }
    const text = rawText || "Secret";
    state.text = text;

    const payload = getTargetPayload();
    state.targetQR.payload = payload;

    const model = generateTargetQR(payload, state.qrLevel);
    if (!model) return;

    state.targetQR.matrix = model.matrix;
    state.targetQR.G = model.G;
    state.targetQR.version = model.version;
    if (dom.qrVersionChip) dom.qrVersionChip.textContent = `Version v${model.version}`;
    if (dom.qrModulesChip) dom.qrModulesChip.textContent = `Matrice ${model.G}×${model.G}`;

    // Rendu sur le canvas d'aperçu de l'Étape 1
    const G = model.G;
    const canvas = dom.targetQrCanvas;
    const margin = 4;
    const modSize = Math.max(3, Math.floor(220 / (G + margin * 2)));
    const totalDim = (G + margin * 2) * modSize;

    canvas.width = totalDim;
    canvas.height = totalDim;
    canvas.style.width = "220px";
    canvas.style.height = "220px";
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;

    // Fond blanc pur
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, totalDim, totalDim);

    // Modules noirs
    ctx.fillStyle = '#000000';
    const offset = margin * modSize;
    for (let y = 0; y < G; y++) {
      for (let x = 0; x < G; x++) {
        if (model.matrix[y][x] === 1) {
          ctx.fillRect(offset + x * modSize, offset + y * modSize, modSize, modSize);
        }
      }
    }

    state.targetQR.canvas = canvas;
  }

  // =========================================================================
  // STEPPER NAVIGATION
  // =========================================================================
  function setStep(stepNum) {
    if (stepNum < 1 || stepNum > 3) return;
    state.currentStep = stepNum;

    dom.stepIndicators.forEach(ind => {
      const s = parseInt(ind.getAttribute('data-step'), 10);
      const isCurrent = s === stepNum;
      const isCompleted = s < stepNum;
      ind.classList.toggle('active', isCurrent);
      ind.classList.toggle('completed', isCompleted);
      ind.disabled = !isCompleted;
      if (isCurrent) ind.setAttribute('aria-current', 'step');
      else ind.removeAttribute('aria-current');
    });

    dom.wizardSteps.forEach((sec, idx) => {
      sec.classList.toggle('active', idx + 1 === stepNum);
    });

    if (stepNum === 3) {
      generateDecomposedShares();
      if (state.shareMode === 'or') {
        if (dom.step3SimulatorCard) dom.step3SimulatorCard.style.display = 'block';
        if (dom.step3Title) dom.step3Title.textContent = "3. QR Codes Générés & Simulateur de Superposition";
        if (dom.step3Subtitle) dom.step3Subtitle.textContent = "Faites glisser les calques pour tester l'alignement et la superposition.";
        initSimulator();
      } else {
        if (dom.step3SimulatorCard) dom.step3SimulatorCard.style.display = 'none';
        if (dom.step3Title) dom.step3Title.textContent = "3. Vos QR Codes Découpés";
        if (dom.step3Subtitle) dom.step3Subtitle.textContent = "Chaque QR code contient une part de la clé. Scannez-les avec votre smartphone pour révéler le secret.";
      }
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function setupStepNavigation() {
    dom.stepIndicators.forEach(ind => {
      ind.addEventListener('click', () => {
        const s = parseInt(ind.getAttribute('data-step'), 10);
        if (ind.classList.contains('completed')) setStep(s);
      });
    });

    dom.btnGotoStep2.addEventListener('click', () => {
      if (!dom.secretTextInput.value.trim()) {
        if (dom.secretErrorMsg) dom.secretErrorMsg.classList.add('visible');
        dom.secretTextInput.focus();
        return;
      }
      setStep(2);
    });

    dom.btnBackToStep1.addEventListener('click', () => setStep(1));
    dom.btnGotoStep3.addEventListener('click', () => setStep(3));
    dom.btnBackToStep2.addEventListener('click', () => setStep(2));
    if (dom.btnRestart) dom.btnRestart.addEventListener('click', () => setStep(1));
  }

  // =========================================================================
  // STEP 1: EVENTS
  // =========================================================================
  function setupStep1Events() {
    dom.secretTextInput.addEventListener('input', debounce(updateTargetQRPreview, 250));

    // Destination format pills
    if (dom.destinationModePills) {
      dom.destinationModePills.forEach(pill => {
        pill.addEventListener('click', () => {
          dom.destinationModePills.forEach(p => p.classList.remove('active'));
          pill.classList.add('active');
          state.destMode = pill.getAttribute('data-dest');
          updateTargetQRPreview();
        });
      });
    }

    // Shares Count Pills
    dom.sharesCountPills.forEach(pill => {
      pill.addEventListener('click', () => {
        dom.sharesCountPills.forEach(p => p.classList.remove('active'));
        pill.classList.add('active');
        const sharesVal = pill.getAttribute('data-shares');
        if (sharesVal === 'custom') {
          if (dom.customSharesBox) dom.customSharesBox.style.display = 'flex';
          const val = parseInt(dom.customSharesInput ? dom.customSharesInput.value : '5', 10) || 5;
          state.sharesCount = Math.max(2, Math.min(20, val));
          if (dom.customSharesInput) dom.customSharesInput.focus();
        } else {
          if (dom.customSharesBox) dom.customSharesBox.style.display = 'none';
          state.sharesCount = parseInt(sharesVal, 10);
        }
      });
    });

    if (dom.customSharesInput) {
      dom.customSharesInput.addEventListener('input', () => {
        let val = parseInt(dom.customSharesInput.value, 10);
        if (isNaN(val)) return;
        val = Math.max(2, Math.min(20, val));
        state.sharesCount = val;
      });
      dom.customSharesInput.addEventListener('change', () => {
        let val = parseInt(dom.customSharesInput.value, 10);
        if (isNaN(val) || val < 2) val = 2;
        if (val > 20) val = 20;
        dom.customSharesInput.value = val;
        state.sharesCount = val;
      });
    }
  }

  // =========================================================================
  // STEP 2: EVENTS
  // =========================================================================
  function setupStep2Events() {
    if (dom.btnStep2ModeScannable) {
      dom.btnStep2ModeScannable.addEventListener('click', () => {
        dom.btnStep2ModeScannable.classList.add('active');
        dom.btnStep2ModeScannable.setAttribute('aria-pressed', 'true');
        if (dom.btnStep2ModeOr) dom.btnStep2ModeOr.setAttribute('aria-pressed', 'false');
        if (dom.btnStep2ModeOr) dom.btnStep2ModeOr.classList.remove('active');
        state.shareMode = 'scannable';
      });
    }

    if (dom.btnStep2ModeOr) {
      dom.btnStep2ModeOr.addEventListener('click', () => {
        dom.btnStep2ModeOr.classList.add('active');
        dom.btnStep2ModeOr.setAttribute('aria-pressed', 'true');
        if (dom.btnStep2ModeScannable) dom.btnStep2ModeScannable.setAttribute('aria-pressed', 'false');
        if (dom.btnStep2ModeScannable) dom.btnStep2ModeScannable.classList.remove('active');
        state.shareMode = 'or';
      });
    }
  }

  // =========================================================================
  // STEP 3: DECOMPOSITION & SUPERPOSITION ENGINE
  // =========================================================================
  function generateDecomposedShares() {
    const target = state.targetQR.matrix;
    const G = state.targetQR.G;
    const N = state.sharesCount;
    state.sharesData = [];

    if (state.shareMode === 'scannable') {
      // -------------------------------------------------------------
      // MODE CLÉS SCANNABLES : Chaque QR code individuel est 100% scannable !
      // -------------------------------------------------------------
      const encoder = new TextEncoder();
      const secretBytes = encoder.encode(state.text);
      const xorShares = [];

      for (let i = 0; i < N - 1; i++) {
        const s = new Uint8Array(secretBytes.length);
        if (window.crypto && window.crypto.getRandomValues) {
          window.crypto.getRandomValues(s);
        } else {
          for (let b = 0; b < s.length; b++) s[b] = Math.floor(Math.random() * 256);
        }
        xorShares.push(s);
      }

      const lastS = new Uint8Array(secretBytes.length);
      for (let b = 0; b < secretBytes.length; b++) {
        let val = secretBytes[b];
        for (let i = 0; i < N - 1; i++) val ^= xorShares[i][b];
        lastS[b] = val;
      }
      xorShares.push(lastS);
      state.xorKeyShares = xorShares;

      const base = state.baseUrl.trim() || 'https://je-tu-il.github.io/QR-Shroud/reveal.html';

      for (let i = 0; i < N; i++) {
        let payload = "";
        if (state.destMode === 'web') {
          payload = `${base}#v=${state.vaultId}&i=${i + 1}&n=${N}&s=${bytesToBase64Url(xorShares[i])}`;
        } else {
          payload = `[QR-Shroud] Clé ${i + 1}/${N} (Incomplète - À combiner)`;
        }

        const shareModel = generateTargetQR(payload, state.qrLevel);
        const canvas = renderMatrixToHDCanvas(shareModel.matrix, shareModel.G);

        state.sharesData.push({
          canvas,
          matrix: shareModel.matrix,
          G: shareModel.G,
          label: `Clé #${i + 1} sur ${N}`,
          shareIndex: i + 1,
          payload: payload,
          isScannable: true
        });
      }

    } else {
      // -------------------------------------------------------------
      // MODE CALQUES PHYSIQUES PURS : Découpage pour calques transparents
      // -------------------------------------------------------------
      const shares = [];
      for (let i = 0; i < N; i++) {
        const s = [];
        for (let y = 0; y < G; y++) s[y] = new Uint8Array(G);
        shares.push(s);
      }

      for (let y = 0; y < G; y++) {
        for (let x = 0; x < G; x++) {
          if (target[y][x] === 1) {
            if (isFinderPattern(x, y, G)) {
              for (let i = 0; i < N; i++) shares[i][y][x] = 1;
            } else {
              const chosen = Math.floor(Math.random() * N);
              shares[chosen][y][x] = 1;
              if (N > 2 && Math.random() < 0.25) {
                shares[(chosen + 1) % N][y][x] = 1;
              }
            }
          }
        }
      }

      shares.forEach((matrix, idx) => {
        const canvas = renderMatrixToHDCanvas(matrix, G);
        state.sharesData.push({
          canvas,
          matrix,
          G,
          label: `Calque #${idx + 1} sur ${N}`,
          shareIndex: idx + 1,
          payload: "",
          isScannable: false
        });
      });
    }

    populateSharesGrid();
  }

  function renderMatrixToHDCanvas(matrix, G) {
    const modSize = 14;
    const margin = 4;
    const totalDim = (G + margin * 2) * modSize;

    const canvas = document.createElement('canvas');
    canvas.width = totalDim;
    canvas.height = totalDim;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;

    // Fond blanc pur
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, totalDim, totalDim);

    // Modules noirs
    ctx.fillStyle = '#000000';
    const offset = margin * modSize;
    for (let y = 0; y < G; y++) {
      for (let x = 0; x < G; x++) {
        if (matrix[y][x] === 1) {
          ctx.fillRect(offset + x * modSize, offset + y * modSize, modSize, modSize);
        }
      }
    }

    // Repères de calage (+) aux 4 coins
    drawRegistrationMarks(ctx, totalDim);

    return canvas;
  }

  function drawRegistrationMarks(ctx, totalDim) {
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 1.5;
    const markOffset = 18;
    const crossSize = 10;

    const corners = [
      { x: markOffset, y: markOffset },
      { x: totalDim - markOffset, y: markOffset },
      { x: markOffset, y: totalDim - markOffset },
      { x: totalDim - markOffset, y: totalDim - markOffset }
    ];

    corners.forEach(pt => {
      ctx.beginPath();
      ctx.moveTo(pt.x - crossSize, pt.y);
      ctx.lineTo(pt.x + crossSize, pt.y);
      ctx.moveTo(pt.x, pt.y - crossSize);
      ctx.lineTo(pt.x, pt.y + crossSize);
      ctx.stroke();
    });
  }

  function populateSharesGrid() {
    dom.sharesGrid.innerHTML = '';
    const N = state.sharesData.length;

    if (state.shareMode === 'or') {
      dom.sharesGridTitle.textContent = `Vos ${N} Calques découpés`;
    } else {
      dom.sharesGridTitle.textContent = `Vos ${N} QR Codes découpés`;
    }

    state.sharesData.forEach((item, idx) => {
      const card = document.createElement('div');
      card.className = 'share-card';

      const header = document.createElement('div');
      header.className = 'share-card-header';
      header.innerHTML = `<strong>QR #${idx + 1}</strong><span class="share-tag">${idx + 1}/${N} · ${item.isScannable ? 'Clé' : 'Calque'}</span>`;
      // header populated above

      const wrap = document.createElement('div');
      wrap.className = 'share-canvas-wrap';

      const thumb = document.createElement('canvas');
      thumb.width = 220;
      thumb.height = 220;
      thumb.setAttribute('aria-label', item.label);
      const tCtx = thumb.getContext('2d');
      tCtx.imageSmoothingEnabled = false;
      tCtx.drawImage(item.canvas, 0, 0, 220, 220);
      wrap.appendChild(thumb);

      const actions = document.createElement('div');
      actions.className = 'share-actions';
      actions.style.marginTop = '0.75rem';

      const btnDl = document.createElement('button');
      btnDl.type = 'button';
      btnDl.className = 'btn btn-primary btn-sm';
      btnDl.style.width = '100%';
      btnDl.setAttribute('aria-label', `Télécharger le QR code ${idx + 1} sur ${N} en PNG`);
      btnDl.innerHTML = `
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
        Télécharger PNG
      `;
      btnDl.addEventListener('click', () => {
        downloadCanvasImage(item.canvas, `QRCode_Part_${idx + 1}_sur_${N}.png`);
      });

      actions.appendChild(btnDl);

      card.appendChild(header);
      card.appendChild(wrap);
      card.appendChild(actions);

      dom.sharesGrid.appendChild(card);
    });
  }

  // =========================================================================
  // SIMULATOR
  // =========================================================================
  function initSimulator() {
    state.sim.offsetX = 28;
    state.sim.offsetY = -24;
    renderSimFrame();
  }

  function setupStep3Events() {
    const cCont = dom.simCanvasContainer;

    cCont.addEventListener('pointerdown', (e) => {
      state.sim.isDragging = true;
      state.sim.startX = e.clientX;
      state.sim.startY = e.clientY;
      state.sim.startOffsetX = state.sim.offsetX;
      state.sim.startOffsetY = state.sim.offsetY;

      dom.simDragHint.style.opacity = '0';
      cCont.classList.add('grabbing');
      try { cCont.setPointerCapture(e.pointerId); } catch (err) {}
    });

    window.addEventListener('pointermove', (e) => {
      if (!state.sim.isDragging) return;
      const dx = e.clientX - state.sim.startX;
      const dy = e.clientY - state.sim.startY;

      state.sim.offsetX = Math.round(state.sim.startOffsetX + dx);
      state.sim.offsetY = Math.round(state.sim.startOffsetY + dy);

      renderSimFrame();
    });

    const stopDrag = (e) => {
      if (state.sim.isDragging) {
        state.sim.isDragging = false;
        cCont.classList.remove('grabbing');
        try { cCont.releasePointerCapture(e.pointerId); } catch (err) {}

        // Aimantation à 0 si très proche
        if (Math.abs(state.sim.offsetX) < 6 && Math.abs(state.sim.offsetY) < 6) {
          state.sim.offsetX = 0;
          state.sim.offsetY = 0;
          renderSimFrame();
        }
      }
    };

    cCont.addEventListener('pointerup', stopDrag);
    cCont.addEventListener('pointercancel', stopDrag);

    dom.btnSimReset.addEventListener('click', () => {
      state.sim.offsetX = 28;
      state.sim.offsetY = -24;
      renderSimFrame();
    });

    dom.btnSimSnap.addEventListener('click', () => {
      state.sim.offsetX = 0;
      state.sim.offsetY = 0;
      renderSimFrame();
    });

    dom.btnSimAnimate.addEventListener('click', animateSuperposition);
  }

  function renderSimFrame() {
    if (state.sharesData.length < 2) return;

    const width = 600;
    const height = 600;
    const simCtx = dom.simCanvas.getContext('2d');
    simCtx.imageSmoothingEnabled = false;

    simCtx.clearRect(0, 0, width, height);

    const isAligned = (state.sim.offsetX === 0 && state.sim.offsetY === 0);

    if (dom.simCanvasContainer) {
      dom.simCanvasContainer.classList.toggle('aligned', isAligned);
    }
    if (dom.simStatusBadge) {
      dom.simStatusBadge.classList.toggle('aligned', isAligned);
      dom.simStatusBadge.textContent = isAligned ? 'Alignement parfait (100%)' : 'Calques décalés';
    }
    if (dom.simCoords) {
      const fx = state.sim.offsetX >= 0 ? `+${state.sim.offsetX}` : `${state.sim.offsetX}`;
      const fy = state.sim.offsetY >= 0 ? `+${state.sim.offsetY}` : `${state.sim.offsetY}`;
      dom.simCoords.textContent = `dx: ${fx}px · dy: ${fy}px`;
    }

    if (isAligned) {
      // -------------------------------------------------------------
      // ALIGNEMENT PARFAIT (0, 0) :
      // On dessine le VRAI QR Code Cible officiel au pixel près !
      // -------------------------------------------------------------
      simCtx.fillStyle = '#ffffff';
      simCtx.fillRect(0, 0, width, height);

      const targetCanvas = renderMatrixToHDCanvas(state.targetQR.matrix, state.targetQR.G);
      simCtx.drawImage(targetCanvas, 0, 0, width, height);

    } else {
      // -------------------------------------------------------------
      // DÉCALÉ : Simulation de superposition avec décalage
      // -------------------------------------------------------------
      simCtx.fillStyle = '#ffffff';
      simCtx.fillRect(0, 0, width, height);

      simCtx.globalCompositeOperation = 'source-over';
      simCtx.drawImage(state.sharesData[0].canvas, 0, 0, width, height);

      simCtx.save();
      simCtx.globalCompositeOperation = 'multiply';
      simCtx.globalAlpha = 0.92;
      for (let i = 1; i < state.sharesData.length; i++) {
        simCtx.save();
        const factor = i / (state.sharesData.length - 1 || 1);
        simCtx.translate(Math.round(state.sim.offsetX * factor), Math.round(state.sim.offsetY * factor));
        simCtx.drawImage(state.sharesData[i].canvas, 0, 0, width, height);
        simCtx.restore();
      }
      simCtx.restore();
    }
  }

  function animateSuperposition() {
    if (state.sim.animating) return;

    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      state.sim.offsetX = 0;
      state.sim.offsetY = 0;
      renderSimFrame();
      return;
    }
    state.sim.animating = true;

    state.sim.offsetX = -50;
    state.sim.offsetY = 38;

    const startX = state.sim.offsetX;
    const startY = state.sim.offsetY;
    const duration = 1200;
    const startTime = performance.now();

    function step(now) {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / duration);
      const ease = 1 - Math.pow(1 - progress, 3);

      state.sim.offsetX = Math.round(startX * (1 - ease));
      state.sim.offsetY = Math.round(startY * (1 - ease));
      renderSimFrame();

      if (progress < 1) {
        state.sim.rafId = requestAnimationFrame(step);
      } else {
        state.sim.animating = false;
      }
    }

    state.sim.rafId = requestAnimationFrame(step);
  }

  // =========================================================================
  // EXPORT & PRINT
  // =========================================================================
  function setupExportAndPrint() {
    dom.btnDownloadZip.addEventListener('click', generateAndDownloadZip);
    dom.btnPrintDialog.addEventListener('click', () => {
      dom.printModal.style.display = 'flex';
      if (dom.btnClosePrintModal) dom.btnClosePrintModal.focus();
    });

    dom.btnClosePrintModal.addEventListener('click', () => {
      dom.printModal.style.display = 'none';
    });
    dom.btnCancelPrint.addEventListener('click', () => {
      dom.printModal.style.display = 'none';
    });

    dom.btnExecPrint.addEventListener('click', executePrintProcess);

    if (dom.printModal) {
      dom.printModal.addEventListener('click', (e) => {
        if (e.target === dom.printModal) {
          dom.printModal.style.display = 'none';
          if (dom.btnPrintDialog) dom.btnPrintDialog.focus();
        }
      });
      window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && dom.printModal.style.display === 'flex') {
          dom.printModal.style.display = 'none';
          if (dom.btnPrintDialog) dom.btnPrintDialog.focus();
        }
      });
    }

    const printCards = document.querySelectorAll('.print-opt-card');
    document.querySelectorAll('input[name="print-layout"]').forEach(radio => {
      radio.addEventListener('change', () => {
        printCards.forEach(c => {
          const r = c.querySelector('input');
          c.classList.toggle('active', r && r.checked);
        });
      });
    });
  }

  function downloadCanvasImage(canvas, filename) {
    const link = document.createElement('a');
    link.download = filename;
    link.href = canvas.toDataURL('image/png');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  async function generateAndDownloadZip() {
    if (typeof JSZip === 'undefined') {
      alert("La bibliothèque JSZip n'a pas pu être chargée.");
      return;
    }

    const zip = new JSZip();
    const folder = zip.folder("QR_Shroud_Decomposition");
    const N = state.sharesData.length;

    state.sharesData.forEach((item, idx) => {
      folder.file(`QR_Code_Part_${idx + 1}_sur_${N}.png`, item.canvas.toDataURL('image/png').replace(/^data:image\/png;base64,/, ""), { base64: true });
    });

    const targetHD = renderMatrixToHDCanvas(state.targetQR.matrix, state.targetQR.G);
    folder.file("QR_Code_Cible_Reconstitue.png", targetHD.toDataURL('image/png').replace(/^data:image\/png;base64,/, ""), { base64: true });

    const guide = `========================================================================
GUIDE D'UTILISATION : QR-SHROUD
========================================================================

Ce pack contient vos ${N} QR codes découpés ainsi que le QR code cible reconstitué.

TEXTE SECRET ENCODÉ :
"${state.text}"

DESTINATION AU SCAN :
${state.destMode === 'web' ? 'Page Web Confidentielle (reveal.html) - Évite la recherche Google' : 'Texte brut'}

COMMENT RÉVÉLER LE SECRET :
1. SUPERPOSITION DIRECTE :
   En superposant les ${N} parts (ou dans le simulateur), le VRAI QR CODE CIBLE
   est reformé. Flashez-le avec l'appareil photo d'un smartphone pour révéler le secret !

2. CLÉS INTERMÉDIAIRES SCANNABLES :
   Chaque QR code individuel est également scannable par un smartphone.

========================================================================`;

    folder.file("GUIDE_UTILISATION.txt", guide);

    const content = await zip.generateAsync({ type: "blob" });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(content);
    link.download = `QR_Shroud_Secret_${N}_Parts.zip`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(link.href);
  }

  function executePrintProcess() {
    dom.printModal.style.display = 'none';

    const layoutRadio = document.querySelector('input[name="print-layout"]:checked');
    const layout = layoutRadio ? layoutRadio.value : 'separated';
    const sizeCm = parseInt(dom.printSizeSelect.value, 10) / 10;

    const container = dom.printContainer;
    container.innerHTML = '';
    const N = state.sharesData.length;

    if (layout === 'separated') {
      state.sharesData.forEach((item, idx) => {
        const page = document.createElement('div');
        page.className = 'print-page-separated';

        const title = document.createElement('div');
        title.className = 'print-sheet-title';
        title.textContent = `QR-Shroud — Part ${idx + 1} sur ${N}`;

        const frame = document.createElement('div');
        frame.className = 'print-qr-frame';

        const img = document.createElement('img');
        img.src = item.canvas.toDataURL('image/png');
        img.style.width = `${sizeCm}cm`;
        img.style.height = `${sizeCm}cm`;

        frame.innerHTML = `
          <div class="crosshair crosshair-tl"></div>
          <div class="crosshair crosshair-tr"></div>
          <div class="crosshair crosshair-bl"></div>
          <div class="crosshair crosshair-br"></div>
        `;
        frame.appendChild(img);

        const instructions = document.createElement('div');
        instructions.className = 'print-sheet-instructions';
        instructions.innerHTML = `
          Superposez cette feuille avec les ${N - 1} autres parts.<br>
          Alignez rigoureusement les croix (+) pour faire apparaître le vrai QR code scannable par smartphone.
        `;

        page.appendChild(title);
        page.appendChild(frame);
        page.appendChild(instructions);

        container.appendChild(page);
      });
    } else {
      const page = document.createElement('div');
      page.className = 'print-page-grid';

      const title = document.createElement('div');
      title.className = 'print-sheet-title';
      title.textContent = `QR-Shroud — Planche (${N} Parts Découpées)`;

      const gridContainer = document.createElement('div');
      gridContainer.className = 'print-grid-container';

      state.sharesData.forEach((item, idx) => {
        const itemWrap = document.createElement('div');
        itemWrap.className = 'print-grid-item';

        const img = document.createElement('img');
        img.src = item.canvas.toDataURL('image/png');
        img.style.width = `${Math.min(sizeCm, 7.5)}cm`;
        img.style.height = `${Math.min(sizeCm, 7.5)}cm`;

        const label = document.createElement('div');
        label.className = 'print-grid-label';
        label.textContent = `Part #${idx + 1}`;

        itemWrap.appendChild(img);
        itemWrap.appendChild(label);
        gridContainer.appendChild(itemWrap);
      });

      page.appendChild(title);
      page.appendChild(gridContainer);
      container.appendChild(page);
    }

    setTimeout(() => {
      window.print();
    }, 300);
  }

  // =========================================================================
  // UTILS
  // =========================================================================
  function debounce(func, wait) {
    let timeout;
    return function (...args) {
      clearTimeout(timeout);
      timeout = setTimeout(() => func.apply(this, args), wait);
    };
  }

  // Initialisation
  function init() {
    setupStepNavigation();
    setupStep1Events();
    setupStep2Events();
    setupStep3Events();
    setupExportAndPrint();

    // Rendu immédiat du QR Code cible dès le chargement de la page
    updateTargetQRPreview();
  }

  window.addEventListener('DOMContentLoaded', init);

})();
