import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

/**
 * Coerenza tra file di configurazione che devono restare allineati ma che nessuno
 * strumento allinea da solo. Esempio tipico: Dependabot aggiorna @playwright/test nel
 * package.json ma non l'immagine Docker nel workflow; senza questo test la CI userebbe
 * un browser diverso dalla libreria e i test visivi diventerebbero inaffidabili.
 */
const packageJson = JSON.parse(readFileSync('package.json', 'utf8')) as {
  devDependencies: Record<string, string>;
  engines: { node: string };
};
const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');

describe('CI consistency', () => {
  it('uses the Playwright Docker image matching @playwright/test', () => {
    const version = packageJson.devDependencies['@playwright/test'];
    const image = /mcr\.microsoft\.com\/playwright:v([\d.]+)-noble@sha256:[a-f0-9]{64}/.exec(
      workflow,
    );
    expect(image, 'Playwright image pinned by digest in ci.yml').not.toBeNull();
    expect(image?.[1]).toBe(version);
  });

  it('pins every third-party action to a full commit SHA', () => {
    const uses = [...workflow.matchAll(/uses:\s*([^\s#]+)/g)].map((match) => match[1] ?? '');
    expect(uses.length).toBeGreaterThan(0);
    for (const reference of uses) {
      expect(reference, reference).toMatch(/@[a-f0-9]{40}$/);
    }
  });

  it('keeps the PR template checklist identical to docs/contributing.md', () => {
    // La fonte di verità è contributing.md; il template ne è una copia perché GitHub
    // non sa includere file. Confrontiamo le righe significative (gruppi e voci).
    const checklistLines = (text: string): string[] =>
      text.split('\n').filter((line) => line.startsWith('- [ ]') || /^\*\*[^*]+\*\*$/.test(line));
    const contributing = readFileSync('docs/contributing.md', 'utf8');
    const section = contributing.slice(contributing.indexOf('## Checklist di self-review'));
    const template = readFileSync('.github/pull_request_template.md', 'utf8');
    expect(checklistLines(section).length).toBeGreaterThan(10);
    expect(checklistLines(template)).toEqual(checklistLines(section));
  });

  it('requires on main exactly the jobs defined in ci.yml', () => {
    // .github/rulesets/main.json è la copia versionata del ruleset attivo su GitHub.
    // Se un job viene rinominato senza aggiornare il ruleset, GitHub aspetterebbe per
    // sempre un controllo che non arriva più e nessuna PR potrebbe essere unita.
    const ruleset = JSON.parse(readFileSync('.github/rulesets/main.json', 'utf8')) as {
      rules: {
        type: string;
        parameters?: { required_status_checks?: { context: string }[] };
      }[];
    };
    const required = ruleset.rules
      .find((rule) => rule.type === 'required_status_checks')
      ?.parameters?.required_status_checks?.map((check) => check.context);
    const jobNames = [...workflow.matchAll(/^ {4}name: (.+)$/gm)].map((match) => match[1]);
    expect(required?.length).toBeGreaterThan(0);
    expect([...(required ?? [])].sort()).toEqual([...jobNames].sort());
  });

  it('keeps .nvmrc within the supported engines range', () => {
    const nvmrc = readFileSync('.nvmrc', 'utf8').trim();
    const major = Number(nvmrc.split('.')[0]);
    const range = /^>=(\d+)\.(\d+)\.(\d+) <(\d+)$/.exec(packageJson.engines.node);
    expect(range, 'engines.node in the form ">=X.Y.Z <N"').not.toBeNull();
    expect(major).toBeGreaterThanOrEqual(Number(range?.[1]));
    expect(major).toBeLessThan(Number(range?.[4]));
  });
});
