import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

/**
 * Controlli automatici di accessibilità con axe-core (docs/accessibility.md, "Verifica").
 *
 * axe copre solo una parte dei criteri WCAG: il resto è nella checklist manuale.
 * Qui pretendiamo ZERO violazioni sui criteri WCAG 2.0/2.1/2.2 livello A e AA.
 */
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

for (const path of ['/it/', '/en/', '/it/esplora/', '/en/explore/']) {
  test(`${path} has no detectable WCAG A/AA violations`, async ({ page }) => {
    await page.goto(path);
    // Pagina Esplora: si analizza lo stato finale, con la scena avviata.
    if (path !== '/it/' && path !== '/en/') {
      await expect(page.locator('[data-viewer]')).toHaveAttribute('data-state', 'ready');
    }

    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();

    // Messaggio leggibile in caso di errore: regola, impatto ed elementi coinvolti.
    const summary = results.violations.map(
      (violation) =>
        `${violation.id} (${violation.impact ?? 'n/a'}): ${violation.nodes
          .map((node) => node.target.join(' '))
          .join(', ')}`,
    );
    expect(summary).toEqual([]);
  });
}
