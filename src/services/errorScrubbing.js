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
// separator, as in "phone 0412 345 678"), a secret's or a name's (whose value can be written
// straight after the key too: "token abc123", "holder Jane Citizen"), or none.
const SENSITIVE_WORDS = {
  name: ['name'], nick: ['name'], label: ['name'], holder: ['name'], owner: ['name'], recipient: ['name'], contact: ['name'], author: ['name'],
  dob: ['number'], birth: ['number'], born: ['number'], phone: ['number'], mobile: ['number'], cell: ['number'], tel: ['number'],
  msisdn: ['number'], address: [], mail: [], card: ['number'], ccnum: [], cvc: ['number'], cvv: ['number'], expir: ['number'], iban: ['number'],
  bsb: ['number'], account: ['number'], acct: ['number'], routing: [], pass: ['secret'], pwd: ['secret'], apikey: ['token', 'secret'], sortcode: [],
  secret: ['token', 'secret'], pin: ['number'], otp: ['token', 'number', 'secret'], token: ['token', 'secret'], jwt: ['token', 'secret'],
  fcm: ['token', 'secret'], xaccess: ['token', 'secret'], auth: ['token', 'secret'], cookie: ['token', 'secret'], session: ['token', 'secret'],
  signature: ['token', 'secret'], credential: ['secret'],
};
// Keys too short to be read inside others, sensitive only whole: a pan, a pw, a sid, a ph, a mob, an
// acc, an A/C, an exp, an alt
const WHOLE_KEYS = {
  pan: [], pw: ['secret'], sid: ['token', 'secret'], ph: ['number'], mob: ['number'], acc: ['number'], 'a/c': ['number'], exp: ['number'], alt: [],
};
const wordsOf = (words, kind) => Object.keys(words).filter((word) => words[word].includes(kind));
/** A pattern of the words of `kind`, held anywhere or whole as WHOLE_KEYS says, and of `extra`. */
const anyOf = (kind, extra = []) => {
  const whole = wordsOf(WHOLE_KEYS, kind);
  return [...wordsOf(SENSITIVE_WORDS, kind), ...(whole.length ? [`^(?:${whole.join('|')})$`] : []), ...extra].join('|');
};
const SENSITIVE = new RegExp(`${Object.keys(SENSITIVE_WORDS).join('|')}|(?:code|key)(?:id|hash|value)?s?$|^(?:${Object.keys(WHOLE_KEYS).join('|')})$`);
// Keys of tokens, and of numbers: a code's is both ("verification code 482913")
const TOKEN_KEY = new RegExp(anyOf('token', ['(?:code|key)$']));
// The words a number can follow, with a space or glued on ("phone 0412 345 678", "code482913")
const NUMBER_WORDS = [...wordsOf(SENSITIVE_WORDS, 'number'), 'code'];
const NUMBER_KEY = new RegExp(anyOf('number', ['code']));
// Keys that hold a sensitive word but are known to be no one's data, each the whole key, with or
// without an s
const NOT_SENSITIVE = new Set([
  'bottlenames', 'filenames', 'modelnames', 'eventnames', 'classname', 'pathname', 'namespace', 'mobileapp', 'mobileos', 'phonemodel', 'telemetry', 'spinner',
  'pinot', 'accounttype', 'hotpot', 'errorcode', 'statuscode', 'httpcode', 'gamecode', 'countrycode', 'keycode', 'primarykey',
  'foreignkey', 'sortkey', 'cachekey', 'passport', 'passenger', 'passed', 'compass', 'bypass', 'passive', 'passthrough', 'placeholder',
]);
// Keys sensitive only in text, and only alone, as they are short and their values are often no one's
// data: To: and From: name people, "value": is what express-validator writes a field's value under
const TEXT_KEYS = new Set(['to', 'from', 'value']);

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
    address: sensitive.some((key) => key.includes('address')),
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
// What can be written between the groups of a card or phone number: a space, a no-break, figure,
// thin or narrow space, or a dash of any kind
const GROUP = String.raw`[ \u00a0\u2007\u2009\u202f\u2010-\u2014-]`;
// Or what can be between an IBAN's: one of those or a dot
const IBAN_GAP = String.raw`[.${GROUP.slice(1)}`;
// An IBAN's groups after its country's code and check digits: two to seven of four letters or digits,
// and up to three after them, apart by IBAN_GAP or not
const IBAN_GROUPS = String.raw`(?:${IBAN_GAP}?[A-Za-z0-9]{4}){2,7}(?:${IBAN_GAP}?[A-Za-z0-9]{1,3})?`;
const MONTH = String.raw`(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)(?![A-Za-z])\.?`;
const DAY = String.raw`\d{1,2}(?:st|nd|rd|th)?`;
const DAY_NUMBER = String.raw`(?:3[01]|[12]\d|0?[1-9])`;
const MONTH_NUMBER = String.raw`(?:1[0-2]|0?[1-9])`;
// 1990-04-12 (with or without a time), 1990/04/12, 12/04/1990, 12.4.1990, 12-04-1990, 12 04 1990,
// no part of a longer number; 12 April 1990, 12th April 1990, 12th of April 1990, 12-Apr-1990,
// 12.Apr.1990, 12/Apr/1990, 12 April, 1990, April 12, 1990, Apr-12-1990; and 12/04/90 or 12-04-90,
// no part of a longer number or a version (v1.10.20)
const DAY_MONTH_YEAR = String.raw`${DAY}(?: of)?[ ./-]${MONTH},?[ ./-]\d{4}`;
const DATE_FORMS = [
  String.raw`(?<!\d)(?:\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z?)?|\d{4}[/.]\d{1,2}[/.]\d{1,2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{4}|${DAY_MONTH_YEAR}|${DAY_NUMBER} ${MONTH_NUMBER} (?:19|20)\d{2})(?!\d)`,
  String.raw`${MONTH}[ -]${DAY},?[ -]\d{4}(?!\d)`,
  String.raw`(?<![\w./-])(?:${DAY_NUMBER}\/${DAY_NUMBER}\/|${DAY_NUMBER}-${DAY_NUMBER}-)\d{2}(?![\d/-])`,
];
// The groups of a number glued on after a token that ends with digits ("sk-ant-abc_0412 345 678",
// ".../services/T0/B0/XyZ/0412 345 678"), or of a date's ("sk-ant-abc_04/12/1990"), and what is glued
// on to the last: the token reads the number's first group, and these the rest, so no group of it
// is left. A date apart from the token ("Bearer abc123 12/04/1990") is no group of it: it is a date,
// when it is a whole one with no group after it ("Bearer abc123 12 April" leaves no day,
// "sk-ant-abc_1.06.12.34" and "Bearer abc 12 05 2018 345" no group); one with a month's name is a
// date whatever follows it ("Bearer abc123 12 April 1990 0412 345 678").
const GROUP_GAP = String.raw`(?:${GROUP}{1,2}|[./])`;
const WHOLE_DATE = String.raw`(?:${DATE_FORMS.map((form) => `(?:${form})`).join('|')})(?!${GROUP_GAP}\d)`;
const GROUPS_AFTER = String.raw`(?:(?:(?<=\d)${GROUP_GAP}(?!${WHOLE_DATE}|${DAY_MONTH_YEAR}(?!\d))\d+)+[\w-]*)?`;
// An address joined on to the one before ("jane@x.com+bob@y.com") can't start a match of its own,
// as the lookbehind reads the text as it was, so a match runs on to the end of the run, up to its
// last ".tld". That tail can't fail, so it reads the run once.
// The @ can be written as in a URL (%40) or in HTML (&#64;, &#x40;). A domain that ends with a
// country's code an IBAN's digits run on from ("jane@x.DE89 3704 0044 0532 0130 00") takes the IBAN
// with it, as the two can't be told apart.
const EMAIL = new RegExp(String.raw`(?<![A-Z0-9._%+-])[A-Z0-9._%+-]+(?:@|%40|&#64;|&#x40;)[A-Z0-9.-]+\.[A-Z]{2,}(?:[A-Z0-9._%+@-]*\.[A-Z]{2,})?(?:(?<=\.[A-Z]{2})\d{2}${IBAN_GROUPS})?`, 'gi');
// A JWT starts at the first "eyJ" of its run of word characters and dashes that follows no letter
// (its header can hold "-eyJ" too, and a number can be glued on before it), so a match starts only
// where a run starts: the lookahead finds that first "eyJ", and what comes before it in the run is
// kept. A run with no token in it is read once, not once from each "eyJ" in it.
const JWT = new RegExp(String.raw`(?<![\w-])(?=([\w-]*?)(?<![A-Za-z_])eyJ)\1eyJ[\w-]*\.[\w-]+(?:\.[\w-]*)?${GROUPS_AFTER}`, 'g');
// A token after its scheme, glued on after letters too ("xBearer abc"), and its padding: an = in it
// is no part of it ("Bearer abc=x" is a key and its value)
const BEARER = new RegExp(String.raw`(Bearer|Basic)\s+[\w.~+/-]+(?:=+(?=[\s,;&)\]}>]|$))?${GROUPS_AFTER}`, 'gi');
// A private key (or any block in PEM), from its BEGIN line to its END line, or to the end of the
// text when it has none
const PEM = /-----BEGIN [A-Z0-9 ]*-----(?:(?!-----END )[\s\S])*(?:-----END [A-Z0-9 ]*-----)?/g;
// Stripe's secret and webhook keys, and its customer, payment method, payment and checkout IDs
const STRIPE_KEY = new RegExp(String.raw`(?<![A-Za-z_-])(?:(?:sk|rk|pk)_(?:live|test)|whsec)_\w+${GROUPS_AFTER}`, 'g');
const STRIPE_ID = new RegExp(String.raw`(?<![A-Za-z_-])(?:cus|pm|pi|seti|acct|cs_(?:live|test))_\w{6,}${GROUPS_AFTER}`, 'g');
// Slack's and GitHub's tokens, and Anthropic's, OpenAI's, SendGrid's, AWS's and Google's keys, by
// their shape alone
const SERVICE_TOKEN = new RegExp(String.raw`(?<![A-Za-z_-])(?:xox[abposr]-[\w-]+|gh[pousr]_\w{20,}|github_pat_\w+|sk-(?:ant|proj)-[\w-]+|SG\.[\w-]{8,}\.[\w-]{8,}|AKIA[0-9A-Z]{16}|AIza[\w-]{30,})${GROUPS_AFTER}`, 'g');
// A Slack webhook's path, which posts to its channel
const SLACK_WEBHOOK = new RegExp(String.raw`(hooks\.slack\.com\/services\/)[\w/-]+${GROUPS_AFTER}`, 'gi');
// The row Postgres failed to write, which holds its columns' values: from its opening bracket to
// the next that closes a line, over lines too, or to the end of the text
const FAILING_ROW = /Failing row contains \(/g;
const ROW_END = /\)(?=\.?(?:[\r\n]|$))/g;
function scrubFailingRows(text) {
  let out = '';
  let copied = 0;
  FAILING_ROW.lastIndex = 0;
  for (let match = FAILING_ROW.exec(text); match; match = FAILING_ROW.exec(text)) {
    const start = FAILING_ROW.lastIndex - 1;
    ROW_END.lastIndex = start;
    const end = ROW_END.exec(text) ? ROW_END.lastIndex : text.length;
    out += text.slice(copied, start) + FILTERED;
    copied = end;
    FAILING_ROW.lastIndex = end;
  }
  return out + text.slice(copied);
}
// A part of a path of 20 or more word characters or dashes, after a part that names a reset, a
// verification, an invite, a token, a magic link or a shared one: the token the link carries
const PATH_TOKEN = /\/([\w-]{20,})(?=[/?#\s]|$)/g;
const PATH_TOKEN_PART = new RegExp(['reset', 'verif', 'invite', 'magic', 'shared', ...wordsOf(SENSITIVE_WORDS, 'secret')].join('|'), 'i');
// A one-time code before the words that name it ("482913 is your verification code")
const NAMED_CODE_WORDS = ['code', 'pin', ...wordsOf(SENSITIVE_WORDS, 'secret')];
// The words after it
const NAMED_CODE_AFTER = String.raw`[^\S\r\n]+is[^\S\r\n]+your[^\S\r\n]+(?:[\w-]+[^\S\r\n]+){0,3}(?=[\w-]*(?:${NAMED_CODE_WORDS.join('|')}))[\w-]+(?![\w-])`;
const NAMED_CODE = new RegExp(String.raw`(?<![\w-])\d{4,8}(?=${NAMED_CODE_AFTER})`, 'gi');
// Who is signed in, to the end of the line, glued on after a number too ("9signed in as")
const SIGNED_IN = /(?<![A-Za-z])((?:signed|logged)[^\S\r\n]+in[^\S\r\n]+as[^\S\r\n]+)[^\r\n]+/gi;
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
// The names of the markers scrubbing puts in place of a shape ("[email]"), and a pattern of one
const SHAPE_NAMES = ['email', 'date', 'phone', 'card', 'iban'];
const SHAPE = String.raw`\[(?:${SHAPE_NAMES.join('|')})\]`;
// the names of the markers it puts in place of a Stripe key or ID, and a pattern of a name and of a marker
const TOKEN_MARKER_NAMES = ['stripe key', 'stripe id'];
const TOKEN_MARKER_NAME = `(?:${TOKEN_MARKER_NAMES.join('|')})`;
const TOKEN_MARKER = String.raw`\[${TOKEN_MARKER_NAME}\]`;
// and of every marker it puts in place of a value or a token
const MARKER_NAMES = ['Filtered', ...SHAPE_NAMES, ...TOKEN_MARKER_NAMES, 'cut'];
const ANY_MARKER = String.raw`\[(?:${MARKER_NAMES.join('|')})\]`;
// The password of a link's user, scheme://user:password@host, and the host after it. A password can
// hold an @, a /, a ?, a # or an address ("p@ss/w0rd", "1234#hunter2/x@db.example.com"), so it runs
// to the last @ of its run, at most LINK_PASSWORD_REACH on, as a password can be long. Its run ends at
// a space, at another link's :// and at a double quote that closes a string (a , : } or ] after it:
// '{"dsn":"postgres://u:s3cret@db","b":"ops@example.com"}' keeps its next key). It is read first,
// before the tokens and shapes, so none of them glued on in it cuts it short ("u:hunter2token9x@db",
// "u:eyJabc.def!s3cretXYZ@db"), and filtered up to its @, which is left (scrubLinkPasswords). The
// rest is read after the shapes, so an address in it is [email] by then, and a shape glued on to its
// host is a shape: a password left runs to the last @ or [email] of its run, and one with no @ before
// that quote or that link runs on past them to its last @ before a space, at most
// LINK_FALLBACK_REACH on, or to an address there, whatever is before it ('u:hun",ter2@db',
// 'u:ab://cd@db', 'u:hunter2","[email]'), and the rest of the text goes with it, as what it crossed can
// be a later field or link with a key's value in it, on its line or after ('{"url":"http://h:3000",
// "password":"p@ss word2"}'). A link's user can't be told from a host, nor a host from an address's
// domain, so the host after that @ goes with it, an IPv6 address in square brackets too, its port
// too, the accepted over-filter, up to a / ?
// # , ; & | \ < > or bracket, a quote (written as in HTML or a JavaScript string, it starts with one
// of those), a space, another link's scheme, or a sign a key's value can follow (a : that no port's
// digits do, an =, either written as in a URL, or a fullwidth colon: "u:p@db: hunter2"). What follows
// it, a path, a query or another link, is left to the shape and key rules, as is a host that is a
// key's word (linkFiltered). A scheme, of up to 32 characters, can be glued on to a word or a number
// ("12/04/1990https://", "DatabaseUrlpostgresql://"). A password filtered is not read again, but for
// its @ and its host after it, when they are left.
const LINK_PASSWORD_REACH = 1024;
const LINK_FALLBACK_REACH = 256;
const SCHEME = String.raw`[A-Za-z][\w+.-]{0,31}:\/\/`;
const QUOTE_MARK = String.raw`["']|%2[27]`;
const CLOSING_QUOTE = String.raw`(?:"|%22|&(?:quot|#34);|\\u0022)(?=[,:}\]])`;
const PASSWORD_CHARACTER = String.raw`(?:(?!:\/\/|\s|${CLOSING_QUOTE})[^])`;
const HOST_CHARACTER = String.raw`(?:(?!${SCHEME}|\s|${QUOTE_MARK}|:(?!\d)|%(?:25)?3[AaDd])[^/?#,;&|\\<>()[\]{}=\uff1a])`;
// A host: its name and its port, or an IPv6 address in square brackets and its port
const HOST = String.raw`(?:\[[\dA-Fa-f:.]*\](?::\d+)?|${HOST_CHARACTER}*)`;
// What starts a link's password: its scheme and user, and its ":", but for a password filtered,
// unless its @ is next
const LINK_USER = String.raw`(${SCHEME}[^\s:@/]*:)(?!\[Filtered\](?!@))`;
// A password to the last @ of its run, and one past where its run ends, which takes the rest of the
// text
const PASSWORD_TO_AN_AT = String.raw`(?:${TOKEN_MARKER}|${PASSWORD_CHARACTER}){0,${LINK_PASSWORD_REACH}}`;
const PASSWORD_ACROSS = String.raw`\S{1,${LINK_FALLBACK_REACH}}`;
const LINK_PASSWORD_FIRST = new RegExp(String.raw`${LINK_USER}(?:(${PASSWORD_TO_AN_AT})@|${PASSWORD_ACROSS}@)`, 'g');
// The keys of a query or a path in a password read so ("localhost:3000/x?password=ab@",
// "/x/password:ab@"), up to an = or a :, or either written as in a URL: after a ?, &, ; or #, a key
// that can hold a / or a : ("x:password=", "password/x="), as each word of it is read; and after a /,
// or a ? or & written as in a URL, a key up to the next of them, so a key after one is read on its own
// ("a%26pw=")
const QUERY_KEYS = [/[?&;#]([^\s=?&;#]+)(?:[=:]|%3[AaDd])/g, /(?:\/|%26|%3[Ff])((?:(?!%26|%3[Ff])[^\s=?&;#/])+)(?:[=:]|%3[AaDd])/g];
/**
 * `text` with each link's password filtered up to its @, which is left for its host to be read after
 * the shapes (LINK_PASSWORD); or, when what was read holds a sensitive key of a query, whose value can
 * run on past the @ ("localhost:3000/x?password=ab@cd hunter2"), with the rest of its line; or, for a
 * password that runs on past where its run ends (as LINK_PASSWORD reads one), with the rest of the
 * text, so no token, shape or glued rule takes only a part of it.
 */
function scrubLinkPasswords(text) {
  let out = '';
  let copied = 0;
  LINK_PASSWORD_FIRST.lastIndex = 0;
  for (let match = LINK_PASSWORD_FIRST.exec(text); match; match = LINK_PASSWORD_FIRST.exec(text)) {
    out += text.slice(copied, match.index) + match[1] + FILTERED;
    if (match[2] === undefined) return out; // one past where its run ends, with the rest of the text
    const keyInIt = QUERY_KEYS.some((keys) => [...match[2].matchAll(keys)].some((key) => classifyKey(key[1]).sensitive));
    const end = keyInIt ? lineEnd(text, LINK_PASSWORD_FIRST.lastIndex) : LINK_PASSWORD_FIRST.lastIndex - 1;
    copied = end;
    LINK_PASSWORD_FIRST.lastIndex = Math.max(end, LINK_PASSWORD_FIRST.lastIndex);
  }
  return out + text.slice(copied);
}
const LINK_PASSWORD = new RegExp(String.raw`${LINK_USER}(?:${PASSWORD_TO_AN_AT}(?:(@)|\[email\])(${HOST})|${PASSWORD_ACROSS}(?:@|\[email\])[^]*)`, 'g');
// A host that is a sensitive key's word, as a key is written, numbered or not ("u:p@name Jane",
// "u:p@password1=hunter2", "u:p@secret_key is"), with its port, is no host, but not one with a "." in
// it, or a digit and letters, as a host's name has ("passwordZq9valueQ"), nor one with a "-" before
// more of it ("auth-db", "token-service"), but for one whose words joined are a key's word whole
// ("api-key", "first-name", WHOLE_KEY_WORD). Its last word is a key's word whole ("accessToken",
// "secret_key"): one that only starts with a key's word has a value glued on to it ("passwordhunter2",
// "nameJane"), which goes, its key's word left for the key rules ("password[Filtered]"); one that ends
// with a key's word with no break before it is a key ("guestsecret", ENDING_KEY_WORD)
const KEY_WORD_HOST = /^([A-Za-z_]+(?:-+[A-Za-z_]+)*\d*-*)(?::\d+)?$/;
const DASH_BETWEEN = /[A-Za-z_]-+[A-Za-z_]/;
// A key's words: apart by "_", or a capital after a small letter ("access_token", "accessToken")
const KEY_WORD_BREAK = /_|(?<=[a-z])(?=[A-Z])/;
/** Whether a key's word, lower-case, is a key's word whole, one or more of it ("names"). */
const isWholeKeyWord = (word) => WHOLE_KEY_WORD.test(word) || WHOLE_KEY_WORD.test(word.replace(/s$/, ''));
/** The last word of a key's name, with no number after it ("Token" of "accessToken1"). */
const lastWordOf = (name) => name.match(/^[A-Za-z_]+/)[0].split(KEY_WORD_BREAK).filter(Boolean).at(-1) ?? '';
/**
 * A link's user and its password filtered (LINK_PASSWORD), and its host with them, but for a host that
 * is a key's word (KEY_WORD_HOST) not before a double quote, which no key rule reads after it: that one
 * is left with its @, or after the address its password ended at, for the key rules, which filter its
 * value; or, when it only starts with one, that word.
 */
function linkFiltered(match, user, at, host, offset, text) {
  const name = host === undefined ? undefined : KEY_WORD_HOST.exec(host)?.[1];
  const dashed = name && DASH_BETWEEN.test(name);
  const keyWord = name && (dashed ? isWholeKeyWord(normaliseKey(name))
    : isWholeKeyWord(normaliseKey(lastWordOf(name))) || ENDING_KEY_WORD.test(normaliseKey(name.match(/^[A-Za-z_]+/)[0])));
  const leading = name && !dashed && !keyWord ? LEADING_KEY_WORD.exec(name)?.[0] : undefined;
  if (!(keyWord || leading) || text[offset + match.length] === '"' || !classifyKey(name).sensitive) return `${user}${FILTERED}`;
  return `${user}${FILTERED}${at ?? ''}${leading ? `${leading}${FILTERED}` : host}`;
}
// An index after a key's name: [1], ['1'], [ 1 ], ['first name'], or %5B1%5D or %5B%27name%27%5D,
// as in a URL, or what scrubbing put in place of a Stripe ID or key; but not what scrubbing put in
// place of a key's value, which ends its line, so a word it is glued on to is read again as it was the
// first time ("name is[Filtered]")
const KEY_INDEX = String.raw`(?:\[(?!Filtered\][\r\n])|%5[Bb])${SPACE}*(?:(?:"[^"\r\n\]]*"|'[^'\r\n\]]*'|%2[27](?:[\w .-]|%20)*%2[27]|${TOKEN_MARKER_NAME}|[\w.-]+)${SPACE}*)?(?:\]|%5[Dd])`;
// A word of a key: its name, with the indexes before it and the path and indexes after it. What
// scrubbing put in place of a shape is no index before it, so "[phone].password" is read from its name
const KEY_WORD = String.raw`(?:\d*\.?(?!${SHAPE})${KEY_INDEX})*\.?(?:\d+\.)?(?:[Aa]\/[Cc]|[\d-]*[A-Za-z_][\w-]*)(?:\.?${KEY_INDEX}|\.[\w-]+)*(?:\]|%5[Dd])?(?:\(s\)|\*|\))?`;
// A quote, a backtick or either escaped once or more (JSON written in a string: {\"name\":\"Jane\"}),
// or a quote written as in HTML (&quot;, &#34;), a JavaScript string (\u0022) or a URL (%22)
const QUOTE = String.raw`(?:\\*["'\`]|&quot;|&apos;|&#3[49];|\\u002[27]|%2[27])?`;
/** `word` matched in any case. */
const anyCase = (word) => word.replace(/[a-z]/g, (letter) => `[${letter}${letter.toUpperCase()}]`);
// The words that separate a key from its value as a separator does ("password was hunter2", "Name
// changed to Jane"), at the end of a line too, when the value is on the next
const SEPARATOR_WORDS = ['is', 'was', 'on', 'are', 'were'];
// and the words that do so before a "to"
const SEPARATOR_WORDS_BEFORE_TO = ['set', 'changed', 'updated'];
const WORD_SEPARATOR = String.raw`(?:${SEPARATOR_WORDS.map(anyCase).join('|')}|(?:${SEPARATOR_WORDS_BEFORE_TO.map(anyCase).join('|')})${SPACE}+${anyCase('to')})`;
/**
 * A pattern of `marker` in up to three quotes, backticks or brackets, each spaced from the next or
 * not ("["[email]"]", "[ [phone] ]", "( "[date]" )"), or in none.
 */
const wrapped = (marker) => String.raw`(?:["'\`<(\[]${SPACE}*){0,3}(?:${marker})(?:${SPACE}*[\]"'\`>)]){0,3}`;
// What scrubbing put in place of a shape, a Stripe ID or key or a token, in quotes, backticks or
// brackets (wrapped) or not, is a word of a key, its first too ("Password for [date] is",
// "Password for "[email]" is", ""[email]" is", "["[email]"] is", "[Filtered] is"); but not a
// "[Filtered]" that ends its line, as a value filtered does, so a separator on the next line is read
// again as it was the first time, nor a code's before the words that name it ("[Filtered] is your
// verification code", NAMED_CODE)
const MARKER_WORD = wrapped(String.raw`${SHAPE}|${TOKEN_MARKER}|\[Filtered\](?![\r\n]|${NAMED_CODE_AFTER})`);
// After the first, a word of a key can be one in round brackets with no separator or digit in it
// ("Password (old)"), a number or a version ("Guest name 2", "Name #2", "app 2.0"), or a marker
const KEY_PART = String.raw`${KEY_WORD}|\([^()\r\n=:\d]*\)|#?\d+(?:\.\d+)*|${MARKER_WORD}`;
// What separates a key from its value: =, :, =>, ->, a fullwidth colon, a dash, the end of an XML
// element's tag, %3D or %3A (written as in a URL once or twice), with any quotes; a -, | or ~ with
// spaces around it; or a separator word (SEPARATOR_NOT_BEFORE_NUMBER); or, after a key of a number,
// the space before a number that is no word of the key (captured)
const SEPARATOR_NOT_BEFORE_NUMBER = [
  String.raw`${QUOTE}\s*(?:=>|->|[=:\uff1a>\u2013\u2014]|%(?:25)?3[AaDd])${SPACE}*${QUOTE}`,
  String.raw`${SPACE}+(?:--?|[|~])${SPACE}+${QUOTE}`,
  String.raw`${SPACE}+${WORD_SEPARATOR}(?:${SPACE}+${QUOTE}|(?=[\r\n]|$))`,
];
const SEPARATOR = [
  ...SEPARATOR_NOT_BEFORE_NUMBER,
  String.raw`(\.?${SPACE}+)(?=[#(]?\+?\d|${SHAPE})(?!#?\d{1,2}${SPACE}*[:=])`,
].join('|');
// A key starts after no word, or after a quote written as in a URL, or an opening square bracket
// written as in a URL, or at a letter glued on after a closing square bracket ("[object Object]
// password=", "users[0]email="), or at an A/C glued on after a number ("678A/C"), or at a word after a
// run of dots and dashes (AFTER_JOINERS: "[phone].password=", "[phone]-pin=", "abc[phone]-.-pin=",
// '"[phone]"-.pin=', "x -.-pin="): after a dot, only where it starts its run, as one glued on after a
// word, a dot or a bracket is read as an index of a key that starts before it, so a run of them
// ("[Filtered].[Filtered].") is read once. Its words are read up to the first separator, so a second
// scrub reads the key the first read ("Phone on record [Filtered]" is read as "Phone on").
// The run of dots and dashes a key starts after follows no word, a "]" before a dash, or what
// scrubbing put in place of a shape, in up to three quotes, backticks or brackets, that no word is
// glued on to before it (whose key reads on through it). It is read back from the word after it
// only, so each run is read once, however long.
const AFTER_JOINERS = String.raw`(?=\w)(?<=(?:^|[^\w\].-]|\](?=-)|(?<![\w\].]|\w-)${ANY_MARKER}[\]"'\`>)]{0,3})[-.]+)`;
const keyBefore = (separator) => String.raw`(?:(?<![\w\]-](?<!%2[27]|%5[Bb]|\](?=[A-Za-z_])|\d(?=[Aa]\/[Cc](?![\w/])))|[\w\]-]\.|%(?=5[BbDd]|2[27]))|${AFTER_JOINERS})((?:${KEY_WORD}|${MARKER_WORD})(?:${SPACE}+(?:${KEY_PART})){0,4}?)(?:${separator})`;
const KEY = new RegExp(keyBefore(SEPARATOR), 'g');
// A separator of a key's at `at` in `text` (separatorAt)
const SEPARATOR_AT = new RegExp(SEPARATOR_NOT_BEFORE_NUMBER.join('|'), 'y');
/** Whether a key's separator is at `at` in `text`. */
function separatorAt(text, at) {
  SEPARATOR_AT.lastIndex = at;
  return SEPARATOR_AT.test(text);
}
// A key read on past a number in its words, which no number's key is: "password for user 42 is"
const KEY_PAST_NUMBER = new RegExp(keyBefore(SEPARATOR_NOT_BEFORE_NUMBER.join('|')), 'y');
// The spaces before each word of a key after its first
const NEXT_KEY_WORD = new RegExp(`${SPACE}+`, 'g');
/**
 * The key read on past the number after the key matched as `found`, from its first word or, when
 * that one is too many words before the separator, from a word after it ("The new password for game
 * 12 set to", "Display name for user 42 (guest) is"), or null when there is none.
 */
function keyPastNumber(text, found) {
  for (let at = 0; ; at = NEXT_KEY_WORD.lastIndex) {
    KEY_PAST_NUMBER.lastIndex = found.index + at;
    const match = KEY_PAST_NUMBER.exec(text);
    if (match) return match;
    NEXT_KEY_WORD.lastIndex = at;
    if (!NEXT_KEY_WORD.exec(found[1])) return null;
  }
}
// The rest of a line
const LINE = /[^\r\n]*/y;
// What a line that goes on to the next ends with
const OPENERS = new Set([',', '[', '{', '(', '\\']);
// What a line of a list or a block starts with: a list's written with its commas first too
const LIST_ITEM = /[\s*\u2022,-]|\d{1,3}[.)][^\S\r\n]/y;
// A value of empty quotes, and a line of a key and its separator
const EMPTY_QUOTES = /^\s*(["'`])\1?\s*,?\s*$/;
const KEY_LINE = /^[^\S\r\n]*[\w .-]{1,40}?[:=]/;
const ADDRESS_LINES = 10;
// A token of one word followed by the next parameter of a link (?token=abc&page=2)
const QUERY_TOKEN = /[^\s&]*(?=&[\w.[\]-]+=)/y;
// What scrubbing leaves in place of a value. Scrubbed again (an error can wrap a scrubbed message),
// a value that is only a marker stays as it is. A phone number under a key goes as the key's
// value does, as one after a phone word goes with the rest of its line.
const MARKER = new RegExp(String.raw`^(?:(?:Bearer|Basic)\s+)?\[(?:${MARKER_NAMES.filter((name) => name !== 'phone').join('|')})\]$`);

// The words a key written as words apart can end with ("Phone no:", "Secret key:"), which are no
// key alone
// The spaces between words apart
const WORDS_APART = new RegExp(`${SPACE}+`);
const KEY_ENDINGS = new Set(['number', 'no', 'num', 'nr', 'code', 'key', 'word', 'date', 'day', 'id']);
const NOT_A_KEY = classifyReadings([]);
// What scrubbing put in place of a shape, a Stripe ID or key or a token: a key with one as a word is
// sensitive
const MARKER_KEY_WORD = new RegExp(String.raw`(?<!\S)${wrapped(String.raw`${SHAPE}|${TOKEN_MARKER}|\[Filtered\]`)}(?!\S)`);
const TEXT_KEY = { sensitive: true, token: false, numberKey: false, address: false };

/**
 * Whether the value under a key written in text as `written` is sensitive, and whether it is a
 * token's or a number's. Words apart are sensitive when any of them is but a key ending ("Card
 * holder", "Your password is"), or any two side by side joined (Pass word, Sort code), but for a
 * pair of which either word is a key that is no one's data ("with errorCode"). Words that join
 * into a key that is no one's data are no key (Account type, Status code), unless the last is a
 * sensitive key alone ("bottle names" is read as "names", though bottleNames is no key). A key with
 * what scrubbing put in place of a shape or a token as a word is sensitive (""[email]" is").
 */
function classifyWrittenKey(written) {
  const kind = classifyWords(written);
  return kind.sensitive || !MARKER_KEY_WORD.test(written) ? kind : TEXT_KEY;
}
/** Whether the words of a key written in text are sensitive, as classifyWrittenKey says. */
function classifyWords(written) {
  // Spaces in an index part no words, and a record ID is none
  const allWords = withBrackets(written).replace(/\[[^\][]*\]/g, (index) => index.replace(/\s+/g, '')).split(WORDS_APART);
  const words = allWords.filter((word) => !isRecordId(word));
  if (words.length === 0) return NOT_A_KEY;
  if (allWords.length === 1) return TEXT_KEYS.has(normaliseKey(written)) ? TEXT_KEY : classifyKey(written);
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
 * to. One that is empty on its line, or only empty quotes, goes on to the next line that holds
 * anything, and one in a quote or an XML element (`quote`, opened before it, or CLOSING_TAG) to the
 * line that closes it, or to the end of the text (which is read only so far). Any value goes on to each next line that
 * starts with a space, a tab, a "-", a "*", a "•", a "," or a number and a "." or ")" (a list, a
 * YAML block, a line of a value that wraps),
 * and to the line after one that ends with a comma, an opening bracket or a backslash. An
 * address's goes on to the lines after it, up to ADDRESS_LINES of them, a blank line or a line of
 * another key. Blank lines between are passed over.
 */
function valueEnd(text, start, kind, quote) {
  if (kind.token) {
    QUERY_TOKEN.lastIndex = start;
    if (QUERY_TOKEN.test(text)) return QUERY_TOKEN.lastIndex;
  }
  let end = lineEnd(text, start);
  // What scrubbing put in place of a value in a quote took the quote's close with it
  const inQuote = quote && !MARKER.test(text.slice(start, end).trim());
  while (inQuote && !text.slice(start, end).includes(quote)) {
    const from = nextLineWithText(text, end);
    if (from === -1) break;
    end = lineEnd(text, from);
    start = from;
  }
  const last = lastCharacter(text, start, end);
  // The value is on a line after, or the line before ends with a comma, an opening bracket or a
  // backslash
  let opened = last === '' || OPENERS.has(last) || EMPTY_QUOTES.test(text.slice(start, end));
  for (let lines = 0; ; lines += 1) {
    const from = nextLineWithText(text, end);
    if (from === -1) return end;
    LIST_ITEM.lastIndex = from;
    const addressGoesOn = kind.address && lines < ADDRESS_LINES && !/\n[^\S\r\n]*\r?\n|\r[^\S\r\n]*\r/.test(text.slice(end, from))
      && !KEY_LINE.test(text.slice(from, lineEnd(text, from)));
    if (!opened && !LIST_ITEM.test(text) && !addressGoesOn) return end;
    end = lineEnd(text, from);
    opened = OPENERS.has(lastCharacter(text, from, end));
  }
}

// A word (and what scrubbing put in place of a shape glued on to it, as in "passwordvalue[phone]",
// and any bracket that closes after it) and the spaces after it, before more on its line
const WORD_BEFORE_MORE = new RegExp(String.raw`(?<![\w-])([\w-]+)(?:${ANY_MARKER})?[)\]]?${SPACE}+(?=\S)`, 'g');
// Words a value can follow with no separator: a secret's and a name's (SENSITIVE_WORDS)
const BARE_SECRET_KEY = new RegExp(anyOf('secret'));
const BARE_NAME_KEY = new RegExp(anyOf('name'));
// What starts a value after them: a word that holds a digit (of three characters or more) or has
// six or more; or a word that starts with a capital, or a quote or a bracket
const BARE_SECRET = /(?=\S*\d)\S{3}|\S{6}/y;
// Words after a secret's or a name's key that say what happened to it ("token expired"), and the
// spaces and punctuation after one: what follows on its line, whatever it is, is the value ("token
// rotated to abc123", "token expired; password hunter2"), and with nothing it is no value
const SAYS_WHAT_HAPPENED = ['expired', 'invalid', 'missing', 'required', 'revoked', 'rejected', 'refresh', 'refreshed', 'mismatch',
  'incorrect', 'changed', 'updated', 'verified', 'created', 'deleted', 'provided', 'accepted', 'generated', 'unavailable', 'malformed',
  'length', 'policy', 'strength', 'format', 'registered', 'restored', 'failed', 'rotated', 'stored', 'cleared', 'removed'];
const WHAT_HAPPENED = new RegExp(String.raw`(?:${SAYS_WHAT_HAPPENED.join('|')})(?![\w-])(?:${SPACE}|[:;,.!?-])*`, 'iy');
const BARE_NAME = /[A-Z"'(\[\u201c]/y;
// A word after them that is a word of the same key (with a letter), which the key's separator
// follows, or a separator word: what follows it is the key's value, read with the key
const KEY_GOES_ON = new RegExp(String.raw`(?=[^\s:=]*[A-Za-z])\S*[:=](?=\s|$)|${WORD_SEPARATOR}(?![\w-])`, 'y');

/**
 * `text` with the value written straight after a secret's or a name's key, with no separator
 * ("password hunter2", "Invalid name "Jane Citizen""), filtered to the end of its line.
 */
function scrubBareValues(text) {
  let out = '';
  let copied = 0;
  let previous = null; // the word before, when it is straight before this one
  WORD_BEFORE_MORE.lastIndex = 0;
  for (let match = WORD_BEFORE_MORE.exec(text); match; previous = match, match = WORD_BEFORE_MORE.exec(text)) {
    const key = normaliseKey(match[1]);
    // A record ID is no key, though it can hold a key's word ("cnftapkj3x0qqyotpa12345ab")
    if (isException(key) || isRecordId(match[1])) continue;
    const start = WORD_BEFORE_MORE.lastIndex;
    // A key of two words that ends in key or code is a secret's ("API key", "invite code"), but for
    // one that is no one's data ("status code")
    const pair = previous && previous.index + previous[0].length === match.index && /^(?:key|code)s?$/.test(key)
      ? normaliseKey(previous[1] + match[1]) : '';
    const secret = BARE_SECRET_KEY.test(key) || (pair !== '' && !isException(pair));
    // A key can be both ("author" holds "auth")
    const values = [...(secret ? [BARE_SECRET] : []), ...(BARE_NAME_KEY.test(key) ? [BARE_NAME] : [])];
    KEY_GOES_ON.lastIndex = start;
    if (values.length === 0 || KEY_GOES_ON.test(text)) continue;
    WHAT_HAPPENED.lastIndex = start;
    const happened = WHAT_HAPPENED.test(text);
    const valueStart = happened ? WHAT_HAPPENED.lastIndex : start;
    if (!happened && !values.some((value) => { value.lastIndex = start; return value.test(text); })) continue;
    const end = lineEnd(text, valueStart);
    const value = text.slice(valueStart, end).trim();
    if (value === '' || MARKER.test(value)) continue;
    out += text.slice(copied, valueStart) + FILTERED;
    copied = end;
    WORD_BEFORE_MORE.lastIndex = end;
  }
  return out + text.slice(copied);
}

// The quote a separator ends with, which the value is in
const OPEN_QUOTE = /(["'`])$/;
// What closes an XML element, whose value is read as one in a quote is, to the line that closes it
const CLOSING_TAG = '</';
/** The quote or the XML element the value of a key matched as `match` is in, if any. */
const openedBy = (match, text) => OPEN_QUOTE.exec(match[0])?.[1]
  ?? (match[0].endsWith('>') && text[match.index - 1] === '<' ? CLOSING_TAG : undefined);

// A key whose last words are numbers (and what scrubbing put in place of a shape among them), and
// one whose last word holds a letter and a digit
const NUMBER_LAST = new RegExp(String.raw`^([^]*?${SPACE}+)#?\d+(?:${SPACE}+(?:${ANY_MARKER}${SPACE}+)*#?\d+)*$`);
// and one whose last words are numbers after what scrubbing put in place of a shape
const MARKER_NUMBERS_LAST = new RegExp(String.raw`^([^]*${ANY_MARKER}${SPACE}+)#?\d+(?:${SPACE}+#?\d+)*$`);
const DIGIT_WORD_LAST = new RegExp(String.raw`^([^]*?${SPACE}+)(?=\S*[A-Za-z])\S*\d\S*$`);
/**
 * Where the value of a key read with numbers as its last words starts, when the words before them
 * are a number's key: at the first number ("pin 12: wrong", "[phone] 4242 4242: hunter2"). A name's
 * key keeps its number as a word of it ("Guest name 2: Jane"); a secret's number is read as a value
 * after it ("password 12: wrong"). And where the value of a secret's key read with a word of letters
 * and digits last starts: at that word, the secret ("token 7a7a7a7a7a: revoked"). And where the
 * value of a key that isn't a name's, read with numbers after a marker last, starts: at the first of
 * them, as a second scrub reads the marker as their key ("x [phone] 00 is" -> "x [phone] [Filtered]").
 */
function valueStart(match) {
  const secretHead = DIGIT_WORD_LAST.exec(match[1])?.[1];
  if (secretHead !== undefined && BARE_SECRET_KEY.test(normaliseKey(secretHead))) return match.index + secretHead.length;
  const head = NUMBER_LAST.exec(match[1])?.[1];
  if (head !== undefined && !BARE_NAME_KEY.test(normaliseKey(head)) && classifyWrittenKey(head.trim()).numberKey) {
    return match.index + head.length;
  }
  const markerHead = MARKER_NUMBERS_LAST.exec(match[1])?.[1];
  if (markerHead === undefined || BARE_NAME_KEY.test(normaliseKey(markerHead))) return undefined;
  return match.index + markerHead.length;
}

/** `text` with the value of each sensitive key filtered, from its separator to the end of its line. */
function scrubKeyValues(text) {
  let out = '';
  let copied = 0; // how much of `text` is in `out`
  KEY.lastIndex = 0;
  for (let found = KEY.exec(text); found; found = KEY.exec(text)) {
    let match = found;
    let kind = classifyWrittenKey(match[1]);
    // A number after a key of no number is a word of the key, which goes on past it ("password for
    // user 42 is"), when it does
    if (match[2] !== undefined && !kind.numberKey) {
      match = keyPastNumber(text, match);
      kind = match ? classifyWrittenKey(match[1]) : NOT_A_KEY;
      // Its words are no keys of their own, as a second scrub, which finds its value filtered, reads
      if (match) KEY.lastIndex = KEY_PAST_NUMBER.lastIndex;
    }
    // A value of a key that isn't sensitive may hold keys of its own, as a URL does
    if (!kind.sensitive) continue;
    // A value that starts before its separator runs at least as far as one read after it would
    const afterSeparator = match.index + match[0].length;
    const start = valueStart(match) ?? afterSeparator;
    const opener = openedBy(match, text);
    const end = Math.max(valueEnd(text, start, kind, opener), start === afterSeparator ? start : valueEnd(text, afterSeparator, kind, opener));
    const value = text.slice(start, end).trim();
    if (value === '' || MARKER.test(value)) continue;
    out += text.slice(copied, start) + FILTERED;
    copied = end;
    KEY.lastIndex = end;
  }
  return out + text.slice(copied);
}

// A date (DATE_FORMS)
const DATE = new RegExp(DATE_FORMS.join('|'), 'gi');
// Record IDs, which no shape is read inside: a UUID, a run of 16 or more lower-case hex digits, a
// letter among them (Sentry's event, trace and span IDs), or a cuid (Prisma's), whole: "c", then
// its time in base 36, which starts with l to p until about 2034, and the rest, 25 lower-case
// letters and digits in all, with the shape in its time or after a digit. A shape glued on to any other run of
// letters is read ("x0412345678", "0412345678abc", "contactphone0412345678",
// "contactnumber447911123456").
const UUID = /[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}/y;
const UUID_LENGTH = 36;
const HEX_ID = /^(?=\d*[a-f])[0-9a-f]{16,}$/;
const CUID = /^c[l-p][a-z0-9]{23}$/;
// A key's word of five letters or more, or a long spelling of a shorter one, which a cuid holds too
// seldom for a word that holds one to be a cuid ("cookietokenvalue123456789", "cpasswordvaluexabcdefghij")
const LONG_SPELLINGS = ['password', 'passwd', 'passcode', 'passphrase', 'username', 'nickname', 'surname', 'firstname', 'lastname',
  'fullname', 'displayname', 'email'];
const LONG_KEY_WORD = new RegExp([...Object.keys(SENSITIVE_WORDS).filter((word) => word.length >= 5), ...LONG_SPELLINGS].join('|'));
// A key's word whole: a sensitive word, a key sensitive only whole, a long spelling, or one that ends
// with code or key, with a number after it or not
const WHOLE_KEY_WORD = new RegExp(`^(?:${[...Object.keys(SENSITIVE_WORDS), ...Object.keys(WHOLE_KEYS), ...LONG_SPELLINGS].join('|')}|\\w*(?:code|key))\\d*$`);
// The longest key's word a name starts with: a sensitive word, a key sensitive only whole or a long
// spelling ("password" of "passwordJane")
const LEADING_KEY_WORD = new RegExp(`^(?:${[...Object.keys(SENSITIVE_WORDS), ...Object.keys(WHOLE_KEYS), ...LONG_SPELLINGS]
  .sort((a, b) => b.length - a.length).join('|')})`, 'i');
// A key's word a name ends with, a sensitive word or a long spelling, with no break before it
// ("guestsecret", "apisession"; one that ends with code or key is a key's word whole)
const ENDING_KEY_WORD = new RegExp(`(?:${[...Object.keys(SENSITIVE_WORDS), ...LONG_SPELLINGS].join('|')})$`);
/** Whether a word is a record ID's, no key's: a cuid that holds no long word of a key. */
const isRecordId = (word) => CUID.test(word) && !LONG_KEY_WORD.test(word);
// Where a cuid's time ends: its c and 8 characters
const CUID_TIME_END = 9;
// Further than the run of an ID reaches, so each shape reads a few characters around it
const ID_REACH = 64;
const LETTER_OR_DIGIT = /[A-Za-z0-9]/;
/**
 * Whether the `length` characters of `text` at `at` are part of a record ID: a UUID, or, with
 * `idRuns`, a run of hex digits or a cuid.
 */
function inId(text, at, length, idRuns) {
  if (inUuid(text, at, length)) return true;
  if (!idRuns) return false;
  const [start, end] = runAround(text, at);
  const run = text.slice(start, end);
  // A word shaped as a cuid that holds a long word of a key is a key before its separator, read whole
  // ("clxusername0123456789abcd: x")
  if (CUID.test(run) && LONG_KEY_WORD.test(run) && separatorAt(text, end)) return true;
  // In a cuid, a shape starts in its time, or after a digit; in a word of letters, after more letters
  // than a cuid's c and time ("contactnumber447911123456")
  const before = text.slice(start, at);
  return (HEX_ID.test(run) || (CUID.test(run) && (before.length <= CUID_TIME_END || /\d/.test(before))))
    && !numberAcross(text, start, end);
}
/** Whether the `length` characters of `text` at `at` are part of a UUID. */
function inUuid(text, at, length) {
  const from = Math.max(0, at - UUID_LENGTH);
  return uuidStarts(text.slice(from, at + length + UUID_LENGTH)).some((start) => from + start < at + length && at < from + start + UUID_LENGTH);
}
/** Where the first UUID of `text` that starts from `from` up to `to` starts, or -1 when none does. */
function uuidStartIn(text, from, to) {
  const start = uuidStarts(text.slice(from, to + UUID_LENGTH)).find((at) => from + at < to);
  return start === undefined ? -1 : from + start;
}
// Where a UUID's first dash is
const UUID_FIRST_DASH = 8;
/**
 * Where each UUID of `part` starts, none overlapping, as a search from its start finds them: read from
 * each dash that can be a UUID's first, as a dash is quickly found.
 */
function uuidStarts(part) {
  const starts = [];
  for (let dash = part.indexOf('-', UUID_FIRST_DASH); dash !== -1; dash = part.indexOf('-', dash + 1)) {
    UUID.lastIndex = dash - UUID_FIRST_DASH;
    if (UUID.lastIndex >= (starts.length ? starts[starts.length - 1] + UUID_LENGTH : 0) && UUID.test(part)) starts.push(dash - UUID_FIRST_DASH);
  }
  return starts;
}
/** Where the run of letters and digits of `text` around `at` starts and ends, up to ID_REACH either way. */
function runAround(text, at) {
  let start = at;
  while (start > Math.max(0, at - ID_REACH) && LETTER_OR_DIGIT.test(text[start - 1])) start -= 1;
  let end = at;
  while (end < Math.min(text.length, at + ID_REACH) && LETTER_OR_DIGIT.test(text[end])) end += 1;
  return [start, end];
}
/**
 * Whether the character of `text` at `at` is in a UUID or a run of hex digits shaped as an ID's (a
 * cuid starts with letters, so no number runs on into one).
 */
const inIdRun = (text, at) => inUuid(text, at, 1) || HEX_ID.test(text.slice(...runAround(text, at)));
// Further back than a phone number reaches, or the digits of a card number glued on in a run
const NUMBER_REACH = 24;
/**
 * Whether a phone or a card number runs into the run of `text` from `start` to `end`, or out of it:
 * the digits at that end are one of its groups ("0412345678abc202-555-0123", "0412345678abc4242 4242
 * 4242 4242"), so the run is no ID. A number is read from each place up to NUMBER_REACH before each
 * end. One whose far end is in a UUID or in another run of hex digits shaped as an ID's, the run
 * next to this one, is no number, but two IDs side by side ("...f0286561 73944a..."); one with a
 * group of its own between the two runs is ("...deadbeef0412 345 678abcdef...").
 */
function numberAcross(text, start, end) {
  // Whether only spaces and dashes are between the run and the run of the number's far end
  const nextTo = (far) => {
    const [farStart, farEnd] = runAround(text, far);
    return !LETTER_OR_DIGIT.test(far < start ? text.slice(farEnd, start) : text.slice(end, farStart));
  };
  const crossing = (from, to, edge, farEnd) => {
    for (let at = from; at < to; at += 1) {
      for (const [pattern, isNumber] of NUMBERS_AT) {
        pattern.lastIndex = at;
        const number = pattern.exec(text);
        if (number && pattern.lastIndex > edge && isNumber(number[0])) {
          const far = farEnd(at, pattern.lastIndex);
          if (!inIdRun(text, far) || !nextTo(far)) return true;
        }
      }
    }
    return false;
  };
  return crossing(Math.max(0, start - NUMBER_REACH), start, start, (at) => at)
    || crossing(Math.max(start, end - NUMBER_REACH), end, end, (_, numberEnd) => numberEnd - 1);
}
/**
 * A replacer: `marker` (or what it makes of the match) for a match whose `part` (all of it, unless
 * said) is no part of an ID. An IBAN is told from a run of hex digits by its check digits
 * (ibanFiltered), so `idRuns` is false for one, and only a UUID keeps it.
 */
const outsideIds = (marker, { idRuns = true, part = /^[^]*/ } = {}) => (match, ...rest) => {
  const [at, text] = rest.slice(-2);
  if (inId(text, at, part.exec(match)[0].length, idRuns)) return match;
  return typeof marker === 'function' ? marker(match) : marker;
};
const IBAN_GAPS = new RegExp(IBAN_GAP, 'g');
// 13 to 19 digits that start with 2 to 6, as cards' do (a time in milliseconds starts with 1), in
// groups or not (of one or two spaces or dashes, dots, underscores or slashes), that are no part of
// a longer number, glued on to letters or not, but for an ID's; replaced only when it is in a card
// number's groups and the Luhn check says it's a card number
// 13 to 19 digits that start with 2 to 6, with `gap` between each two (scrubNumber reads them with none)
const cardDigits = (gap) => String.raw`[2-6](?:${gap}\d){12,18}`;
const CARD = new RegExp(String.raw`(?<!\d)${cardDigits(String.raw`(?:${GROUP}{1,2}|[._/])?`)}(?!\d)`, 'g');
// Up to the next group of a number that a card number's groups can start with: four digits or eight
const TO_CARD_GROUP = /^\d+(?:\D+(?!(?:\d{4}){1,2}(?!\d))\d+)*\D+(?=(?:\d{4}){1,2}(?!\d))/;
// Two letters, two digits and 11 to 31 letters or digits, in groups of four or not, of spaces of
// any kind, dots or dashes (IBAN_GAP), in any case. It takes the rest of its run of letters and digits, so IBANs glued together
// go as one. It is replaced only when it starts with an IBAN of a country that has them, of that
// country's length or more, holding 4 digits or more (ibanFiltered).
const IBAN = new RegExp(String.raw`(?<![A-Za-z])[A-Za-z]{2}\d{2}${IBAN_GROUPS}[A-Za-z0-9]*`, 'g');
// What can be between a phone number's digits: one or two of a GROUP
const PHONE_GAP = `${GROUP}{0,2}`;
// A number with the country code of Australia, New Zealand or the UK and no +, with `gap` between
// its digits, or a North American one with a 1 before it (scrubNumber reads them with no gap)
const countryPhone = (gap) => String.raw`(?:61|64|44)(?:${gap}\d){8,11}|1[2-9]\d{2}[2-9]\d{6}`;
// A + and 8 to 12 more digits, or a 0 and 8 to 12 more, or an area code in brackets and 7 to 12
// more (a mobile's, "(0412)", and 6), in groups (of spaces, one or two, or dashes) or not, that is no
// part of a longer number. A country code can come before an area code in brackets (+1 (202)
// 555-0123, +61 (0) 412 345 678), or be in brackets itself ((+61) 412 345 678). Or groups of dots
// (0412.345.678, +61 412.345.678), or no + before the country code of Australia, New Zealand, the UK
// or North America (61412345678, 61 412 345 678), or a North American number of three, three and
// four digits, apart the same way or not, with a 1 before it or not (202-555-0123, 1-202-555-0123).
// It can be glued on to letters before or after it ("guest_0412 345 678", "Call 0412 345 678abc"),
// but for an ID's.
const PHONE = new RegExp(String.raw`(?:${[
  String.raw`(?<!\+)\+\d{1,3}${PHONE_GAP}\(\d{1,4}\)(?:${PHONE_GAP}\d){6,10}`,
  String.raw`(?<!\+)\+(?:${PHONE_GAP}\d){8,12}`,
  String.raw`(?<!\+)\(\+\d{1,3}\)(?:${PHONE_GAP}\d){7,11}`,
  String.raw`(?<!\+)\((?:\d{1,4}\)(?:${PHONE_GAP}\d){7,12}|0\d{3}\)(?:${PHONE_GAP}\d){6})`,
  String.raw`(?<![\d+])0(?:${PHONE_GAP}\d){8,12}`,
  String.raw`(?<![\d+.])(?:(?:\+\d{1,3}|0\d{1,4})(?:\.\d{2,4}){2,4}|\+\d{1,3} \d{2,4}(?:\.\d{2,4}){2,3})`,
  String.raw`(?<![\d+.])(?:${countryPhone(PHONE_GAP)})`,
  String.raw`(?<![\d+.])(?:1[ .-])?[2-9]\d{2}([ .-]?)\d{3}\1\d{4}`,
].join('|')})(?!\d)`, 'g');
// A phone number whole, and what can be between its groups at its end
const WHOLE_PHONE = new RegExp(`^(?:${PHONE.source})$`);
const GROUPS_END = new RegExp(`${GROUP}+$`);
const phoneOutsideIds = outsideIds('[phone]');
/**
 * The part of a number `match`, at `at` in `text`, before a UUID that starts in it, gaps and all, or
 * undefined when none does.
 */
function headBeforeUuid(match, at, text) {
  const uuid = uuidStartIn(text, at + 1, at + match.length);
  return uuid === -1 ? undefined : match.slice(0, uuid - at);
}
/** The part of a number before a UUID that starts in it (headBeforeUuid), with no gap at its end, or ''. */
const beforeUuid = (match, at, text) => headBeforeUuid(match, at, text)?.replace(GROUPS_END, '') ?? '';
/**
 * A replacer of phone numbers: '[phone]' for one that is no part of an ID, and for one whose groups
 * run on into a UUID after it ("0412345678 3af51700-..."), up to the UUID, which is kept whole.
 */
function phoneFiltered(match, ...rest) {
  const [at, text] = rest.slice(-2);
  const phone = beforeUuid(match, at, text);
  if (WHOLE_PHONE.test(phone) && !inId(text, at, phone.length, true)) return `[phone]${match.slice(phone.length)}`;
  return phoneOutsideIds(match, ...rest);
}
// A phone number, and a card number, read where it starts (numberAcross)
const NUMBERS_AT = [[new RegExp(PHONE.source, 'y'), () => true], [new RegExp(CARD.source, 'y'), (run) => cardAtStart(run) !== run]];
// A number of four digits or more glued to a word a number can follow ("phone0412345678",
// "pin1234", "account_12 3456", "code482913"), or of three to a card's security code word
// ("cvc123"), or to "acc" that starts its word ("Acc#12345678"), and the rest of its line, letters
// glued on to it too ("pin1234abc"), but for an ID's ("cmxb7cvc308..." is a cuid). Words that only
// end with one are read so too ("hotel2024").
// A secret glued on to a word of a secret's key, with a digit first ("password123", "jwt123abc"),
// and the rest of its line, but for the names of a protocol and a service that hold one (OAuth2,
// Auth0)
const GLUED_SECRET = new RegExp(
  String.raw`(?<=(?:${wordsOf(SENSITIVE_WORDS, 'secret').join('|')})(?:word|wd|code|s)?[-_#]?)(?<!oauth|(?<![a-z])auth(?=0(?!\w)))\d[^\r\n]*`,
  'gi',
);
const GLUED_NUMBER = new RegExp(
  String.raw`(?:(?<=(?:${NUMBER_WORDS.join('|')})(?:no|num|number|nr)?[-_#]?)\+?\d(?:[ -]?\d){3}|(?<=(?<![A-Za-z-])acc(?:no|num|number|nr)?[-_#]?)\d{4}|(?<=cv[cv][-_#]?)\d{3})[^\r\n]*`,
  'gi',
);

// The digit a glued number or secret starts with, which can be no ID's when the rest of its line is
// ("otp482913 3af51700-0412-...": the code goes, and the UUID with the rest of its line)
const GLUED_DIGITS = /^\+?\d/;

/** Whether the digits of `text` pass the Luhn check; what else it holds is passed over. */
function passesLuhn(text) {
  let sum = 0;
  let place = 0;
  for (let at = text.length - 1; at >= 0; at -= 1) {
    const digit = text.charCodeAt(at) - 48;
    if (digit >= 0 && digit <= 9) {
      sum += place % 2 === 1 ? (digit * 2 > 9 ? digit * 2 - 9 : digit * 2) : digit;
      place += 1;
    }
  }
  return sum % 10 === 0;
}

/** A token-like part of a path, filtered when the part before it names a token's link. */
const pathTokenFiltered = (match, token, at, text) => {
  const before = text.slice(Math.max(0, at - 64), at);
  return PATH_TOKEN_PART.test(before.slice(before.lastIndexOf('/') + 1)) ? `/${FILTERED}` : match;
};
// The length of each country's IBANs
const IBAN_LENGTHS = Object.fromEntries(('AD24 AE23 AL28 AT20 AZ28 BA20 BE16 BG22 BH22 BR29 BY28 CH21 CR22 CY28 CZ24 DE22 DK18 DO28 '
  + 'EE20 EG29 ES24 FI18 FO18 FR27 GB22 GE22 GI23 GL18 GR27 GT28 HR21 HU28 IE22 IL23 IQ23 IS26 IT27 JO30 KW30 KZ20 LB28 LC32 '
  + 'LI21 LT20 LU20 LV21 LY25 MC27 MD24 ME22 MK19 MR27 MT31 MU30 NL18 NO15 PK24 PL28 PS29 PT25 QA29 RO24 RS22 SA24 SC31 SD18 '
  + 'SE24 SI19 SK24 SM27 ST25 SV28 TL23 TN24 TR26 UA29 VA22 VG24 XK20').split(' ').map((entry) => [entry.slice(0, 2), Number(entry.slice(2))]));
const ACCOUNT_PART = /^[A-Z]{0,4}\d+$/;
// An IBAN in groups of four, of one separator throughout
const GROUPED_IBAN = new RegExp(String.raw`^[A-Za-z]{2}\d{2}(${IBAN_GAP})[A-Za-z0-9]{4}(?:\1[A-Za-z0-9]{4})*(?:\1[A-Za-z0-9]{1,3})?$`);
/** Whether an IBAN's check digits are right: moved to its end, it is 1 more than a multiple of 97. */
function passesMod97(iban) {
  let rest = 0;
  for (const character of iban.slice(4) + iban.slice(0, 4)) {
    rest = Number(`${rest}${Number.parseInt(character, 36)}`) % 97;
  }
  return rest === 1;
}
/** The start of `match` that holds `length` letters and digits. */
function ibanHead(match, length) {
  let held = 0;
  let at = 0;
  while (held < length) {
    if (/[A-Za-z0-9]/.test(match[at])) held += 1;
    at += 1;
  }
  return match.slice(0, at);
}
/**
 * '[iban]' for an IBAN: one printed in groups of four, whose country's code is in capitals or whose
 * check digits are right, with what is glued on to its last group kept, for the shapes after it;
 * or one in other groups, or none, whose check digits are right, its length its country's (when in
 * groups) and its account part digits after up to four letters (a bank's code), as an ID's is not.
 */
const ibanFiltered = (match) => {
  const compact = match.replace(IBAN_GAPS, '').toUpperCase();
  const length = IBAN_LENGTHS[compact.slice(0, 2)];
  if (!length || compact.length < length || (compact.slice(0, length).match(/\d/g) ?? []).length < 4) return match;
  const checks = passesMod97(compact.slice(0, length));
  if (compact.length === match.length) return ACCOUNT_PART.test(compact.slice(4, length)) && checks ? '[iban]' : match;
  const head = ibanHead(match, length);
  if (GROUPED_IBAN.test(head) && (/^[A-Z]{2}/.test(match) || checks)) return `[iban]${match.slice(head.length)}`;
  // One in no groups with groups after it, a space and a word glued on ("...013000nameholder Phone")
  if (!new RegExp(IBAN_GAP).test(head) && ACCOUNT_PART.test(compact.slice(4, length)) && checks) return `[iban]${match.slice(head.length)}`;
  return compact.length === length && checks ? '[iban]' : match;
};
// An Australian bank account: a BSB of 3 and 3 digits, and an account number of 5 to 10
const BANK_ACCOUNT = /(?<![\d-])\d{3}[- ]\d{3} \d{5,10}(?![\d-])/g;
// A phone number that ends where a text ends
const PHONE_AT_END = new RegExp(`(?:${PHONE.source})$`);
/**
 * A bank account's replacement, but for one whose digits run on into a UUID: up to the UUID, or
 * none of it where a phone number ends at a gap before the UUID, as the phone number is read up to
 * the UUID then ("0491 570 156 22833d28-...", phoneFiltered).
 */
function bankAccountFiltered(match, at, text) {
  const head = headBeforeUuid(match, at, text);
  if (head === undefined) return FILTERED;
  const account = head.replace(GROUPS_END, '');
  if (account !== head && PHONE_AT_END.test(text.slice(Math.max(0, at - NUMBER_REACH), at + account.length))) return match;
  return FILTERED + match.slice(head.length);
}
// The fewest digits a card number has
const MIN_CARD_DIGITS = 13;
// A card number's groups: of four but for the last, an Amex's 4, 6 and 5, a Diners card's 4, 6 and 4,
// or of eight
const CARD_GROUPS = /^\d+$|^(?:\d{4}\D{1,2})+\d{1,4}$|^\d{4}\D{1,2}\d{6}\D{1,2}\d{4,5}$|^\d{8}\D{1,2}\d{8}$/;
/** Where each group of digits of `run` starts and ends. */
function digitGroups(run) {
  const groups = [];
  for (let at = 0; at < run.length; at += 1) {
    const code = run.charCodeAt(at);
    const digit = code >= 48 && code <= 57;
    if (digit && (groups.length === 0 || groups[groups.length - 1][1] !== at)) groups.push([at, at + 1]);
    else if (digit) groups[groups.length - 1][1] = at + 1;
  }
  return groups;
}
/**
 * Where the card number that a run holds from its group of digits `first` (of `groups`) ends: the run
 * tried to its last group, then to each group before it, so the digits of another number written after
 * it ("4242424242424242 062-000") are kept apart from it; or -1 when it holds none: a part of a card
 * number's length, in its groups (CARD_GROUPS), whose digits pass the Luhn check.
 */
function cardEnd(run, groups, first) {
  let digits = 0;
  for (let at = first; at < groups.length; at += 1) digits += groups[at][1] - groups[at][0];
  for (let last = groups.length - 1; last >= first && digits >= MIN_CARD_DIGITS; last -= 1) {
    const part = run.slice(groups[first][0], groups[last][1]);
    if (passesLuhn(part) && CARD_GROUPS.test(part)) return groups[last][1];
    digits -= groups[last][1] - groups[last][0];
  }
  return -1;
}
/** '[card]' for a card number a run of card digits starts with (cardEnd), and the rest of the run after it. */
function cardAtStart(run) {
  const end = cardEnd(run, digitGroups(run), 0);
  return end === -1 ? run : `[card]${run.slice(end)}`;
}
/**
 * The run with the card number in it replaced: one it starts with, or else one after a gap, so a
 * number written before it ("qty 3 4242 4242 4242 4242") is kept apart from it too.
 */
function cardFiltered(match) {
  const groups = digitGroups(match);
  for (let first = 0; first < groups.length; first += 1) {
    const end = match[groups[first][0]] >= '2' && match[groups[first][0]] <= '6' ? cardEnd(match, groups, first) : -1;
    if (end !== -1) return `${match.slice(0, groups[first][0])}[card]${match.slice(end)}`;
  }
  return match;
}

/** `text` with the keys and tokens of services replaced. */
const scrubServiceTokens = (text) => text
  .replace(STRIPE_KEY, '[stripe key]')
  .replace(STRIPE_ID, '[stripe id]')
  .replace(SERVICE_TOKEN, FILTERED);
/** `text` with the tokens after a Bearer or Basic replaced. */
const scrubBearerTokens = (text) => text.replace(BEARER, (_, scheme) => `${scheme} ${FILTERED}`);
const ibanOutsideIds = outsideIds(ibanFiltered, { idRuns: false });
// Up to an IBAN's second group, past the gap before it
const TO_SECOND_GROUP = new RegExp(`^[A-Za-z0-9]+${IBAN_GAP}`);
/**
 * `text` with its IBANs replaced. A run of an IBAN's shape that holds none is read again from its
 * second group, so an IBAN after groups that hold none ("GB33 BUKB de89370400440532013000") is found
 * where its digits run on past the run's end.
 */
function scrubIbans(text) {
  let out = '';
  let copied = 0;
  IBAN.lastIndex = 0;
  for (let match = IBAN.exec(text); match; match = IBAN.exec(text)) {
    const filtered = ibanOutsideIds(match[0], match.index, text);
    if (filtered === match[0]) {
      IBAN.lastIndex = match.index + (TO_SECOND_GROUP.exec(match[0])?.[0].length ?? match[0].length);
      continue;
    }
    out += text.slice(copied, match.index) + filtered;
    copied = IBAN.lastIndex;
  }
  return out + text.slice(copied);
}
const cardOutsideIds = outsideIds(cardFiltered);
/**
 * The run of card digits `match`, at `at` in `text`, with the card number in it replaced, but for
 * one in an ID's run. One whose groups run on into a UUID that starts with digits ("4242 4242 4242
 * 4242 3af82ed8-...") is read up to the UUID, as a phone number is.
 */
function cardRunFiltered(match, at, text) {
  const card = beforeUuid(match, at, text);
  if (card && !inId(text, at, card.length, true)) {
    const filtered = cardFiltered(card);
    if (filtered !== card) return filtered + match.slice(card.length);
  }
  return cardOutsideIds(match, at, text);
}
/**
 * `text` with its card numbers replaced. A run of card digits that holds none is read again from
 * its next group of four or eight digits, so a card number a number is glued on before ("6379/5555
 * 5555 5555 4444", "5432 4242 4242 4242 4242") is found where its digits run on past the run's end.
 */
function scrubCards(text) {
  let out = '';
  let copied = 0;
  CARD.lastIndex = 0;
  for (let match = CARD.exec(text); match; match = CARD.exec(text)) {
    const filtered = cardRunFiltered(match[0], match.index, text);
    if (filtered === match[0]) {
      CARD.lastIndex = match.index + (TO_CARD_GROUP.exec(match[0])?.[0].length ?? match[0].length);
      continue;
    }
    out += text.slice(copied, match.index) + filtered;
    copied = CARD.lastIndex;
  }
  return out + text.slice(copied);
}

/**
 * `text` with every email, token, date, card number, phone number and sensitive key=value
 * replaced. The shapes go first, so keys are read in text as a second scrub would read them. A
 * shape can start straight after a number, where one before it may end, so shapes glued together
 * are read the first time as the second would read them, with what each puts in their place
 * between them.
 */
export function scrubWholeText(text) {
  const withTokensFiltered = scrubBearerTokens(scrubServiceTokens(scrubLinkPasswords(scrubFailingRows(text)
    .replace(PEM, FILTERED))
    .replace(SLACK_WEBHOOK, `$1${FILTERED}`))
    .replace(PATH_TOKEN, pathTokenFiltered))
    .replace(JWT, (_, before) => `${before}${FILTERED}`)
    .replace(EMAIL, '[email]');
  const withDates = scrubIbans(withTokensFiltered).replace(DATE, '[date]');
  // A key or a token after a time ("...10:00:00ZBearer abc", "...00Zsk_live_..."), now apart from it
  const withNumbersFiltered = scrubCards(scrubBearerTokens(scrubServiceTokens(withDates)))
    .replace(BANK_ACCOUNT, bankAccountFiltered)
    .replace(GLUED_NUMBER, outsideIds(FILTERED, { part: GLUED_DIGITS }))
    .replace(GLUED_SECRET, outsideIds(FILTERED, { part: GLUED_DIGITS }))
    .replace(PHONE, phoneFiltered);
  // A card number a phone number was glued to, and an IBAN a card number was, now apart from it
  const withShapesFiltered = scrubIbans(scrubCards(withNumbersFiltered))
    .replace(NAMED_CODE, FILTERED)
    .replace(SIGNED_IN, `$1${FILTERED}`)
    .replace(LINK_PASSWORD, linkFiltered);
  return scrubBareValues(scrubKeyValues(withShapesFiltered));
}

// Error text can carry a player's input at any length. A string longer than READ_LENGTH is read
// only that far, and of what it scrubs to only what it would scrub to read shorter is kept
// (scrubbedBeforeCut), so no part of a shape the cut splits is sent. What is left is cut to
// SENT_LENGTH, with CUT at its end. CUT is scrubbed with the rest, so a value cut short is read as
// the next scrub will read it, and is a marker, so a value after it keeps it.
const SENT_LENGTH = 8192;
const READ_LENGTH = 2 * SENT_LENGTH;
const CUT = '\n[cut]';
// What a second scrub of what is left can add (a value cut short goes on to CUT, and is filtered)
const CUT_ROOM = 64;

// What the SDK cuts a breadcrumb's message to (and "..." after it) once beforeBreadcrumb has seen it
const BREADCRUMB_MESSAGE_LENGTH = 2048;

/** `text` scrubbed, and cut short to `sentLength` when it is longer. */
function scrubText(text, sentLength = SENT_LENGTH) {
  if (typeof text !== 'string') return text;
  return filteredIfUnread(() => scrubLongText(text, sentLength));
}

/** What `scrub` returns, or FILTERED when it throws: what can't be read can't be sent. */
function filteredIfUnread(scrub) {
  try {
    return scrub();
  } catch {
    return FILTERED;
  }
}

function scrubLongText(text, sentLength) {
  if (text.length > READ_LENGTH) return cutShort(scrubbedBeforeCut(text.slice(0, READ_LENGTH)), sentLength);
  const scrubbed = scrubWholeText(text);
  return scrubbed.length <= sentLength ? scrubbed : cutShort(scrubbed, sentLength);
}

// Longer than any shape or value of a line that scrubbing reads
const CUT_MARGIN = 4096;
/**
 * `text`, cut where reading stops, scrubbed up to where it may hold part of a shape or value the cut
 * split: that part scrubs another way with the text cut shorter, so only what scrubs the same both
 * ways is kept, however short the text scrubs to.
 */
function scrubbedBeforeCut(text) {
  const whole = scrubWholeText(text);
  const shorter = scrubWholeText(text.slice(0, text.length - CUT_MARGIN));
  let same = 0;
  while (same < shorter.length && whole[same] === shorter[same]) same += 1;
  return whole.slice(0, same);
}

// The start of a marker that a cut can leave at the end of a text ("[ema"), and the first half of a
// character written in two (an emoji)
const SPLIT_END = /\[[^\][]{0,16}$|[\uD800-\uDBFF]$/;
/**
 * Scrubbed text cut to what is sent (`sentLength`), with CUT at its end, and scrubbed again: the cut
 * keeps no part of a marker or of a character that it splits.
 */
function cutShort(scrubbed, sentLength) {
  return scrubWholeText(scrubbed.slice(0, sentLength - CUT.length - CUT_ROOM).replace(SPLIT_END, '') + CUT);
}

/** A URL without its query string or fragment, where tokens and Stripe session IDs travel. */
function scrubUrl(url) {
  return typeof url === 'string' ? scrubText(url.replace(/[?#][\s\S]*$/, '')) : url;
}

// A number in a phone number's shape: one with its country code, as no size or time is written
const PHONE_NUMBER = new RegExp(`^(?:${countryPhone('')})$`);
const CARD_NUMBER = new RegExp(`^${cardDigits('')}$`);
/** A number shaped like a card number ('[card]') or a phone number ('[phone]'), or the number. */
function scrubNumber(number) {
  const digits = String(number);
  if (!Number.isSafeInteger(number)) return number;
  if (CARD_NUMBER.test(digits) && passesLuhn(digits)) return '[card]';
  return PHONE_NUMBER.test(digits) ? '[phone]' : number;
}

/**
 * `value` with sensitive keys filtered and every string scrubbed, at any depth: keys too (one can be
 * an email), and numbers shaped like a card or a phone number (scrubNumber).
 */
function scrubValue(value, depth = 0) {
  if (typeof value === 'string') return scrubText(value);
  if (typeof value === 'number') return scrubNumber(value);
  if (value === null || typeof value !== 'object' || depth > 10) return value;
  return filteredIfUnread(() => scrubObject(value, depth));
}

function scrubObject(value, depth) {
  if (Array.isArray(value)) return value.map((item) => scrubValue(item, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [
    scrubText(key),
    classifyKey(key).sensitive ? FILTERED : scrubValue(item, depth + 1),
  ]));
}

// The fields of the contexts the SDK fills itself that are kept as they are, when they hold a number
// or one word of letters, digits, dots, dashes and colons (a version, a model, a time), as no
// sentence or address is: a trace's IDs, and the names, versions and numbers of the browser, OS,
// device, runtime and app. Anything else in a context is scrubbed as any value is.
const SDK_CONTEXT_FIELDS = {
  trace: ['trace_id', 'span_id', 'parent_span_id'],
  browser: ['name', 'version'],
  os: ['name', 'version', 'build', 'kernel_version'],
  runtime: ['name', 'version'],
  device: ['family', 'model', 'model_id', 'brand', 'arch', 'memory_size', 'free_memory', 'processor_count', 'screen_width_pixels',
    'screen_height_pixels', 'screen_density', 'screen_dpi', 'boot_time'],
  app: ['app_start_time', 'app_version', 'app_build', 'app_memory', 'build_type'],
  culture: ['locale', 'timezone', 'calendar'],
};
const SDK_VALUE = /^[\w.:+-]+$/;
const isSdkValue = (value) => typeof value === 'number' || (typeof value === 'string' && SDK_VALUE.test(value));
function scrubContext(name, context) {
  const fields = SDK_CONTEXT_FIELDS[name];
  if (!fields || context === null || typeof context !== 'object' || Array.isArray(context)) return scrubValue(context);
  return filteredIfUnread(() => Object.fromEntries(Object.entries(context).map(([key, value]) => (
    fields.includes(key) && isSdkValue(value) ? [key, value] : [scrubText(key), classifyKey(key).sensitive ? FILTERED : scrubValue(value, 1)]
  ))));
}
const URL_KEYS = new Set(['url', 'from', 'to']);
/**
 * `crumb`'s message scrubbed and cut short under what the SDK cuts it to, and `data` in place of its
 * data, with the URLs in it scrubbed.
 */
function withMessageAndUrlsScrubbed(crumb, data) {
  const scrubbed = { ...crumb, message: scrubText(crumb.message, BREADCRUMB_MESSAGE_LENGTH) };
  if (data) {
    scrubbed.data = data;
    for (const key of URL_KEYS) if (key in crumb.data) scrubbed.data[key] = scrubUrl(crumb.data[key]);
  }
  return scrubbed;
}

/**
 * `crumb` (a Sentry breadcrumb) as it may be kept, its message cut short under what the SDK cuts
 * it to: scrubEvent scrubs each of an event's crumbs so, crumbs added past beforeBreadcrumb too.
 */
export function scrubBreadcrumb(crumb) {
  return withMessageAndUrlsScrubbed(crumb, crumb.data && scrubValue(crumb.data));
}

/**
 * `crumb` as it is added (beforeBreadcrumb), before the SDK cuts its message to 2048 characters,
 * which could split a shape: its message scrubbed and cut short under that, and the URLs of a
 * request's or a navigation's crumb scrubbed. The rest of its data is left to scrubEvent, as a
 * console line's data is what was logged, as it was: the SDK makes it safe to read (no object in
 * it that refers to itself, and only a few levels deep) only before the event is sent.
 */
export function scrubAddedBreadcrumb(crumb) {
  const hasUrlData = crumb.data && (crumb.type === 'http' || crumb.category === 'navigation');
  return withMessageAndUrlsScrubbed(crumb, hasUrlData && { ...crumb.data });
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
    scrubbed.contexts = Object.fromEntries(Object.entries(event.contexts).map(([name, context]) => [name, scrubContext(name, context)]));
  }
  return scrubbed;
}
