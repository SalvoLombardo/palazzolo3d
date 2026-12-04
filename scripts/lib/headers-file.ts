/**
 * Lettura del file `_headers` (formato Cloudflare/Netlify) e calcolo degli header da
 * applicare a un percorso.
 *
 * Perché esiste: gli header di sicurezza (CSP, HSTS…) sono definiti in un unico file
 * versionato, `public/_headers`, che l'hosting applica in produzione. Per verificarli in
 * locale e in CI, il nostro piccolo server di test (`scripts/serve-dist.ts`) deve applicare
 * le STESSE regole: questo modulo è quell'interpretazione, testata in headers-file.test.ts.
 *
 * Formato supportato (sottoinsieme sufficiente per noi):
 *
 *   # commento
 *   /percorso/*            ← riga non indentata: pattern di URL (`*` = qualsiasi sequenza)
 *     Nome-Header: valore  ← righe indentate: header da aggiungere
 *     ! Nome-Header        ← "stacca" un header messo da una regola PRECEDENTE (Cloudflare)
 */

export interface HeaderRule {
  pattern: string;
  headers: [name: string, value: string][];
  /** Header da togliere, se messi da regole precedenti nel file. */
  detach: string[];
}

export function parseHeadersFile(text: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  let current: HeaderRule | undefined;

  text.split(/\r?\n/).forEach((line, index) => {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) return;

    const isIndented = /^\s/.test(line);
    if (!isIndented) {
      current = { pattern: trimmed, headers: [], detach: [] };
      rules.push(current);
      return;
    }

    if (current === undefined) {
      throw new Error(`_headers line ${index + 1}: header without a URL pattern`);
    }
    if (trimmed.startsWith('!')) {
      current.detach.push(trimmed.slice(1).trim());
      return;
    }
    const separator = trimmed.indexOf(':');
    if (separator <= 0) {
      throw new Error(`_headers line ${index + 1}: expected "Name: value", got "${trimmed}"`);
    }
    current.headers.push([trimmed.slice(0, separator).trim(), trimmed.slice(separator + 1).trim()]);
  });

  return rules;
}

/** Converte un pattern con `*` in un'espressione regolare ancorata. */
function patternToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`);
}

/**
 * Header da applicare a `pathname`: tutte le regole che corrispondono, nell'ordine del
 * file. Se lo stesso header compare in più regole i valori vengono uniti con ", ",
 * come fa Cloudflare. Un `! Nome` toglie l'header accumulato fin lì dalle regole precedenti:
 * è così che una regola specifica sostituisce (invece di sommare) un header globale.
 */
export function headersFor(rules: HeaderRule[], pathname: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const rule of rules) {
    if (!patternToRegExp(rule.pattern).test(pathname)) continue;
    for (const name of rule.detach) result.delete(name.toLowerCase());
    for (const [name, value] of rule.headers) {
      const key = name.toLowerCase();
      const previous = result.get(key);
      result.set(key, previous === undefined ? value : `${previous}, ${value}`);
    }
  }
  return result;
}
