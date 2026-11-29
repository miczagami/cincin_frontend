/**
 * Takes players' personal data out of an error event before it leaves the browser: emails, names,
 * dates of birth, tokens and payment details. Sentry's server-side scrubbers run as well, as a
 * backstop: the organisation's Data Scrubber, with its default scrubbers, IP storage off and the
 * app's sensitive field names added ("Setup steps" in research/error-monitoring.md, on the
 * claude/sharp-gauss-5tdzpq branch).
 *
 * Fields are judged by their key (a `displayName` or `cardNumber` goes, whatever it holds), and
 * free text by its shape (an email, a JWT, a date, a card number) and by the keys written in it,
 * whose values go with the rest of their line. A name in free text with no key beside it can't be
 * told from any other word, so messages must not be built from players' names.
 */

const FILTERED = '[Filtered]';

// Keys whose values are personal or secret, compared lower-case with -, _ and spaces removed. A
// key of two words is written with its space, as it is in text ("card number"), and compared
// without it.
const SENSITIVE_KEYS = [
  '^name$', 'firstname', 'lastname', 'fullname', 'displayname', 'givenname', 'familyname', 'surname', 'nickname', 'username',
  // Any key of names (guestPlayerNames, memberNames), but for those of the things the app names
  '(?<!bottle|file|model|event)names$',
  '^dob', 'dateofbirth', 'birth', 'birth date', 'phone', 'phone number', '^cell$', '^cell no$', '^cell number$', '^tel$',
  '^tel no$', '^tel number$', 'address',
  '^card', 'card number', 'ccnum', '^pan$', 'cvc', 'cvv', 'expiry', 'iban', 'account number', 'bankaccount', 'bsb',
  'sort code', 'routing number',
  'passw', 'pwd', 'passcode', 'secret',
  'e?mail', 'token', 'authoriz', 'cookie', 'session', 'signature', 'api key',
];
const SENSITIVE_KEY = new RegExp(SENSITIVE_KEYS.map((key) => key.replace(/ /g, '')).join('|'));
// Keys of tokens, whose values are one word: in a link, one is followed by the link's next parameter
const TOKEN_KEY = /token|authoriz|cookie|session|signature|secret|apikey|otp/;

// Families of keys matched by whole words, as a short word is part of many that aren't keys (a
// "spin", a "pinot"). A key is in a family when its last words are one of the family's forms
// ("userPin" ends in "pin", "pin_no" is "pin no"), or when, run together in lower case, it is a
// form or one of the family's other spellings ("pinnumber", "userpin").
const wordFamilies = (families) => families.map(({ forms, spellings = [] }) => {
  const words = forms.map((form) => form.split(' '));
  return {
    forms: words,
    spellings: new Set([...forms.map((form) => form.replace(/ /g, '')), ...spellings]),
    // The forms' first words, one of which each form and spelling holds: a key with none is no key
    // of the family, which most keys aren't, so is told quickly
    mentioned: new RegExp([...new Set(words.map(([first]) => first))].join('|')),
  };
});
const FAMILIES = wordFamilies([
  { forms: ['pin', 'pin code', 'pin no', 'pin number'], spellings: ['userpin'] },
  { forms: ['mobile', 'mobile no', 'mobile number'], spellings: ['contactmobile'] }, // a mobilephone is a phone
  // An account number and a bank account are keys of their own
  { forms: ['account', 'account no', 'acct', 'acct no'] },
  // The name the app gives a player, guest or host (guestPlayerName; their names are names keys).
  // A fileName, a modelName or a bottle's name is no person's.
  {
    forms: ['player name', 'guest name', 'host name', 'account name', 'member name'],
    spellings: ['guestplayername'],
  },
  { forms: ['otp', 'otp code'] },
]);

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
/** Whether `key` is in a family. */
const inFamily = (key, normalised) => {
  const candidates = FAMILIES.filter((family) => family.mentioned.test(normalised));
  let words; // split only when no spelling is the key, as most keys of a family are
  return candidates.some((family) => family.spellings.has(normalised)
    || family.forms.some((form) => endsWith(words ??= keyWords(key.slice(-KEY_END)), form)));
};

