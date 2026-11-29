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

// A key is sensitive when, lower-case with -, _ and spaces removed, it holds one of these words
// anywhere (userDob, homeTel, profileNames), ends with "code" or "key", or with a code's or a key's
// ID, hash or value, with or without an s (securityCode, accessKeys, keyId), or is "pan", but for
// the keys of NOT_SENSITIVE. Many keys that are no one's data hold one of the words as well (a
// "shipping" holds "pin"), and are filtered too: a value filtered for nothing costs less than one
// sent. Each word lists its kinds: a token's (whose value is one word: in a link, one is followed
// by the link's next parameter), a number's (which can be written straight after the key with no
// separator, as in "phone 0412 345 678"), both or neither.
const SENSITIVE_WORDS = {
  name: [], dob: [], birth: [], phone: ['number'], mobile: ['number'], cell: ['number'], tel: ['number'], address: [], mail: [],
  card: [], ccnum: [], cvc: ['number'], cvv: ['number'], expiry: [], iban: ['number'], bsb: ['number'], account: ['number'], acct: ['number'],
  routing: [], passw: [], pwd: [], passphrase: [], passcode: [], apikey: ['token'], sortcode: [], secret: ['token'], pin: ['number'],
  otp: ['token', 'number'], token: ['token'], auth: ['token'], cookie: ['token'], session: ['token'], signature: ['token'], credential: [],
};
const wordsOf = (kind) => Object.keys(SENSITIVE_WORDS).filter((word) => SENSITIVE_WORDS[word].includes(kind));
const SENSITIVE = new RegExp(`${Object.keys(SENSITIVE_WORDS).join('|')}|(?:code|key)(?:id|hash|value)?s?$|^pan$`);
// Keys of tokens, and of numbers: a code's is both ("verification code 482913")
const TOKEN_KEY = new RegExp(`${wordsOf('token').join('|')}|(?:code|key)$`);
// The words a number can follow, with a space or glued on ("phone 0412 345 678", "code482913")
const NUMBER_WORDS = [...wordsOf('number'), 'code'];
const NUMBER_KEY = new RegExp(NUMBER_WORDS.join('|'));
// Keys that hold a sensitive word but are known to be no one's data, each the whole key, with or
// without an s
const NOT_SENSITIVE = new Set([
  'bottlenames', 'filenames', 'modelnames', 'eventnames', 'classname', 'pathname', 'namespace', 'mobileapp', 'mobileos', 'phonemodel', 'telemetry', 'spinner',
  'pinot', 'accounttype', 'hotpot', 'errorcode', 'statuscode', 'httpcode', 'gamecode', 'countrycode', 'keycode', 'primarykey',
  'foreignkey', 'sortkey', 'cachekey',
]);

const normaliseKey = (key) => key.toLowerCase().replace(/[-_\s]/g, '');
const isException = (normalised) => NOT_SENSITIVE.has(normalised) || NOT_SENSITIVE.has(`${normalised}s`)
  || (normalised.endsWith('s') && NOT_SENSITIVE.has(normalised.slice(0, -1)));

/**
 * Whether the value under each of `readings` (the ways a key can be read) is sensitive, and
 * whether it is a token's or a number's.
 */
const classifyReadings = (readings) => {
  const sensitive = readings.map(normaliseKey).filter((key) => !isException(key) && SENSITIVE.test(key));
  return {
    sensitive: sensitive.length > 0,
    token: sensitive.length > 0 && sensitive.every((key) => TOKEN_KEY.test(key)),
    numberKey: sensitive.some((key) => NUMBER_KEY.test(key)),
  };
};
// An index after a key's name: [], [1], ['1'], .1
const INDEX = /\[[^\][]*\]|\.\d+/g;
/** `key` with the square brackets written as in a URL (%5B, %5D) written as brackets. */
const withBrackets = (key) => key.replace(/%5B/gi, '[').replace(/%5D/gi, ']');
/** The name of a word of a key: its first run of word characters and dashes. */
const nameOf = (word) => word.match(/[\w-]+/)?.[0] ?? '';
/**
 * The ways one key is read: whole, without its indexes, and as each name in it, so the names of
 * an index or a path count too (name[first], user[name], user.email).
 */
const keyReadings = (written) => {
  if (/^[\w-]+$/.test(written)) return [written]; // one word, as most keys are
  const key = withBrackets(written);
  return [key.replace(INDEX, ''), ...(key.match(/[\w-]+/g) ?? [])];
};
const classifyKey = (key) => classifyReadings(keyReadings(key));

