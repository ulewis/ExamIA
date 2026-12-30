'use strict';
/* Keep punctuation inside an address so malformed entries are never silently "fixed". */
(function (root) {
  const valid = (address) =>
    /^[a-z0-9][a-z0-9._+-]{0,63}@upch\.pe$/.test(address) &&
    !address.includes('..') &&
    !address.includes('.@');
  function parseRoster(text) {
    const emails = new Set(),
      invalid = [],
      duplicates = [];
    const rows = String(text || '')
      .normalize('NFKC')
      .replace(/mailto:/gi, '')
      .replace(/[\u200b\u200c\u200d\ufeff]/g, '')
      .replace(/(@upch\.pe)[–—*~!#%^&=¿?-]+(?=[a-z0-9][a-z0-9._+-]*@)/gi, '$1;')
      .split(/[\n\r,;|\/\\、؛،•·\t]+/u);
    for (const row of rows) {
      const parts = row
        .replace(/[<>()[\]{}'"“”‘’:]/g, ' ')
        .trim()
        .toLowerCase()
        .split(/\s+/);
      for (let item of parts) {
        if (!item.includes('@')) {
          // Text headings and names in exported contact lists are not recipients.
          if (/\bupch\.pe\b/.test(item)) invalid.push(item);
          continue;
        }
        if (item.endsWith('.') && item.indexOf('.') !== item.length - 1) item = item.slice(0, -1);
        if (!valid(item)) invalid.push(item);
        else if (emails.has(item)) duplicates.push(item);
        else emails.add(item);
      }
    }
    return { emails: Array.from(emails), invalid, duplicates };
  }
  root.parseRoster = parseRoster;
})(globalThis);
