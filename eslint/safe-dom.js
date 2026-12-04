// @ts-check
/**
 * Divieto dei "sink" HTML del DOM (docs/security.md §5).
 *
 * `innerHTML`, `outerHTML`, `insertAdjacentHTML` e `document.write` interpretano una
 * stringa come HTML: se la stringa contiene dati (testi dei luoghi, in futuro da un CMS),
 * un `<script>` o un attributo `onerror` diventano codice eseguito (XSS). Il testo va
 * inserito con `textContent` e gli elementi creati con `document.createElement`.
 *
 * Nei componenti Astro l'equivalente è la direttiva `set:html`, vietata dalla regola
 * `astro/no-set-html-directive` in eslint.config.js.
 */

const message =
  'HTML sinks are forbidden: use textContent / createElement (docs/security.md, "Contenuti come dati non fidati").';

/** @type {import('eslint').Linter.Config} */
export const safeDom = {
  name: 'palazzolo/safe-dom',
  files: ['**/*.{ts,js,astro}'],
  rules: {
    'no-restricted-syntax': [
      'error',
      {
        selector:
          'AssignmentExpression > MemberExpression.left[property.name=/^(innerHTML|outerHTML)$/]',
        message,
      },
      {
        selector: "CallExpression > MemberExpression.callee[property.name='insertAdjacentHTML']",
        message,
      },
      {
        selector:
          "CallExpression > MemberExpression.callee[object.name='document'][property.name=/^(write|writeln)$/]",
        message,
      },
    ],
  },
};
