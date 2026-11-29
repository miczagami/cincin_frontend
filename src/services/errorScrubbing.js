/**
 * Takes players' personal data out of an error event before it leaves the browser: emails, names,
 * dates of birth, tokens and payment details. Sentry's server-side scrubbers run as well, as a
 * backstop: the organisation's Data Scrubber, with its default scrubbers, IP storage off and the
 * app's sensitive field names added ("Setup steps" in research/error-monitoring.md, on the
 * claude/sharp-gauss-5tdzpq branch).
 *
 * Fields are judged by their key (a `displayName` or `cardNumber` goes, whatever it holds), and
 * free text by its shape (an email, a JWT, a date, a card number). A name in free text with no key
 * beside it can't be told from any other word, so messages must not be built from players' names.
 */

const FILTERED = '[Filtered]';

// Keys whose values are personal or secret, compared lower-case with -, _ and spaces removed. A
// key of two words is written with its space, as it is in text ("card number"), and compared
// without it.
// Personal data, payment details and passwords: written bare in text, their values can hold spaces.
const PERSONAL_KEYS = [
  '^name$', 'firstname', 'lastname', 'fullname', 'displayname', 'givenname', 'familyname', 'surname', 'nickname', 'username',
  // Any key of names (guestPlayerNames, memberNames), but for those of the things the app names
  '(?<!bottle|file|model|event)names$',
  '^dob', 'dateofbirth', 'birth', 'birth date', 'phone', 'phone number', '^cell$', '^cell no$', '^cell number$', '^tel$',
  '^tel no$', '^tel number$', 'address',
];
const PAYMENT_KEYS = ['^card', 'card number', 'ccnum', '^pan$', 'cvc', 'cvv', 'expiry', 'iban', 'account number', 'bankaccount', 'bsb',
  'sort code', 'routing number'];
const PASSWORD_KEYS = ['passw', 'pwd', 'passcode', 'secret'];
// Tokens and the like: one word
const TOKEN_KEYS = ['e?mail', 'token', 'authoriz', 'cookie', 'session', 'signature', 'api key'];
const keyPattern = (keys) => new RegExp(keys.map((key) => key.replace(/ /g, '')).join('|'));
const SPACED_VALUE_KEYS = [...PERSONAL_KEYS, ...PAYMENT_KEYS, ...PASSWORD_KEYS];
const SPACED_VALUE_KEY = keyPattern(SPACED_VALUE_KEYS);
const SENSITIVE_KEY = keyPattern([...SPACED_VALUE_KEYS, ...TOKEN_KEYS]);

// Families of keys matched by whole words, as a short word is part of many that aren't keys (a
// "spin", a "pinot"). A key is in a family when its last words are one of the family's forms
// ("userPin" ends in "pin", "pin_no" is "pin no"), or when, run together in lower case, it is a
// form or one of the family's other spellings ("pinnumber", "userpin").
const wordFamilies = ({ spaced }, families) => families.map(({ forms, spellings = [] }) => {
  const words = forms.map((form) => form.split(' '));
  return {
    spaced,
    forms: words,
    spellings: new Set([...forms.map((form) => form.replace(/ /g, '')), ...spellings]),
    // The forms' first words, one of which each form and spelling holds: a key with none is no key
    // of the family, which most keys aren't, so is told quickly
    mentioned: new RegExp([...new Set(words.map(([first]) => first))].join('|')),
  };
});
// Those whose values can hold spaces come first, so a key in one of them and in a one-word family
// as well is read as spaced
const FAMILIES = [
  ...wordFamilies({ spaced: true }, [
    { forms: ['pin', 'pin code', 'pin no', 'pin number'], spellings: ['userpin'] },
    { forms: ['mobile', 'mobile no', 'mobile number'], spellings: ['contactmobile'] }, // a mobilephone is a phone
    // An account number and a bank account are payment keys of their own
    { forms: ['account', 'account no', 'acct', 'acct no'] },
    // The name the app gives a player, guest or host (guestPlayerName; their names are names keys).
    // A fileName, a modelName or a bottle's name is no person's.
    {
      forms: ['player name', 'guest name', 'host name', 'account name', 'member name'],
      spellings: ['guestplayername'],
    },
  ]),
  // A one-time code is one word, as a token is
  ...wordFamilies({ spaced: false }, [{ forms: ['otp', 'otp code'] }]),
];

