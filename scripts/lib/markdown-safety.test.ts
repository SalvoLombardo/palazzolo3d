import { describe, expect, it } from 'vitest';

import { findUnsafeMarkdown } from './markdown-safety.ts';

const RAW_HTML = 'raw HTML is not allowed (write "\\<" for a literal "<")';
const scheme = (name: string) => `link scheme "${name}:" is not allowed (use https:)`;

describe('findUnsafeMarkdown', () => {
  it('accepts plain Markdown: emphasis, lists, links, autolinks, e-mail', () => {
    const markdown = [
      '# Titolo',
      '',
      'Testo *in corsivo* e **in grassetto**, 3 < 5 e 7 > 2.',
      '- un [link](https://example.org/) e uno [relativo](../altro/) e uno [interno](#storia)',
      '- un autolink <https://example.org/a?b=c> e una e-mail <info@example.org>',
      '- [posta](mailto:info@example.org)',
      '',
      '[riferimento]: https://example.org/fonte',
    ].join('\n');
    expect(findUnsafeMarkdown(markdown)).toEqual([]);
  });

  it.each([
    ['a tag', 'Una <b>parola</b>.'],
    ['a closing tag', 'fine</p>'],
    ['an event handler', '<img src=x onerror=alert(1)>'],
    ['a comment', '<!-- nascosto -->'],
    ['a processing instruction', '<?php echo 1; ?>'],
    ['an upper-case tag', '<SCRIPT>alert(1)</SCRIPT>'],
  ])('rejects raw HTML: %s', (_name, line) => {
    expect(findUnsafeMarkdown(`Prima riga.\n${line}`)).toEqual([{ line: 2, message: RAW_HTML }]);
  });

  it('reports one problem per line, with its line number', () => {
    expect(findUnsafeMarkdown('<b>a</b> <i>b</i>\n\n<u>c</u>')).toEqual([
      { line: 1, message: RAW_HTML },
      { line: 3, message: RAW_HTML },
    ]);
  });

  it('ignores HTML inside inline code and fenced code blocks', () => {
    const markdown = [
      'Il tag `<div>` e il codice ``a `<b>` c``.',
      '```html',
      '<script>alert(1)</script>',
      '```',
      '~~~~',
      '```',
      '<still-code>',
      '~~~~',
      'Dopo il blocco.',
    ].join('\n');
    expect(findUnsafeMarkdown(markdown)).toEqual([]);
  });

  it('checks the text again after a fenced block is closed', () => {
    expect(findUnsafeMarkdown('```\n<ok>\n```\n<b>no</b>')).toEqual([
      { line: 4, message: RAW_HTML },
    ]);
  });

  it('accepts an escaped "<", but not one after an escaped backslash', () => {
    expect(findUnsafeMarkdown('\\<b>letterale')).toEqual([]);
    expect(findUnsafeMarkdown('\\\\<b>tag')).toEqual([{ line: 1, message: RAW_HTML }]);
  });

  it('treats an unclosed backtick as text', () => {
    expect(findUnsafeMarkdown('un ` solo e <b>tag</b>')).toEqual([{ line: 1, message: RAW_HTML }]);
  });

  it.each([
    ['javascript', '[clic](javascript:alert(1))'],
    ['javascript', '[clic](JavaScript:alert(1))'],
    ['javascript', '[clic](javascript&#58;alert(1))'],
    ['javascript', '[clic](javascript&#x3A;alert(1))'],
    ['javascript', '[clic](javascript&colon;alert(1))'],
    ['javascript', '[clic](<javascript:alert(1)>)'],
    ['data', '[clic](data:text/html,<b>x</b>)'],
    ['vbscript', '<vbscript:msgbox(1)>'],
    ['javascript', '[ref]: javascript:alert(1)'],
    ['javascript', '[clic](java&#9;script:alert(1))'],
  ])('rejects the %s: scheme (%s)', (name, line) => {
    expect(findUnsafeMarkdown(line)).toContainEqual({ line: 1, message: scheme(name) });
  });

  it('does not crash on an entity outside Unicode', () => {
    expect(findUnsafeMarkdown('[x](&#99999999;) [y](&#x110000;)')).toEqual([]);
  });
});
