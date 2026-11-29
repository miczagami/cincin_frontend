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

// Keys whose values are personal or secret, compared lower-case with -, _ and spaces removed
const SENSITIVE_KEY = new RegExp([
  'e?mail', 'token', 'secret', 'passw', 'authoriz', 'cookie', 'session', 'signature', 'apikey',
  '^name$', 'firstname', 'lastname', 'fullname', 'displayname', 'givenname', 'familyname', 'surname', 'nickname', 'username',
  '^dob', 'dateofbirth', 'birth', 'phone', 'address',
  '^card', 'cardnumber', 'ccnum', '^pan$', 'cvc', 'cvv', 'expiry', 'iban', 'accountnumber',
].join('|'));

const isSensitiveKey = (key) => SENSITIVE_KEY.test(key.toLowerCase().replace(/[-_\s]/g, ''));

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const JWT = /\beyJ[\w-]+\.[\w-]+(?:\.[\w-]*)?/g;
const BEARER = /\b(Bearer|Basic)\s+[\w.~+/=-]+/gi;
// key=value and "key": "value", as in query strings, logged objects and JSON
// (a value stops at ? and #, so a URL's query string is read as key=value pairs of its own)
const KEY_VALUE = /([A-Za-z][\w-]*)(["']?\s*[=:]\s*["']?)([^"'&?#\s,;)}\]]+)/g;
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
  return text
    .replace(BEARER, (_, scheme) => `${scheme} ${FILTERED}`)
    .replace(JWT, FILTERED)
    .replace(EMAIL, '[email]')
    .replace(KEY_VALUE, (match, key, separator) => (isSensitiveKey(key) ? `${key}${separator}${FILTERED}` : match))
    .replace(DATE, '[date]')
    .replace(CARD, (match) => (passesLuhn(match.replace(/\D/g, '')) ? '[card]' : match))
    .replace(IBAN, '[iban]');
}

/** A URL without its query string or fragment, where tokens and Stripe session IDs travel. */
function scrubUrl(url) {
  return typeof url === 'string' ? scrubText(url.replace(/[?#].*$/, '')) : url;
}

/** `value` with sensitive keys filtered and every string scrubbed, at any depth. */
function scrubValue(value, depth = 0) {
  if (typeof value === 'string') return scrubText(value);
  if (value === null || typeof value !== 'object' || depth > 10) return value;
  if (Array.isArray(value)) return value.map((item) => scrubValue(item, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [
    key,
    isSensitiveKey(key) ? FILTERED : scrubValue(item, depth + 1),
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
    .filter(([name]) => !isSensitiveKey(name))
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