const normaliseKey = (key) => key.toLowerCase().replace(/[-_\s]/g, '');
/**
 * A key's words: apart at "-", "_", spaces, a capital after a small letter ("userPin", "userPIN")
 * and a capitalised word after a capital ("userPINCode").
 */
const keyWords = (key) => key.replace(/([a-z\d](?=[A-Z])|[A-Z](?=[A-Z][a-z]))/g, '$1 ').toLowerCase().split(/[^a-z\d]+/).filter(Boolean);
const endsWith = (words, form) => form.every((word, i) => words[words.length - form.length + i] === word);
// Only a key's last words are matched to a form, so only its end is split into words: a long key
// costs no more than a short one. Longer than any form, with the space or "_" between its words.
const KEY_END = 32;
/** The family `key` is in, or undefined. */
const familyOf = (key, normalised) => {
  const candidates = FAMILIES.filter((family) => family.mentioned.test(normalised));
  let words; // split only when no spelling is the key, as most keys of a family are
  return candidates.find((family) => family.spellings.has(normalised)
    || family.forms.some((form) => endsWith(words ??= keyWords(key.slice(-KEY_END)), form)));
};

/**
 * Whether the value under `key` is sensitive; whether, written bare in text, it can hold spaces, so
 * runs to a delimiter, not to the end of a word; and whether it is a list (LIST_VALUE).
 */
const classifyKey = (key) => {
  const normalised = normaliseKey(key);
  const family = familyOf(key, normalised);
  return {
    sensitive: SENSITIVE_KEY.test(normalised) || family !== undefined,
    spaced: SPACED_VALUE_KEY.test(normalised) || family?.spaced === true,
    list: normalised.endsWith('s'),
  };
};