// Each pattern starts a match only where its text can start (after a character that couldn't be
// part of it), so a long run of the characters it reads is read once, not once from each position
// in it: the browser scrubs on the main thread.
// An address joined on to the one before ("jane@x.com+bob@y.com") can't start a match of its own,
// as the lookbehind reads the text as it was, so a match runs on to the end of the run, up to its
// last ".tld". That tail can't fail, so it reads the run once.
const EMAIL = /(?<![A-Z0-9._%+-])[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}(?:[A-Z0-9._%+@-]*\.[A-Z]{2,})?/gi;
// A JWT starts at the first "eyJ" of its run of word characters and dashes that follows no letter
// (its header can hold "-eyJ" too, and a number can be glued on before it), so a match starts only
// where a run starts: the lookahead finds that first "eyJ", and what comes before it in the run is
// kept. A run with no token in it is read once, not once from
// each "eyJ" in it.
const JWT = /(?<![\w-])(?=([\w-]*?)(?<![A-Za-z_])eyJ)\1eyJ[\w-]*\.[\w-]+(?:\.[\w-]*)?/g;
const BEARER = /(?<![A-Z])(Bearer|Basic)\s+[\w.~+/=-]+/gi;
// key=value and "key": "value", as in query strings, logged objects and JSON: a key, written as
// one word or as up to five apart ("Phone number", "Password (old)", "Name of guest"), and what
// separates it from its value (=, :, =>, ->, %3D, %3A, or the word is, was or on), with any
// quotes or backticks, escaped or not; or, after a key of a number, the space before a number
// (captured). A word holds a letter, so is no part of a number, and can have a path or indexes
// after its name (user.name, names[1], names.1, name[first]), indexes or digits and a dot before it
// ([0].name, 2.phone), or a closing square bracket after it, as a word in square brackets has
// ([password], and what scrubbing put in place of a value, as in "Password for [email]:", is read
// from its name). After the first, a word can be one in round brackets, with no separator or digit
// in them ("Password (old)"). The words are read as classifyWrittenKey says. A key starts after no
// word or index, or after a dot that follows none: a path written from its middle ($.names,
// guests.[0].name) is read from its last name, and "Retrying...token=" as "token", but the "name"
// of "user.name" or "guests[0].name" is no key of its own, nor is anything inside an index written
// as in a URL. So each run of a path is read once, from its start. The separator can be on the
// line after its key, and its value starts on the separator's line.
// Any space but a line break
const SPACE = String.raw`[^\S\r\n]`;
// An index after a key's name: [1], ['1'], [ 1 ], ['first name'], or %5B1%5D, as in a URL
const KEY_INDEX = String.raw`(?:\[|%5[Bb])${SPACE}*(?:(?:"[^"\r\n\]]*"|'[^'\r\n\]]*'|[\w.-]+)${SPACE}*)?(?:\]|%5[Dd])`;
const KEY_WORD = String.raw`(?:\d*\.?${KEY_INDEX})*\.?(?:\d+\.)?[\d-]*[A-Za-z_][\w-]*(?:\.?${KEY_INDEX}|\.[\w-]+)*\]?`;
// A quote, a backtick or either escaped once or more (JSON written in a string: {\"name\":\"Jane\"})
const QUOTE = String.raw`(?:\\*["'\`])?`;
// The words that separate a key from its value as a separator does ("password was hunter2")
const WORD_SEPARATOR = String.raw`(?:[Ii][Ss]|[Ww][Aa][Ss]|[Oo][Nn])`;
const KEY_PART = String.raw`${KEY_WORD}|\([^()\r\n=:\d]*\)`;
const KEY = new RegExp(
  String.raw`(?<![\w\]-]|[\w\]-]\.|%(?=5[BbDd]))(${KEY_WORD}(?:${SPACE}+(?:${KEY_PART})){0,4})(?:${QUOTE}\s*(?:=>|->|[=:]|%3[AaDd])${SPACE}*${QUOTE}|${SPACE}+${WORD_SEPARATOR}${SPACE}+|(\.?${SPACE}+)(?=[#(]?\+?\d|\[phone\]))`,
  'g',
);
// The rest of a line
const LINE = /[^\r\n]*/y;
// What a line that goes on to the next ends with
const OPENERS = new Set([',', '[', '{', '(']);
// A token of one word followed by the next parameter of a link (?token=abc&page=2)
const QUERY_TOKEN = /[^\s&]*(?=&[\w.[\]-]+=)/y;
// What scrubbing leaves in place of a value. Scrubbed again (an error can wrap a scrubbed message),
// a value that is only a marker stays as it is. A phone number under a key goes as the key's
// value does, as one after a phone word goes with the rest of its line.
const MARKER = /^(?:(?:Bearer|Basic)\s+)?\[(?:Filtered|email|date|card|iban)\]$/;