/** Whether the value under `key` is sensitive, and whether it is a token's. */
const classifyKey = (key) => {
  const normalised = normaliseKey(key);
  return {
    sensitive: SENSITIVE_KEY.test(normalised) || inFamily(key, normalised),
    token: TOKEN_KEY.test(normalised),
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
// one word or two apart ("Phone number"), and what separates it from its value, with any opening
// quote. Two words are read as classifyWrittenKey says. The separator stops at the end of its line.
const KEY = /(?<![\w-])([\w-]+)(?:[ \t]+([\w-]+))?(["']?[ \t]*[=:][ \t]*["']?)/g;
// The rest of a line, and the break after it
const LINE = /[^\r\n]*/y;
const LINE_BREAK = /\r\n?|\n/y;
// What a line that goes on to the next ends with
const OPENERS = new Set([',', '[', '{', '(']);
// A token of one word followed by the next parameter of a link (?token=abc&page=2)
const QUERY_TOKEN = /[^\s&]*(?=&[\w.[\]-]+=)/y;
// What scrubbing leaves in place of a value. Scrubbed again (an error can wrap a scrubbed message),
// a value that is only a marker stays as it is.
const MARKER = /(?:(?:Bearer|Basic)\s+)?\[(?:Filtered|email|date|card|iban)\]/y;

// The words a key written as two words apart can end with ("Phone no:", "Secret key:"). Two words
// whose last is one of them or a key alone are read as the two joined and as the first word alone,
// as well as the last word alone ("card email=Jane Citizen"); any other two words are read as the
// last word alone, so neither "Session expired: ..." nor "card game: ..." is a key.
const KEY_ENDINGS = new Set(['number', 'no', 'num', 'nr', 'code', 'key', 'word', 'date', 'day', 'id']);

/**
 * How a key written in text is read: as its one word, or, written as two words, as each of the
 * readings KEY_ENDINGS allows. It is sensitive when any reading is, and a token's when any is.
 */
function classifyWrittenKey(first, second) {
  if (second === undefined) return classifyKey(first);
  const last = classifyKey(second);
  const readings = [last];
  if (last.sensitive || KEY_ENDINGS.has(second.toLowerCase())) readings.push(classifyKey(`${first} ${second}`), classifyKey(first));
  return {
    sensitive: readings.some((kind) => kind.sensitive),
    token: readings.some((kind) => kind.token),
  };
}

const lineEnd = (text, from) => {
  LINE.lastIndex = from;
  return from + LINE.exec(text)[0].length;
};
/** The last character of text[from, to) but for spaces and tabs, or '' when there is none. */
const lastCharacter = (text, from, to) => {
  let at = to;
  while (at > from && (text[at - 1] === ' ' || text[at - 1] === '\t')) at -= 1;
  return at > from ? text[at - 1] : '';
};

/**
 * Where the value of a key that starts at `start` ends: at the end of its line, or, when it is
 * empty there or ends with a comma or an opening bracket, at the end of the last line it goes on
 * to. It goes on to each next line that starts with a space, a tab or a "-", and to the line after
 * one that ends with a comma or an opening bracket; a blank line between changes neither.
 */
function valueEnd(text, start, kind) {
  if (kind.token) {
    QUERY_TOKEN.lastIndex = start;
    if (QUERY_TOKEN.test(text)) return QUERY_TOKEN.lastIndex;
  }
  let end = lineEnd(text, start);
  const last = lastCharacter(text, start, end);
  if (last !== '' && !OPENERS.has(last)) return end;
  let opened = last !== ''; // the line before ends with a comma or an opening bracket
  for (;;) {
    LINE_BREAK.lastIndex = end;
    const lineBreak = LINE_BREAK.exec(text);
    if (!lineBreak) return end;
    const from = end + lineBreak[0].length;
    if (!opened && !/[ \t-]/.test(text[from] ?? '')) return end;
    end = lineEnd(text, from);
    const character = lastCharacter(text, from, end);
    if (character !== '') opened = OPENERS.has(character);
  }
}

/** `text` with the value of each sensitive key filtered, from its separator to the end of its line. */
function scrubKeyValues(text) {
  let out = '';
  let copied = 0; // how much of `text` is in `out`
  KEY.lastIndex = 0;
  for (let match = KEY.exec(text); match; match = KEY.exec(text)) {
    const [, first, second] = match;
    const kind = classifyWrittenKey(first, second);
    if (!kind.sensitive) continue; // its value may hold keys of its own, as a URL does
    const start = KEY.lastIndex;
    const end = valueEnd(text, start, kind);
    MARKER.lastIndex = start;
    if (end === start || (MARKER.test(text) && MARKER.lastIndex === end)) continue;
    out += text.slice(copied, start) + FILTERED;
    copied = end;
    KEY.lastIndex = end;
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
