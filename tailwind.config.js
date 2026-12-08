import { colors } from './src/theme/brand.js';

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{js,jsx,ts,tsx}',
  ],
  future: {
    // hover: styles only where there is a real pointer, (hover: hover) and (pointer: fine), so a
    // tap on a touch screen doesn't leave them stuck on
    hoverOnlyWhenSupported: true,
  },
  theme: {
    // Breakpoints by width, mobile first (src/styles/global.css): the base styles are mobile (<600)
    screens: {
      tablet: '600px',
      desktop: '1024px',
      // A short screen: a phone in landscape, a desktop zoomed in
      short: { raw: '(max-height: 500px)' },
      // A mouse or trackpad, not a touch screen
      'can-hover': { raw: '(hover: hover) and (pointer: fine)' },
    },
    extend: {
      spacing: {
        // The page's side margin, fluid with the screen's width
        gutter: 'var(--cin-gutter)',
        'nav-h': 'var(--cin-nav-h)',
      },
      fontSize: {
        // Fluid type: grows with the screen instead of jumping at a breakpoint
        title: ['clamp(1.625rem, 1.45rem + 0.75vw, 2.125rem)', { lineHeight: '1.15' }],
        headline: ['clamp(1.25rem, 1.15rem + 0.45vw, 1.5rem)', { lineHeight: '1.25' }],
      },
      // Brand palette — see src/theme/brand.js (CinCin Brand Guidelines v1)
      colors: {
        'cin-espresso': colors.espresso,
        'cin-surface': colors.surface,
        'cin-card': colors.card,
        'cin-border': colors.border,
        'cin-muted': colors.muted,
        'cin-text': colors.text,
        'cin-cream': colors.cream,
        'cin-gold': colors.gold,
        'cin-gold-dim': colors.goldDim,
        'cin-merlot': colors.merlot,
        'cin-merlot-bright': colors.merlotBright,
        'cin-wine': colors.wine,
        'cin-green': colors.green,
        'cin-red': colors.red,
        'cin-orange': colors.orange,
      },
      fontFamily: {
        display: ['Poppins', 'system-ui', 'sans-serif'],
        body: ['Poppins', 'system-ui', 'sans-serif'],
      },
      borderRadius: {
        cin: '16px',
      },
      keyframes: {
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },
        'slide-up': {
          from: { opacity: '0', transform: 'translateY(12px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        'fade-in': 'fade-in 0.4s ease-out both',
        'slide-up': 'slide-up 0.45s ease-out both',
      },
    },
  },
  plugins: [],
};