// The words a key written as words apart can end with ("Phone no:", "Secret key:"), which are no
// key alone
// The spaces between words apart
const WORDS_APART = new RegExp(`${SPACE}+`);
const KEY_ENDINGS = new Set(['number', 'no', 'num', 'nr', 'code', 'key', 'word', 'date', 'day', 'id']);
const NOT_A_KEY = classifyReadings([]);

/**
 * Whether the value under a key written in text as `written` is sensitive, and whether it is a
 * token's or a number's. Words apart are sensitive when any of them is but a key ending ("Card
 * holder", "Your password is"), or any two side by side joined (Pass word, Sort code), but for a
 * pair of which either word is a key that is no one's data ("with errorCode"). Words that join
 * into a key that is no one's data are no key (Account type, Status code), unless the last is a
 * sensitive key alone ("bottle names" is read as "names", though bottleNames is no key).
 */
function classifyWrittenKey(written) {
  // Spaces in an index part no words
  const words = withBrackets(written).replace(/\[[^\][]*\]/g, (index) => index.replace(/\s+/g, '')).split(WORDS_APART);
  if (words.length === 1) return classifyKey(written);
  const names = words.map(nameOf);
  const isEnding = (i) => KEY_ENDINGS.has(names[i].toLowerCase());
  const lastIsKey = !isEnding(names.length - 1) && classifyKey(words[words.length - 1]).sensitive;
  if (!lastIsKey && isException(normaliseKey(names.join('')))) return NOT_A_KEY;
  const readings = words.flatMap((word, i) => [
    ...(isEnding(i) ? [] : keyReadings(word)),
    ...(i > 0 && !isException(normaliseKey(names[i - 1])) && !isException(normaliseKey(names[i])) ? [names[i - 1] + names[i]] : []),
  ]);
  return classifyReadings(readings);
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

// The line breaks and blank lines (of spaces or none) after a line, up to a line that holds more
const TO_NEXT_TEXT = new RegExp(String.raw`(?:\r\n?|\n)(?:${SPACE}*(?:\r\n?|\n))*(?=${SPACE}*\S)`, 'y');
/** Where the next line after `end` that holds more than spaces starts, or -1 when there is none. */
const nextLineWithText = (text, end) => {
  TO_NEXT_TEXT.lastIndex = end;
  return TO_NEXT_TEXT.test(text) ? TO_NEXT_TEXT.lastIndex : -1;
};

/**
 * Where the value of a key that starts at `start` ends: at the end of the last line it goes on
 * to. One that is empty on its line goes on to the next line that holds anything. Any value goes
 * on to each next line that starts with a space, a tab or a "-" (a YAML list or block, a line of a
 * value that wraps), and to the line after one that ends with a comma or an opening bracket.
 * Blank lines between are passed over.
 */
function valueEnd(text, start, kind) {
  if (kind.token) {
    QUERY_TOKEN.lastIndex = start;
    if (QUERY_TOKEN.test(text)) return QUERY_TOKEN.lastIndex;
  }
  let end = lineEnd(text, start);
  const last = lastCharacter(text, start, end);
  // The value is on a line after, or the line before ends with a comma or an opening bracket
  let opened = last === '' || OPENERS.has(last);
  for (;;) {
    const from = nextLineWithText(text, end);
    if (from === -1 || (!opened && !/[\s-]/.test(text[from]))) return end;
    end = lineEnd(text, from);
    opened = OPENERS.has(lastCharacter(text, from, end));
  }
}

/** `text` with the value of each sensitive key filtered, from its separator to the end of its line. */
function scrubKeyValues(text) {
  let out = '';
  let copied = 0; // how much of `text` is in `out`
  KEY.lastIndex = 0;
  for (let match = KEY.exec(text); match; match = KEY.exec(text)) {
    const kind = classifyWrittenKey(match[1]);
    const beforeNumber = match[2] !== undefined;
    // A value of a key that isn't sensitive may hold keys of its own, as a URL does
    if (!kind.sensitive || (beforeNumber && !kind.numberKey)) continue;
    const start = KEY.lastIndex;
    const end = valueEnd(text, start, kind);
    const value = text.slice(start, end).trim();
    if (value === '' || MARKER.test(value)) continue;
    out += text.slice(copied, start) + FILTERED;
    copied = end;
    KEY.lastIndex = end;
  }
  return out + text.slice(copied);
}

// 1990-04-12 (with or without a time), 12/04/1990, 12.4.1990, 12-04-1990, no part of a longer number
const DATE = /(?<!\d)(?:\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z?)?|\d{1,2}[/.-]\d{1,2}[/.-]\d{4})(?!\d)/g;
// 13 to 19 digits, in groups or not, that are no part of a longer number; replaced only when the
// Luhn check says it's a card number
const CARD = /(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g;
const IBAN = /(?<![A-Za-z])[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,3})?[A-Za-z0-9]*/g;
// A + or a 0 and 8 to 12 more digits, or an area code in brackets and 8 to 12 more, in groups or
// not, that is no part of a longer number. It can be glued on to a word ("guest_0412 345 678"), and
// one that starts with a + to a number before it.
const PHONE = /(?:(?<!\+)\+|(?<![\d+])(?:\(\d{1,4}\)|0))(?:[ -]?\d){8,12}(?!\d)/g;
// A number of four digits or more glued to a word a number can follow ("phone0412345678",
// "pin1234", "account_12 3456", "code482913"), or of three to a card's security code word
// ("cvc123"), and the rest of its line. Words that only end with one are read so too ("hotel2024").
const GLUED_NUMBER = new RegExp(
  String.raw`(?:(?<=(?:${NUMBER_WORDS.join('|')})(?:no|num|number|nr)?[-_#]?)\+?\d(?:[ -]?\d){3}|(?<=cv[cv][-_#]?)\d{3})[^\r\n]*`,
  'gi',
);