// Each pattern starts a match only where its text can start (after a character that couldn't be
// part of it), so a long run of the characters it reads is read once, not once from each position
// in it: the browser scrubs on the main thread.
// An address joined on to the one before ("jane@x.com+bob@y.com") can't start a match of its own,
// as the lookbehind reads the text as it was, so a match runs on to the end of the run, up to its
// last ".tld". That tail can't fail, so it reads the run once.
const EMAIL = /(?<![A-Z0-9._%+-])[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}(?:[A-Z0-9._%+@-]*\.[A-Z]{2,})?/gi;
// A JWT starts at the first "eyJ" of its run of word characters and dashes (its header can hold
// "-eyJ" too), so a match starts only where a run starts: the lookahead finds that first "eyJ", and
// what comes before it in the run is kept. A run with no token in it is read once, not once from
// each "eyJ" in it.
const JWT = /(?<![\w-])(?=([\w-]*?)\beyJ)\1eyJ[\w-]*\.[\w-]+(?:\.[\w-]*)?/g;
const BEARER = /\b(Bearer|Basic)\s+[\w.~+/=-]+/gi;
// key=value and "key": "value", as in query strings, logged objects and JSON: a key, written as
// one word or two apart ("Phone number"), and what separates it from its value. Two words are read
// as classifyWrittenKey says.
const KEY = /(?<![\w-])([\w-]+)(?:[ \t]+([\w-]+))?(["']?\s*[=:]\s*)/g;
// A quoted value runs to its closing quote (an escaped one doesn't close it)
const QUOTED = String.raw`"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'`;
// A list or an object under any sensitive key ("names": [...], "address": {...}) goes whole, with
// the lists or objects in it, three deep; one never closed runs to the end of the text. Every
// bracket after the first is optional, so a match only grows and never fails: it is read once.
const nested = (open, close, depth = 3) => {
  const other = `[^\\${open}\\${close}]`;
  let pattern = `\\${open}${other}*\\${close}?`;
  for (let level = 1; level < depth; level += 1) pattern = `\\${open}(?:${other}|${pattern})*\\${close}?`;
  return pattern;
};
const ARRAY = nested('[', ']');
const OBJECT = nested('{', '}');
const STRUCTURED = `${QUOTED}|${ARRAY}|${OBJECT}`;
// A bare token is one word. It stops at ? and #, so a URL's query string is read as key=value
// pairs of its own. Digits in groups are one token, the last group running on to the end of its
// word, so a one-time code written as a card's digits goes whole, as the card would.
const TOKEN_CHAR = String.raw`[^"'&?#\s,;)}\]]`;
const TOKEN_VALUE = new RegExp(`${STRUCTURED}|\\d+(?:[ -]\\d+)+${TOKEN_CHAR}*|${TOKEN_CHAR}+`, 'y');
// A bare value of more than one word runs on to one of `ends` or the end of the line. A bracket
// opened in it is closed in it ("Jane (JC) Citizen"), so what the bracket holds goes with it, and
// no stray ) is left; one never closed runs to the end of the line.
const bareRun = (ends) => String.raw`(?:[^${ends}()\n]|\([^()\n]*\)?)+`;
// A bare name, date of birth, card number or password can hold spaces ("name=Jane Citizen"), so
// it runs on to a delimiter that plainly ends a value: the rest of a sentence may go with it, but
// never a surname or the rest of a card number.
const SPACED_VALUE = new RegExp(`${STRUCTURED}|${bareRun('&,;}')}`, 'y');
// Under a key of many values (one that ends in s: names, phones, an address), a bare list runs on
// past its commas to a ) or a ;, and quoted values one after another go together, up to one that is
// a JSON key's ("names": "Jane", "game": ...).
const LIST_VALUE = new RegExp(`(?:${QUOTED})(?:\\s*,\\s*(?:${QUOTED})(?!\\s*:))*|${ARRAY}|${OBJECT}|${bareRun(';')}`, 'y');
// What scrubbing leaves in place of a value. Scrubbed again (an error can wrap a scrubbed message),
// a marker after a key stays as it is.
const MARKER = /(?:(?:Bearer|Basic)\s+)?\[(?:Filtered|email|date|card|iban)\]/iy;
const quotedAs = (value, replacement) => (/^["']/.test(value) ? `${value[0]}${replacement}${value[0]}` : replacement);

// The words a key written as two words apart can end with ("Phone no:", "Secret key:"). Two words
// whose last is one of them or a key alone are read as the two joined and as the first word alone,
// as well as the last word alone ("card email=Jane Citizen" runs on as a card does); any other two
// words are read as the last word alone, so neither "Session expired: ..." nor "card game: ..." is
// a key. (A name or names is a key alone, so needs no place.)
const KEY_ENDINGS = new Set(['number', 'no', 'num', 'nr', 'code', 'key', 'word', 'date', 'day', 'id']);

/**
 * How a key written in text is read: as its one word, or, written as two words, as each of the
 * readings KEY_ENDINGS allows. It is sensitive when any reading is, and its value spaced when any
 * reading's is, so "session name=Jane Citizen" loses the surname as "name=Jane Citizen" does.
 */
function classifyWrittenKey(first, second) {
  if (second === undefined) return classifyKey(first);
  const last = classifyKey(second);
  const readings = [last];
  if (last.sensitive || KEY_ENDINGS.has(second.toLowerCase())) readings.push(classifyKey(`${first} ${second}`), classifyKey(first));
  return {
    sensitive: readings.some((kind) => kind.sensitive),
    spaced: readings.some((kind) => kind.spaced),
    list: readings.some((kind) => kind.list),
  };
}

/** `text` with the value of each sensitive key filtered. */
function scrubKeyValues(text) {
  let out = '';
  let copied = 0; // how much of `text` is in `out`
  KEY.lastIndex = 0;
  for (let match = KEY.exec(text); match; match = KEY.exec(text)) {
    const [, first, second] = match;
    const kind = classifyWrittenKey(first, second);
    if (!kind.sensitive) continue; // its value may hold keys of its own, as a URL does
    MARKER.lastIndex = KEY.lastIndex;
    if (MARKER.test(text)) continue;
    const valuePattern = kind.list ? LIST_VALUE : kind.spaced ? SPACED_VALUE : TOKEN_VALUE;
    valuePattern.lastIndex = KEY.lastIndex;
    const value = valuePattern.exec(text)?.[0];
    if (!value) continue;
    out += text.slice(copied, KEY.lastIndex) + quotedAs(value, FILTERED);
    copied = KEY.lastIndex + value.length;
    KEY.lastIndex = copied;
  }
  return out + text.slice(copied);
}

// 1990-04-12 (with or without a time), 12/04/1990, 12.4.1990, 12-04-1990
const DATE = /\b(?:\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z?)?|\d{1,2}[/.-]\d{1,2}[/.-]\d{4})\b/g;
// 13 to 19 digits, in groups or not; replaced only when the Luhn check says it's a card number
const CARD = /\b\d(?:[ -]?\d){12,18}\b/g;
const IBAN = /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,3})?\b/g;

function passesLuhn(digits) {
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    let digit = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) digit = digit * 2 > 9 ? digit * 2 - 9 : digit * 2;
    sum += digit;
  }
  return sum % 10 === 0;
}

