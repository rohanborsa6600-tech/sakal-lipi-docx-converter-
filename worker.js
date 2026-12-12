/**
 * Sakal Lipi (KINLOC1041 + Sanketik Khuna) <-> Unicode <-> SHREE-DEV7-0708
 * Cloudflare Worker Conversion Engine (v1.0.0)
 * MADE BY ADX
 */

import SAKAL_DATA from './sakal_data.json';

const WORKER_VERSION = '1.0.0';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

// ============================================================================
// 1. SAKAL LIPI (KINLOC1041 + SANKETIK KHUNA) ENGINE
// ============================================================================

const DEV_TO_1041 = SAKAL_DATA.dev_to_1041;
const DEV_KEYS_SORTED = Object.keys(DEV_TO_1041).sort((a, b) => b.length - a.length);

const MAP_1041 = SAKAL_DATA.map_1041;
const MAP_1041_KEYS = Object.keys(MAP_1041).sort((a, b) => b.length - a.length);

const KHUNA_TO_UNI = SAKAL_DATA.khuna_to_uni;
const KHUNA_KEYS_SORTED = Object.keys(KHUNA_TO_UNI).sort((a, b) => b.length - a.length);

const UNI_TO_KHUNA = SAKAL_DATA.uni_to_khuna;
const MULTI_WORD_KHUNA = Object.keys(UNI_TO_KHUNA)
  .filter((k) => k.includes(' '))
  .sort((a, b) => b.length - a.length);

// Safe Unicode escape ranges (prevents Safari/Cloudflare copy-paste regex corruption)
const DEVA_CONS_CLASS = '[\\u0915-\\u0939\\u0958-\\u095F\\u0933]';
const DEVA_MATRA_CLASS = '[\\u093E-\\u094C\\u094E\\u094F\\u0943\\u0944]';

const RE_REPHA_ENCODE = new RegExp(
  '\\u0930\\u094D((?:' + DEVA_CONS_CLASS + '\\u094D)*' + DEVA_CONS_CLASS + '(?:' + DEVA_MATRA_CLASS + ')*)(\\u0902?)',
  'g'
);
const RE_SHORT_I_ENCODE = new RegExp(
  '((?:' + DEVA_CONS_CLASS + '\\u094D)*' + DEVA_CONS_CLASS + ')\\u093F',
  'g'
);
const RE_SHORT_I_DECODE = new RegExp(
  '\\u093F((?:' + DEVA_CONS_CLASS + '\\u094D)*' + DEVA_CONS_CLASS + ')',
  'g'
);
const RE_REPHA_DECODE = new RegExp(
  '((?:' + DEVA_CONS_CLASS + '\\u094D)*' + DEVA_CONS_CLASS + '(?:' + DEVA_MATRA_CLASS + ')*)(?:REPHA)(\\u0902?)',
  'g'
);

function fixDevanagari(s) {
  let out = s;
  out = out.replace(RE_SHORT_I_DECODE, '$1\u093F');
  out = out.replace(RE_REPHA_DECODE, '\u0930\u094D$1$2');
  out = out.replace(/REPHA/g, '\u0930\u094D');
  return out.replace(/[$+>]/g, '');
}

function encodeDevanagariWordToSakal(word) {
  let w = word;
  w = w.replace(RE_REPHA_ENCODE, '$1\uE001$2');
  w = w.replace(RE_SHORT_I_ENCODE, '\uE002$1');

  let out = '';
  let i = 0;
  while (i < w.length) {
    if (w[i] === '\uE001') {
      out += '¡';
      i++;
      continue;
    }
    if (w[i] === '\uE002') {
      out += 'w';
      i++;
      continue;
    }
    let matched = false;
    for (let j = 0; j < DEV_KEYS_SORTED.length; j++) {
      const k = DEV_KEYS_SORTED[j];
      if (w.startsWith(k, i)) {
        out += DEV_TO_1041[k];
        i += k.length;
        matched = true;
        break;
      }
    }
    if (!matched) {
      out += w[i];
      i++;
    }
  }
  return out;
}