function passesLuhn(digits) {
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    let digit = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) digit = digit * 2 > 9 ? digit * 2 - 9 : digit * 2;
    sum += digit;
  }
  return sum % 10 === 0;
}

const cardFiltered = (match) => (passesLuhn(match.replace(/\D/g, '')) ? '[card]' : match);

/**
 * `text` with every email, token, date, card number, phone number and sensitive key=value
 * replaced. The shapes go first, so keys are read in text as a second scrub would read them. A
 * shape can start straight after a number, where one before it may end, so shapes glued together
 * are read the first time as the second would read them, with what each puts in their place
 * between them.
 */
export function scrubWholeText(text) {
  const withShapesFiltered = text
    .replace(BEARER, (_, scheme) => `${scheme} ${FILTERED}`)
    .replace(JWT, (_, before) => `${before}${FILTERED}`)
    .replace(EMAIL, '[email]')
    .replace(IBAN, '[iban]')
    .replace(DATE, '[date]')
    .replace(CARD, cardFiltered)
    .replace(GLUED_NUMBER, FILTERED)
    .replace(PHONE, '[phone]')
    // A card number a phone number was glued to, now apart from it
    .replace(CARD, cardFiltered);
  return scrubKeyValues(withShapesFiltered);
}

// Error text can carry a player's input at any length. Each string is cut to READ_LENGTH before it
// is scrubbed, and what scrubbing leaves to SENT_LENGTH, with CUT at its end: what a shape cut in
// two at READ_LENGTH leaves unread lies past SENT_LENGTH, and goes. CUT is scrubbed with the rest,
// so a value cut short is read as the next scrub will read it.
const SENT_LENGTH = 8192;
const READ_LENGTH = 2 * SENT_LENGTH;
const CUT = '\n[cut]';
// What a second scrub of what is left can add (a value cut short goes on to CUT, and is filtered)
const CUT_ROOM = 64;

/** `text` scrubbed, and cut short when it is long. */
function scrubText(text) {
  if (typeof text !== 'string') return text;
  const scrubbed = scrubWholeText(text.slice(0, READ_LENGTH));
  if (scrubbed.length <= SENT_LENGTH) return scrubbed;
  return scrubWholeText(scrubbed.slice(0, SENT_LENGTH - CUT.length - CUT_ROOM) + CUT);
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
