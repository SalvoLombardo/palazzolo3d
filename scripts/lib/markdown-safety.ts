/**
 * Controlli di sicurezza sul corpo Markdown dei contenuti (M4.1.3, ADR-0004, docs/security.md).
 *
 * I testi sono dati non fidati: in futuro arriveranno da redattori esterni o da un CMS.
 * Due regole:
 *
 * - **niente HTML grezzo**. Il Markdown ammette tag HTML, che finirebbero nella pagina così
 *   come sono (`<script>`, `<img onerror=…>`);
 * - **link solo verso `http:`, `https:`, `mailto:`** o percorsi relativi. `javascript:` o
 *   `data:` in un link eseguono codice al clic.
 *
 * Il controllo è volutamente **più severo** del Markdown: segnala ogni `<` seguito da una
 * lettera, `/`, `!` o `?` fuori dal codice, anche quando un renderer lo tratterebbe come testo.
 * Un falso positivo costa a chi scrive un `\<`; un HTML sfuggito costerebbe molto di più. Il
 * rendering (M6) disattiverà comunque l'HTML grezzo: questo controllo è la prima difesa e dà
 * a chi scrive un errore con il numero di riga, invece di un testo che sparisce dalla pagina.
 *
 * Nessuna libreria Markdown: basta riconoscere i blocchi di codice recintati (```` ``` ````,
 * `~~~`), il codice in linea (`` `…` ``), i caratteri preceduti da `\` e gli autolink.
 */

export interface MarkdownProblem {
  /** Riga nel testo ricevuto, da 1. */
  readonly line: number;
  readonly message: string;
}

const SAFE_SCHEMES = new Set(['http', 'https', 'mailto']);

/** Autolink CommonMark: `<https://…>`. Lo schema si controlla a parte. */
const URI_AUTOLINK = /^<([A-Za-z][A-Za-z0-9+.-]{1,31}):[^\s<>]*>/;
const EMAIL_AUTOLINK =
  /^<[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*>/;
/** Inizio di un tag, di un commento (`<!--`), di una dichiarazione o di un'istruzione (`<?`). */
const HTML_START = /^<(?:[A-Za-z]|\/[A-Za-z]|!|\?)/;
/** Recinto di un blocco di codice: al più 3 spazi, poi almeno 3 `` ` `` o `~`. */
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
/** Destinazione di un link in linea: `](destinazione` o `](<destinazione>`. */
const INLINE_LINK = /\]\(\s*<?([^)\s>]*)/g;
/** Definizione di un link a riferimento: `[nome]: destinazione`. */
const REFERENCE_DEFINITION = /^ {0,3}\[[^\]]+\]:\s*<?([^\s>]+)/;

/** Carattere di un'entità numerica; un numero fuori da Unicode non diventa nulla (non lancia). */
const fromCodePoint = (code: number): string =>
  Number.isInteger(code) && code <= 0x10ffff ? String.fromCodePoint(code) : '';

/**
 * Schema di una destinazione, in minuscolo, o `undefined` se è un percorso relativo.
 * Il Markdown decodifica le entità HTML nelle destinazioni: `javascript&#58;` diventa
 * `javascript:`. Per questo si decodificano prima del confronto.
 */
function schemeOf(destination: string): string | undefined {
  const decoded = destination
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) => fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);?/g, (_, dec: string) => fromCodePoint(Number(dec)))
    .replace(/&colon;/gi, ':');
  // Il browser ignora tabulazioni e caratteri di controllo in un URL (`java&#9;script:` funziona):
  // si tolgono anche qui prima di leggere lo schema.
  let compact = '';
  for (const char of decoded) if ((char.codePointAt(0) ?? 0) > 0x20) compact += char;
  return /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(compact)?.[1]?.toLowerCase();
}

function checkDestination(destination: string, line: number, problems: MarkdownProblem[]): void {
  const scheme = schemeOf(destination);
  if (scheme !== undefined && !SAFE_SCHEMES.has(scheme)) {
    problems.push({ line, message: `link scheme "${scheme}:" is not allowed (use https:)` });
  }
}

/** Toglie il codice in linea (`` `…` ``), che può contenere `<` legittimi. */
function withoutCodeSpans(text: string): string {
  let result = '';
  let index = 0;
  while (index < text.length) {
    if (text[index] !== '`') {
      result += text.charAt(index);
      index += 1;
      continue;
    }
    const run = /^`+/.exec(text.slice(index))?.[0] ?? '`';
    // Chiude il codice la prima sequenza di backtick della stessa lunghezza.
    const close = new RegExp(`(?<!\`)${run}(?!\`)`, 'g');
    close.lastIndex = index + run.length;
    const match = close.exec(text);
    if (match === null) {
      result += run;
      index += run.length;
    } else {
      result += ' '.repeat(match.index + run.length - index);
      index = match.index + run.length;
    }
  }
  return result;
}

/** `true` se il carattere in `index` è preceduto da un numero dispari di `\`. */
function isEscaped(text: string, index: number): boolean {
  let backslashes = 0;
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i -= 1) backslashes += 1;
  return backslashes % 2 === 1;
}

function checkLine(text: string, line: number, problems: MarkdownProblem[]): void {
  const prose = withoutCodeSpans(text);
  for (let index = prose.indexOf('<'); index !== -1; index = prose.indexOf('<', index + 1)) {
    if (isEscaped(prose, index)) continue;
    const rest = prose.slice(index);
    const autolink = URI_AUTOLINK.exec(rest);
    if (autolink !== null) {
      checkDestination(autolink[0].slice(1, -1), line, problems);
      index += autolink[0].length - 1;
      continue;
    }
    if (EMAIL_AUTOLINK.test(rest)) continue;
    if (HTML_START.test(rest)) {
      problems.push({
        line,
        message: 'raw HTML is not allowed (write "\\<" for a literal "<")',
      });
      break; // una segnalazione di HTML per riga basta a trovarlo; i link si controllano comunque
    }
  }
  for (const match of prose.matchAll(INLINE_LINK)) {
    checkDestination(match[1] ?? '', line, problems);
  }
  const reference = REFERENCE_DEFINITION.exec(prose);
  if (reference !== null) checkDestination(reference[1] ?? '', line, problems);
}

/** Problemi di sicurezza di un testo Markdown, in ordine di riga. */
export function findUnsafeMarkdown(markdown: string): MarkdownProblem[] {
  const problems: MarkdownProblem[] = [];
  let fence: string | undefined;
  markdown.split(/\r?\n/).forEach((text, index) => {
    const line = index + 1;
    const marker = FENCE.exec(text)?.[1];
    if (fence !== undefined) {
      // Dentro un blocco di codice: lo chiude un recinto dello stesso carattere, lungo almeno
      // quanto quello d'apertura.
      if (marker?.startsWith(fence.charAt(0)) === true && marker.length >= fence.length) {
        fence = undefined;
      }
      return;
    }
    if (marker !== undefined) {
      fence = marker;
      return;
    }
    checkLine(text, line, problems);
  });
  return problems;
}
