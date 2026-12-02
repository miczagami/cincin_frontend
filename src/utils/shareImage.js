/**
 * Shares a share card (#44, decided in #15). Where the browser can share files, the PNG goes as a
 * file, with the link in the text: share targets often drop a url sent with files. Otherwise only
 * the link goes, with the text as its caption, through the share sheet or, without one, the
 * clipboard.
 *
 * With no `blob` (a card that could not be drawn), the link goes as it would without file sharing.
 *
 * Resolves to how it went: 'image', 'link', 'copied', or 'cancelled' when the person closed the
 * share sheet. Other failures reject.
 */
export async function shareImage({ blob, fileName, title, text, link }, nav = navigator) {
  const file = blob && new File([blob], fileName, { type: 'image/png' });
  try {
    if (file && nav.share && nav.canShare?.({ files: [file] })) {
      await nav.share({ title, text: `${text} ${link}`, files: [file] });
      return 'image';
    }
    if (nav.share) {
      await nav.share({ title, text, url: link });
      return 'link';
    }
  } catch (err) {
    if (err.name === 'AbortError') return 'cancelled';
    throw err;
  }
  await nav.clipboard.writeText(`${text} ${link}`);
  return 'copied';
}
