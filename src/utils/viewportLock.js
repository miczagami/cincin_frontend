/**
 * Keeps the app shell on the visible screen while the on-screen keyboard is up.
 *
 * Android Chrome resizes the layout for the keyboard (interactive-widget=resizes-content in
 * index.html), so 100dvh already ends above it. iOS Safari doesn't: the keyboard shrinks only the
 * visual viewport, and Safari pans the page up to the focused field. There, #root follows the
 * visual viewport instead: its height and top come from --cin-vv-height and --cin-vv-top, set here
 * while html has the cin-vv-locked class (src/styles/global.css). The bottom nav and bottom
 * action bars, at the bottom of #root, then sit just above the keyboard.
 *
 * Pinch zoom (iOS allows it whatever the viewport meta says) leaves the layout alone: with
 * visualViewport.scale above 1 the lock lets go, so a zoomed-in player can pan the page as usual.
 */

/** How much shorter than the layout the visual viewport must be before the lock follows it (px). */
const KEYBOARD_MIN = 80;

/**
 * Start following `win`'s visual viewport. Returns a function that stops.
 * `win` is a window, or anything shaped like one (the unit tests pass a stand-in).
 */
export function lockToVisualViewport(win = window) {
  const vv = win.visualViewport;
  if (!vv) return () => {};
  const root = win.document.documentElement;

  const release = () => {
    root.classList.remove('cin-vv-locked');
    root.style.removeProperty('--cin-vv-height');
    root.style.removeProperty('--cin-vv-top');
  };

  const update = () => {
    const keyboard = win.innerHeight - vv.height;
    if (Math.abs(vv.scale - 1) > 0.01 || keyboard < KEYBOARD_MIN) {
      release();
      return;
    }
    root.style.setProperty('--cin-vv-height', `${Math.round(vv.height)}px`);
    root.style.setProperty('--cin-vv-top', `${Math.round(vv.offsetTop)}px`);
    root.classList.add('cin-vv-locked');
    // Safari scrolled the page to the field; the shell now moves instead, so bring the field into
    // view inside its own scroll area
    const field = win.document.activeElement;
    if (field && /^(INPUT|TEXTAREA|SELECT)$/.test(field.tagName)) field.scrollIntoView?.({ block: 'nearest' });
  };

  // The page itself never scrolls (body is overflow: hidden): undo the pan Safari makes to a field
  const unpan = () => { if (win.scrollY !== 0 && !root.classList.contains('cin-vv-locked')) win.scrollTo(0, 0); };

  vv.addEventListener('resize', update);
  vv.addEventListener('scroll', update);
  win.addEventListener('scroll', unpan);
  update();
  return () => {
    vv.removeEventListener('resize', update);
    vv.removeEventListener('scroll', update);
    win.removeEventListener('scroll', unpan);
    release();
  };
}
