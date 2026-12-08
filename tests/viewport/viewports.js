/**
 * The viewports every route is checked at. Classes follow the app's width breakpoints
 * (src/styles/global.css): mobile < 600, tablet 600–1023, desktop >= 1024.
 *
 * `touch` viewports are emulated as touch devices that honour the viewport meta tag (isMobile),
 * as phones and iPads do. Phone landscape and iPads are touch; desktops and the 200% zoom are not.
 */
export const VIEWPORTS = [
  // Phones, portrait
  { name: '360x640', width: 360, height: 640, touch: true },
  { name: '375x667', width: 375, height: 667, touch: true },
  { name: '390x844', width: 390, height: 844, touch: true },
  { name: '430x932', width: 430, height: 932, touch: true },
  // Phones, landscape
  { name: '667x375', width: 667, height: 375, touch: true },
  { name: '844x390', width: 844, height: 390, touch: true },
  // iPad, portrait and landscape
  { name: '768x1024', width: 768, height: 1024, touch: true },
  { name: '1024x768', width: 1024, height: 768, touch: true },
  // Desktop
  { name: '1280x800', width: 1280, height: 800, touch: false },
  { name: '1920x1080', width: 1920, height: 1080, touch: false },
  // A 1280x800 desktop at 200% browser zoom: 640x400 CSS pixels at twice the density
  { name: '640x400@200%', width: 640, height: 400, touch: false, zoom: 2 },
];

/** Short viewports: the primary action must be reachable without clipping (requirement 13). */
export const isShort = (vp) => vp.height <= 500;

/**
 * Screenshots a person looks at are taken at 2x, except the big desktops, whose 1x images are
 * already sharp at their size (and would be very large at 2x).
 */
export const scaleFor = (vp) => vp.zoom ?? (vp.width >= 1280 ? 1 : 2);
