/**
 * Sakal Lipi DOCX Engine (v1.1.0)
 * Supports Windows (KINLOC1041reg / KINLOC1041bold) & iPad/iOS (KINLOC1041 SakalLipi)
 * MADE BY ADX
 */

(function (global) {
  'use strict';

  const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const XML_NS = 'http://www.w3.org/XML/1998/namespace';

  const SAKAL_FONT_RE = /KINLOC1041|SakalLipi|Sakal/i;
  const SAKAL_BOLD_FONT_RE = /KINLOC1041bold|Sakal.*Bold/i;
  const SHREE_BOLD_FONT_RE = /SHREE-DEV7-0709|SHREE.*BOLD/i;

  function getTargetFontConfig(mode, sakalFontProfile) {
    if (mode === 'sakal2uni') {
      return { reg: 'Noto Sans Devanagari', bold: 'Noto Sans Devanagari', useBoldTag: true };
    }
    if (mode === 'sakal2shree') {
      return { reg: 'SHREE-DEV7-0708', bold: 'SHREE-DEV7-0709', useBoldTag: false };
    }
    if (mode === 'uni2sakal' || mode === 'shree2sakal') {
      if (sakalFontProfile === 'ios') {
        return { reg: 'KINLOC1041 SakalLipi', bold: 'KINLOC1041 SakalLipi', useBoldTag: true };
      }
      return { reg: 'KINLOC1041reg', bold: 'KINLOC1041bold', useBoldTag: false };
    }
    return null;
  }

  function getDirectChild(el, localName) {
    if (!el || !el.childNodes) return null;
    for (let i = 0; i < el.childNodes.length; i++) {
      const n = el.childNodes[i];
      if (n.nodeType === 1 && (n.localName === localName || n.nodeName === `w:${localName}`)) {
        return n;
      }
    }
    return null;
  }

  function getDirectChildren(el, localName) {
    const out = [];
    if (!el || !el.childNodes) return out;
    for (let i = 0; i < el.childNodes.length; i++) {
      const n = el.childNodes[i];
      if (n.nodeType === 1 && (n.localName === localName || n.nodeName === `w:${localName}`)) {
        out.push(n);
      }
    }
    return out;
  }

  function getWAttr(el, attrName) {
    if (!el) return null;
    return el.getAttribute(`w:${attrName}`) || el.getAttributeNS(W_NS, attrName) || el.getAttribute(attrName);
  }

  function readRPrFlags(rPr) {
    if (!rPr) return { bold: null, font: null, szPt: null };
    let bold = null;
    const bEl = getDirectChild(rPr, 'b') || getDirectChild(rPr, 'bCs');
    if (bEl) {
      const val = getWAttr(bEl, 'val');
      bold = !(val === '0' || val === 'false' || val === 'off');
    }

    let font = null;
    const rFonts = getDirectChild(rPr, 'rFonts');
    if (rFonts) {
      font =
        getWAttr(rFonts, 'ascii') ||
        getWAttr(rFonts, 'hAnsi') ||
        getWAttr(rFonts, 'cs') ||
        getWAttr(rFonts, 'eastAsia') ||
        null;
    }

    let szPt = null;
    const szEl = getDirectChild(rPr, 'sz') || getDirectChild(rPr, 'szCs');
    if (szEl) {
      const v = parseInt(getWAttr(szEl, 'val'), 10);
      if (!Number.isNaN(v) && v > 0) szPt = v / 2;
    }

    return { bold, font, szPt };
  }

  function parseStylesXml(xmlStr) {
    const map = {};
    if (!xmlStr) return map;
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlStr, 'application/xml');
    const styles = doc.getElementsByTagNameNS(W_NS, 'style');
    const raw = {};

    for (let i = 0; i < styles.length; i++) {
      const st = styles[i];
      const id = getWAttr(st, 'styleId');
      if (!id) continue;
      const basedOnEl = getDirectChild(st, 'basedOn');
      const basedOn = basedOnEl ? getWAttr(basedOnEl, 'val') : null;
      const rPr = getDirectChild(st, 'rPr');
      const flags = readRPrFlags(rPr);
      raw[id] = { basedOn, ...flags };
    }

    function resolve(id, depth = 0) {
      if (!id || !raw[id] || depth > 10) return { bold: false, font: null, szPt: null };
      if (map[id]) return map[id];
      const cur = raw[id];
      const parent = cur.basedOn ? resolve(cur.basedOn, depth + 1) : { bold: false, font: null, szPt: null };
      const res = {
        bold: cur.bold !== null ? cur.bold : parent.bold,
        font: cur.font || parent.font,
        szPt: cur.szPt || parent.szPt,
      };
      map[id] = res;
      return res;
    }

    Object.keys(raw).forEach((id) => resolve(id));
    return map;
  }

  function getRunEffectiveFormat(rEl, pStyleInfo, stylesMap, mode) {
    const rPr = getDirectChild(rEl, 'rPr');
    const rFlags = readRPrFlags(rPr);

    let rStyleInfo = { bold: false, font: null, szPt: null };
    if (rPr) {
      const rStyleEl = getDirectChild(rPr, 'rStyle');
      const rStyleId = rStyleEl ? getWAttr(rStyleEl, 'val') : null;
      if (rStyleId && stylesMap[rStyleId]) rStyleInfo = stylesMap[rStyleId];
    }

    const font = rFlags.font || rStyleInfo.font || pStyleInfo.font || '';
    const szPt = rFlags.szPt || rStyleInfo.szPt || pStyleInfo.szPt || 12;

    let isBold =
      rFlags.bold !== null
        ? rFlags.bold
        : rStyleInfo.bold || pStyleInfo.bold || false;

    if ((mode === 'sakal2uni' || mode === 'sakal2shree') && SAKAL_BOLD_FONT_RE.test(font)) {
      isBold = true;
    }
    if (mode === 'shree2sakal' && SHREE_BOLD_FONT_RE.test(font)) {
      isBold = true;
    }

    return { isBold, font, szPt };
  }

  function isSimpleTextRun(rEl) {
    if (!rEl || !rEl.childNodes) return false;
    let hasText = false;
    for (let i = 0; i < rEl.childNodes.length; i++) {
      const n = rEl.childNodes[i];
      if (n.nodeType !== 1) continue;
      const ln = n.localName || n.nodeName.replace(/^w:/, '');
      if (ln === 'rPr') continue;
      if (ln === 't') {
        hasText = true;
        continue;
      }
      return false;
    }
    return hasText;
  }

  function getRunText(rEl) {
    const tNodes = getDirectChildren(rEl, 't');
    let s = '';
    for (let i = 0; i < tNodes.length; i++) {
      s += tNodes[i].textContent || '';
    }
    return s;
  }

  function setRunText(doc, rEl, newText) {
    const tNodes = getDirectChildren(rEl, 't');
    if (tNodes.length === 0) {
      const t = doc.createElementNS(W_NS, 'w:t');
      t.setAttributeNS(XML_NS, 'xml:space', 'preserve');
      t.textContent = newText;
      rEl.appendChild(t);
      return;
    }
    tNodes[0].setAttributeNS(XML_NS, 'xml:space', 'preserve');
    tNodes[0].textContent = newText;
    for (let i = 1; i < tNodes.length; i++) {
      rEl.removeChild(tNodes[i]);
    }
  }

  function applyTargetRunStyle(doc, rEl, isBold, cfg) {
    if (!cfg) return;

    let rPr = getDirectChild(rEl, 'rPr');
    if (!rPr) {
      rPr = doc.createElementNS(W_NS, 'w:rPr');
      rEl.insertBefore(rPr, rEl.firstChild);
    }

    const fontName = isBold ? cfg.bold : cfg.reg;
    let rFonts = getDirectChild(rPr, 'rFonts');
    if (!rFonts) {
      rFonts = doc.createElementNS(W_NS, 'w:rFonts');
      rPr.insertBefore(rFonts, rPr.firstChild);
    }
    rFonts.setAttributeNS(W_NS, 'w:ascii', fontName);
    rFonts.setAttributeNS(W_NS, 'w:hAnsi', fontName);
    rFonts.setAttributeNS(W_NS, 'w:cs', fontName);
    rFonts.setAttributeNS(W_NS, 'w:eastAsia', fontName);
    rFonts.removeAttribute('w:asciiTheme');
    rFonts.removeAttribute('w:hAnsiTheme');
    rFonts.removeAttribute('w:cstheme');
    rFonts.removeAttribute('w:eastAsiaTheme');

    const existingB = getDirectChild(rPr, 'b');
    const existingBCs = getDirectChild(rPr, 'bCs');

    if (cfg.useBoldTag) {
      if (isBold) {
        if (!existingB) {
          rPr.appendChild(doc.createElementNS(W_NS, 'w:b'));
        } else {
          existingB.removeAttribute('w:val');
        }
        if (!existingBCs) {
          rPr.appendChild(doc.createElementNS(W_NS, 'w:bCs'));
        } else {
          existingBCs.removeAttribute('w:val');
        }
      }
    } else {
      if (existingB) rPr.removeChild(existingB);
      if (existingBCs) rPr.removeChild(existingBCs);
    }
  }

  function polishUnicodeDevanagari(str) {
    if (!str) return str;
    let s = str;
    s = s.replace(/\u0905\u093E/g, '\u0906');
    s = s.replace(/\u0905\u0947/g, '\u090F');
    s = s.replace(/\u0906\u0947/g, '\u0913');
    s = s.replace(/\u0906\u0948/g, '\u0914');
    s = s.replace(/\u093E\u0947/g, '\u094B');
    s = s.replace(/\u093E\u0948/g, '\u094C');
    s = s.replace(/\u0947\u093E/g, '\u094B');
    s = s.replace(/\u093E\u0945/g, '\u0949');
    s = s.replace(/\u0902([\u093E-\u094C])/g, '$1\u0902');
    s = s.replace(/([\u093E-\u094C\u0902])\1+/g, '$1');
    return s;
  }

  function scanUnicodeQA(paragraphs) {
    let issues = 0;
    const badMatraRe = /[\u093E-\u094C]{2,}|^[\u093E-\u094D]|\s[\u093E-\u094D]/;
    for (let i = 0; i < paragraphs.length; i++) {
      const p = paragraphs[i];
      if (p && badMatraRe.test(p)) issues++;
    }
    return issues;
  }

  function mergeAdjacentRunsInParagraph(pEl, pStyleInfo, stylesMap, mode) {
    const children = Array.from(pEl.childNodes);
    let prevRun = null;
    let prevFmt = null;

    for (let i = 0; i < children.length; i++) {
      const node = children[i];
      if (node.nodeType !== 1) continue;
      const ln = node.localName || node.nodeName.replace(/^w:/, '');
      if (ln !== 'r' || !isSimpleTextRun(node)) {
        prevRun = null;
        prevFmt = null;
        continue;
      }

      const fmt = getRunEffectiveFormat(node, pStyleInfo, stylesMap, mode);
      if (prevRun && prevFmt && prevFmt.isBold === fmt.isBold && prevFmt.szPt === fmt.szPt) {
        const combined = getRunText(prevRun) + getRunText(node);
        setRunText(pEl.ownerDocument, prevRun, combined);
        pEl.removeChild(node);
      } else {
        prevRun = node;
        prevFmt = fmt;
      }
    }
  }

  function getParagraphAlignment(pEl) {
    const pPr = getDirectChild(pEl, 'pPr');
    if (!pPr) return 'left';
    const jc = getDirectChild(pPr, 'jc');
    const val = jc ? getWAttr(jc, 'val') : null;
    if (val === 'center' || val === 'right' || val === 'both' || val === 'justify') return val;
    return 'left';
  }

  async function callWorkerBatch(workerUrl, mode, texts, useKhuna, localConverter) {
    if (typeof localConverter === 'function') {
      let totalKhunaHits = 0;
      const results = texts.map((t) => {
        const r = localConverter(t, mode, useKhuna);
        totalKhunaHits += r.khunaHits || 0;
        return r.text;
      });
      return { results, totalKhunaHits };
    }

    const endpoint = workerUrl.replace(/\/+$/, '') + '/convert';
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode, texts, useKhuna }),
    });
    if (!resp.ok) {
      const msg = await resp.text().catch(() => resp.statusText);
      throw new Error(`Worker HTTP ${resp.status}: ${msg}`);
    }
    const data = await resp.json();
    if (!data.ok || !Array.isArray(data.results)) {
      throw new Error(data.error || 'Invalid Worker response');
    }
    return { results: data.results, totalKhunaHits: data.totalKhunaHits || 0 };
  }

  async function convertDocxFile(fileInput, options) {
    const mode = options.mode;
    const workerUrl = options.workerUrl || '';
    const useKhuna = options.useKhuna !== false;
    const sakalFontProfile = options.sakalFontProfile || 'windows';
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};
    const localConverter = options.localConverter || null;

    const targetCfg = getTargetFontConfig(mode, sakalFontProfile);
    if (!targetCfg) {
      throw new Error(`अवैध कन्व्हर्जन मोड: ${mode}`);
    }
    if (!localConverter && !workerUrl) {
      throw new Error('कृपया सेटिंग्जमध्ये Cloudflare Worker URL टाका.');
    }

    onProgress(5, 'DOCX फाईल उघडत आहे...');
    const zip = await JSZip.loadAsync(fileInput);

    const stylesFile = zip.file('word/styles.xml');
    const stylesXml = stylesFile ? await stylesFile.async('string') : null;
    const stylesMap = parseStylesXml(stylesXml);

    const xmlPartNames = Object.keys(zip.files).filter((name) =>
      /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/i.test(name)
    );
    if (!xmlPartNames.includes('word/document.xml')) {
      throw new Error('वैध DOCX फाईल नाही (word/document.xml सापडली नाही).');
    }

    const parser = new DOMParser();
    const serializer = new XMLSerializer();

    const parsedParts = [];
    const runTargets = [];

    onProgress(15, 'परिच्छेद आणि फॉन्ट रचना तपासत आहे...');
    for (let pIdx = 0; pIdx < xmlPartNames.length; pIdx++) {
      const partName = xmlPartNames[pIdx];
      const xmlStr = await zip.file(partName).async('string');
      const doc = parser.parseFromString(xmlStr, 'application/xml');
      const paragraphs = doc.getElementsByTagNameNS(W_NS, 'p');

      for (let i = 0; i < paragraphs.length; i++) {
        const pEl = paragraphs[i];
        const pPr = getDirectChild(pEl, 'pPr');
        const pStyleEl = pPr ? getDirectChild(pPr, 'pStyle') : null;
        const pStyleId = pStyleEl ? getWAttr(pStyleEl, 'val') : null;
        const pStyleInfo = (pStyleId && stylesMap[pStyleId]) || { bold: false, font: null, szPt: 12 };

        mergeAdjacentRunsInParagraph(pEl, pStyleInfo, stylesMap, mode);

        const runs = pEl.getElementsByTagNameNS(W_NS, 'r');
        for (let r = 0; r < runs.length; r++) {
          const rEl = runs[r];
          const text = getRunText(rEl);
          if (!text || !text.trim()) continue;
          const fmt = getRunEffectiveFormat(rEl, pStyleInfo, stylesMap, mode);
          runTargets.push({ doc, rEl, isBold: fmt.isBold, szPt: fmt.szPt, text, partName });
        }
      }

      parsedParts.push({ partName, doc });
    }

    const BATCH_SIZE = 250;
    let totalKhunaHits = 0;
    const totalRuns = runTargets.length;

    for (let start = 0; start < totalRuns; start += BATCH_SIZE) {
      const slice = runTargets.slice(start, start + BATCH_SIZE);
      const texts = slice.map((item) => item.text);
      const pct = 20 + Math.round((start / Math.max(1, totalRuns)) * 60);
      onProgress(pct, `रूपांतरण सुरू आहे (${Math.min(start + BATCH_SIZE, totalRuns)} / ${totalRuns} तुकडे)...`);

      const { results, totalKhunaHits: batchKhuna } = await callWorkerBatch(
        workerUrl,
        mode,
        texts,
        useKhuna,
        localConverter
      );
      totalKhunaHits += batchKhuna;

      for (let i = 0; i < slice.length; i++) {
        const item = slice[i];
        let converted = results[i] !== undefined ? results[i] : item.text;
        if (mode === 'sakal2uni') {
          converted = polishUnicodeDevanagari(converted);
        }
        setRunText(item.doc, item.rEl, converted);
        applyTargetRunStyle(item.doc, item.rEl, item.isBold, targetCfg);
      }
    }

    onProgress(85, 'अंतिम तपासणी आणि DOCX पॅकेजिंग...');
    const isSakalOutput = mode === 'uni2sakal' || mode === 'shree2sakal';
    const pdfParagraphs = [];
    const qaParagraphTexts = [];
    let boldRunsCount = 0;
    let regRunsCount = 0;

    runTargets.forEach((rt) => {
      if (rt.isBold) boldRunsCount++;
      else regRunsCount++;
    });

    const docPart = parsedParts.find((p) => p.partName === 'word/document.xml');
    if (docPart) {
      const bodyParas = docPart.doc.getElementsByTagNameNS(W_NS, 'p');
      for (let i = 0; i < bodyParas.length; i++) {
        const pEl = bodyParas[i];
        const align = getParagraphAlignment(pEl);
        const runs = pEl.getElementsByTagNameNS(W_NS, 'r');
        const pRuns = [];
        let fullPText = '';
        let maxSz = 12;

        for (let r = 0; r < runs.length; r++) {
          const rEl = runs[r];
          const txt = getRunText(rEl);
          if (!txt) continue;
          fullPText += txt;
          if (isSakalOutput) {
            const rPr = getDirectChild(rEl, 'rPr');
            const flags = readRPrFlags(rPr);
            const isBold = flags.font && SAKAL_BOLD_FONT_RE.test(flags.font) ? true : Boolean(flags.bold);
            if (flags.szPt && flags.szPt > maxSz) maxSz = flags.szPt;
            pRuns.push({ text: txt, bold: isBold });
          }
        }

        if (mode === 'sakal2uni' && fullPText.trim()) {
          qaParagraphTexts.push(fullPText);
        }
        if (isSakalOutput) {
          pdfParagraphs.push({ align, fontSizePt: maxSz, runs: pRuns });
        }
      }
    }

    for (let i = 0; i < parsedParts.length; i++) {
      const part = parsedParts[i];
      const xmlOut = serializer.serializeToString(part.doc);
      zip.file(part.partName, xmlOut);
    }

    const outBlob = await zip.generateAsync({
      type: typeof Blob !== 'undefined' ? 'blob' : 'uint8array',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    });

    const qaIssues = mode === 'sakal2uni' ? scanUnicodeQA(qaParagraphTexts) : 0;
    const qaCleanPct =
      qaParagraphTexts.length > 0
        ? Math.max(0, Math.round(((qaParagraphTexts.length - qaIssues) / qaParagraphTexts.length) * 100))
        : 100;

    onProgress(100, 'रूपांतरण पूर्ण झाले!');

    return {
      blob: outBlob,
      mode,
      isSakalOutput,
      pdfParagraphs,
      stats: {
        totalRuns,
        regRunsCount,
        boldRunsCount,
        totalKhunaHits,
        qaIssues,
        qaCleanPct,
        paragraphsCount: docPart ? docPart.doc.getElementsByTagNameNS(W_NS, 'p').length : 0,
      },
    };
  }

  const api = {
    convertDocxFile,
    polishUnicodeDevanagari,
    SAKAL_FONT_RE,
    SAKAL_BOLD_FONT_RE,
    getTargetFontConfig,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.SakalDocxEngine = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
