/**
 * Sakal Lipi DOCX Converter - Frontend Controller (v1.1.0)
 * Fixes embedded TTF glyph rendering in pdf-lib + adds Windows/iPad font profile selector
 * MADE BY ADX
 */

(function () {
  'use strict';

  const STORAGE_WORKER_KEY = 'sakal_lipi_worker_url_v1';
  const STORAGE_FONT_PROFILE_KEY = 'sakal_lipi_font_profile_v1';
  const DEFAULT_WORKER_URL = '';

  const MODE_META = {
    sakal2uni: {
      label: 'सकळ लिपी → Unicode',
      suffix: '_Unicode',
      isSakalOutput: false,
      showSakalOptions: false,
      hint: 'KINLOC1041reg / KINLOC1041bold / KINLOC1041 SakalLipi असलेली .docx फाईल निवडा.',
    },
    uni2sakal: {
      label: 'Unicode → सकळ लिपी',
      suffix: '_SakalLipi',
      isSakalOutput: true,
      showSakalOptions: true,
      hint: 'मराठी युनिकोड .docx फाईल निवडा (Windows किंवा iPad/iOS फॉन्ट प्रोफाइल निवडू शकता).',
    },
    sakal2shree: {
      label: 'सकळ लिपी → SHREE-DEV7-0708',
      suffix: '_ShreeDev7',
      isSakalOutput: false,
      showSakalOptions: false,
      hint: 'सकळ लिपी .docx फाईल थेट SHREE-DEV7-0708 / 0709 मध्ये रूपांतरित करा.',
    },
    shree2sakal: {
      label: 'SHREE-DEV7-0708 → सकळ लिपी',
      suffix: '_SakalLipi',
      isSakalOutput: true,
      showSakalOptions: true,
      hint: 'SHREE-DEV7-0708 / 0709 .docx फाईल थेट सकळ लिपीमध्ये रूपांतरित करा.',
    },
  };

  let currentMode = 'uni2sakal';
  let workerUrl = localStorage.getItem(STORAGE_WORKER_KEY) || DEFAULT_WORKER_URL;
  let selectedFiles = [];
  let convertedResults = [];
  let cachedFontBytes = null;

  const modeButtons = document.querySelectorAll('[data-mode]');
  const modeHint = document.getElementById('modeHint');
  const sakalOptionsWrap = document.getElementById('sakalOptionsWrap');
  const chkUseKhuna = document.getElementById('chkUseKhuna');
  const sakalFontProfileEl = document.getElementById('sakalFontProfile');
  const dropZone = document.getElementById('dropZone');
  const fileInput = document.getElementById('fileInput');
  const fileListEl = document.getElementById('fileList');
  const btnConvert = document.getElementById('btnConvert');
  const btnClearQueue = document.getElementById('btnClearQueue');
  const progressBox = document.getElementById('progressBox');
  const progressBar = document.getElementById('progressBar');
  const progressText = document.getElementById('progressText');
  const resultsSection = document.getElementById('resultsSection');
  const resultsList = document.getElementById('resultsList');
  const workerUrlInput = document.getElementById('workerUrlInput');
  const btnSaveWorker = document.getElementById('btnSaveWorker');
  const btnTestWorker = document.getElementById('btnTestWorker');
  const workerStatusBadge = document.getElementById('workerStatusBadge');
  const settingsModal = document.getElementById('settingsModal');
  const btnOpenSettings = document.getElementById('btnOpenSettings');
  const btnCloseSettings = document.getElementById('btnCloseSettings');

  if (sakalFontProfileEl) {
    const savedProfile = localStorage.getItem(STORAGE_FONT_PROFILE_KEY);
    if (savedProfile === 'ios' || savedProfile === 'windows') {
      sakalFontProfileEl.value = savedProfile;
    } else {
      const isApple = /iPad|iPhone|Macintosh/i.test(navigator.userAgent || '');
      sakalFontProfileEl.value = isApple ? 'ios' : 'windows';
    }
    sakalFontProfileEl.addEventListener('change', () => {
      localStorage.setItem(STORAGE_FONT_PROFILE_KEY, sakalFontProfileEl.value);
    });
  }

  function showToast(msg, isError = false) {
    const toast = document.getElementById('toast');
    if (!toast) return;
    toast.textContent = msg;
    toast.className =
      'fixed bottom-5 right-5 text-white text-sm px-4 py-2.5 rounded-xl shadow-lg transition-opacity duration-200 z-50 ' +
      (isError ? 'bg-rose-700' : 'bg-stone-900');
    toast.classList.remove('opacity-0', 'pointer-events-none');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => {
      toast.classList.add('opacity-0', 'pointer-events-none');
    }, 2800);
  }

  function escapeHtml(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function setMode(mode) {
    if (!MODE_META[mode]) return;
    currentMode = mode;
    const meta = MODE_META[mode];

    modeButtons.forEach((btn) => {
      const active = btn.dataset.mode === mode;
      btn.className = active
        ? 'mode-btn px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-[#7B1E1E] text-white shadow-sm transition text-left'
        : 'mode-btn px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-amber-50/80 text-[#7B1E1E] border border-amber-200 hover:bg-amber-100 transition text-left';
    });

    if (modeHint) modeHint.textContent = meta.hint;
    if (sakalOptionsWrap) {
      sakalOptionsWrap.classList.toggle('hidden', !meta.showSakalOptions);
    }
  }

  function updateQueueUI() {
    if (!fileListEl) return;
    if (selectedFiles.length === 0) {
      fileListEl.innerHTML = '';
      fileListEl.classList.add('hidden');
      btnConvert.disabled = true;
      btnClearQueue.classList.add('hidden');
      return;
    }

    fileListEl.classList.remove('hidden');
    btnConvert.disabled = false;
    btnClearQueue.classList.remove('hidden');

    fileListEl.innerHTML = selectedFiles
      .map(
        (f, idx) => `
      <div class="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-amber-50/60 border border-amber-200/80 text-sm">
        <div class="min-w-0">
          <p class="font-semibold text-stone-800 truncate">${escapeHtml(f.name)}</p>
          <p class="text-xs text-stone-500">${(f.size / 1024).toFixed(1)} KB</p>
        </div>
        <button data-remove-idx="${idx}" class="text-xs px-2.5 py-1 rounded-lg bg-white border border-stone-200 text-rose-700 hover:bg-rose-50 font-medium">काढा</button>
      </div>`
      )
      .join('');

    fileListEl.querySelectorAll('[data-remove-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = parseInt(btn.dataset.removeIdx, 10);
        selectedFiles.splice(idx, 1);
        updateQueueUI();
      });
    });
  }

  function addFiles(fileList) {
    const incoming = Array.from(fileList || []).filter((f) => /\.docx$/i.test(f.name));
    if (incoming.length === 0) {
      showToast('कृपया फक्त .docx फाईल निवडा.', true);
      return;
    }
    selectedFiles = selectedFiles.concat(incoming).slice(0, 10);
    updateQueueUI();
  }

  function buildOutputFilename(origName, suffix, ext) {
    const base = origName.replace(/\.docx$/i, '');
    return `${base}${suffix}.${ext}`;
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  async function fetchFirstAvailableFont(filenames) {
    for (let i = 0; i < filenames.length; i++) {
      const fn = filenames[i];
      const candidates = [`./fonts/${fn}`, `./${fn}`];
      for (let j = 0; j < candidates.length; j++) {
        try {
          const resp = await fetch(candidates[j]);
          if (resp.ok) {
            return new Uint8Array(await resp.arrayBuffer());
          }
        } catch (e) {}
      }
    }
    throw new Error(`फॉन्ट फाईल सापडली नाही: fonts/${filenames[0]}`);
  }

  async function loadSakalFonts() {
    if (cachedFontBytes) return cachedFontBytes;
    const [regBytes, boldBytes] = await Promise.all([
      fetchFirstAvailableFont([
        'KINLOC1041_SakalLipi_Regular_iOS.ttf',
        'KINLOC1041reg_SakalLipi.ttf',
      ]),
      fetchFirstAvailableFont([
        'KINLOC1041_SakalLipi_Bold_iOS.ttf',
        'KINLOC1041bold_SakalLipi.ttf',
      ]),
    ]);
    cachedFontBytes = { regBytes, boldBytes };
    return cachedFontBytes;
  }

  function buildFontCharsetSet(pdfFont) {
    const set = new Set();
    try {
      const fkFont = pdfFont && pdfFont.embedder && pdfFont.embedder.font;
      if (fkFont && Array.isArray(fkFont.characterSet)) {
        for (let i = 0; i < fkFont.characterSet.length; i++) {
          set.add(fkFont.characterSet[i]);
        }
      }
    } catch (e) {}
    return set;
  }

  function segmentByFontSupport(text, preferBold, boldSet, regSet, boldFont, regFont, fallbackFont) {
    const segments = [];
    let curFont = null;
    let curStr = '';

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      const cp = ch.codePointAt(0);
      let chosen = null;
      let safeChar = ch;

      if (preferBold && boldSet.has(cp)) {
        chosen = boldFont;
      } else if (regSet.has(cp)) {
        chosen = regFont;
      } else if (cp >= 32 && cp <= 126) {
        chosen = fallbackFont;
      } else if (cp >= 0x0966 && cp <= 0x096F) {
        const asciiDigit = String(cp - 0x0966);
        const digitCp = asciiDigit.codePointAt(0);
        if (preferBold && boldSet.has(digitCp)) {
          chosen = boldFont;
          safeChar = asciiDigit;
        } else if (regSet.has(digitCp)) {
          chosen = regFont;
          safeChar = asciiDigit;
        } else {
          chosen = fallbackFont;
          safeChar = asciiDigit;
        }
      } else {
        chosen = regFont;
        safeChar = ' ';
      }

      if (chosen === curFont) {
        curStr += safeChar;
      } else {
        if (curStr) segments.push({ font: curFont, text: curStr });
        curFont = chosen;
        curStr = safeChar;
      }
    }
    if (curStr) segments.push({ font: curFont, text: curStr });
    return segments;
  }

  function measureSegmentsWidth(segments, size) {
    let w = 0;
    for (let i = 0; i < segments.length; i++) {
      w += segments[i].font.widthOfTextAtSize(segments[i].text, size);
    }
    return w;
  }

  async function exportSakalPdf(resultItem, btnEl) {
    if (!window.PDFLib || !window.fontkit) {
      showToast('PDF लायब्ररी लोड झाली नाही. इंटरनेट तपासा.', true);
      return;
    }

    const origLabel = btnEl.textContent;
    btnEl.disabled = true;
    btnEl.textContent = 'PDF तयार होत आहे...';

    try {
      const { regBytes, boldBytes } = await loadSakalFonts();
      const { PDFDocument, StandardFonts, rgb } = window.PDFLib;

      const pdfDoc = await PDFDocument.create();
      pdfDoc.registerFontkit(window.fontkit);

      const regFont = await pdfDoc.embedFont(regBytes, { subset: false });
      const boldFont = await pdfDoc.embedFont(boldBytes, { subset: false });
      const fallbackFont = await pdfDoc.embedFont(StandardFonts.Helvetica);

      const regSet = buildFontCharsetSet(regFont);
      const boldSet = buildFontCharsetSet(boldFont);

      const PAGE_W = 595.28;
      const PAGE_H = 841.89;
      const MARGIN_X = 48;
      const MARGIN_TOP = 54;
      const MARGIN_BOTTOM = 52;
      const MAX_WIDTH = PAGE_W - MARGIN_X * 2;

      let page = pdfDoc.addPage([PAGE_W, PAGE_H]);
      let cursorY = PAGE_H - MARGIN_TOP;

      function ensureSpace(lineHeight) {
        if (cursorY - lineHeight < MARGIN_BOTTOM) {
          page = pdfDoc.addPage([PAGE_W, PAGE_H]);
          cursorY = PAGE_H - MARGIN_TOP;
        }
      }

      const paragraphs = resultItem.pdfParagraphs || [];
      for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
        const para = paragraphs[pIdx];
        const fontSize = Math.min(22, Math.max(11, para.fontSizePt || 14));
        const lineHeight = fontSize * 1.6;

        if (!para.runs || para.runs.length === 0) {
          cursorY -= fontSize * 0.65;
          continue;
        }

        const wordTokens = [];
        para.runs.forEach((run) => {
          const parts = run.text.split(/(\s+)/);
          parts.forEach((part) => {
            if (!part) return;
            wordTokens.push({ text: part, bold: run.bold });
          });
        });

        const lines = [];
        let curLine = [];
        let curLineW = 0;

        for (let wIdx = 0; wIdx < wordTokens.length; wIdx++) {
          const wt = wordTokens[wIdx];
          const segs = segmentByFontSupport(
            wt.text,
            wt.bold,
            boldSet,
            regSet,
            boldFont,
            regFont,
            fallbackFont
          );
          const segW = measureSegmentsWidth(segs, fontSize);

          if (curLine.length > 0 && curLineW + segW > MAX_WIDTH && !/^\s+$/.test(wt.text)) {
            lines.push({ segments: curLine, width: curLineW });
            curLine = segs;
            curLineW = segW;
          } else {
            curLine = curLine.concat(segs);
            curLineW += segW;
          }
        }
        if (curLine.length > 0) {
          lines.push({ segments: curLine, width: curLineW });
        }

        for (let lIdx = 0; lIdx < lines.length; lIdx++) {
          ensureSpace(lineHeight);
          const line = lines[lIdx];
          let x = MARGIN_X;
          if (para.align === 'center') {
            x = Math.max(MARGIN_X, (PAGE_W - line.width) / 2);
          } else if (para.align === 'right') {
            x = Math.max(MARGIN_X, PAGE_W - MARGIN_X - line.width);
          }

          for (let sIdx = 0; sIdx < line.segments.length; sIdx++) {
            const seg = line.segments[sIdx];
            page.drawText(seg.text, {
              x,
              y: cursorY,
              size: fontSize,
              font: seg.font,
              color: rgb(0.12, 0.14, 0.18),
            });
            x += seg.font.widthOfTextAtSize(seg.text, fontSize);
          }
          cursorY -= lineHeight;
        }

        cursorY -= fontSize * 0.35;
      }

      const pages = pdfDoc.getPages();
      for (let i = 0; i < pages.length; i++) {
        const label = `${i + 1} / ${pages.length}`;
        const lw = fallbackFont.widthOfTextAtSize(label, 9);
        pages[i].drawText(label, {
          x: (PAGE_W - lw) / 2,
          y: 24,
          size: 9,
          font: fallbackFont,
          color: rgb(0.45, 0.45, 0.48),
        });
      }

      const pdfBytes = await pdfDoc.save();
      const pdfBlob = new Blob([pdfBytes], { type: 'application/pdf' });
      const pdfFilename = buildOutputFilename(
        resultItem.origName,
        MODE_META[resultItem.mode].suffix,
        'pdf'
      );
      triggerDownload(pdfBlob, pdfFilename);
      showToast('सकळ लिपी PDF (Embedded Fonts) डाउनलोड झाली!');
    } catch (err) {
      console.error(err);
      showToast(`PDF एरर: ${err.message}`, true);
    } finally {
      btnEl.disabled = false;
      btnEl.textContent = origLabel;
    }
  }

  function renderResults() {
    if (!resultsSection || !resultsList) return;
    if (convertedResults.length === 0) {
      resultsSection.classList.add('hidden');
      return;
    }
    resultsSection.classList.remove('hidden');

    resultsList.innerHTML = convertedResults
      .map((item, idx) => {
        const meta = MODE_META[item.mode];
        const docxFilename = buildOutputFilename(item.origName, meta.suffix, 'docx');
        const qaBadge =
          item.mode === 'sakal2uni'
            ? `<span class="px-2 py-0.5 rounded-full text-xs font-semibold ${
                item.stats.qaIssues === 0
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-800'
              }">QA: ${item.stats.qaCleanPct}% Clean</span>`
            : '';

        const pdfBtn = item.isSakalOutput
          ? `<button data-pdf-idx="${idx}" class="px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-rose-700 hover:bg-rose-800 text-white shadow-sm transition">Export PDF</button>`
          : '';

        return `
        <div class="p-4 rounded-2xl bg-white border border-amber-200/90 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div class="space-y-1.5 min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-bold text-stone-900 truncate">${escapeHtml(docxFilename)}</span>
              <span class="px-2 py-0.5 rounded-full text-xs font-medium bg-amber-100 text-amber-900">${escapeHtml(meta.label)}</span>
              ${qaBadge}
            </div>
            <div class="flex flex-wrap items-center gap-3 text-xs text-stone-600">
              <span>परिच्छेद: <strong>${item.stats.paragraphsCount}</strong></span>
              <span>Regular: <strong>${item.stats.regRunsCount}</strong></span>
              <span>Bold: <strong>${item.stats.boldRunsCount}</strong></span>
              <span>सांकेतिक खुणा: <strong>${item.stats.totalKhunaHits}</strong></span>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2 shrink-0">
            <button data-docx-idx="${idx}" class="px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-[#7B1E1E] hover:bg-[#5E1515] text-white shadow-sm transition">Download .DOCX</button>
            ${pdfBtn}
          </div>
        </div>`;
      })
      .join('');

    resultsList.querySelectorAll('[data-docx-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = convertedResults[parseInt(btn.dataset.docxIdx, 10)];
        const fname = buildOutputFilename(item.origName, MODE_META[item.mode].suffix, 'docx');
        triggerDownload(item.blob, fname);
      });
    });

    resultsList.querySelectorAll('[data-pdf-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = convertedResults[parseInt(btn.dataset.pdfIdx, 10)];
        exportSakalPdf(item, btn);
      });
    });
  }

  async function runBatchConversion() {
    if (selectedFiles.length === 0) return;
    if (!workerUrl) {
      showToast('कृपया आधी सेटिंग्जमधून Cloudflare Worker URL जतन करा.', true);
      settingsModal.classList.remove('hidden');
      return;
    }

    btnConvert.disabled = true;
    progressBox.classList.remove('hidden');
    convertedResults = [];

    try {
      for (let i = 0; i < selectedFiles.length; i++) {
        const file = selectedFiles[i];
        const res = await window.SakalDocxEngine.convertDocxFile(file, {
          mode: currentMode,
          workerUrl,
          useKhuna: chkUseKhuna ? chkUseKhuna.checked : true,
          sakalFontProfile: sakalFontProfileEl ? sakalFontProfileEl.value : 'windows',
          onProgress: (pct, text) => {
            const overall = Math.round(((i + pct / 100) / selectedFiles.length) * 100);
            progressBar.style.width = `${overall}%`;
            progressText.textContent = `[${i + 1}/${selectedFiles.length}] ${file.name} — ${text}`;
          },
        });
        convertedResults.push({ origName: file.name, ...res });
      }
      renderResults();
      showToast(`${convertedResults.length} फाईल यशस्वीरित्या कन्व्हर्ट झाल्या!`);
    } catch (err) {
      console.error(err);
      showToast(err.message || 'कन्व्हर्जन अयशस्वी झाले.', true);
    } finally {
      btnConvert.disabled = false;
      setTimeout(() => {
        progressBox.classList.add('hidden');
        progressBar.style.width = '0%';
      }, 900);
    }
  }

  async function testWorkerConnection(urlToTest) {
    const target = (urlToTest || workerUrl || '').replace(/\/+$/, '');
    if (!target) {
      workerStatusBadge.textContent = 'Worker URL सेट नाही';
      workerStatusBadge.className = 'text-xs px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 font-medium';
      return;
    }
    workerStatusBadge.textContent = 'तपासत आहे...';
    try {
      const resp = await fetch(`${target}/health`);
      const data = await resp.json();
      if (data && data.ok) {
        workerStatusBadge.textContent = `Connected v${data.version} (${data.khunaCount} खुणा)`;
        workerStatusBadge.className = 'text-xs px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 font-semibold';
      } else {
        throw new Error('Invalid health response');
      }
    } catch (e) {
      workerStatusBadge.textContent = 'Worker कनेक्ट झाले नाही';
      workerStatusBadge.className = 'text-xs px-2.5 py-1 rounded-full bg-rose-100 text-rose-800 font-semibold';
    }
  }

  modeButtons.forEach((btn) => btn.addEventListener('click', () => setMode(btn.dataset.mode)));

  dropZone.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', (e) => {
    addFiles(e.target.files);
    fileInput.value = '';
  });

  ['dragenter', 'dragover'].forEach((evt) => {
    dropZone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropZone.classList.add('border-[#7B1E1E]', 'bg-amber-50');
    });
  });
  ['dragleave', 'drop'].forEach((evt) => {
    dropZone.addEventListener(evt, (e) => {
      e.preventDefault();
      dropZone.classList.remove('border-[#7B1E1E]', 'bg-amber-50');
    });
  });
  dropZone.addEventListener('drop', (e) => {
    addFiles(e.dataTransfer.files);
  });

  btnClearQueue.addEventListener('click', () => {
    selectedFiles = [];
    updateQueueUI();
  });
  btnConvert.addEventListener('click', runBatchConversion);

  btnOpenSettings.addEventListener('click', () => {
    workerUrlInput.value = workerUrl;
    settingsModal.classList.remove('hidden');
  });
  btnCloseSettings.addEventListener('click', () => settingsModal.classList.add('hidden'));
  btnSaveWorker.addEventListener('click', () => {
    workerUrl = workerUrlInput.value.trim().replace(/\/+$/, '');
    localStorage.setItem(STORAGE_WORKER_KEY, workerUrl);
    settingsModal.classList.add('hidden');
    showToast('Worker URL जतन केला!');
    testWorkerConnection(workerUrl);
  });
  btnTestWorker.addEventListener('click', () => testWorkerConnection(workerUrlInput.value.trim()));

  setMode('uni2sakal');
  if (workerUrl) testWorkerConnection(workerUrl);
})();