function unicodeToSakal(text, useKhuna = true) {
  if (!text) return { text: '', khunaHits: 0 };

  let working = text;
  const phrasePlaceholders = [];
  let khunaHits = 0;

  if (useKhuna) {
    for (let idx = 0; idx < MULTI_WORD_KHUNA.length; idx++) {
      const phrase = MULTI_WORD_KHUNA[idx];
      if (working.includes(phrase)) {
        const token = `\uE010${idx}\uE011`;
        phrasePlaceholders.push({ token, code: UNI_TO_KHUNA[phrase] });
        working = working.split(phrase).join(token);
      }
    }
  }

  const tokens = working.split(/(\s+)/);
  const outParts = [];

  for (let t = 0; t < tokens.length; t++) {
    const tok = tokens[t];
    if (!tok) continue;
    if (/^\s+$/.test(tok)) {
      outParts.push(tok);
      continue;
    }

    if (tok.startsWith('\uE010') && tok.endsWith('\uE011')) {
      const item = phrasePlaceholders.find((p) => p.token === tok);
      if (item) {
        outParts.push(item.code);
        khunaHits++;
        continue;
      }
    }

    const m = tok.match(/^([.,?!:;"'()\[\]\u0964\u0965]*)(.*?)([.,?!:;"'()\[\]\u0964\u0965]*)$/);
    const lead = m ? m[1] : '';
    const core = m ? m[2] : tok;
    const trail = m ? m[3] : '';

    const encLead = lead ? encodeDevanagariWordToSakal(lead) : '';
    const encTrail = trail ? encodeDevanagariWordToSakal(trail) : '';

    if (useKhuna && core && Object.prototype.hasOwnProperty.call(UNI_TO_KHUNA, core)) {
      outParts.push(encLead + UNI_TO_KHUNA[core] + encTrail);
      khunaHits++;
    } else if (core) {
      outParts.push(encLead + encodeDevanagariWordToSakal(core) + encTrail);
    } else {
      outParts.push(encLead + encTrail);
    }
  }

  return { text: outParts.join(''), khunaHits };
}

function sakalToUnicode(text) {
  if (!text) return { text: '', khunaHits: 0 };

  let working = text.replace(/(\S);(\S)/g, '$1;;$2');
  const tokens = working.split(/(\s+)/);
  const outParts = [];
  let khunaHits = 0;

  for (let t = 0; t < tokens.length; t++) {
    const tok = tokens[t];
    if (!tok) continue;
    if (/^\s+$/.test(tok)) {
      outParts.push(tok);
      continue;
    }

    if (Object.prototype.hasOwnProperty.call(KHUNA_TO_UNI, tok)) {
      outParts.push(KHUNA_TO_UNI[tok]);
      khunaHits++;
      continue;
    }

    let sub = tok;
    for (let j = 0; j < KHUNA_KEYS_SORTED.length; j++) {
      const k = KHUNA_KEYS_SORTED[j];
      if (sub.includes(k)) {
        sub = sub.split(k).join(` ${KHUNA_TO_UNI[k]} `);
        khunaHits++;
      }
    }

    sub = sub.replace(/[;÷]/g, ' ');
    const decodedWords = sub
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => {
        if (/^[\u0900-\u097F]+$/.test(w)) return w;
        let out = '';
        let i = 0;
        while (i < w.length) {
          let found = false;
          for (let j = 0; j < MAP_1041_KEYS.length; j++) {
            const k = MAP_1041_KEYS[j];
            if (w.startsWith(k, i)) {
              out += MAP_1041[k];
              i += k.length;
              found = true;
              break;
            }
          }
          if (!found) {
            out += w[i];
            i++;
          }
        }
        return fixDevanagari(out).replace(/&&/g, '\u0965').replace(/&/g, '\u0964');
      });

    outParts.push(decodedWords.join(' '));
  }

  return { text: outParts.join(''), khunaHits };
}

// ============================================================================
// 2. SHREE-DEV7-0708 <-> UNICODE MARATHI ENGINE
// ============================================================================

const SHREE7_TO_UNI_MAP = {
  'Am¡': '\u0914', 'Amo': '\u0913', 'AmM': '\u0911', 'Am': '\u0906',
  'Eo': '\u0910',  'B©': '\u0908',  'D$': '\u090A',  'F$': '\u090B',
  'm¡': '\u094C',  'mo': '\u094B',  'mM': '\u0949',
  'A': '\u0905',   'B': '\u0907',   'C': '\u0909',   'D': '\u090A',
  'E': '\u090F',   'F': '\u090B',
  'H$': '\u0915',  'H': '\u0915',   '³': '\u0915\u094D',
  '»m': '\u0916',  'I': '\u0916',   '»': '\u0916\u094D',
  '½m': '\u0917',  'J': '\u0917',   '½': '\u0917\u094D',
  '¿m': '\u0918',  'K': '\u0918',   '¿': '\u0918\u094D',
  'L': '\u0919',
  'Àm': '\u091A',  'M': '\u091A',   'À': '\u091A\u094D',
  'N': '\u091B',
  'Ám': '\u091C',  'O': '\u091C',   'Á': '\u091C\u094D',
  'Âm': '\u091D',  'P': '\u091D',   'Â': '\u091D\u094D',
  'Q': '\u091F',   'R': '\u0920',   'S': '\u0921',   'T': '\u0922',
  'Êm': '\u0923',  'U': '\u0923',   'Ê': '\u0923\u094D',
  'Ëm': '\u0924',  'V': '\u0924',   'Ë': '\u0924\u094D',
  'Ïm': '\u0925',  'W': '\u0925',   'Ï': '\u0925\u094D',
  'X': '\u0926',
  'Üm': '\u0927',  'Y': '\u0927',   'Ü': '\u0927\u094D',
  'Ým': '\u0928',  'Z': '\u0928',   'Ý': '\u0928\u094D',
  'ßm': '\u092A',  'n': '\u092A',   'ß': '\u092A\u094D',
  '’$': '\u092B',  '\\$': '\u092B', '’': '\u092B\u094D',
  'ãm': '\u092C',  '~': '\u092C',   'ã': '\u092C\u094D',
  'äm': '\u092D',  '^': '\u092D',   'ä': '\u092D\u094D',
  'åm': '\u092E',  '_': '\u092E',   'å': '\u092E\u094D',
  'çm': '\u092F',  '¶': '\u092F',   'ç': '\u092F\u094D',
  'a': '\u0930',
  'ëm': '\u0932',  'b': '\u0932',   'ë': '\u0932\u094D',
  'ìm': '\u0935',  'd': '\u0935',   'ì': '\u0935\u094D',
  'ím': '\u0936',  'e': '\u0936',   'í': '\u0936\u094D',
  'îm': '\u0937',  'f': '\u0937',   'î': '\u0937\u094D',
  'ñm': '\u0938',  'g': '\u0938',   'ñ': '\u0938\u094D',
  'h': '\u0939',   'ø': '\u0939\u094D',
  'i': '\u0933',   'ù': '\u0933\u094D',
  'j': '\u0915\u094D\u0937', 'ú': '\u0915\u094D\u0937\u094D',
  'k': '\u091C\u094D\u091E', 'û': '\u091C\u094D\u091E\u094D',
  'l': '\u0936\u094D\u0930',
  'Ì': '\u0924\u094D\u0930', 'Í': '\u0924\u094D\u0930\u094D',
  'Î': '\u0924\u094D\u0924', 'Ð': '\u0926\u094D\u0930', 'Ñ': '\u0926\u0943',
  'Ô': '\u0926\u094D\u0926', 'Õ': '\u0926\u094D\u0927', 'Ù': '\u0926\u094D\u092E',
  'Ú': '\u0926\u094D\u092F', 'Û': '\u0926\u094D\u0935',
  'º$': '\u0915\u094D\u0924', 'º': '\u0915\u094D\u0924',
  'ï': '\u0937\u094D\u091F', 'ð': '\u0937\u094D\u0920', 'ó': '\u0938\u094D\u0924',
  'ü': '\u0936\u094D\u091A', 'œ': '\u0936\u094D\u0935', 'Þ': '\u0928\u094D\u0928',
  'á': '\u092A\u094D\u0924', 'â': '\u092A\u094D\u092A', 'ô': '\u0939\u0943',
  'é': '\u0930\u0942', 'ê': '\u0930\u0941',
  'm': '\u093E', '{': '\u093F', 'r': '\u0940', 'w': '\u0941', 'y': '\u0942',
  '¥': '\u0943', 'o': '\u0947', '¡': '\u0948', '§': '\u0902', '¨': '\u0902',
  '±': '\u0901', '…': '\u0903', '²': '\u094D', '«': '\u094D\u0930', '©': 'REPHA',
  '&&': '\u0965', '&': '\u0964', '|': '\u0964',
  '0': '\u0966', '1': '\u0967', '2': '\u0968', '3': '\u0969', '4': '\u096A',
  '5': '\u096B', '6': '\u096C', '7': '\u096D', '8': '\u096E', '9': '\u096F',
};

const SHREE7_KEYS_SORTED = Object.keys(SHREE7_TO_UNI_MAP).sort((a, b) => b.length - a.length);

const UNI_TO_SHREE7_MAP = {
  '\u0914': 'Am¡', '\u0913': 'Amo', '\u0911': 'AmM', '\u0906': 'Am',
  '\u0910': 'Eo',  '\u0908': 'B©',  '\u090A': 'D$',  '\u090B': 'F$',
  '\u0905': 'A',   '\u0907': 'B',   '\u0909': 'C',   '\u090F': 'E',
  '\u0915\u094D\u0937\u094D': 'ú', '\u091C\u094D\u091E\u094D': 'û', '\u0924\u094D\u0930\u094D': 'Í',
  '\u0915\u094D\u0937': 'j', '\u091C\u094D\u091E': 'k', '\u0936\u094D\u0930': 'l',
  '\u0924\u094D\u0930': 'Ì', '\u0924\u094D\u0924': 'Î', '\u0926\u094D\u0930': 'Ð',
  '\u0926\u0943': 'Ñ', '\u0926\u094D\u0926': 'Ô', '\u0926\u094D\u0927': 'Õ',
  '\u0926\u094D\u092E': 'Ù', '\u0926\u094D\u092F': 'Ú', '\u0926\u094D\u0935': 'Û',
  '\u0915\u094D\u0924': 'º$', '\u0937\u094D\u091F': 'ï', '\u0937\u094D\u0920': 'ð',
  '\u0938\u094D\u0924': 'ó', '\u0936\u094D\u091A': 'ü', '\u0936\u094D\u0935': 'œ',
  '\u0928\u094D\u0928': 'Þ', '\u092A\u094D\u0924': 'á', '\u092A\u094D\u092A': 'â',
  '\u0939\u0943': 'ô', '\u0930\u0942': 'é', '\u0930\u0941': 'ê', '\u094D\u0930': '«',
  '\u0915\u094D': '³', '\u0916\u094D': '»', '\u0917\u094D': '½', '\u0918\u094D': '¿',
  '\u091A\u094D': 'À', '\u091C\u094D': 'Á', '\u091D\u094D': 'Â', '\u0923\u094D': 'Ê',
  '\u0924\u094D': 'Ë', '\u0925\u094D': 'Ï', '\u0927\u094D': 'Ü', '\u0928\u094D': 'Ý',
  '\u092A\u094D': 'ß', '\u092B\u094D': '’', '\u092C\u094D': 'ã', '\u092D\u094D': 'ä',
  '\u092E\u094D': 'å', '\u092F\u094D': 'ç', '\u0932\u094D': 'ë', '\u0935\u094D': 'ì',
  '\u0936\u094D': 'í', '\u0937\u094D': 'î', '\u0938\u094D': 'ñ', '\u0939\u094D': 'ø',
  '\u0933\u094D': 'ù',
  '\u0915': 'H$', '\u0916': 'I',  '\u0917': 'J',  '\u0918': 'K',  '\u0919': 'L',
  '\u091A': 'M',  '\u091B': 'N',  '\u091C': 'O',  '\u091D': 'P',  '\u091F': 'Q',
  '\u0920': 'R',  '\u0921': 'S',  '\u0922': 'T',  '\u0923': 'U',  '\u0924': 'V',
  '\u0925': 'W',  '\u0926': 'X',  '\u0927': 'Y',  '\u0928': 'Z',  '\u092A': 'n',
  '\u092B': '’$', '\u092C': '~',  '\u092D': '^',  '\u092E': '_',  '\u092F': '¶',
  '\u0930': 'a',  '\u0932': 'b',  '\u0935': 'd',  '\u0936': 'e',  '\u0937': 'f',
  '\u0938': 'g',  '\u0939': 'h',  '\u0933': 'i',
  '\u094C': 'm¡', '\u094B': 'mo', '\u0949': 'mM', '\u093E': 'm',
  '\u093F': '{',  '\u0940': 'r',  '\u0941': 'w',  '\u0942': 'y',
  '\u0943': '¥',  '\u0947': 'o',  '\u0948': '¡',  '\u0902': '§',
  '\u0901': '±',  '\u0903': '…',  '\u094D': '²',
  '\u0965': '&&', '\u0964': '&',
  '\u0966': '0', '\u0967': '1', '\u0968': '2', '\u0969': '3', '\u096A': '4',
  '\u096B': '5', '\u096C': '6', '\u096D': '7', '\u096E': '8', '\u096F': '9',
};

const UNI_SHREE7_KEYS_SORTED = Object.keys(UNI_TO_SHREE7_MAP).sort((a, b) => b.length - a.length);

function shree7ToUnicode(text) {
  if (!text) return '';
  let out = '';
  let i = 0;
  while (i < text.length) {
    let found = false;
    for (let j = 0; j < SHREE7_KEYS_SORTED.length; j++) {
      const k = SHREE7_KEYS_SORTED[j];
      if (text.startsWith(k, i)) {
        out += SHREE7_TO_UNI_MAP[k];
        i += k.length;
        found = true;
        break;
      }
    }
    if (!found) {
      out += text[i];
      i++;
    }
  }
  return fixDevanagari(out);
}

function unicodeToShree7(text) {
  if (!text) return '';
  let w = text;
  w = w.replace(RE_REPHA_ENCODE, '$1\uE001$2');
  w = w.replace(RE_SHORT_I_ENCODE, '\uE002$1');

  let out = '';
  let i = 0;
  while (i < w.length) {
    if (w[i] === '\uE001') {
      out += '©';
      i++;
      continue;
    }
    if (w[i] === '\uE002') {
      out += '{';
      i++;
      continue;
    }
    let matched = false;
    for (let j = 0; j < UNI_SHREE7_KEYS_SORTED.length; j++) {
      const k = UNI_SHREE7_KEYS_SORTED[j];
      if (w.startsWith(k, i)) {
        out += UNI_TO_SHREE7_MAP[k];
        i += k.length;
        matched = true;
        break;
      }
    }
    if (!matched) {
      out += w[i];
      i++;
    }
  }
  return out;
}

// ============================================================================
// 3. UNIFIED 4-MODE CONVERSION ROUTER
// ============================================================================

function convertText(text, mode, useKhuna = true) {
  if (!text) return { text: '', khunaHits: 0 };
  switch (mode) {
    case 'sakal2uni':
      return sakalToUnicode(text);
    case 'uni2sakal':
      return unicodeToSakal(text, useKhuna);
    case 'sakal2shree': {
      const step1 = sakalToUnicode(text);
      return { text: unicodeToShree7(step1.text), khunaHits: step1.khunaHits };
    }
    case 'shree2sakal': {
      const uni = shree7ToUnicode(text);
      return unicodeToSakal(uni, useKhuna);
    }
    default:
      throw new Error(`Unsupported mode: ${mode}`);
  }
}

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);

    if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/health')) {
      return new Response(
        JSON.stringify({
          ok: true,
          service: 'sakal-lipi-docx-worker',
          version: WORKER_VERSION,
          khunaCount: Object.keys(UNI_TO_KHUNA).length,
          modes: ['sakal2uni', 'uni2sakal', 'sakal2shree', 'shree2sakal'],
        }),
        { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' } }
      );
    }

    if (request.method === 'POST' && url.pathname === '/convert') {
      try {
        const body = await request.json();
        const mode = body.mode;
        const useKhuna = body.useKhuna !== false;
        const texts = Array.isArray(body.texts) ? body.texts : [String(body.text || '')];

        let totalKhunaHits = 0;
        const results = texts.map((t) => {
          const r = convertText(String(t || ''), mode, useKhuna);
          totalKhunaHits += r.khunaHits;
          return r.text;
        });

        return new Response(
          JSON.stringify({ ok: true, mode, version: WORKER_VERSION, results, totalKhunaHits }),
          { headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' } }
        );
      } catch (err) {
        return new Response(
          JSON.stringify({ ok: false, error: err.message || 'Conversion failed' }),
          { status: 400, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' } }
        );
      }
    }

    return new Response(JSON.stringify({ ok: false, error: 'Not Found' }), {
      status: 404,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
    });
  },
};
