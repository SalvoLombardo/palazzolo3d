import { dirname, join, normalize } from 'node:path';

/**
 * Controllo dei link interni della documentazione: file inesistenti e ancore (`#sezione`)
 * che non corrispondono a nessun titolo. La documentazione è materiale di studio: un link
 * rotto è un difetto quanto un bug nel codice.
 *
 * I link esterni (http/https/mailto) non vengono verificati: dipendono dalla rete e
 * renderebbero la CI instabile.
 */

/** Ancora generata da GitHub per un titolo: minuscolo, punteggiatura rimossa, spazi → "-". */
export function githubSlug(heading: string): string {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\- _]/gu, '')
    .replace(/ /g, '-');
}

/** Rimuove i blocchi di codice delimitati da ```: il loro contenuto non è Markdown. */
function stripCodeBlocks(markdown: string): string {
  return markdown.replace(/^```[\s\S]*?^```/gm, '');
}

/** Ancore disponibili in un documento: titoli (con suffissi -1, -2 per i duplicati) e <a id>. */
export function extractAnchors(markdown: string): Set<string> {
  const anchors = new Set<string>();
  const counts = new Map<string, number>();
  const text = stripCodeBlocks(markdown);

  for (const match of text.matchAll(/^#{1,6}\s+(.+?)\s*#*\s*$/gm)) {
    const base = githubSlug(match[1] ?? '');
    const seen = counts.get(base) ?? 0;
    anchors.add(seen === 0 ? base : `${base}-${seen}`);
    counts.set(base, seen + 1);
  }
  for (const match of markdown.matchAll(/<a\s+(?:id|name)="([^"]+)"/g)) {
    anchors.add(match[1] ?? '');
  }
  return anchors;
}

/** Link Markdown `[testo](destinazione)`, esclusi quelli esterni. */
export function extractInternalLinks(markdown: string): string[] {
  const links: string[] = [];
  for (const match of stripCodeBlocks(markdown).matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    const target = match[1] ?? '';
    if (/^(?:[a-z]+:|\/\/)/i.test(target)) continue;
    links.push(target);
  }
  return links;
}

export interface LinkCheckInput {
  /** Contenuto dei file Markdown del repository, per percorso relativo alla radice. */
  markdownFiles: ReadonlyMap<string, string>;
  /** Esistenza di un file o cartella qualsiasi (per i link a file non Markdown). */
  exists: (path: string) => boolean;
}

export function findBrokenLinks({ markdownFiles, exists }: LinkCheckInput): string[] {
  const anchorsByFile = new Map<string, Set<string>>();
  const anchorsOf = (file: string): Set<string> => {
    let anchors = anchorsByFile.get(file);
    if (anchors === undefined) {
      anchors = extractAnchors(markdownFiles.get(file) ?? '');
      anchorsByFile.set(file, anchors);
    }
    return anchors;
  };

  const broken: string[] = [];
  for (const [file, content] of markdownFiles) {
    for (const link of extractInternalLinks(content)) {
      const [rawPath = '', anchor] = link.split('#', 2);
      const path = decodeURIComponent(rawPath);
      const target = path === '' ? file : normalize(join(dirname(file), path));

      if (path !== '' && !markdownFiles.has(target) && !exists(target)) {
        broken.push(`${file}: missing file "${link}"`);
        continue;
      }
      if (anchor !== undefined && target.endsWith('.md') && !anchorsOf(target).has(anchor)) {
        broken.push(`${file}: missing anchor "${link}"`);
      }
    }
  }
  return broken;
}
