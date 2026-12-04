// @ts-check

const inlineMarkdown = /\\[\\`*_~[\]]|`[^`]+`|\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|(?<![\p{L}\p{N}])_[^_]+_(?![\p{L}\p{N}])|\[[^\]]+\]\([^\s)]+\)/gu;

/** @param {string} text @param {string} style @returns {HTMLSpanElement} */
function styled(text, style) {
  const span = document.createElement('span');
  span.className = style;
  span.textContent = text;
  return span;
}

/** @param {string} text @returns {DocumentFragment} */
export function highlightMarkdown(text) {
  const fragment = document.createDocumentFragment();
  let fence = '';

  for (const line of text.split('\n')) {
    if (fragment.hasChildNodes()) fragment.append('\n');
    const delimiter = /^ {0,3}(`{3,}|~{3,})(.*)$/u.exec(line);
    if (delimiter && (!fence || (delimiter[1].startsWith(fence) && !delimiter[2].trim()))) {
      fence = fence ? '' : delimiter[1];
      fragment.append(styled(line, 'md-marker'));
      continue;
    }
    if (fence) {
      fragment.append(styled(line, 'md-code'));
      continue;
    }

    const heading = /^ {0,3}#{1,6}(?=\s|$)/u.exec(line);
    const prefix = heading?.[0] ?? /^(?:\s*(?:[-+*]|\d+\.)\s+| {0,3}>\s?)/u.exec(line)?.[0] ?? '';
    const content = line.slice(prefix.length);
    const row = styled('', heading ? 'md-heading' : '');
    if (prefix) row.append(styled(prefix, 'md-marker'));

    let cursor = 0;
    for (const match of content.matchAll(inlineMarkdown)) {
      const token = match[0];
      row.append(content.slice(cursor, match.index));
      cursor = match.index + token.length;
      if (token.startsWith('\\')) {
        row.append(token);
      } else if (token.startsWith('[')) {
        const end = token.indexOf(']');
        row.append(styled('[', 'md-marker'), styled(token.slice(1, end), 'md-link'), styled(token.slice(end), 'md-marker'));
      } else {
        const length = token.startsWith('**') || token.startsWith('__') ? 2 : 1;
        const style = token.startsWith('`') ? 'md-code' : length === 2 ? 'md-bold' : 'md-italic';
        row.append(styled(token.slice(0, length), 'md-marker'), styled(token.slice(length, -length), style), styled(token.slice(-length), 'md-marker'));
      }
    }
    row.append(content.slice(cursor));
    fragment.append(row);
  }

  fragment.append('\u200b');
  return fragment;
}
