export const MAX_AMAZON_ONELINK_LENGTH = 4000;

export interface ParsedAmazonScriptTag {
  src?: string;
  inlineCode?: string;
  async?: boolean;
  defer?: boolean;
  type?: string;
  crossOrigin?: string;
  referrerPolicy?: string;
  charset?: string;
  id?: string;
}

export interface AmazonOneLinkValidationResult {
  valid: boolean;
  scripts: ParsedAmazonScriptTag[];
  normalizedHtml: string;
  error?: string;
}

const ALLOWED_HOST_SUFFIXES = [
  'associates-amazon.com',
  'amazon-adsystem.com',
  'assoc-amazon.com',
  'assoc-amazon.co.uk',
  'assoc-amazon.ca',
  'assoc-amazon.de',
  'assoc-amazon.fr',
  'assoc-amazon.it',
  'assoc-amazon.es',
  'assoc-amazon.co.jp',
  'assoc-amazon.in',
  'ssl-images-amazon.com',
  'media-amazon.com',
  'amazon.com',
  'amazon.co.uk',
  'amazon.ca',
  'amazon.com.au',
  'amazon.de',
  'amazon.fr',
  'amazon.it',
  'amazon.es',
  'amazon.co.jp',
  'amazon.in',
  'amazon.com.br',
  'amazon.com.mx',
  'amazon.ae',
  'amazon.sa',
  'amazon.sg',
  'amazon.nl',
  'amazon.se',
  'amazon.pl',
];

