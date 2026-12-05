import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';

const en = {
  common: { appName: 'CinCin', tagline: 'play your palate', loading: 'Loading…', error: 'Something went wrong', retry: 'Try again', cancel: 'Cancel', save: 'Save', done: 'Done', next: 'Next', back: 'Back', skip: 'Skip for now', or: 'or' },
  auth: { createAccount: 'Create Account', signIn: 'Sign In', signUp: 'Sign Up', logOut: 'Log Out', email: 'Email address', password: 'Password', displayName: 'Display name', continueApple: 'Continue with Apple', continueGoogle: 'Continue with Google', forgotPassword: 'Forgot password?', alreadyHaveAccount: 'Already playing? Log in', termsNotice: 'By signing up you agree to our Terms of Service and Privacy Policy', subtitle: 'Turn any bottle into a game for the table.' },
  ageVerify: { title: 'Verify Your Age', subtitle: 'CinCin is for legal-age drinkers. We use a secure third-party service to verify your identity.', scanId: "You'll be asked to scan your government-issued ID. This takes about 60 seconds.", privacyNote: 'Your ID data is handled by our verification partner and is not stored by CinCin.', yourRegion: 'Your region', beginVerification: 'Begin Verification', verifying: 'Verifying…', verified: 'Age verified', failed: 'Verification failed' },
  notifications: { title: 'Stay in the Loop', subtitle: "Choose which notifications you'd like to receive. You can change these anytime." },
  home: { scanBottle: 'Scan a Bottle', scanSubtitle: 'Start a new tasting game', recentGames: 'Recent Games', expired: 'Expired', myCellarClub: 'My Cellar Club', clubDaysLeft: '{{count}} days left', clubDaysLeft_one: '1 day left', clubEndingToday: 'Ends today', clubMembers: '{{count}} members', clubMembers_one: '1 member', clubRankOf: 'of {{count}}', noClubTitle: 'Start a Cellar Club', noClubBody: 'Play a season with your mates, or join one with an invite code.', discover: 'Discover', discoverEmpty: 'Nothing to discover right now. Check back soon.', sponsored: 'Sponsored', seeAll: 'See all', seeAllGames: 'See all games', browse: 'Browse', scansRemaining: '{{count}} of {{total}} free scans remaining', extraScans: '+ {{count}} extra', notSynced: 'Not synced', notSyncedHint: "Played offline, these games couldn't be added to your history.", dismiss: 'Dismiss', dismissGame: 'Dismiss {{bottle}}', dismissTitle: 'Remove this game?', dismissBody: "This game wasn't saved to your history. Remove it from this device?", dismissConfirm: 'Remove', dismissFailed: "This game couldn't be removed from this device. Try again." },
  history: { title: 'Game History', loadMore: 'Load more', end: "That's all your games.", emptyTitle: 'No games yet', emptyBody: 'Games you finish show up here.', loadFailed: "Your games couldn't be loaded. Try again.", proTitle: 'Game history is a Pro feature', proBody: "Upgrade to Pro to see every game you've played.", upgrade: 'Upgrade to Pro' },
  offlineGame: { inProgress: 'Offline game in progress', inProgressAt: '{{bottle}} · Round {{round}}', resume: 'Resume', discard: 'Discard', discardTitle: 'Discard this game?', discardBody: "Its turns are lost, and it won't be added to your history.", discardFailed: "This game couldn't be discarded from this device. Try again.", resumeChanged: "This game was carried on in another tab, so it wasn't resumed.", gone: 'This game is no longer on this device: it was ended or discarded in another tab.', readFailed: "Your offline game in progress couldn't be read on this device. Try again." },
  scan: { pointCamera: 'Point camera at bottle label', flash: 'Flash', close: 'Close', camera: 'Camera', barcode: 'Barcode', search: 'Search', bottleIdentified: 'Bottle Identified', scanAgain: 'Scan again', startGame: 'Start Game', notRight: 'Not right? Search manually', searchBottle: 'Search Bottle', tastingNotes: 'This bottle has {{min}}–{{max}} tasting notes to find', buyBottle: 'Buy this bottle' },
  splash: { headline: 'Play your', headlineAccent: 'palate', hero: 'Turn any bottle into a multiplayer guessing game.', getStarted: 'Get Started Free', footnote: 'No credit card · Must be 18+ to play' },
};

i18n.use(LanguageDetector).use(initReactI18next).init({
  resources: { en: { translation: en } },
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});

export default i18n;
