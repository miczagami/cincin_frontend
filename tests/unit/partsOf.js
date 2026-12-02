/**
 * The runs of `length` characters of `text`, any of which found in what was sent or logged would be
 * part of it.
 */
export const partsOf = (text, length) => Array.from({ length: text.length - length + 1 }, (_, i) => text.slice(i, i + length));