const DANGEROUS_INLINE_PATTERNS: RegExp[] = [
  /<\/\s*script/i,
  /\bdocument\s*\.\s*cookie\b/i,
  /\b(?:localStorage|sessionStorage|indexedDB)\b/i,
  /\beval\s*\(/i,
  /\bnew\s+Function\s*\(/i,
  /\bFunction\s*\(/i,
  /\b(?:XMLHttpRequest|WebSocket|EventSource)\b/i,
  /\bfetch\s*\(/i,
  /\bnavigator\s*\.\s*sendBeacon\b/i,
  /\bimport\s*\(/i,
  /\bwindow\s*\.\s*location\s*=/i,
  /\blocation\s*\.\s*(?:replace|assign|href\s*=)/i,
  /\bdocument\s*\.\s*write/i,
  /\binnerHTML\b/i,
  /\bouterHTML\b/i,
];

function isAllowedAmazonHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.+$/, '');
  if (!host) return false;
  return ALLOWED_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
}

function normalizeAmazonScriptUrl(rawUrl: string): string | null {
  let candidate = String(rawUrl || '').trim();
  if (!candidate) return null;
  if (candidate.startsWith('//')) {
    candidate = `https:${candidate}`;
  }
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }
  if (!isAllowedAmazonHost(parsed.hostname)) {
    return null;
  }
  parsed.protocol = 'https:';
  return parsed.toString();
}

function decodeBasicHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function escapeHtmlAttr(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function sanitizeSafeToken(raw: string, allowedPattern: RegExp, maxLen = 64): string | undefined {
  const v = String(raw || '').trim();
  if (!v || v.length > maxLen) return undefined;
  return allowedPattern.test(v) ? v : undefined;
}

function parseAttributes(attrText: string): Record<string, string | boolean> {
  const attrs: Record<string, string | boolean> = {};
  const attrRe = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = attrRe.exec(attrText)) !== null) {
    const key = match[1].toLowerCase();
    const val = match[2] ?? match[3] ?? match[4];
    attrs[key] = val === undefined ? true : decodeBasicHtmlEntities(val);
  }
  return attrs;
}

function isSafeAmazonInlineCode(code: string): { ok: boolean; error?: string } {
  const trimmed = code.trim();
  if (!trimmed) return { ok: false, error: 'Empty inline script block.' };

  for (const pattern of DANGEROUS_INLINE_PATTERNS) {
    if (pattern.test(trimmed)) {
      return {
        ok: false,
        error: 'Inline OneLink script contains disallowed JavaScript calls.',
      };
    }
  }

  // Allow pure Amazon OneLink/OneJS variable assignment blocks (`amzn_assoc_* = ...;`).
  const statements = trimmed
    .split(/;|\r?\n/)
    .map((s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '').trim())
    .filter(Boolean);

  if (statements.length === 0) {
    return { ok: false, error: 'Inline script has no valid Amazon OneLink statements.' };
  }

  const assignmentRe =
    /^(?:(?:var|let|const)\s+)?(?:window\.)?amzn_assoc_[a-zA-Z0-9_]+\s*=\s*(?:"[^"\\]*(?:\\.[^"\\]*)*"|'[^'\\]*(?:\\.[^'\\]*)*'|-?\d+(?:\.\d+)?|true|false|null)$/;

  const allAssignments = statements.every((stmt) => assignmentRe.test(stmt));
  if (!allAssignments) {
    return {
      ok: false,
      error:
        'Only official Amazon OneLink <script src="..."> tags (amazon-adsystem.com / associates-amazon.com) and amzn_assoc_* configuration variables are allowed.',
    };
  }

  return { ok: true };
}

function buildNormalizedScriptTag(script: ParsedAmazonScriptTag): string {
  const attrs: string[] = ['data-alif-onelink="true"'];
  if (script.id) attrs.push(`id="${escapeHtmlAttr(script.id)}"`);
  if (script.type) attrs.push(`type="${escapeHtmlAttr(script.type)}"`);
  if (script.async) attrs.push('async');
  if (script.defer) attrs.push('defer');
  if (script.crossOrigin) attrs.push(`crossorigin="${escapeHtmlAttr(script.crossOrigin)}"`);
  if (script.referrerPolicy) attrs.push(`referrerpolicy="${escapeHtmlAttr(script.referrerPolicy)}"`);
  if (script.charset) attrs.push(`charset="${escapeHtmlAttr(script.charset)}"`);
  if (script.src) {
    attrs.push(`src="${escapeHtmlAttr(script.src)}"`);
    return `<script ${attrs.join(' ')}></script>`;
  }
  const safeInline = String(script.inlineCode || '').replace(/<\/script/gi, '<\\/script');
  return `<script ${attrs.join(' ')}>${safeInline}</script>`;
}

/**
 * Parses and strictly validates an Amazon OneLink / OneTag JavaScript snippet.
 * - Accepts standard Amazon <script src="https://z-na.associates-amazon.com/onetag/v2?..."></script>
 * - Accepts Amazon OneJS <script src="//z-na.amazon-adsystem.com/widgets/onejs?..."></script>
 * - Accepts amzn_assoc_* inline config <script> blocks paired with an external Amazon script
 * - Accepts a bare Amazon OneLink script URL (https://... or //...)
 * - Rejects non-Amazon script hosts, non-script HTML tags, and arbitrary inline JavaScript.
 */
export function parseAmazonOneLinkSnippet(rawInput?: string): AmazonOneLinkValidationResult {
  const raw = String(rawInput || '').trim();
  if (!raw) {
    return { valid: true, scripts: [], normalizedHtml: '' };
  }
  if (raw.length > MAX_AMAZON_ONELINK_LENGTH) {
    return {
      valid: false,
      scripts: [],
      normalizedHtml: '',
      error: `Amazon OneLink code must be under ${MAX_AMAZON_ONELINK_LENGTH} characters.`,
    };
  }

  // Case 1: Bare script URL (e.g. //z-na.associates-amazon.com/onetag/v2?...)
  if (/^(?:https?:)?\/\/[^\s<>'"]+$/i.test(raw)) {
    const normalizedUrl = normalizeAmazonScriptUrl(raw);
    if (!normalizedUrl) {
      return {
        valid: false,
        scripts: [],
        normalizedHtml: '',
        error: 'URL must be an official Amazon Associates/OneLink domain (e.g. associates-amazon.com or amazon-adsystem.com).',
      };
    }
    const script: ParsedAmazonScriptTag = { src: normalizedUrl, async: true };
    return {
      valid: true,
      scripts: [script],
      normalizedHtml: buildNormalizedScriptTag(script),
    };
  }

  // Case 2: Standard HTML <script ...>...</script> snippet(s)
  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
  const scripts: ParsedAmazonScriptTag[] = [];
  const leftovers: string[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = scriptRe.exec(raw)) !== null) {
    const between = raw.slice(lastIndex, match.index).replace(/<!--[\s\S]*?-->/g, '').trim();
    if (between) leftovers.push(between);
    lastIndex = scriptRe.lastIndex;

    const attrs = parseAttributes(match[1] || '');
    const body = (match[2] || '').trim();

    if (typeof attrs.src === 'string' && attrs.src.trim()) {
      const normalizedUrl = normalizeAmazonScriptUrl(attrs.src);
      if (!normalizedUrl) {
        return {
          valid: false,
          scripts: [],
          normalizedHtml: '',
          error:
            'Only official Amazon OneLink script sources (associates-amazon.com, amazon-adsystem.com, assoc-amazon.*, amazon.*) are allowed.',
        };
      }
      scripts.push({
        src: normalizedUrl,
        async: Boolean(attrs.async),
        defer: Boolean(attrs.defer),
        type:
          typeof attrs.type === 'string'
            ? sanitizeSafeToken(attrs.type, /^(?:text|application)\/(?:javascript|ecmascript)$/i, 40)
            : undefined,
        crossOrigin:
          typeof attrs.crossorigin === 'string'
            ? sanitizeSafeToken(attrs.crossorigin, /^(?:anonymous|use-credentials)$/i, 20)
            : undefined,
        referrerPolicy:
          typeof attrs.referrerpolicy === 'string'
            ? sanitizeSafeToken(
                attrs.referrerpolicy,
                /^(?:no-referrer|no-referrer-when-downgrade|origin|origin-when-cross-origin|same-origin|strict-origin|strict-origin-when-cross-origin|unsafe-url)$/i,
                40
              )
            : undefined,
        charset:
          typeof attrs.charset === 'string'
            ? sanitizeSafeToken(attrs.charset, /^[a-zA-Z0-9_-]+$/, 20)
            : undefined,
        id:
          typeof attrs.id === 'string'
            ? sanitizeSafeToken(attrs.id, /^[a-zA-Z0-9_-]+$/, 80)
            : undefined,
      });
    } else if (body) {
      const check = isSafeAmazonInlineCode(body);
      if (!check.ok) {
        return {
          valid: false,
          scripts: [],
          normalizedHtml: '',
          error: check.error,
        };
      }
      scripts.push({
        inlineCode: body,
        type:
          typeof attrs.type === 'string'
            ? sanitizeSafeToken(attrs.type, /^(?:text|application)\/(?:javascript|ecmascript)$/i, 40)
            : undefined,
        id:
          typeof attrs.id === 'string'
            ? sanitizeSafeToken(attrs.id, /^[a-zA-Z0-9_-]+$/, 80)
            : undefined,
      });
    }
  }

  const trailing = raw.slice(lastIndex).replace(/<!--[\s\S]*?-->/g, '').trim();
  if (trailing) leftovers.push(trailing);

  if (scripts.length === 0) {
    // Allow raw amzn_assoc_* assignments without <script> wrapper
    if (!/[<>]/.test(raw)) {
      const check = isSafeAmazonInlineCode(raw);
      if (check.ok) {
        const script: ParsedAmazonScriptTag = { inlineCode: raw };
        return {
          valid: true,
          scripts: [script],
          normalizedHtml: buildNormalizedScriptTag(script),
        };
      }
    }
    return {
      valid: false,
      scripts: [],
      normalizedHtml: '',
      error:
        'Paste your official Amazon OneLink <script> code (for example from Amazon Associates OneLink / OneTag).',
    };
  }

  if (leftovers.length > 0) {
    return {
      valid: false,
      scripts: [],
      normalizedHtml: '',
      error: 'Only <script> tags are allowed in the Amazon OneLink header code field.',
    };
  }

  if (scripts.length > 6) {
    return {
      valid: false,
      scripts: [],
      normalizedHtml: '',
      error: 'A maximum of 6 <script> tags are allowed in the Amazon OneLink header field.',
    };
  }

  return {
    valid: true,
    scripts,
    normalizedHtml: scripts.map(buildNormalizedScriptTag).join('\n    '),
  };
}

/**
 * Returns normalized HTML `<script data-alif-onelink="true">` tags safe for SSR `<head>` injection,
 * or an empty string if unset or invalid.
 */
export function buildSafeAmazonOneLinkHeadHtml(rawInput?: string): string {
  const result = parseAmazonOneLinkSnippet(rawInput);
  if (!result.valid || !result.normalizedHtml) return '';
  return result.normalizedHtml;
}