/** `text` with every email, token, date, card number and sensitive key=value replaced. */
function scrubText(text) {
  if (typeof text !== 'string') return text;
  const withShapesFiltered = text
    .replace(BEARER, (_, scheme) => `${scheme} ${FILTERED}`)
    .replace(JWT, (_, before) => `${before}${FILTERED}`)
    .replace(EMAIL, '[email]');
  return scrubKeyValues(withShapesFiltered)
    .replace(DATE, '[date]')
    .replace(CARD, (match) => (passesLuhn(match.replace(/\D/g, '')) ? '[card]' : match))
    .replace(IBAN, '[iban]');
}

/** A URL without its query string or fragment, where tokens and Stripe session IDs travel. */
function scrubUrl(url) {
  return typeof url === 'string' ? scrubText(url.replace(/[?#][\s\S]*$/, '')) : url;
}

/** `value` with sensitive keys filtered and every string scrubbed, at any depth. */
function scrubValue(value, depth = 0) {
  if (typeof value === 'string') return scrubText(value);
  if (value === null || typeof value !== 'object' || depth > 10) return value;
  if (Array.isArray(value)) return value.map((item) => scrubValue(item, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [
    key,
    classifyKey(key).sensitive ? FILTERED : scrubValue(item, depth + 1),
  ]));
}

// Contexts the SDK fills itself, with keys such as `name` that are not personal
const SDK_CONTEXTS = new Set(['app', 'browser', 'os', 'device', 'runtime', 'culture', 'trace']);
const URL_KEYS = new Set(['url', 'from', 'to']);

function scrubBreadcrumb(crumb) {
  const scrubbed = { ...crumb, message: scrubText(crumb.message) };
  if (crumb.data) {
    scrubbed.data = scrubValue(crumb.data);
    for (const key of URL_KEYS) if (key in crumb.data) scrubbed.data[key] = scrubUrl(crumb.data[key]);
  }
  return scrubbed;
}

function scrubRequest(request) {
  // Cookies, bodies and the query string are dropped whole
  const { cookies, data, query_string, ...rest } = request;
  const headers = rest.headers && Object.fromEntries(Object.entries(rest.headers)
    .filter(([name]) => !classifyKey(name).sensitive)
    .map(([name, value]) => [name, scrubText(value)]));
  return { ...rest, url: scrubUrl(rest.url), ...(headers && { headers }) };
}

/**
 * `event` (a Sentry error event) as it may be sent: the same event with personal data taken out.
 * The player is sent by internal ID only.
 */
export function scrubEvent(event) {
  const scrubbed = { ...event };
  if (event.message !== undefined) scrubbed.message = scrubText(event.message);
  if (event.exception?.values) {
    scrubbed.exception = { ...event.exception, values: event.exception.values.map((value) => ({ ...value, value: scrubText(value.value) })) };
  }
  if (event.user) scrubbed.user = event.user.id === undefined ? {} : { id: event.user.id };
  if (event.request) scrubbed.request = scrubRequest(event.request);
  if (event.breadcrumbs) scrubbed.breadcrumbs = event.breadcrumbs.map(scrubBreadcrumb);
  if (event.extra) scrubbed.extra = scrubValue(event.extra);
  if (event.tags) scrubbed.tags = scrubValue(event.tags);
  if (event.contexts) {
    scrubbed.contexts = Object.fromEntries(Object.entries(event.contexts)
      .map(([name, context]) => [name, SDK_CONTEXTS.has(name) ? context : scrubValue(context)]));
  }
  return scrubbed;
}
