// Unit tests: npm run test:unit
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scrubAddedBreadcrumb, scrubEvent, scrubWholeText } from '../../src/services/errorScrubbing.js';
import { partsOf } from './partsOf.js';

// A JWT as the API issues them (header and payload are base64url JSON)
const JWT = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLTEyMyJ9.c2lnbmF0dXJlLWJ5dGVz';

/** An error event as the SDK would send it after a crash on the age-verification screen. */
function sampleEvent() {
  return {
    event_id: '0123456789abcdef0123456789abcdef',
    platform: 'javascript',
    message: 'Sign-up failed for jane.citizen@example.com',
    exception: {
      values: [{
        type: 'TypeError',
        value: `Cannot read properties of undefined (dateOfBirth=1990-04-12, token=${JWT})`,
        stacktrace: { frames: [{ filename: 'https://app.playcincin.com/assets/index-abc123.js', function: 'submit', lineno: 1, colno: 2345 }] },
      }],
    },
    user: { id: 'user-123', email: 'jane.citizen@example.com', username: 'Jane Citizen', ip_address: '203.0.113.7' },
    request: {
      url: `https://app.playcincin.com/auth/verify-email?token=${JWT}`,
      headers: { 'User-Agent': 'Mozilla/5.0', Cookie: 'cincin_refresh=c00k13', Referer: 'https://app.playcincin.com/subscription/success?session_id=cs_live_a1b2c3' },
      cookies: { refreshToken: 'r3fr3sh' },
    },
    breadcrumbs: [
      { category: 'console', level: 'log', message: `Logged in as jane.citizen@example.com (${JWT}), born 12/04/1990` },
      { category: 'xhr', data: { method: 'POST', url: '/api/auth/age-verify/manual?dob=1990-04-12', status_code: 500 } },
      { category: 'navigation', data: { from: '/auth/verify-email?token=abc', to: '/' } },
      { category: 'console', level: 'error', message: 'GET https://api.playcincin.com/api/auth/verify-email?token=v3r1fy failed' },
      { category: 'console', level: 'warn', message: 'Retry 2 of game=g-42 at 1732870000001 (status: 503)' },
      { category: 'ui.input', message: 'card 4242 4242 4242 4242, cvc 123, or IBAN GB33 BUKB 2020 1555 5555 55', data: { cardNumber: '4242424242424242', cvc: '123', expiry: '12/30' } },
    ],
    extra: {
      player: { id: 'user-123', name: 'Jane Citizen', displayName: 'Jane', firstName: 'Jane', lastName: 'Citizen', dateOfBirth: '1990-04-12', email: 'jane.citizen@example.com' },
      authorization: `Bearer ${JWT}`,
      score: 42,
    },
    contexts: {
      browser: { name: 'Chrome', version: '131.0.0' },
      os: { name: 'Android', version: '15' },
      react: { componentStack: '\n    at AgeVerifyPage\n    at RouteErrorBoundary' },
      form: { email: 'jane.citizen@example.com', pushToken: 'fcm-token-value', iban: 'GB33BUKB20201555555555' },
    },
    tags: { boundary: 'route', note: 'Bearer abc.def.ghi' },
  };
}

const PERSONAL = ['jane.citizen@example.com', 'Jane', 'Citizen', '1990-04-12', '12/04/1990', JWT, 'cs_live_a1b2c3',
  'r3fr3sh', '203.0.113.7', '4242 4242 4242 4242', '4242424242424242', 'fcm-token-value', 'GB33BUKB20201555555555', 'abc.def.ghi', 'v3r1fy',
  'GB33 BUKB 2020 1555 5555 55', 'c00k13'];

test('a scrubbed event holds no email, name, date of birth, token or payment detail anywhere', () => {
  const sent = JSON.stringify(scrubEvent(sampleEvent()));
  assert.deepEqual(PERSONAL.filter((value) => sent.includes(value)), []);
});

test('a scrubbed event keeps what debugging needs: the error, its stack, the player ID, the browser and the page path', () => {
  const event = scrubEvent(sampleEvent());
  assert.equal(event.exception.values[0].type, 'TypeError');
  assert.match(event.exception.values[0].value, /^Cannot read properties of undefined/);
  assert.deepEqual(event.exception.values[0].stacktrace, sampleEvent().exception.values[0].stacktrace);
  assert.deepEqual(event.user, { id: 'user-123' });
  assert.deepEqual(event.contexts.browser, { name: 'Chrome', version: '131.0.0' });
  assert.equal(event.contexts.react.componentStack, sampleEvent().contexts.react.componentStack);
  assert.equal(event.request.url, 'https://app.playcincin.com/auth/verify-email');
  assert.equal(event.breadcrumbs[1].data.url, '/api/auth/age-verify/manual');
  assert.equal(event.breadcrumbs[1].data.status_code, 500);
  // Neither a 13-digit timestamp (no card number: it fails the Luhn check) nor game=g-42 is personal
  assert.equal(event.breadcrumbs[4].message, 'Retry 2 of game=g-42 at 1732870000001 (status: 503)');
  assert.equal(event.extra.score, 42);
  assert.equal(event.tags.boundary, 'route');
});

/** A message as scrubbing leaves it. */
const scrubbed = (message) => scrubEvent({ message }).message;

// The value of a sensitive key in text runs from its separator (and any opening quote) to the end
// of its line. No guess at where a value ends (a space, a comma, a bracket, a quote) can leave any
// of it behind: what follows it on the line goes with it.
for (const [text, expected] of [
  ['Join failed (name=Jane Citizen, dateOfBirth: 12 April 1990; game=g-42)', 'Join failed (name=[Filtered]'],
  ['Sign-up failed: {"displayName":"Jane Citizen","dateOfBirth":"12 April 1990"}', 'Sign-up failed: {"displayName":"[Filtered]'],
  ['{"password":"correct horse battery"}', '{"password":"[Filtered]'],
  ['{"displayName":"Jane \\"JC, the Nose\\" Citizen","score":42}', '{"displayName":"[Filtered]'],
  // A value that starts with a bracket
  ['Join failed: name=[guest] Jane Citizen', 'Join failed: name=[Filtered]'],
  ['Login failed: password=[old] hunter2 hunter3', 'Login failed: password=[Filtered]'],
  ['SMS failed: phone=[+61] 412 345 678', 'SMS failed: phone=[Filtered]'],
  ['Save failed: address=[Unit 4] 12 Main St', 'Save failed: address=[Filtered]'],
  // A value of one thing that holds a delimiter
  ['Join failed: name=Citizen, Jane; then', 'Join failed: name=[Filtered]'],
  ['Login failed: password=hunter2;hunter3', 'Login failed: password=[Filtered]'],
  ['Login failed: password=P@ss)word1; then', 'Login failed: password=[Filtered]'],
  ['Refresh failed: token=abc,def; then', 'Refresh failed: token=[Filtered]'],
  ['SMS failed: phone=a, b', 'SMS failed: phone=[Filtered]'],
  // A list whose first value is an email, a Bearer token or quoted
  ['Invite failed: guestPlayerNames=jane@x.com, Bob Smith', 'Invite failed: guestPlayerNames=[Filtered]'],
  ['Refresh failed: tokens=Bearer abc, def456', 'Refresh failed: tokens=[Filtered]'],
  ['Join failed: guestPlayerNames="Jane Citizen", Bob Smith', 'Join failed: guestPlayerNames="[Filtered]'],
  // A ] or } inside a quoted item, lists four deep, brackets in brackets
  ['{"names":["Jane ] Citizen","Bob Smith"]}', '{"names":[Filtered]'],
  ['{"address":{"street":"1 } Main St","city":"Sydney"}}', '{"address":[Filtered]'],
  ['{"names":[[[["Jane Citizen"]]],"Bob Smith"],"game":"g-42"}', '{"names":[Filtered]'],
  ['Join failed: name=Jane ((JC)) Citizen, x', 'Join failed: name=[Filtered]'],
  ['Join failed: name=Jane (J (C)) Citizen, x', 'Join failed: name=[Filtered]'],
  // A line ends at \n or \r, and the next line is kept
  ['Join failed: name=Jane Citizen\nRetry 2 of game=g-42', 'Join failed: name=[Filtered]\nRetry 2 of game=g-42'],
  ['Join failed: name=Jane Citizen\r\nRetry 2 of game=g-42', 'Join failed: name=[Filtered]\r\nRetry 2 of game=g-42'],
  ['Join failed: name=Jane Citizen\rRetry 2 of game=g-42', 'Join failed: name=[Filtered]\rRetry 2 of game=g-42'],
]) {
  test(`${JSON.stringify(text)} is filtered to the end of its line`, () => {
    assert.equal(scrubbed(text), expected);
  });
}

// A value that is empty on its line goes on to the next line that holds anything, whatever it
// starts with. Any value goes on to the lines after it that start with a space, a tab or a "-" (as
// a YAML list or block does), and to the line after any of them that ends with a comma or an
// opening bracket, up to the first line that doesn't. Blank lines between change none of this.
for (const [text, expected] of [
  ['Join failed: names=Jane Citizen,\nBob Smith; then\nRetry 2 of game=g-42', 'Join failed: names=[Filtered]\nRetry 2 of game=g-42'],
  ['Join failed: names:\n  - Jane Citizen\n  - Bob Smith\nRetry 2 of game=g-42', 'Join failed: names:[Filtered]\nRetry 2 of game=g-42'],
  ['Join failed: names: \r\n  - Jane Citizen\r\n  - Bob Smith\r\nRetry 2', 'Join failed: names: [Filtered]\r\nRetry 2'],
  ['Join failed: names=[\nJane Citizen,\nBob Smith]\nRetry 2 of game=g-42', 'Join failed: names=[Filtered]\nRetry 2 of game=g-42'],
  ['Join failed: names=(Jane,\n\nBob Smith)\nRetry 2', 'Join failed: names=[Filtered]\nRetry 2'],
  ['Join failed: names=Jane,  \nBob Smith\nRetry 2', 'Join failed: names=[Filtered]\nRetry 2'],
  ['Join failed: names:\n- Jane Citizen\n- Bob Smith\nRetry 2', 'Join failed: names:[Filtered]\nRetry 2'],
  ['Join failed: names:\n\t- Jane Citizen\n\t- Bob Smith\nRetry 2', 'Join failed: names:[Filtered]\nRetry 2'],
  ['Join failed: names=(\nJane Citizen\n)', 'Join failed: names=[Filtered]\n)'],
  // An address's goes on to the closing bracket too, as it goes on to its lines
  ['Save failed: address={\n"street": "1 Main St"\n}', 'Save failed: address=[Filtered]'],
  ['Join failed: {\n  "names": [\n    "Jane Citizen",\n    "Bob Smith"\n  ],\n  "game": "g-42"\n}', 'Join failed: {\n  "names": [Filtered]\n}'],
  // A value that ends its line goes on to the indented lines after it, and no further
  ['Join failed: name=Jane Citizen\n  at join (game.js:1)\nRetry 2', 'Join failed: name=[Filtered]\nRetry 2'],
  ['address: 1 Main St\n  Sydney NSW 2000', 'address: [Filtered]'], // R197 (QA round 9)
  ['names: Jane Citizen\n  Bob Smith\nRetry 2', 'names: [Filtered]\nRetry 2'],
  ['names: Jane Citizen\n\n  - Bob Smith\n\nRetry 2', 'names: [Filtered]\n\nRetry 2'],
  ['names=Jane Citizen\nBob Smith', 'names=[Filtered]\nBob Smith'], // R013 (QA round 9)
  // A YAML block of any kind
  ['secret: |\n  line1 s3cr3t\n  line2\nnext: 1', 'secret: [Filtered]\nnext: 1'],
  ['secret: >\n  line1 s3cr3t\nnext: 1', 'secret: [Filtered]\nnext: 1'],
  ['secret: |-\n  line1 s3cr3t\nnext: 1', 'secret: [Filtered]\nnext: 1'],
  ['secret: >-\n  line1 s3cr3t\nnext: 1', 'secret: [Filtered]\nnext: 1'],
  // A value on the line after its key, whatever that line starts with
  ['Invite failed for email:\nRetry 2 of game=g-42', 'Invite failed for email:[Filtered]'],
  ['password:\nhunter2', 'password:[Filtered]'], // R014 (QA round 9)
  ['password=\nhunter2', 'password=[Filtered]'], // R183 (QA round 9)
  ['"password":\n"hunter2"', '"password":[Filtered]'],
  ['token:\r\nabc123def', 'token:[Filtered]'], // R185 (QA round 9)
  ['name:\nJane Citizen', 'name:[Filtered]'], // R186 (QA round 9)
  ['Phone number:\n0412 345 678', 'Phone number:[Filtered]'], // R187 (QA round 9)
  ['password: \nhunter2', 'password: [Filtered]'], // R189 (QA round 9)
  ['Login failed. password:\nhunter2\nretry', 'Login failed. password:[Filtered]\nretry'], // R190 (QA round 9)
  ['Validation failed\nname:\nJane Citizen\nphone:\n0412 345 678', 'Validation failed\nname:[Filtered]\nphone:[Filtered]'],
  // A Stripe key is filtered as one wherever it is
  ['secret:\nsk_live_abc123', 'secret:\n[stripe key]'],
  // After blank lines, or lines of spaces
  ['Join failed: password:\n\n  hunter2', 'Join failed: password:[Filtered]'],
  ['password:\n\nhunter2', 'password:[Filtered]'], // R188 (QA round 9)
  ['password:\n \t\n hunter2\nretry', 'password:[Filtered]\nretry'],
  ['names:\n\n  - Jane Citizen\n  - Bob Smith', 'names:[Filtered]'], // R011 (QA round 9)
  ['names:\r\n\r\n  - Jane Citizen\r\n  - Bob Smith\r\nRetry 2', 'names:[Filtered]\r\nRetry 2'],
  ['address:\n\n  street: 1 Main St', 'address:[Filtered]'], // R192 (QA round 9)
  ['names:\n  - Jane Citizen\n\n  - Bob Smith\n\nRetry 2', 'names:[Filtered]\n\nRetry 2'],
  ['names=Jane,\n\n\nBob Smith\nRetry 2', 'names=[Filtered]\nRetry 2'],
  // What scrubbing put in place of a value on the next line is left as it is
  ['Invite failed for email:\njane@example.com', 'Invite failed for email:\n[email]'],
]) {
  test(`${JSON.stringify(text)} is filtered with the lines its value goes on to`, () => {
    assert.equal(scrubbed(text), expected);
  });
}

// Payment details and passwords, written with spaces, run to the end of the line as a name does
for (const [shape, text, expected] of [
  ['a bare card number in groups', 'Stripe 402: cardNumber=4242 4242 4242 4242 end', 'Stripe 402: cardNumber=[Filtered]'],
  ['a bare credit card number in groups', 'Stripe 402: creditCardNumber=4242 4242 4242 4242 end', 'Stripe 402: creditCardNumber=[Filtered]'],
  ['a bare IBAN in groups', 'Payout failed (iban=DE89 3704 0044 0532 0130 00, game=g-42)', 'Payout failed (iban=[Filtered]'],
  ['a bare account number in groups', 'Payout failed: accountNumber=12 3456 7890; retrying', 'Payout failed: accountNumber=[Filtered]'],
  ['a bare BSB in groups', 'Payout failed: bsb=062 914', 'Payout failed: bsb=[Filtered]'],
  ['a bare sort code in groups', 'Payout failed: sort_code=20 00 00', 'Payout failed: sort_code=[Filtered]'],
  ['a bare routing number in groups', 'Payout failed: routingNumber=011 000 015', 'Payout failed: routingNumber=[Filtered]'],
  ['a bare password holding a space', 'Login failed (password=hunter2 hunter3, attempt 2)', 'Login failed (password=[Filtered]'],
  ['a bare secret holding a space', 'Onfido 401: client_secret=s3cr3t s4lt', 'Onfido 401: client_secret=[Filtered]'],
  ['a bare bank account number in groups', 'Payout failed: bankAccount=12 3456 7890; retrying', 'Payout failed: bankAccount=[Filtered]'],
  ['an account number written as two words', 'Payout failed: Account number: 12 3456 7890; retrying', 'Payout failed: Account number: [Filtered]'],
  ['a bare pwd', 'Login failed (pwd=hunter2, attempt 2)', 'Login failed (pwd=[Filtered]'],
  ['a bare PIN', 'Card declined (pin=1234, attempt 2)', 'Card declined (pin=[Filtered]'],
  ['a bare mobile number in groups', 'SMS failed: mobile=+61 412 345 678; retrying', 'SMS failed: mobile=[Filtered]'],
  ['a bare cell number in groups', 'SMS failed: cell=+61 412 345 678; retrying', 'SMS failed: cell=[Filtered]'],
  ['a bare tel number in groups', 'SMS failed: tel=+61 412 345 678; retrying', 'SMS failed: tel=[Filtered]'],
]) {
  test(`${shape} is filtered to the end of its line, so no part of it is left`, () => {
    assert.equal(scrubbed(text), expected);
  });
}

// A key and its value can be quoted with escaped quotes (JSON in a string) or backticks, and a key
// can be in square brackets
for (const [text, expected] of [
  ['{\\"password\\":\\"hunter2\\"}', '{\\"password\\":\\"[Filtered]'],
  ['{\\"guestName\\":\\"Jane Citizen\\",\\"game\\":\\"g-42\\"}', '{\\"guestName\\":\\"[Filtered]'],
  ['"body":"{\\"guestName\\":\\"Jane Citizen\\"}"', '"body":"{\\"guestName\\":\\"[Filtered]'],
  ["{\\'password\\':\\'hunter2\\'}", "{\\'password\\':\\'[Filtered]"],
  ['{\\\\\\"password\\\\\\":\\\\\\"hunter2\\\\\\"}', '{\\\\\\"password\\\\\\":\\\\\\"[Filtered]'],
  ['`password`: hunter2', '`password`: [Filtered]'],
  ['`password`=`hunter2`', '`password`=`[Filtered]'],
  ['[password]=hunter2', '[password]=[Filtered]'],
  ['Login failed: [password]: hunter2', 'Login failed: [password]: [Filtered]'],
]) {
  test(`${JSON.stringify(text)} is filtered under a key in escaped quotes, backticks or brackets`, () => {
    assert.equal(scrubbed(text), expected);
  });
}

// An arrow, or the word "is", "was" or "on", separates a key from its value as = and : do
for (const [text, expected] of [
  ['name => Jane Citizen', 'name => [Filtered]'],
  ['name -> Jane Citizen', 'name -> [Filtered]'],
  ['{"name"=>"Jane Citizen"}', '{"name"=>"[Filtered]'],
  ['Login failed: password was hunter2', 'Login failed: password was [Filtered]'],
  ['Login failed: password is hunter2 really', 'Login failed: password is [Filtered]'],
  ['Join failed: the name was Jane Citizen', 'Join failed: the name was [Filtered]'],
  ['Join failed: Name Is Jane Citizen', 'Join failed: Name Is [Filtered]'],
  ['Refresh failed: token on abc123', 'Refresh failed: token on [Filtered]'],
  // The first separator word goes with the key, the rest with the value
  ['Join failed: guest name on the list was Jane Citizen', 'Join failed: guest name on [Filtered]'],
  // As part of a word, it is no separator
  ['Login failed: password isnt set', 'Login failed: password isnt set'],
  // After a key that is no one's data, the rest is read for keys
  ['Retry on name=Jane Citizen', 'Retry on name=[Filtered]'],
]) {
  test(`${JSON.stringify(text)} is filtered after an arrow or a word that separates a key from its value`, () => {
    assert.equal(scrubbed(text), expected);
  });
}

// Any space but a line break can part a key from its separator, a separator from its value and the
// words of a key from each other (a no-break space, a narrow one), and a separator can be on the
// line after its key
for (const [text, expected] of [
  ['name\u00a0: Jane Citizen', 'name\u00a0: [Filtered]'],
  ['name\u202f: Jane Citizen', 'name\u202f: [Filtered]'],
  ['name\u00a0= Jane Citizen', 'name\u00a0= [Filtered]'],
  ['name =\u00a0Jane Citizen', 'name =\u00a0[Filtered]'],
  ['SMS failed: Phone\u00a0number: 0412 345 678', 'SMS failed: Phone\u00a0number: [Filtered]'],
  ['SMS failed: phone\u00a00412 345 678', 'SMS failed: phone\u00a0[Filtered]'],
  ['name\n= Jane Citizen', 'name\n= [Filtered]'],
  ['password\r\n: hunter2', 'password\r\n: [Filtered]'],
  ['password\n\n=hunter2', 'password\n\n=[Filtered]'],
  // Words of a key that is no one's data, parted so, are read as words apart are
  ['Request failed: Status\u00a0code: 503', 'Request failed: Status\u00a0code: 503'],
]) {
  test(`${JSON.stringify(text)} is filtered, whatever space parts its key and its value`, () => {
    assert.equal(scrubbed(text), expected);
  });
}

// A key of two words written apart is read as the two joined, however many spaces part them
for (const [shape, text, expected] of [
  ['a phone number', 'SMS failed: Phone number: +61 412 345 678; retrying', 'SMS failed: Phone number: [Filtered]'],
  ['a cell number', 'SMS failed: cell number: +61 412 345 678; retrying', 'SMS failed: cell number: [Filtered]'],
  ['a tel no', 'SMS failed: Tel no: +61 412 345 678; retrying', 'SMS failed: Tel no: [Filtered]'],
  ['a cell no', 'SMS failed: Cell no: +61 412 345 678; retrying', 'SMS failed: Cell no: [Filtered]'],
  ['a tel number', 'SMS failed: tel number: +61 412 345 678; retrying', 'SMS failed: tel number: [Filtered]'],
  ['a card number', 'Stripe 402: Card number: 4242 4242 4242 4242; retrying', 'Stripe 402: Card number: [Filtered]'],
  ['a birth date', 'Sign-up failed: Birth date: 12 April 1990; retrying', 'Sign-up failed: Birth date: [Filtered]'],
  ['an API key, one word as a token is', 'Upload failed: API key: k3y and more', 'Upload failed: API key: [Filtered]'],
  ['a bank account', 'Payout failed: Bank account: 12 3456 7890; retrying', 'Payout failed: Bank account: [Filtered]'],
  ['a sort code', 'Payout failed: Sort code: 20 00 00; retrying', 'Payout failed: Sort code: [Filtered]'],
  ['a routing number', 'Payout failed: Routing number = 011 000 015; retrying', 'Payout failed: Routing number = [Filtered]'],
  ['an account number with two spaces between its words', 'Payout failed: account  number: 12 3456 7890; retrying', 'Payout failed: account  number: [Filtered]'],
  ['a key joined from two words with two spaces between them', 'Charge failed: Cc  num: 4111 1111; retrying', 'Charge failed: Cc  num: [Filtered]'],
  // Any two words that make a key when joined, and end with a word keys end with
  ['a phone no', 'SMS failed: Phone no: +61 412 345 678; retrying', 'SMS failed: Phone no: [Filtered]'],
  ['a telephone number', 'SMS failed: Telephone number: +61 412 345 678; retrying', 'SMS failed: Telephone number: [Filtered]'],
  ['a secret key', 'Upload failed: Secret key: s3cr3t k3y; retrying', 'Upload failed: Secret key: [Filtered]'],
  ['a pass code', 'Login failed: Pass code: 12 34; retrying', 'Login failed: Pass code: [Filtered]'],
  ['a pass word', 'Login failed: Pass word: hunter2 hunter3; retrying', 'Login failed: Pass word: [Filtered]'],
  ['a card no', 'Stripe 402: Card no: 4242 4242 4242 4242; retrying', 'Stripe 402: Card no: [Filtered]'],
  ['a CVC code', 'Stripe 402: CVC code: 123; retrying', 'Stripe 402: CVC code: [Filtered]'],
  ['a BSB number', 'Payout failed: BSB number: 062 914; retrying', 'Payout failed: BSB number: [Filtered]'],
  ['given names', 'Sign-up failed: Given names: Jane Mary; retrying', 'Sign-up failed: Given names: [Filtered]'],
  ['a session ID, one word as a token is', 'Join failed: Session id: cs_123 and more', 'Join failed: Session id: [Filtered]'],
  ['an expiry date', 'Stripe 402: Expiry date: 12 30; retrying', 'Stripe 402: Expiry date: [Filtered]'],
  ['a birth day', 'Sign-up failed: Birth day: 12 April; retrying', 'Sign-up failed: Birth day: [Filtered]'],
  ['a card nr', 'Stripe 402: Card nr: 4242 4242; retrying', 'Stripe 402: Card nr: [Filtered]'],
  ['a PIN num', 'Declined: PIN num: 12 34; retrying', 'Declined: PIN num: [Filtered]'],
  ['a phone no in capitals', 'SMS failed: PHONE NO: +61 412 345 678; retrying', 'SMS failed: PHONE NO: [Filtered]'],
]) {
  test(`${shape} under a key written as two words is filtered`, () => {
    assert.equal(scrubbed(text), expected);
  });
}

// Keys as they are spelled in the wild, each with a value it holds: filtered in text and under an
// object key alike
for (const [key, value] of [
  ['pinNumber', '1234'],
  ['pin_no', '1234'],
  ['userPin', '1234'],
  ['PIN code', '1234'],
  ['pinnumber', '1234'],
  ['pinno', '1234'],
  ['userpin', '1234'],
  ['loginPin', '1234'],
  ['userPINCode', '1234'],
  ['userPINNumber', '1234'],
  ['pin', '12 34'],
  ['contactMobile', '+61 412 345 678'],
  ['Mobile number', '+61 412 345 678'],
  ['mobile_no', '+61 412 345 678'],
  ['mobilenumber', '+61 412 345 678'],
  ['contactmobile', '+61 412 345 678'],
  ['account', '12 3456 7890'],
  ['account no', '12 3456 7890'],
  ['accountNo', '12 3456 7890'],
  ['acct', '12 3456 7890'],
  ['acct_no', '12 3456 7890'],
  ['passcode', '1234'],
  ['userPasscode', 'two words'],
  ['otp', '123456'],
  ['smsOtp', '123456'],
  ['otp_code', '123456'],
  ['guestName', 'Jane Citizen'],
  ['playerName', 'Jane Citizen'],
  ['hostName', 'Jane Citizen'],
  ['accountName', 'Jane Citizen'],
  ['memberName', 'Jane Citizen'],
  ['player_name', 'Jane Citizen'],
  ['guestname', 'Jane Citizen'],
  ['guestplayername', 'Jane Citizen'],
]) {
  test(`a value under ${key} is filtered, in text and under an object key`, () => {
    assert.equal(scrubbed(`Declined (${key}=${value}, attempt 2)`), `Declined (${key}=[Filtered]`);
    assert.equal(scrubbed(`Declined (${key}: ${value}, attempt 2)`), `Declined (${key}: [Filtered]`);
    assert.deepEqual(scrubEvent({ extra: { [key]: value } }).extra, { [key]: '[Filtered]' });
  });
}

// Keys of names, any of them but for the few the app gives things
for (const key of ['guestPlayerNames', 'guestNames', 'playerNames', 'guestplayernames', 'names', 'firstNames', 'lastNames',
  'displayNames', 'userNames', 'fullNames', 'memberNames', 'invited_names']) {
  test(`a value under ${key} is filtered, in text and under an object key`, () => {
    assert.equal(scrubbed(`Declined (${key}=Jane Citizen, attempt 2)`), `Declined (${key}=[Filtered]`);
    assert.equal(scrubbed(`Declined (${key}: Jane Citizen, attempt 2)`), `Declined (${key}: [Filtered]`);
    assert.deepEqual(scrubEvent({ extra: { [key]: 'Jane Citizen' } }).extra, { [key]: '[Filtered]' });
  });
}

// A key is sensitive when a sensitive word is anywhere in it, the words a key is often made of
// before or after it (user_cell, homeTel, userDob, profileNames), and any key of a code or a key
for (const [key, value] of [
  ['user_cell', '+61 412 345 678'],
  ['homeTel', '+61 412 345 678'],
  ['workCell', '+61 412 345 678'],
  ['contact_tel', '+61 412 345 678'],
  ['userDob', '12 April 1990'],
  ['profileNames', 'Jane Citizen'],
  ['securityCode', '123'],
  ['verificationCode', '482913'],
  ['authCode', '482913'],
  ['resetCode', '482913'],
  ['recoveryCode', 'ab12-cd34'],
  ['accessCode', '4821'],
  ['accessKey', 'AKIAIOSFODNN7EXAMPLE'],
  ['privateKey', 'MIIEvQIBADANBgkq'],
  ['code', '482913'],
  ['2fa_code', '482913'],
  ['pan', '1234 5678'],
  ['passphrase', 'correct horse'],
  ['credential', 'x'],
  ['userCredentials', 'k3y'],
]) {
  test(`a value under ${key} is filtered, in text and under an object key`, () => {
    assert.equal(scrubbed(`Declined (${key}=${value}, attempt 2)`), `Declined (${key}=[Filtered]`);
    assert.deepEqual(scrubEvent({ extra: { [key]: value } }).extra, { [key]: '[Filtered]' });
  });
}

// A key of codes or keys, or of a code's or a key's ID, hash or value, is sensitive too, as is any
// key holding passcode, apikey or sortcode
for (const key of ['apiKeys', 'api_keys', 'X-Api-Keys', 'apiKeyId', 'passcodes', 'passcodeHash', 'passcode_value', 'userPasscodes',
  'sortCodes', 'sort_code_value', 'keyId', 'codeHash', 'codeValue', 'secretKeyValue', 'accessCodes', 'passcodeDigits', 'apiKeyPrimary', 'sortCodeDigits']) {
  test(`a value under ${key} is filtered, in text, under an object key and as a request header`, () => {
    assert.equal(scrubbed(`Upload failed (${key}=k3y1,k3y2, attempt 2)`), `Upload failed (${key}=[Filtered]`);
    assert.deepEqual(scrubEvent({ extra: { [key]: 'k3y1' } }).extra, { [key]: '[Filtered]' });
    assert.deepEqual(scrubEvent({ request: { headers: { [key]: 'k3y1' } } }).request.headers, {});
  });
}

test('a list of API keys is filtered whole, and an API key in a link up to its next parameter', () => {
  assert.equal(scrubbed('Upload failed: apiKeys=k3y1,k3y2'), 'Upload failed: apiKeys=[Filtered]');
  assert.equal(scrubbed('GET /upload?apiKeys=k3y1&page=2 failed'), 'GET /upload?apiKeys=[Filtered]&page=2 failed');
});

// As on the backend: name anywhere in a key, a path whose name starts with digits, and a path any
// segment of which is sensitive
for (const [key, value] of [
  ['adminName', 'Jane Citizen'],
  ['contactName', 'Jane Citizen'],
  ['user.2fa_secret', 'abc123'],
  ['2fa.secret', 'abc123'],
  ['bank.account.number', '12 3456 7890'],
  ['address.line1', '12 Vine St'],
  ['dob.year', '1990'],
  ['password.value', 'hunter2'],
  ['cards[0].holder', 'Jane Citizen'],
]) {
  test(`a value under ${key} is filtered, in text and under an object key`, () => {
    assert.equal(scrubbed(`Declined (${key}=${value}, attempt 2)`), `Declined (${key}=[Filtered]`);
    assert.deepEqual(scrubEvent({ extra: { [key]: value } }).extra, { [key]: '[Filtered]' });
  });
}

// As on the backend: a token's value goes to the end of its line, as any value does, and any digits
// after a phone word go, however few
for (const [text, expected] of [
  ['Refresh failed: token: abc def', 'Refresh failed: token: [Filtered]'],
  ['Upload failed: apiKey=abc def', 'Upload failed: apiKey=[Filtered]'],
  ['Verify failed: otp: 123 456; then', 'Verify failed: otp: [Filtered]'],
  ['Verify failed: otp code: 1234 5678;', 'Verify failed: otp code: [Filtered]'],
  ['Refresh failed: tokens=abc123, def456', 'Refresh failed: tokens=[Filtered]'],
  ['Join failed: name.first=Jane&name.last=Citizen', 'Join failed: name.first=[Filtered]'],
  ['SMS failed: phone.number: 0412 345 678', 'SMS failed: phone.number: [Filtered]'],
  ['SMS failed: phone 12', 'SMS failed: phone [Filtered]'],
  ['SMS failed: mobile 5', 'SMS failed: mobile [Filtered]'],
  ['SMS failed: tel 1', 'SMS failed: tel [Filtered]'],
  ['SMS failed: cell 9', 'SMS failed: cell [Filtered]'],
]) {
  test(`${JSON.stringify(text)} is filtered as the backend filters it`, () => {
    assert.equal(scrubbed(text), expected);
  });
}

// Keys of two or three words written apart, read as the words joined and as each word
for (const [text, expected] of [
  ['SMS failed: user_cell no: +61 412 345 678', 'SMS failed: user_cell no: [Filtered]'],
  ['SMS failed: homeTel number: +61 412 345 678', 'SMS failed: homeTel number: [Filtered]'],
  ['SMS failed: workCell number: +61 412 345 678', 'SMS failed: workCell number: [Filtered]'],
  ['SMS failed: contact_tel no: +61 412 345 678', 'SMS failed: contact_tel no: [Filtered]'],
  ['SMS failed: contact tel no: +61 412 345 678', 'SMS failed: contact tel no: [Filtered]'],
  ['Stripe 402: Security code: 123', 'Stripe 402: Security code: [Filtered]'],
  ['Verify failed: Verification code: 482913', 'Verify failed: Verification code: [Filtered]'],
  ['Verify failed: Auth code: 482913', 'Verify failed: Auth code: [Filtered]'],
  ['Reset failed: Reset code: 482913', 'Reset failed: Reset code: [Filtered]'],
  ['2FA failed: Recovery code: ab12-cd34', '2FA failed: Recovery code: [Filtered]'],
  ['Door failed: Access code: 4821', 'Door failed: Access code: [Filtered]'],
  ['Upload failed: Access key: AKIAIOSFODNN7EXAMPLE', 'Upload failed: Access key: [Filtered]'],
  ['Upload failed: Private key: MIIEvQIBADANBgkq', 'Upload failed: Private key: [Filtered]'],
  ['SMS failed: Mobile alt number: 0412 345 678', 'SMS failed: Mobile alt number: [Filtered]'],
  ['Save failed: bottle names: Jane Citizen, Bob Smith', 'Save failed: bottle names: [Filtered]'],
]) {
  test(`"${text}" is filtered, under a key of words written apart`, () => {
    assert.equal(scrubbed(text), expected);
  });
}

// A number written straight after a phone, mobile, cell, tel, account, PIN, OTP or code word, with no
// separator, is filtered from the number to the end of its line
for (const [text, expected] of [
  ['SMS failed: phone 0412 345 678', 'SMS failed: phone [Filtered]'],
  ['SMS failed to mobile +61 412 345 678, retrying', 'SMS failed to mobile [Filtered]'],
  ['SMS failed: Phone no 0412 345 678', 'SMS failed: Phone no [Filtered]'],
  ['SMS failed: Phone no. 0412 345 678', 'SMS failed: Phone no. [Filtered]'],
  ['SMS failed: homeTel 0412 345 678', 'SMS failed: homeTel [Filtered]'],
  ['Payout failed: account 12 3456 7890', 'Payout failed: account [Filtered]'],
  ['Payout failed: account #12 3456', 'Payout failed: account [Filtered]'],
  ['Declined: wrong pin 1234 entered', 'Declined: wrong pin [Filtered]'],
  ['SMS failed: cell 0412 345 678', 'SMS failed: cell [Filtered]'],
  ['Payout failed: acct 12 3456', 'Payout failed: acct [Filtered]'],
  ['SMS failed: phone (02) 9876 5432, retrying', 'SMS failed: phone [Filtered]'],
  ['Stripe 402: cvc 123, retrying', 'Stripe 402: cvc [Filtered]'],
  ['Stripe 402: CVV 1234', 'Stripe 402: CVV [Filtered]'],
  ['Payout failed: bsb 062 914', 'Payout failed: bsb [Filtered]'],
  // Or after a word of a one-time code, or of any code but one that is no one's data
  ['Verify failed: otp 482913', 'Verify failed: otp [Filtered]'],
  ['Verify failed: code 482913', 'Verify failed: code [Filtered]'],
  ['Verify failed: verification code 482913', 'Verify failed: verification code [Filtered]'],
  ['Stripe 402: security code 123', 'Stripe 402: security code [Filtered]'],
  ['Verify failed: auth code 4821', 'Verify failed: auth code [Filtered]'],
  ['Declined: pin code 1234', 'Declined: pin code [Filtered]'],
  ['Declined: PIN code is 1234', 'Declined: PIN code is [Filtered]'],
  // Or glued to the word, with or without a "-", "_" or "#"
  ['SMS failed: phone0412345678', 'SMS failed: phone[Filtered]'],
  ['SMS failed: Mobile+61412345678 then', 'SMS failed: Mobile[Filtered]'],
  ['Declined: pin1234 entered', 'Declined: pin[Filtered]'],
  ['Payout failed: account_12 3456 7890', 'Payout failed: account_[Filtered]'],
  ['Payout failed: acct#12345678', 'Payout failed: acct#[Filtered]'],
  ['SMS failed: phoneNo0412345678', 'SMS failed: phoneNo[Filtered]'],
  // Of every word a number can follow: an OTP's, a code's, a card's security code's, a BSB's
  ['Verify failed: otp482913', 'Verify failed: otp[Filtered]'],
  ['Verify failed: code482913', 'Verify failed: code[Filtered]'],
  ['Verify failed: Your code482913 expired', 'Verify failed: Your code[Filtered]'],
  ['Verify failed: verificationcode482913', 'Verify failed: verificationcode[Filtered]'],
  ['Payout failed: bsb062914', 'Payout failed: bsb[Filtered]'],
  ['Payout failed: iban12345678', 'Payout failed: iban[Filtered]'],
  ['Stripe 402: cvv1234', 'Stripe 402: cvv[Filtered]'],
  // A security code has three digits
  ['Stripe 402: cvc123 entered', 'Stripe 402: cvc[Filtered]'],
  ['Stripe 402: cvv-123', 'Stripe 402: cvv-[Filtered]'],
  // Words whose last is a key are read as each of them too, so a phone word among them counts
  ['SMS failed: phone name 0412 345 678', 'SMS failed: phone name [Filtered]'],
  // A number after any other word is kept, as one after a key that is no one's data (but a card
  // word goes with the words after it)
  ['Retry 2 of game=g-42', 'Retry 2 of game=g-42'],
  ['Checkout failed: card declined 3 times', 'Checkout failed: card declined [Filtered]'],
  ['Render failed: phoneModel 7', 'Render failed: phoneModel 7'],
  ['Upgrade failed: Account type 2', 'Upgrade failed: Account type 2'],
  ['Login failed: password 3 times', 'Login failed: password 3 times'],
  ['Render failed: iPhone15 Pro', 'Render failed: iPhone15 Pro'],
  ['Request failed: status code 500', 'Request failed: status code 500'],
  ['Request failed: error code 500', 'Request failed: error code 500'],
  ['Join failed: game code 1234', 'Join failed: game code 1234'],
  ['Render failed: iPhone123 Pro', 'Render failed: iPhone123 Pro'],
]) {
  test(`"${text}" is filtered from a number after a phone, account or PIN word`, () => {
    assert.equal(scrubbed(text), expected);
  });
}

// A phone number anywhere in text, with no key before it: a + or a 0 and 8 to 12 more digits, or an
// area code in brackets and 8 more, in groups or not. And an IBAN.
for (const [text, expected] of [
  ['Call guest on 0412 345 678 now', 'Call guest on [phone] now'],
  ['Call guest on 0412345678', 'Call guest on [phone]'],
  ['Call guest on +61 412 345 678', 'Call guest on [phone]'],
  ['Call guest on +61-412-345-678', 'Call guest on [phone]'],
  ['Call guest on +441234567890', 'Call guest on [phone]'],
  ['Reach Jane on (02) 9876 5432 today', 'Reach Jane on [phone] today'],
  ['Reach Jane on 02 9876 5432', 'Reach Jane on [phone]'],
  // Glued on to a word, which may name its owner
  ['Join failed: guest_0412 345 678 joined', 'Join failed: guest_[phone] joined'],
  ['Lookup failed: ref x0412345678', 'Lookup failed: ref x[phone]'],
  // So a version number shaped like one goes too
  ['Build v0412345678', 'Build v[phone]'],
  // Before keys are read, so a key with a phone number among its words is read as it will be
  // scrubbed again
  ['Password for 0412345678: hunter2', 'Password for [phone]: [Filtered]'],
  // Digits that are no phone number are kept: too few, part of a longer number or a word
  ['Retry 2 of game=g-42 at 1732870000001 (status: 503)', 'Retry 2 of game=g-42 at 1732870000001 (status: 503)'],
  ['Bottle 0412 345', 'Bottle 0412 345'],
  ['Order 1234567890 shipped', 'Order 1234567890 shipped'],
  ['Order 012345678901234 shipped', 'Order 012345678901234 shipped'],
  ['Order +4412345678902 shipped', 'Order +4412345678902 shipped'],
  ['Took 0.412345678s', 'Took 0.412345678s'],
  // An IBAN anywhere in text, in groups or not
  ['Payout to DE89370400440532013000 failed', 'Payout to [iban] failed'],
  ['Payout failed: iban DE89 3704 0044 0532 0130 00', 'Payout failed: iban [iban]'],
  // An address whose domain ends with a country's code that an IBAN's digits run on from: both go
  ['Mail jane@x.DE89 3704 0044 0532 0130 00 bounced', 'Mail [email] bounced'],
  ['Mail jane@x.de89370400440532013000 bounced', 'Mail [email] bounced'],
  // the shortest IBAN, of two groups and three digits after the country's
  ['Mail jane@x.NO93 8601 1117 947 bounced', 'Mail [email] bounced'],
  // but a domain that ends with a longer name ends there, and the number after it is read on its own
  ['jane@example.com04 1234 5678', '[email][phone]'],
]) {
  test(`${JSON.stringify(text)} is scrubbed of the phone numbers and IBANs in it`, () => {
    assert.equal(scrubbed(text), expected);
  });
}

// More keys of personal data and secrets: who holds, owns, gets or wrote something, a label or a
// nickname, a pass, a JWT, an FCM token, an MSISDN, a birth or expiry; and keys that are sensitive
// only whole, as they are short (pw, sid, ph, mob, acc, A/C, exp, alt), or only in text, alone
// (to, from, value)
for (const [text, expected] of [
  ['holder: Jane Citizen', 'holder: [Filtered]'],
  ['owner: Jane Citizen', 'owner: [Filtered]'],
  ['recipient: Jane Citizen', 'recipient: [Filtered]'],
  ['contact: Jane Citizen', 'contact: [Filtered]'],
  ['author: Jane Citizen', 'author: [Filtered]'],
  ['label: Jane Citizen', 'label: [Filtered]'],
  ['button[aria-label="Remove Jane Citizen"]', 'button[aria-label="[Filtered]'],
  ['img[alt="Jane Citizen avatar"]', 'img[alt="[Filtered]'],
  ['nick=JaneC', 'nick=[Filtered]'],
  ['pass: hunter2', 'pass: [Filtered]'],
  ['jwt: abc123def', 'jwt: [Filtered]'],
  ['x-access: abc123def', 'x-access: [Filtered]'],
  ['FCM: fGx1Yk3nQ2a_bc:APA91bHk8sLm0pQrStUvWxYz registered', 'FCM: [Filtered]'],
  ['msisdn=61412345678', 'msisdn=[Filtered]'],
  ['pw=hunter2', 'pw=[Filtered]'],
  ['sid=abc123def', 'sid=[Filtered]'],
  ['Mob: 412 345 678', 'Mob: [Filtered]'],
  ['Ph 412 345 678', 'Ph [Filtered]'],
  ['Acc 12345678', 'Acc [Filtered]'],
  ['Acc no: 12345678', 'Acc no: [Filtered]'],
  ['A/C 12345678', 'A/C [Filtered]'],
  ['Acc#12345678', 'Acc#[Filtered]'],
  ['exp 12/29', 'exp [Filtered]'],
  ['expiry 12/29', 'expiry [Filtered]'],
  ['card expires 12/2029', 'card expires [Filtered]'],
  ['dob 12/04/90', 'dob [date]'],
  ['DOB 12.04.90', 'DOB [Filtered]'],
  ['dob 19900412', 'dob [Filtered]'],
  ['born 19900412', 'born [Filtered]'],
  ['To: Bob Smith', 'To: [Filtered]'],
  // Whose value, as no token's, goes to the end of its line in a link too
  ['Redirect failed: /login?from=/clubs&next=2', 'Redirect failed: /login?from=[Filtered]'],
  ['from: Jane Citizen <jane@example.com>', 'from: [Filtered]'],
  ['[{"type":"field","value":"Jane Citizen","msg":"Invalid value","path":"displayName"}]', '[{"type":"field","value":"[Filtered]'],
  ['{"field":"password","value":"hunter2"}', '{"field":"password","value":"[Filtered]'],
]) {
  test(`"${text}" is filtered by its key`, () => {
    assert.equal(scrubbed(text), expected);
  });
}

// But words that only hold a pass, or a short key, are kept, as are those words with others
for (const text of [
  'Scan failed: passport: expired',
  'Booking failed: passenger: 2',
  'Tests passed: 3',
  'Route failed: compass: north',
  'Proxy failed: bypass: on',
  'Listener failed: passive: true',
  'Render failed: passthrough: 1',
  'Render failed: placeholder: Search',
  'Redirect failed: path to: /clubs',
  'Install failed: pwa: 2',
  'Render failed: side: left',
  'Load failed: phase: 2',
]) {
  test(`"${text}" is kept as it is, as no key of personal data`, () => {
    assert.equal(scrubbed(text), text);
  });
}

// More separators between a key and its value: a fullwidth colon, a dash, a bar, a tilde, the end
// of an XML element's tag, the words are, were, set to, changed to and updated to, and a
// separator word at the end of its line, whose value is on the next
for (const [text, expected] of [
  ['name：Jane Citizen', 'name：[Filtered]'],
  ['name — Jane Citizen', 'name — [Filtered]'],
  ['name – Jane Citizen', 'name – [Filtered]'],
  ['displayName—Jane Citizen', 'displayName—[Filtered]'],
  ['name - Jane Citizen', 'name - [Filtered]'],
  ['password -- hunter2', 'password -- [Filtered]'],
  ['name - "Jane Citizen"', 'name - "[Filtered]'],
  ['name | Jane Citizen', 'name | [Filtered]'],
  ['name ~ Jane Citizen', 'name ~ [Filtered]'],
  ['<password>hunter2</password>', '<password>[Filtered]'],
  ['<displayName>Jane Citizen</displayName>', '<displayName>[Filtered]'],
  // An element's value over lines goes on to the line that closes it
  ['<name>\nJane\nCitizen\n</name>\nnext', '<name>[Filtered]\nnext'],
  ['<password>\n  hunter2\n  hunter3</password>', '<password>[Filtered]'],
  ['Names are Jane Citizen and Bob Smith', 'Names are [Filtered]'],
  ['Names were Jane Citizen, Bob Smith', 'Names were [Filtered]'],
  ['Display name set to Jane Citizen', 'Display name set to [Filtered]'],
  ['Name changed to Jane Citizen', 'Name changed to [Filtered]'],
  ['Guest name updated to "Jane Citizen"', 'Guest name updated to "[Filtered]'],
  ['Your password is\nhunter2', 'Your password is[Filtered]'],
  // The first separator word goes with the key, so a second scrub reads the key as the first did
  ['Phone on record 0412 345 678', 'Phone on [Filtered]'],
  ['Phone on file 0412 345 678', 'Phone on [Filtered]'],
  ['pin on card 1234', 'pin on [Filtered]'],
  // Keys of a plural in brackets, a star, a number or a key in round brackets
  ['Guest name(s): Jane Citizen, Bob Smith', 'Guest name(s): [Filtered]'],
  ['Name*: Jane Citizen', 'Name*: [Filtered]'],
  ['Name #2: Jane Citizen', 'Name #2: [Filtered]'],
  // But a number after a secret's or a number's key is its value, though a separator follows it
  ['Declined: pin 1234: wrong', 'Declined: pin [Filtered]'],
  ['Declined: pin 12: wrong', 'Declined: pin [Filtered]'],
  ['Declined: cvv 123: wrong', 'Declined: cvv [Filtered]'],
  ['Declined: password 1234: wrong', 'Declined: password [Filtered]'],
  ['Declined: password 12: wrong', 'Declined: password [Filtered]'],
  // A key of words but a number's or a secret's keeps its number as a word of it
  ['Save failed: address 2: 12 Vine St', 'Save failed: address 2: [Filtered]'],
  ['Declined: PIN for card 4242: 1234', 'Declined: PIN for card [Filtered]'],
  ['Guest name 2: Jane Citizen', 'Guest name 2: [Filtered]'],
  // and a key's numbers after what scrubbing put in place of a shape are its value, as a second
  // scrub reads them, the value's next line too when a separator word ends the line
  ['x 3704 [phone] 00 is\nfoo', 'x 3704 [phone] [Filtered]'],
  ['areDE89 3704 0044 0532 0130 00 is\nfoo', 'areDE89 3704 [phone] [Filtered]'],
  // and a number's key keeps none of the numbers after it, the groups of a card or an IBAN a phone
  // number or an IBAN before them was read from
  ['Error x (02) 9876 5432 4242 4242 4242 4242: hunter2', 'Error x [phone] [card]: [Filtered]'],
  ['changed to 4829134242 4242 4242 4242 ~ = hunter2', 'changed to [phone] [Filtered]'],
  ['set to DE89370400440532013000DE89 3704 0044 0532 0130 00:x', 'set to [iban] [Filtered]'],
  ['(name): Jane Citizen', '(name): [Filtered]'],
  // Quotes written as in HTML, a JavaScript string or a URL, and separators written as in a URL twice
  ['&quot;displayName&quot;:&quot;Jane Citizen&quot;', '&quot;displayName&quot;:&quot;[Filtered]'],
  ['&#34;displayName&#34;:&#34;Jane Citizen&#34;', '&#34;displayName&#34;:&#34;[Filtered]'],
  ['{\\u0022displayName\\u0022:\\u0022Jane Citizen\\u0022}', '{\\u0022displayName\\u0022:\\u0022[Filtered]'],
  ['GET /api/x?data=%7B%22displayName%22%3A%22Jane%20Citizen%22%7D', 'GET /api/x?data=%7B%22displayName%22%3A%22[Filtered]'],
  ['data=%7B%22password%22%3A%22hunter2%22%7D', 'data=%7B%22password%22%3A%22[Filtered]'],
  ['%22name%22%3A%22Jane%20Citizen%22', '%22name%22%3A%22[Filtered]'],
  ['name%253DJane', 'name%253D[Filtered]'],
  ['%5Bpassword%5D=hunter2', '%5Bpassword%5D=[Filtered]'],
]) {
  test(`"${text}" is filtered after its separator`, () => {
    assert.equal(scrubbed(text), expected);
  });
}

// A value written after its key with no separator: after a token, secret, password or credential
// word, a word that holds a digit or has 6 characters or more; after a name word, two words that
// start with a capital, or a quote or a bracket. It runs to the end of its line.
for (const [text, expected] of [
  ['password hunter2', 'password [Filtered]'],
  ['Wrong password hunter2 for this account', 'Wrong password [Filtered]'],
  ['--password hunter2', '--password [Filtered]'],
  ['Invalid token abc123def456', 'Invalid token [Filtered]'],
  ['token abc123def expired', 'token [Filtered]'],
  ['access_token abc123 def456', 'access_token [Filtered]'],
  ['refresh_token abc123def', 'refresh_token [Filtered]'],
  ['X-Firebase-Token abc123def', 'X-Firebase-Token [Filtered]'],
  ['Password reset failed for token 9f86d081884c7d659a2feaa0c55ad015', 'Password reset failed for token [Filtered]'],
  ['Firebase: registration token fcm_abc123:APA91bHPRgkF is not registered', 'Firebase: registration token [Filtered]'],
  ['api-key abc123def456', 'api-key [Filtered]'],
  ['apiKey abc123def rejected', 'apiKey [Filtered]'],
  ['secret abc123def', 'secret [Filtered]'],
  ['credentials hunter2', 'credentials [Filtered]'],
  ['token expiredtoday', 'token [Filtered]'],
  ['name Jane Citizen', 'name [Filtered]'],
  // But for what scrubbing put in place of it
  ['Invite failed: name jane@x.com', 'Invite failed: name [email]'],
  ['Guest named Jane Citizen already exists', 'Guest named [Filtered]'],
  ['Invalid name "Jane Citizen"', 'Invalid name [Filtered]'],
  ['Display name "Jane Citizen" already taken', 'Display name [Filtered]'],
  ['Guest name (Jane Citizen) is already taken', 'Guest name [Filtered]'],
  // After any of the words of a token's or a name's key
  ...['jwt', 'sid', 'session', 'auth', 'fcm', 'cookie', 'signature', 'otp'].map((word) => [`Invalid ${word} abc123def456`, `Invalid ${word} [Filtered]`]),
  ...['holder', 'owner', 'recipient', 'contact', 'author'].map((word) => [`Invalid ${word} Jane Citizen`, `Invalid ${word} [Filtered]`]),
  ['Account holder Jane Citizen', 'Account holder [Filtered]'],
  // After the key, who it is for and a separator word
  ['Reset failed: password for jane@example.com is hunter2', 'Reset failed: password for [email] is [Filtered]'],
  ['Reset failed: token for jane@example.com is abcdef123456', 'Reset failed: token for [email] is [Filtered]'],
  ['Display name for jane@example.com changed to Jane Citizen', 'Display name for [email] changed to [Filtered]'],
  // and who it is for written with a number
  ['Reset failed: password for user 42 is hunter2', 'Reset failed: password for user 42 is [Filtered]'],
  ['Reset failed: token for device 12345 is abcdef123456', 'Reset failed: token for device 12345 is [Filtered]'],
  ['Display name for guest 2 changed to Jane Citizen', 'Display name for guest 2 changed to [Filtered]'],
  ['Join failed: password for game 12 set to hunter2', 'Join failed: password for game 12 set to [Filtered]'],
  ['Reset failed: password for player #3 was hunter2', 'Reset failed: password for player #3 was [Filtered]'],
  // with more words before the key, or a word after the number
  ['The new password for game 12 set to hunter2', 'The new password for game 12 set to [Filtered]'],
  ['crumb x password for user 42 is hunter2', 'crumb x password for user 42 is [Filtered]'],
  ['a b c token for device 12345 is abcdef123456', 'a b c token for device 12345 is [Filtered]'],
  ['[Game] Display name for guest 2 changed to Jane Citizen', '[Game] Display name for guest 2 changed to [Filtered]'],
  ['Display name for user 42 (guest) is Jane Citizen', 'Display name for user 42 (guest) is [Filtered]'],
  // A word with a digit after a secret's key, before a separator, is the secret, not a word of the key
  ['Upload failed: secret 9f8e7d6c: bad', 'Upload failed: secret [Filtered]'],
  ['Push failed: token 7a7a7a7a7a: revoked', 'Push failed: token [Filtered]'],
  ['Sign-up failed: password 1hunter2: weak', 'Sign-up failed: password [Filtered]'],
  ['Upload failed: api key 9abc123def: invalid', 'Upload failed: api key [Filtered]'],
  ['Upload failed: API key 9abc123def is invalid', 'Upload failed: API key [Filtered]'],
  // or with a date, or an address in quotes or brackets
  ['Reset failed: password for 2026-11-29 is hunter2', 'Reset failed: password for [date] is [Filtered]'],
  ['Reset failed: password for "jane@example.com" is hunter2', 'Reset failed: password for "[email]" is [Filtered]'],
  ['Reset failed: password for <jane@example.com> is hunter2', 'Reset failed: password for <[email]> is [Filtered]'],
  ['Reset failed: password for (jane@example.com) is hunter2', 'Reset failed: password for ([email]) is [Filtered]'],
  ['Reset failed: password for [jane@example.com] is hunter2', 'Reset failed: password for [[email]] is [Filtered]'],
  ['password for `jane@example.com` is hunter2', 'password for `[email]` is [Filtered]'],
  ['password for app 2.0 is hunter2', 'password for app 2.0 is [Filtered]'],
  // A shape in quotes, backticks or brackets, or a token, is a key of its own before a separator word
  ['"jane@example.com" is hunter2', '"[email]" is [Filtered]'],
  ["'jane@example.com' is hunter2", "'[email]' is [Filtered]"],
  ['[jane@example.com] is hunter2', '[[email]] is [Filtered]'],
  ['"0412 345 678" is Jane Citizen', '"[phone]" is [Filtered]'],
  ['`12/04/1990` is Jane Citizen', '`[date]` is [Filtered]'],
  [`${JWT} is Jane Citizen`, '[Filtered] is [Filtered]'],
  // and before a separator on the next line
  ['1990-05-14\n: hunter2', '[date]\n: [Filtered]'],
  ['(jane@x.com)\r\n= Jane Citizen', '([email])\r\n= [Filtered]'],
  ['jane@x.com\n=> hunter2', '[email]\n=> [Filtered]'],
  ['0412 345 678\n-> hunter2', '[phone]\n-> [Filtered]'],
  ['jane@x.com\n%3A hunter2', '[email]\n%3A [Filtered]'],
  // in up to three brackets or quotes, each spaced from the next or not
  ['["jane@example.com"] is hunter2', '["[email]"] is [Filtered]'],
  ['("jane@example.com"): Jane Citizen', '("[email]"): [Filtered]'],
  ['[ 0412 345 678 ] = hunter2', '[ [phone] ] = [Filtered]'],
  ['((jane@example.com)): hunter2', '(([email])): [Filtered]'],
  ['(`jane@example.com`) is hunter2', '(`[email]`) is [Filtered]'],
  ['(  1990-05-14  ): hunter2', '(  [date]  ): [Filtered]'],
  ['" [date] ": Jane Citizen', '" [date] ": [Filtered]'],
  // After a name's word, a word that starts with a capital, as the backend reads it
  ['Name Jane', 'Name [Filtered]'],
  ['--name Jane', '--name [Filtered]'],
  ['Join failed: name Jane taken', 'Join failed: name [Filtered]'],
  ["SELECT * FROM users WHERE name LIKE 'Jane%'", 'SELECT * FROM users WHERE name [Filtered]'],
  ["SELECT * FROM users WHERE name IN ('Jane')", 'SELECT * FROM users WHERE name [Filtered]'],
  ["INSERT INTO users (email, display_name) VALUES ('x', 'Jane Citizen')", 'INSERT INTO users (email, display_name) [Filtered]'],
  // After a card's word, a number
  ['card 4242', 'card [Filtered]'],
  ['card 4242: declined', 'card [Filtered]'],
  // After a key of two words that ends in key or code
  ['API key abc123def', 'API key [Filtered]'],
  ['Upload failed: secret key abc123def', 'Upload failed: secret key [Filtered]'],
  ['Private key abc123def', 'Private key [Filtered]'],
  ['Join failed: invite code ABC123', 'Join failed: invite code [Filtered]'],
  ['Invalid label "Jane Citizen"', 'Invalid label [Filtered]'],
  // A word shaped as a cuid that holds a long word of a key is a key, as no cuid holds one
  ['cookietokenvalue123456789 hunter2xyz', 'cookietokenvalue123456789 [Filtered]'],
  ['cltokenvaluexyz1234567890: hunter2xyz', 'cltokenvaluexyz1234567890: [Filtered]'],
  ['cpasswordvaluexabcdefghij: hunter2xyz', 'cpasswordvaluexabcdefghij: [Filtered]'],
  ['cmusernamefieldabcdefghij=Jane Citizen', 'cmusernamefieldabcdefghij=[Filtered]'],
  // with a phone number's shape in it, which is no shape of its own before its separator
  ['clxusername0123456789abcd: hunter2xyz', 'clxusername0123456789abcd: [Filtered]'],
  ['clxpassphrase0123456789ab=hunter2xyz', 'clxpassphrase0123456789ab=[Filtered]'],
  // but not one with no such word, which is a cuid and keeps no shape of a key
  ['clbcdefghij0412345678abcd: hunter2', 'clbcdefghij[phone]abcd: hunter2'],
  // each long spelling of a key's word makes one
  ...['password', 'passwd', 'passcode', 'passphrase', 'username', 'nickname', 'surname', 'firstname', 'lastname', 'fullname', 'displayname', 'email']
    .map((word) => `cl${word}xabcdefghijklmnopqrstuvwxyz`.slice(0, 25))
    .map((cuidShaped) => [`${cuidShaped}: hunter2xyz`, `${cuidShaped}: [Filtered]`]),
  ['cpasscodevaluexabcdefghij: hunter2xyz', 'cpasscodevaluexabcdefghij: [Filtered]'],
  ['cnicknamevaluexabcdefghij=Jane Citizen', 'cnicknamevaluexabcdefghij=[Filtered]'],
  // A key's word with a number glued on to it, read as its shape, before its value
  ['passwordvalue12345678901 hunter2xyz', 'passwordvalue[phone] [Filtered]'],
  ['cookietokenvalue12345678901 hunter2xyz', 'cookietokenvalue[phone] [Filtered]'],
]) {
  test(`"${text}" is filtered from the word after its key`, () => {
    assert.equal(scrubbed(text), expected);
  });
}

// But a short word, or a word in lower case after a name word, is kept
// A record ID that holds a word of a secret's key is no key: the word after it is kept
for (const text of [
  'Merged cnftapkj3x0qqyotpa12345ab cmxihijiogdxi63x4p1234567 into one',
  'Games cnacdh6qdujnyjwt4q9876543 cmxihijiogdxi63x4p1234567',
  'Games cmfcm2bdqujnyjwt4q9876543 cmxihijiogdxi63x4p1234567',
  // nor before a separator
  'cnftapkj3x0qqyotpa12345ab: ready',
  'Merged cotpbludhworylqff2xexehq7 8c433548-3895-41c9-b194-5e6dda8dd706 into one',
]) {
  test(`"${text}" is kept as it is, as an ID is no key`, () => {
    assert.equal(scrubbed(text), text);
  });
}

for (const text of [
  'Refresh failed: token gone',
  'Login failed: password wrong',
  'Login failed: password 3 times',
  'Join failed: name taken',
  'Upload failed: fileName "report.pdf"',
  'Request failed with status code 503',
  'Unknown country code 61',
  // or a word that says what happened to a secret or a name, with nothing but punctuation after it
  'Refresh failed: auth required',
  'Session expired',
  'Login failed: password mismatch',
  'Push failed: token expired.',
  'Join failed: Display name changed!',
]) {
  test(`"${text}" is kept as it is, as no value after its key`, () => {
    assert.equal(scrubbed(text), text);
  });
}

// After a word that says what happened to a secret or a name, what follows it on its line is the
// value, whatever it is ("token rotated to abc123def456"), to the end of its line
for (const [text, expected] of [
  ['Login: password expired hunter2xyz', 'Login: password expired [Filtered]'],
  ['CSRF token mismatch abc123def456', 'CSRF token mismatch [Filtered]'],
  ...['invalid', 'missing', 'incorrect', 'rejected', 'refresh', 'provided', 'rotated', 'stored', 'registered', 'failed', 'generated'].flatMap((word) => [
    [`Login: password ${word} hunter2xyz`, `Login: password ${word} [Filtered]`],
    [`CSRF token ${word} abc123def456 (retry)`, `CSRF token ${word} [Filtered]`],
  ]),
  ['Token refresh failed abc123def456', 'Token refresh [Filtered]'],
  ['Push failed: token rotated to abc123def456', 'Push failed: token rotated [Filtered]'],
  ['Login failed: password stored as hunter2', 'Login failed: password stored [Filtered]'],
  ['Push failed: token failed with abc123def456', 'Push failed: token failed [Filtered]'],
  ['Login failed: password failed check hunter2', 'Login failed: password failed [Filtered]'],
  ['Push failed: token stored in cache abc123def456', 'Push failed: token stored [Filtered]'],
  ['Deploy failed: secret rotated by ops abc123def456', 'Deploy failed: secret rotated [Filtered]'],
  ['[Push] Token registered (android)', '[Push] Token registered [Filtered]'],
  ['Push failed: token expired 3 times', 'Push failed: token expired [Filtered]'],
  // after punctuation too, and a second key and its value with it
  ['token expired; password correcthorse retry 2', 'token expired; [Filtered]'],
  ['session token expired, display name: Jane Citizen, retry in 30s', 'session token expired, [Filtered]'],
  ['Join failed: name expired. Jane Citizen', 'Join failed: name expired. [Filtered]'],
  ['Join failed: Display name changed, Jane Citizen', 'Join failed: Display name changed, [Filtered]'],
  // and a value after the key, or a key in its value, as before
  ['password hunter2 password failed', 'password [Filtered]'],
  ['name Jane Citizen token stored', 'name [Filtered]'],
]) {
  test(`"${text}" is filtered from the word after what happened to its secret or name`, () => {
    assert.equal(scrubbed(text), expected);
  });
}

// More lines a value goes on to: list items of *, • or a number, a line after one that ends with a
// backslash, the lines up to a quote's close, the line after a value of empty quotes, and an
// address's lines up to a blank line or a line of another key
for (const [text, expected] of [
  ['names:\n* Jane Citizen\n* Bob Smith\nRetry 2', 'names:[Filtered]\nRetry 2'],
  ['names:\n• Jane Citizen\n• Bob Smith\nRetry 2', 'names:[Filtered]\nRetry 2'],
  ['names:\n1. Jane Citizen\n2. Bob Smith\nRetry 2', 'names:[Filtered]\nRetry 2'],
  ['names:\n1) Jane Citizen\n2) Bob Smith\nRetry 2', 'names:[Filtered]\nRetry 2'],
  ['names: Jane Citizen \\\nBob Smith\nRetry 2', 'names: [Filtered]\nRetry 2'],
  ['name="Jane\nCitizen"\nRetry 2', 'name="[Filtered]\nRetry 2'],
  ["name='Jane\n\nCitizen'\nRetry 2", "name='[Filtered]\nRetry 2"],
  ['name: ""\nJane Citizen\nRetry 2', 'name: "[Filtered]\nRetry 2'],
  // A list written with its commas first, and a quote that closes many lines on
  ["names = ['Jane Citizen'\n, 'Bob Smith']\nRetry 2", 'names = [Filtered]\nRetry 2'],
  [`name="Jane${'\nx'.repeat(40)}\nCitizen"\nRetry 2`, 'name="[Filtered]\nRetry 2'],
  ['address:\n12 Vine St\nSydney 2000\n\nRetry 2', 'address:[Filtered]\n\nRetry 2'],
  ['address: 12 Vine St\nSydney NSW 2000\ngame: g-42', 'address: [Filtered]\ngame: g-42'],
]) {
  test(`${JSON.stringify(text)} is filtered with the lines its value goes on to, and no more`, () => {
    assert.equal(scrubbed(text), expected);
  });
}

// Shapes filtered anywhere in text, written as players and providers write them
for (const [text, expected] of [
  // Phone numbers with a country code, an area code in brackets, dots, double spaces, no-break
  // spaces or dashes of any kind between the groups
  ['Call +61 (0) 412 345 678 now', 'Call [phone] now'],
  ['Call (+61) 412 345 678 now', 'Call [phone] now'],
  ['Call +1 (555) 123-4567 now', 'Call [phone] now'],
  ['Call +1 (202) 555-0123 now', 'Call [phone] now'],
  ['Call (202) 555-0123 now', 'Call [phone] now'],
  ['Call 0412.345.678 now', 'Call [phone] now'],
  ['Call +61.412.345.678 now', 'Call [phone] now'],
  ['Call 0412  345  678 now', 'Call [phone] now'],
  ['Call 0412 345 678 now', 'Call [phone] now'],
  ['Call 0412–345–678 now', 'Call [phone] now'],
  // Glued on to letters before or after it, or to a dash and a word, but for a record ID's: a UUID,
  // a run of 16 or more hex digits or a cuid
  ['Call 0412 345 678abc now', 'Call [phone]abc now'],
  ['SMS +61412345678x', 'SMS [phone]x'],
  ['Call 0412 345 678-abc now', 'Call [phone]-abc now'],
  ['0412 345 678Bearer abc', '[phone]Bearer [Filtered]'],
  ['Call me on 0412 345 678ok', 'Call me on [phone]ok'],
  ['guest-0412 345 678 joined', 'guest-[phone] joined'],
  ['Ring Jane-0412345678', 'Ring Jane-[phone]'],
  ['call 0412-345-678-home', 'call [phone]-home'],
  ['SMS to 0412-345678-x failed', 'SMS to [phone]-x failed'],
  ['SMS to 0412345678x failed', 'SMS to [phone]x failed'],
  ['Ref 0412345678abc', 'Ref [phone]abc'],
  ['Ref dea0412345678f', 'Ref dea[phone]f'],
  ['Login B0412345678', 'Login B[phone]'],
  ['Login add0412345678', 'Login add[phone]'],
  ['SMS 61412345678Jane61412345678', 'SMS [phone]Jane[phone]'],
  ['Event 0123456789abcdef0412345678abcdef', 'Event 0123456789abcdef0412345678abcdef'],
  ['Game cmxzml7471078134rbx7f2k9a', 'Game cmxzml7471078134rbx7f2k9a'],
  // A word that starts with a c is no cuid: a cuid is a c, a time that starts with l to p, and 23 more
  ['Invite contactphone0412345678', 'Invite contactphone[Filtered]'],
  ['SMS customerphone0412345678 bounced', 'SMS customerphone[Filtered]'],
  ['SMS callbackmobile61412345678', 'SMS callbackmobile[Filtered]'],
  ['Pay cardnumber4242424242424242 declined', 'Pay cardnumber[card] declined'],
  ['Game cx0412345678abcdefghi', 'Game cx[phone]abcdefghi'],
  // nor a word of 25 that starts so, when no digit comes before the number in it
  ['SMS to contactnumber447911123456 failed', 'SMS to contactnumber[phone] failed'],
  ['SMS contactmobile447911123456 unreachable', 'SMS contactmobile[Filtered]'],
  ['SMS clientmobile0061412345678', 'SMS clientmobile[Filtered]'],
  ['SMS companyphone0061412345678 bounced', 'SMS companyphone[Filtered]'],
  ['Pay clientcard378282246310005 declined', 'Pay clientcard[card] declined'],
  // A card number or a number glued on to its word, glued on to letters too, as no ID is
  ['Pay 4242424242424242exp4242424242424242', 'Pay [card]exp[card]'],
  ['SMS 0412345678x5555555555554444', 'SMS [phone]x[card]'],
  ['Paid x4242424242424242y', 'Paid x[card]y'],
  ['Declined: pin1234abc', 'Declined: pin[Filtered]'],
  ['Game cmxb7cvc3081a2b3c4d5e6f7g', 'Game cmxb7cvc3081a2b3c4d5e6f7g'],
  ['Event 0123456789abcdef4242424242424242', 'Event 0123456789abcdef4242424242424242'],
  ['Pay DE89 3704 0044 0532 0130 004242424242424242DE89370400440532013000', 'Pay [iban][card][iban]'],
  ['GET /api/games/3af51700-0412-4123-8337-964824792307/opt-out', 'GET /api/games/3af51700-0412-4123-8337-964824792307/opt-out'],
  // A mobile's area code in brackets, a country code with no + in groups, a country code before
  // dots, and a North American number with no brackets
  ['Call (0412) 345 678 now', 'Call [phone] now'],
  ['Call 61 412 345 678 now', 'Call [phone] now'],
  ['Call +61 412.345.678 now', 'Call [phone] now'],
  ['Call 202-555-0123 now', 'Call [phone] now'],
  ['Call 202.555.0123 now', 'Call [phone] now'],
  ['Call 202 555 0123 now', 'Call [phone] now'],
  ['Call 1-202-555-0123 now', 'Call [phone] now'],
  ['Call 2025550123 now', 'Call [phone] now'],
  ['Call +61\u2007412\u2007345\u2007678 now', 'Call [phone] now'],
  ['Call 0412\u2014345\u2014678 now', 'Call [phone] now'],
  // Or a country code with no +: Australia's, New Zealand's, the UK's and North America's
  ['SMS to 61412345678 failed', 'SMS to [phone] failed'],
  ['SMS to 6421234567 failed', 'SMS to [phone] failed'],
  ['SMS to 447911123456 failed', 'SMS to [phone] failed'],
  ['SMS to 14155552671 failed', 'SMS to [phone] failed'],
  // Card numbers in groups of dots or no-break spaces, an Amex's of 15 digits
  ['Paid with 4242.4242.4242.4242 today', 'Paid with [card] today'],
  ['Paid with 4242 4242 4242 4242 today', 'Paid with [card] today'],
  ['Paid with 378282246310005', 'Paid with [card]'],
  ['Paid with 4111-1111-1111-1111', 'Paid with [card]'],
  ['Paid with 4242424242424242 today', 'Paid with [card] today'],
  // IBANs in lower case, or in groups of dashes, are filtered whole
  ['Pay to de89370400440532013000 now', 'Pay to [iban] now'],
  ['Pay to de89 3704 0044 0532 0130 00 now', 'Pay to [iban] now'],
  ['Pay to DE89-3704-0044-0532-0130-00 now', 'Pay to [iban] now'],
  ['Pay to GB82-WEST-1234-5698-7654-32 now', 'Pay to [iban] now'],
  ['Pay to GB33 BUKB 2020 1555 5555 55 now', 'Pay to [iban] now'],
  // Whole, though its digits would pass for a card number's
  ['Pay to GB33 BUKB 2020 1555 5555 56 now', 'Pay to [iban] now'],
  // In groups other than of four, or of mixed case, when its length is its country's and its check
  // digits are right
  ['Payout to DE89 37040044 0532013000 failed', 'Payout to [iban] failed'],
  ['Payout to DE893704004405320130 00 failed', 'Payout to [iban] failed'],
  ['Payout to De89 3704 0044 0532 0130 00 failed', 'Payout to [iban] failed'],
  ['Payout to dE89370400440532013000 failed', 'Payout to [iban] failed'],
  ['Payout to DE89.3704.0044.0532.0130.00 failed', 'Payout to [iban] failed'],
  ['Payout to DE89\u00a03704\u00a00044\u00a00532\u00a00130\u00a000 failed', 'Payout to [iban] failed'],
  ['Payout to De12 3704 0044 0532 0130 00 failed', 'Payout to De12 3704 [phone] [Filtered]'],
  // An Australian bank account: a BSB and its account number
  ['Payout to 062-000 12345678 failed', 'Payout to [Filtered] failed'],
  ['Payout to 062 000 1234567 failed', 'Payout to [Filtered] failed'],
  // Card numbers in groups of two spaces, underscores or slashes
  ['Paid with 4242  4242  4242  4242 today', 'Paid with [card] today'],
  ['Paid with 4242_4242_4242_4242 today', 'Paid with [card] today'],
  ['Paid with 4242/4242/4242/4242 today', 'Paid with [card] today'],
  // Card numbers in groups of a Diners card's 4, 6 and 4, or of eight
  ['Charge failed for 3056 930902 5904', 'Charge failed for [card]'],
  ['Charge failed for 42424242 42424242', 'Charge failed for [card]'],
  // Dates with the year first, and with the month's name
  ['Age check failed for 1990/04/12', 'Age check failed for [date]'],
  ['Age check failed for 1990.04.12', 'Age check failed for [date]'],
  ['Age check failed for 12 April 1990', 'Age check failed for [date]'],
  ['Age check failed for April 12, 1990', 'Age check failed for [date]'],
  ['Age check failed for 12-Apr-1990', 'Age check failed for [date]'],
  ['Age check failed for 12th April 1990', 'Age check failed for [date]'],
  ['Age check failed for Apr 12, 1990', 'Age check failed for [date]'],
  // An email whose @ is written as in HTML
  ['Invite failed for jane&#64;example.com today', 'Invite failed for [email] today'],
  ['Invite failed for jane&#x40;example.com today', 'Invite failed for [email] today'],
  ...['14 May, 1990', '14th of May 1990', '14.May.1990', '14/May/1990', 'May-14-1990', '14 05 1990', '14-05-90', '14/05/90']
    .map((date) => [`Age check failed for ${date} today`, 'Age check failed for [date] today']),
  ['born 1990-05-14', 'born [date]'],
  ['born 14.05.1990', 'born [date]'],
  ['born 05/14/1990', 'born [date]'],
  // A date glued on to a word before a letter, a card number before an underscore
  ['Age check failed for 1990-04-12abc', 'Age check failed for [date]abc'],
  ['Paid with 4242424242424242_ref today', 'Paid with [card]_ref today'],
  // An email written as in a URL
  ['GET /api/invites/jane%40example.com failed', 'GET /api/invites/[email] failed'],
  // Stripe's secret keys, as the backend writes them, and its customer, payment and checkout IDs
  ['Stripe error: sk_live_51HxYzAbCdEf123456', 'Stripe error: [stripe key]'],
  ['Stripe error: rk_live_abc123', 'Stripe error: [stripe key]'],
  ['Stripe error: whsec_abc123def', 'Stripe error: [stripe key]'],
  ['Stripe: No such customer: cus_N1234567890; then', 'Stripe: No such customer: [stripe id]; then'],
  ['Stripe: pm_1N2b3c4d5e6f failed', 'Stripe: [stripe id] failed'],
  // Slack and GitHub tokens, and a private key from its BEGIN line to its END line
  ['Slack: xoxb-1234-5678-abcdef failed', 'Slack: [Filtered] failed'],
  ['GitHub: ghp_abcdefghijklmnopqrstuvwxyz0123456789 failed', 'GitHub: [Filtered] failed'],
  // Provider keys by their shape alone: Anthropic's, OpenAI's, SendGrid's, AWS's and Google's, and a
  // Slack webhook's path
  ['Anthropic: sk-ant-api03-abcdefghijklmnop failed', 'Anthropic: [Filtered] failed'],
  ['OpenAI: sk-proj-abcdefghijklmnop failed', 'OpenAI: [Filtered] failed'],
  ['SendGrid: SG.abcdefghij.klmnopqrstuv failed', 'SendGrid: [Filtered] failed'],
  ['AWS: AKIAIOSFODNN7EXAMPLE failed', 'AWS: [Filtered] failed'],
  ['Upload failed: key AKIAIOSFODNN7EXAMPLE0412345678', 'Upload failed: key [Filtered][phone]'],
  ['Google: AIzaSyA1234567890abcdefghijklmnopqrstu failed', 'Google: [Filtered] failed'],
  ['POST https://hooks.slack.com/services/T000/B000/XXXXXXXX failed', 'POST https://hooks.slack.com/services/[Filtered] failed'],
  // A token with a phone number glued on after it, by a /, a _ or no gap: no group of the number is left
  ['POST https://hooks.slack.com/services/T0/B0/XyZ/0412 345 678 failed', 'POST https://hooks.slack.com/services/[Filtered] failed'],
  ['key sk-ant-abc123_0412 345 678', 'key [Filtered]'],
  ['key sk-proj-abc123_0412 345 678', 'key [Filtered]'],
  ['key SG.abcdefghij.klmnopqrst_0412 345 678', 'key [Filtered]'],
  ['key AIzaSyA1234567890abcdefghijklmnopqrstu_0412 345 678', 'key [Filtered]'],
  ['key ghp_abcdefghijklmnopqrstuvwxyz_0412 345 678', 'key [Filtered]'],
  ['id cus_abc123def_0412 345 678', 'id [stripe id]'],
  ['id cus_N12345678900412 345 678', 'id [stripe id]'],
  ['key sk_live_abc123_0412 345 678', 'key [stripe key]'],
  ['Bearer abc123_0412 345 678', 'Bearer [Filtered]'],
  [`Sent ${JWT}_0412 345 678`, 'Sent [Filtered]'],
  ['key sk-ant-abc_0412.345.678', 'key [Filtered]'],
  ['key sk-ant-abc_0412-345-678 failed', 'key [Filtered] failed'],
  // The row Postgres failed to write, which holds its columns' values, to its closing bracket
  ['Insert failed: Failing row contains (a, jane@x.com, Jane Citizen, 2).', 'Insert failed: Failing row contains [Filtered].'],
  ['Failing row contains (a,\nJane Citizen, 2).\nnext', 'Failing row contains [Filtered].\nnext'],
  ['Failing row contains (a, Jane (JC) Citizen', 'Failing row contains [Filtered]'],
  ['Failing row contains (a,\nJane Citizen', 'Failing row contains [Filtered]'],
  // A secret glued on to its word
  ['Login failed: password1232026-11-29T10:00:00Z', 'Login failed: password[Filtered]'],
  // after any word of a secret's key
  ...['jwt123abc456', 'apikey123abc456', 'session1abc234', 'cookie1abc234', 'signature1abc234', 'credential1abc23', 'auth1abc234', 'fcm1abc234', 'otp1abc234', 'xaccess1abc234', 'passcode1abc234']
    .map((glued) => [`Login failed: ${glued}`, `Login failed: ${glued.replace(/\d.*/, '')}[Filtered]`]),
  ['-----BEGIN RSA PRIVATE KEY-----\nMIIEvQIBADANBgkq\n-----END RSA PRIVATE KEY-----\nnext', '[Filtered]\nnext'],
  ['Key: -----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkq\nhkiG9w0BAQEFAASC', 'Key: [Filtered]'],
  // A password in a link, after its user, up to the last @ of its run, and the host after it (a
  // link's user can't be told from a host), its port too; the path after it stays: it can hold an
  // @, a /, a ? or a #
  ['Connect failed: postgresql://cincin:s3cret@db:5432/x', 'Connect failed: postgresql://cincin:[Filtered]/x'],
  ['Connect failed: redis://:s3cret@redis:6379', 'Connect failed: redis://:[Filtered]'],
  ['Connect failed: postgresql://user:p@ss@db/x', 'Connect failed: postgresql://user:[Filtered]/x'],
  ['Connect failed: postgresql://u:s3/cret@db/x', 'Connect failed: postgresql://u:[Filtered]/x'],
  ['Connect failed: postgresql://cincin:pa?ss@db:5432/x', 'Connect failed: postgresql://cincin:[Filtered]/x'],
  ['Connect failed: postgresql://cincin:pa#ss@db:5432/x', 'Connect failed: postgresql://cincin:[Filtered]/x'],
  ['Connect failed: redis://:hunter2?x@redis', 'Connect failed: redis://:[Filtered]'],
  [`{"url":"postgres://u:s3cret@db?ssl=1","a":"${'x'.repeat(300)}","b":"ops@example.com"}`, `{"url":"postgres://u:[Filtered]?ssl=1","a":"${'x'.repeat(300)}","b":"[email]"}`],
  ['GET https://example.com/a?u=x:y@z.com failed', 'GET https://example.com/a?u=x:[email] failed'],
  ['Connect failed: postgresql://cincin:p@ss?w0rd@db/x', 'Connect failed: postgresql://cincin:[Filtered]/x'],
  ['Connect failed: postgresql://cincin:p@ss#w0rd@db/x', 'Connect failed: postgresql://cincin:[Filtered]/x'],
  ['Connect failed: redis://:p@ss?x@redis', 'Connect failed: redis://:[Filtered]'],
  ['Connect failed: postgresql://cincin:p@ss/w0rd@db/x', 'Connect failed: postgresql://cincin:[Filtered]/x'],
  // Addresses are read first, so an address in a password, or one that the last @ is in, goes with it
  ['postgres://u:jane@x.com@db/x', 'postgres://u:[Filtered]/x'],
  ['GET https://u:x@example.com/a?cc=ops@example.com failed', 'GET https://u:[Filtered] failed'],
  ['GET https://u:p@h.DE89 3704 0044 0532 0130 00 ok', 'GET https://u:[Filtered][iban] ok'],
  // and a token in it
  ['postgres://u:sk_live_abc123@db/x', 'postgres://u:[Filtered]/x'],
  ['postgres://u:eyJabc.def!s3cretXYZ@db/app', 'postgres://u:[Filtered]/app'],
  ['postgres://u:xoxb-123-abc.s3cretXYZ@db/app', 'postgres://u:[Filtered]/app'],
  ['postgres://u:ghp_abcdefghijklmnopqrstuvwxyz0123.s3cretXYZ@db/app', 'postgres://u:[Filtered]/app'],
  // and a secret or a number glued on to a word of a key in it, which is read with the password, as
  // it is read before them
  ['postgres://app:hunter2token9x@db/app', 'postgres://app:[Filtered]/app'],
  ['postgres://app:Pass1234word@db/app', 'postgres://app:[Filtered]/app'],
  ['postgres://u:Xk9secret7Qz@db/app', 'postgres://u:[Filtered]/app'],
  ['mysql://root:token1@localhost/x', 'mysql://root:[Filtered]/x'],
  ['DATABASE_URL=postgresql://cincin:SuperSecret2024@db:5432/cincin', 'DATABASE_URL=postgresql://cincin:[Filtered]/cincin'],
  ['postgres://u:hunter2#cvc123@db', 'postgres://u:[Filtered]'],
  ['postgres://u:hunter2pin1234@db/app', 'postgres://u:[Filtered]/app'],
  ['{"dsn":"mysql://root:Zq8xsecret9@localhost/x","game":"g-42"}', '{"dsn":"mysql://root:[Filtered]/x","game":"g-42"}'],
  // What follows the host is read by the shape and key rules
  ['postgres://u:pw@db/x?password= hunter2', 'postgres://u:[Filtered]/x?password= [Filtered]'],
  ['postgres://u:pw@db/x?password="hunter2"', 'postgres://u:[Filtered]/x?password="[Filtered]'],
  ['GET https://u:p@h/x?pin 1234 failed', 'GET https://u:[Filtered]/x?pin [Filtered]'],
  ['GET postgres://u:pw@db/x?name=Jane Citizen failed', 'GET postgres://u:[Filtered]/x?name=[Filtered]'],
  ['GET postgres://u:pw@db/x,name: Jane Citizen', 'GET postgres://u:[Filtered]/x,name: [Filtered]'],
  ['postgresql://u:pw@db/0412 345 678', 'postgresql://u:[Filtered]/[phone]'],
  ['https://u:p@h/12 April 1990', 'https://u:[Filtered]/[date]'],
  ['https://u:p@h/x.4242 4242 4242 4242 ok', 'https://u:[Filtered]/x.[card] ok'],
  ['GET redis://:s3cret@cache:6379/5555 5555 5555 4444 ok', 'GET redis://:[Filtered]/[card] ok'],
  ['https://u:p@h/x_=> a/c 1234', 'https://u:[Filtered]/x_=> a/c [Filtered]'],
  // and a shape glued on to the host, or after a bracket
  ['GET https://u:p@h.0412 345 678', 'GET https://u:[Filtered][phone]'],
  ['http://u:pw@h,(+61)412345678', 'http://u:[Filtered],[phone]'],
  ['postgres://u:pw@db(02)9876 5432', 'postgres://u:[Filtered][phone]'],
  ['GET http://u:pw@db>name: Jane failed', 'GET http://u:[Filtered]>[Filtered]'],
  // A host ends at a sign no host holds: a link after one is read on its own
  ...[',', ';', '|', '&'].map((sign) => [`postgres://u:pw1secret@db${sign}redis://:pw2secret@r`, `postgres://u:[Filtered]${sign}redis://:[Filtered]`]),
  // Each sign a host ends at, and what follows it kept
  ...['/', '?', '#', ',', ';', '&', '|', '\\', '<', '(', ')', '[', ']', '{', '}', '"', "'", '%22', '%27', '&quot;', '&#39;', '\\u0022']
    .map((sign) => [`GET http://u:pw@db${sign}x`, `GET http://u:[Filtered]${sign}x`]),
  ['GET http://u:pw@db>x', 'GET http://u:[Filtered]>[Filtered]'],
  // and at a : that no port's digits follow, an = or either written as in a URL, or a fullwidth colon,
  // so a key's word read as the host keeps its sign, and its value is filtered as a key's
  ['GET https://u:p@db: hunter2 failed', 'GET https://u:[Filtered]: [Filtered]'],
  ['http://u:p@db=Jane Citizen', 'http://u:[Filtered]=[Filtered]'],
  ['http://u:p@db: 1234', 'http://u:[Filtered]: [Filtered]'],
  ['http://u:p@db%3A1234', 'http://u:[Filtered]%3A[Filtered]'],
  ['http://u:p@db%253A1234', 'http://u:[Filtered]%253A[Filtered]'],
  ['http://u:p@db%3DJane Citizen', 'http://u:[Filtered]%3D[Filtered]'],
  ['http://u:p@db\uff1aJane Citizen', 'http://u:[Filtered]\uff1a[Filtered]'],
  ['GET postgres://u:p4ss@db:Jane Citizen', 'GET postgres://u:[Filtered]:[Filtered]'],
  ['GET postgres://u:p4ss@db::5432/x', 'GET postgres://u:[Filtered]:[Filtered]'],
  // A host can be an IPv6 address, in square brackets
  ['postgres://u:pw@[::1]:5432/x', 'postgres://u:[Filtered]/x'],
  ['GET postgres://u:p4ss@[::1]:Zq9valueQ failed', 'GET postgres://u:[Filtered]:[Filtered]'],
  ['GET postgres://u:p4ss@[fe80::1%25eth0]/x', 'GET postgres://u:[Filtered][fe80::1%25eth0]/x'],
  ['http://u:pw@[::1]password hunter2', 'http://u:[Filtered]password [Filtered]'],
  // or after a scheme glued on to it, which the scheme takes
  ['postgres://u:pw1secret@dbredis://:pw2secret@r', 'postgres://u:[Filtered]dbredis://:[Filtered]'],
  // or after its domain, which no address takes
  ['postgres://u:pw@db.example.comhttp://v:s3cret@h', 'postgres://u:[Filtered]db.example.comhttp://v:[Filtered]'],
  ['dsn=postgresql://u:pa?ss@db.example.comredis://:hunter2@r:6379', 'dsn=postgresql://u:[Filtered]db.example.comredis://:[Filtered]'],
  // A double quote in a password is read past, but for one that closes a string (a , : } or ] or
  // the end after it), which ends the link in JSON, so the keys after it stay
  ['postgres://u:hun"ter2@db/app', 'postgres://u:[Filtered]/app'],
  ['DATABASE_URL=postgresql://cincin:"s3cret"@db:5432/cincin', 'DATABASE_URL=postgresql://cincin:[Filtered]/cincin'],
  ['{"dsn":"postgres://u:pa\\"ss@db"}', '{"dsn":"postgres://u:[Filtered]"}'],
  ['{"url":"http://localhost:4100/api/users","email":"jane.citizen@example.com"}', '{"url":"http://localhost:[Filtered]'],
  // with a , : } or ] after it, written as in JSON, a URL, HTML or a JavaScript string
  ['{"a":["postgres://u:s3cret@db","ops@example.com"]}', '{"a":["postgres://u:[Filtered]","[email]"]}'],
  ['{"postgres://u:s3cret@db":"ops@example.com"}', '{"postgres://u:[Filtered]":"[Filtered]'],
  ['{"a":"postgres://u:s3cret@db"}ops@example.com', '{"a":"postgres://u:[Filtered]"}[email]'],
  ['["postgres://u:s3cret@db"]ops@example.com', '["postgres://u:[Filtered]"][email]'],
  ['url=%22postgres://u:s3cret@db%22,%22b%22:%22ops@example.com%22', 'url=%22postgres://u:[Filtered]%22,%22b%22:[email]%22'],
  ['{&#34;url&#34;:&#34;postgres://u:s3cret@db&#34;,&#34;b&#34;:&#34;ops@example.com&#34;}', '{&#34;url&#34;:&#34;postgres://u:[Filtered]&#34;,&#34;b&#34;:&#34;[email]&#34;}'],
  ['{&quot;url&quot;:&quot;postgres://u:s3cret@db&quot;,&quot;b&quot;:&quot;ops@example.com&quot;}', '{&quot;url&quot;:&quot;postgres://u:[Filtered]&quot;,&quot;b&quot;:&quot;[email]&quot;}'],
  ['{\\u0022url\\u0022:\\u0022postgres://u:s3cret@db\\u0022,\\u0022b\\u0022:\\u0022ops@example.com\\u0022}', '{\\u0022url\\u0022:\\u0022postgres://u:[Filtered]\\u0022,\\u0022b\\u0022:\\[email]\\u0022}'],
  // and an @ before a quote that closes no string is no password's end
  ['postgres://u:p@ss"w0rd@db/x', 'postgres://u:[Filtered]/x'],
  // A password with no @ before the quote that closes its string, or before another link's ://, runs
  // on past it to an @ or an address up to 256 characters on, and the rest of the text goes with it,
  // as what it crossed can be a later field or link with a key's value in it
  ['DATABASE_URL=postgresql://cincin:^4IZW"rGF0eIp<f",1<t@db:5432/cincin', 'DATABASE_URL=postgresql://cincin:[Filtered]'],
  ['postgres://u:hun",ter2@db/app', 'postgres://u:[Filtered]'],
  ['postgres://u:s3cret"]@db/x', 'postgres://u:[Filtered]'],
  ['postgres://u:s3cret"}@db/x', 'postgres://u:[Filtered]'],
  ['postgres://u:ab://cd@db/x', 'postgres://u:[Filtered]'],
  ['redis://:s3cret://@cache', 'redis://:[Filtered]'],
  ['{"url":"http://localhost:3000","password":"p@ss word2"}', '{"url":"http://localhost:[Filtered]'],
  ['{"url":"https://api.example.com:443/v1","user":{"name":"@jc Jane Citizen"}}', '{"url":"https://api.example.com:[Filtered]'],
  ['GET http://h:8080/cb?r=https://x.com/?password=p@ss hunter2 failed', 'GET http://h:[Filtered]'],
  ['{"url":"http://localhost:3000","password":"p@ss word2"}\nnext', '{"url":"http://localhost:[Filtered]'],
  ['GET http://h:8080/cb?r=https://x.com/@jc password:\nhunter2', 'GET http://h:[Filtered]'],
  ['{"url":"http://localhost:3000","to":"@jc","password":\n"hunter2"}', '{"url":"http://localhost:[Filtered]'],
  ['postgres://u:hunter2","x@db.example.com/app', 'postgres://u:[Filtered]'],
  ['postgres://u:ab://cd,"x@db.example.com/app', 'postgres://u:[Filtered]'],
  // with no part of it left to a token, shape or glued rule, which would take only that part
  ['postgres://u:eyJabc.def!s3cret",XYZ@db/app', 'postgres://u:[Filtered]'],
  ['postgres://u:eyJabc.def!hun",ter2@db', 'postgres://u:[Filtered]'],
  ['postgres://u:hunter2token9x",x@db/app', 'postgres://u:[Filtered]'],
  ['GET postgres://u:hunter2token9x",ab@db/app failed', 'GET postgres://u:[Filtered]'],
  ['postgres://u:Xk9secret7Qz",ab@db/app', 'postgres://u:[Filtered]'],
  ['postgres://u:sk_live_abc123",x@db/x', 'postgres://u:[Filtered]'],
  ['postgres://u:ghp_abcdefghijklmnopqrstuvwxyz0123.s3cretXYZ://x@db/app', 'postgres://u:[Filtered]'],
  ['postgres://u:xoxb-123-abc.s3cret",XYZ@db/app', 'postgres://u:[Filtered]'],
  ['postgres://app:Pass1234word",x@db/app', 'postgres://app:[Filtered]'],
  ['postgres://u:hunter2#cvc123",x@db', 'postgres://u:[Filtered]'],
  // up to 256 characters, but no further, as no password is so long
  [`postgres://u:a",${'x'.repeat(253)}@db`, 'postgres://u:[Filtered]'],
  [`postgres://u:a",${'x'.repeat(254)}@db`, `postgres://u:a",${'x'.repeat(254)}@db`],
  // and so does one that holds a sensitive key of a query, whose value can run past the @
  ['http://localhost:3000/x?password=ab@cd hunter2', 'http://localhost:[Filtered]'],
  ['GET http://localhost:3000/x?a=1&token=a@b c123def456 failed\nnext', 'GET http://localhost:[Filtered]\nnext'],
  ['http://localhost:3000/x#access_token=a@b c123def456', 'http://localhost:[Filtered]'],
  ['GET http://localhost:3000/x;token=a@b c123def456 failed', 'GET http://localhost:[Filtered]'],
  // a key after a : too
  ['http://localhost:3000/x?a=1&password:ab@cd hunter2', 'http://localhost:[Filtered]'],
  ['http://localhost:3000/x?x:password=ab@cd hunter2', 'http://localhost:[Filtered]'],
  ['http://localhost:3000/x?password/x=ab@cd hunter2', 'http://localhost:[Filtered]'],
  ['http://localhost:3000/x?password%3F=ab@cd hunter2', 'http://localhost:[Filtered]'],
  // or in the path
  ['http://localhost:3000/x/password=ab@cd hunter2', 'http://localhost:[Filtered]'],
  ['http://localhost:3000/x/password:ab@cd hunter2', 'http://localhost:[Filtered]'],
  // with its = or : written as in a URL
  ['http://localhost:3000/x?password%3Dab@cd hunter2', 'http://localhost:[Filtered]'],
  ['http://localhost:3000/x?password%3Aab@cd hunter2', 'http://localhost:[Filtered]'],
  // or after a ? or & written so, but for a % in a key's own name
  ['http://localhost:3000/x?a=1%26password=ab@cd hunter2', 'http://localhost:[Filtered]'],
  ['http://localhost:3000/x?a%26pw=ab@cd hunter2', 'http://localhost:[Filtered]'],
  ['http://localhost:3000/x%26pw=ab@cd hunter2', 'http://localhost:[Filtered]'],
  ['http://localhost:3000/x%3Fpw%3Dab@cd hunter2', 'http://localhost:[Filtered]'],
  ['http://localhost:3000/x?pass%77ord=ab@cd hunter2', 'http://localhost:[Filtered]'],
  // A user can hold brackets and quotes
  ['http://admin[1]:hunter2@db/x', 'http://admin[1]:[Filtered]/x'],
  ['postgres://"admin":hunter2@db', 'postgres://"admin":[Filtered]'],
  [`{"url":"postgres://u:s3cret@db","a":"${'x'.repeat(300)}","b":"ops@example.com"}`, `{"url":"postgres://u:[Filtered]","a":"${'x'.repeat(300)}","b":"[email]"}`],
  [`{"url":"postgres://u:s3cret@db:5432","a":"${'x'.repeat(300)}","b":"ops@example.com"}`, `{"url":"postgres://u:[Filtered]","a":"${'x'.repeat(300)}","b":"[email]"}`],
  ['Connect failed: redis://:s3cret@redis?client=jane.citizen@citizenfamily.net', 'Connect failed: redis://:[Filtered]'],
  // An address after the host, glued on after any sign, is an address
  ['{"dsn":"postgres://u:s3cret@db","to":"jane.citizen@citizenfamily.net"}', '{"dsn":"postgres://u:[Filtered]","to":"[Filtered]'],
  ['{"url":"postgres://u:s3cret@db","b":"ops@example.com"}', '{"url":"postgres://u:[Filtered]","b":"[email]"}'],
  // The password runs to its last @ before the quote that ends its string, not to the first
  ['{"u":"postgresql://u:a@b/c)d@db","b":"ops@x.org"}', '{"u":"postgresql://u:[Filtered]","b":"[email]"}'],
  ...['.', ':1', '-retry'].map((end) => [`Connect failed: redis://:s3cret@redis?client=jane.citizen@citizen-family.net${end}`, 'Connect failed: redis://:[Filtered]']),
  ['Connect failed: redis://:s3cret@redis?client=jane.citizen@citizen-family.net/x', 'Connect failed: redis://:[Filtered]/x'],
  ['GET http://127.0.0.1:4194/a/b/jane@example.com/tail failed', 'GET http://127.0.0.1:[Filtered]/tail failed'],
  [`GET http://127.0.0.1:4194/${'a/'.repeat(150)}jane@example.com/tail failed`, 'GET http://127.0.0.1:[Filtered]/tail failed'],
  ['Connect failed: postgresql://cincin:p@ss?w0rd@db.example.com/x', 'Connect failed: postgresql://cincin:[Filtered]/x'],
  ['GET http://u:pw@127.0.0.1:4194,jane@mail-x.org failed', 'GET http://u:[Filtered] failed'],
  ...['(', ';', ':', '!', '*', "'", '~', '$', '|', '+', '%3F', '?a=1;'].map((sign) => [`GET http://u:pw@db${sign}jane@mail-x.org failed`, 'GET http://u:[Filtered] failed']),
  ['GET "http://u:pw@db/x" failed', 'GET "http://u:[Filtered]/x" failed'],
  ['(see http://u:pw@db/x) ok', '(see http://u:[Filtered]/x) ok'],
  // a dotted user's too, whose password starts with digits
  ['postgresql://postgres.abcdefgh:1234#hunter2/x@db.example.com/postgres', 'postgresql://postgres.abcdefgh:[Filtered]/postgres'],
  ['postgresql://app.user:2024/pw/s3cret@db.example.com', 'postgresql://app.user:[Filtered]'],
  ['Connect failed: postgresql://cincin:s3cret@db.example.com/x', 'Connect failed: postgresql://cincin:[Filtered]/x'],
  [`Connect failed: postgresql://u:${'p'.repeat(300)}@db.example.com:5432/x`, 'Connect failed: postgresql://u:[Filtered]/x'],
  [`Connect failed: postgresql://u:${'p'.repeat(300)}@db/x`, 'Connect failed: postgresql://u:[Filtered]/x'],
  [`Connect failed: postgresql://u:${'p'.repeat(300)}@db?x,redis://u2:pw@cache?y`, 'Connect failed: postgresql://u:[Filtered]?x,redis://u2:[Filtered]?y'],
  [`{"dsn":"redis://u:s3cr/et@cache","a":"${'x'.repeat(260)}","to":"ops@example.com"}`, `{"dsn":"redis://u:[Filtered]","a":"${'x'.repeat(260)}","to":"[Filtered]`],
  [`{"dsn":"postgres://u:Abc#123@db","a":"${'x'.repeat(260)}","to":"ops@example.com"}`, `{"dsn":"postgres://u:[Filtered]","a":"${'x'.repeat(260)}","to":"[Filtered]`],
  [`{"dsn":"postgres://u:Abc?123@db","a":"${'x'.repeat(260)}","to":"ops@example.com"}`, `{"dsn":"postgres://u:[Filtered]","a":"${'x'.repeat(260)}","to":"[Filtered]`],
  // A scheme glued on to a long word
  ['ConnectionFailedForDatabaseUrlpostgresql://u:s3cret@db/x', 'ConnectionFailedForDatabaseUrlpostgresql://u:[Filtered]/x'],
  // A token-like part of a path after a reset, verify, invite, token or magic part
  ['pathname=/auth/reset-password/abcdefghij0123456789xyz', 'pathname=/auth/reset-password/[Filtered]'],
  ['GET /verify/abcdefghij0123456789xyz failed', 'GET /verify/[Filtered] failed'],
  ['GET /api/invites/abcdefghij0123456789xyz/accept failed', 'GET /api/invites/[Filtered]/accept failed'],
  ['GET /auth/magic/abcdefghij0123456789xyz failed', 'GET /auth/magic/[Filtered] failed'],
  ['GET /session/abcdefghij0123456789xyz failed', 'GET /session/[Filtered] failed'],
  ['GET /api/jwt/abcdefghij0123456789xyz failed', 'GET /api/jwt/[Filtered] failed'],
  ['GET /games/shared/0123456789abcdef0123456789abcdef failed', 'GET /games/shared/[Filtered] failed'],
  ['GET /reset/abcdefghij0123456789xyz failed', 'GET /reset/[Filtered] failed'],
  // A one-time code before the words that name it, and the name of who is signed in
  ['482913 is your verification code', '[Filtered] is your verification code'],
  ['482913 is your login token', '[Filtered] is your login token'],
  ['482913 is your one-time otp', '[Filtered] is your one-time otp'],
  ['Sync failed: signed in as Jane Citizen', 'Sync failed: signed in as [Filtered]'],
]) {
  test(`${JSON.stringify(text)} is scrubbed of the shapes in it`, () => {
    assert.equal(scrubbed(text), expected);
  });
}

// A link's host that is a sensitive key's word, written as a key is, numbered or not, is no host: it
// is left with its @ for the key rules, which filter its value. A host with a ".", or a "-" before
// more of it, or a digit and letters, as a host's name has, is a host, and goes with the password,
// as does one before a double quote
for (const [text, expected] of [
  ['GET https://u:p@password: hunter2 failed', 'GET https://u:[Filtered]@password: [Filtered]'],
  ['http://u:p@name=Jane Citizen', 'http://u:[Filtered]@name=[Filtered]'],
  ['http://u:p@pin: 1234', 'http://u:[Filtered]@pin: [Filtered]'],
  ['http://u:p@name Jane Citizen', 'http://u:[Filtered]@name [Filtered]'],
  ['http://u:p@pin 1234', 'http://u:[Filtered]@pin [Filtered]'],
  ['GET https://u:p@token abc123def456 failed', 'GET https://u:[Filtered]@token [Filtered]'],
  ['http://u:p@password hunter2', 'http://u:[Filtered]@password [Filtered]'],
  ['http://u:p@ss@name Jane Citizen', 'http://u:[Filtered]@name [Filtered]'],
  ['http://u:p@name2 Jane Citizen', 'http://u:[Filtered]@name2 [Filtered]'],
  // and after an address written as in a URL, which the password ended at
  ['postgres://u:jane%40x.com_name Jane Citizen', 'postgres://u:[Filtered]_name [Filtered]'],
  ['postgres://u:jane%40x.com_pin 1234', 'postgres://u:[Filtered]_pin [Filtered]'],
  ['http://u:p@password1=hunter2', 'http://u:[Filtered]@password[Filtered]'],
  ['http://u:p@secret_key is hunter2', 'http://u:[Filtered]@secret_key is [Filtered]'],
  ['http://u:p@pin--:1234', 'http://u:[Filtered]@pin--:[Filtered]'],
  ['http://u:p@api-key abcdef1234', 'http://u:[Filtered]@api-key [Filtered]'],
  ['http://u:p@first-name: Jane Citizen', 'http://u:[Filtered]@first-name: [Filtered]'],
  ['http://u:p@pass-code 482913', 'http://u:[Filtered]@pass-code [Filtered]'],
  ['http://u:p@secret-key abc123def456', 'http://u:[Filtered]@secret-key [Filtered]'],
  ['postgres://u:s3cret@auth-db:5432/app', 'postgres://u:[Filtered]/app'],
  ['postgres://u:s3cret@token-service/app', 'postgres://u:[Filtered]/app'],
  ['postgres://u:s3cret@password.example.com/app', 'postgres://u:[Filtered]/app'],
  ['postgres://u:p4ss@passwordZq9valueQ', 'postgres://u:[Filtered]'],
  // A host that only starts with a key's word has a value glued on to it, which goes: its key's word
  // is left for the key rules
  ['GET postgres://u:p4ss@passwordhunter2', 'GET postgres://u:[Filtered]@password[Filtered]'],
  ['GET postgres://u:p4ss@passwordJane Citizen', 'GET postgres://u:[Filtered]@password[Filtered] [Filtered]'],
  ['GET postgres://u:p4ss@secret_keyJane Citizen', 'GET postgres://u:[Filtered]@secret[Filtered] [Filtered]'],
  ['GET postgres://u:p4ss@sessionId abc123def failed', 'GET postgres://u:[Filtered]@session[Filtered] [Filtered]'],
  // but one whose last word is a key's word whole is a key ("accessToken")
  ['GET postgres://u:p4ss@accessToken abc123def', 'GET postgres://u:[Filtered]@accessToken [Filtered]'],
  ['GET postgres://u:p4ss@guestNames Jane Citizen', 'GET postgres://u:[Filtered]@guestNames [Filtered]'],
  ['GET postgres://u:p4ss@guest_name Jane Citizen', 'GET postgres://u:[Filtered]@guest_name [Filtered]'],
  // or one that ends with a key's word, with no break before it ("guestsecret")
  ['GET postgres://u:p4ss@guestsecret Zq9valueQ failed', 'GET postgres://u:[Filtered]@guestsecret [Filtered]'],
  ['http://u:p@pin_ 1234', 'http://u:[Filtered]@pin_ [Filtered]'],
  // and one that starts with a key's word but is no key is a host ("passport")
  ['postgres://u:s3cret@passport/app', 'postgres://u:[Filtered]/app'],
  ['https://u:p@password":"Zq9valueQ', 'https://u:[Filtered]":"[Filtered]'],
  // and before any other quote, its value filtered as a key's
  ['https://u:p@password\\":\\"Zq9valueQ', 'https://u:[Filtered]@password\\":\\"[Filtered]'],
  ["https://u:p@password':'Zq9valueQ", "https://u:[Filtered]@password':'[Filtered]"],
  ['https://u:p@password&quot;:&quot;Zq9valueQ', 'https://u:[Filtered]@password&quot;:&quot;[Filtered]'],
  ['https://u:p@password%22:%22Zq9valueQ', 'https://u:[Filtered]@password%22:%22[Filtered]'],
  ['postgres://u:s3cret@db Jane Citizen', 'postgres://u:[Filtered] Jane Citizen'],
]) {
  test(`${JSON.stringify(text)} is scrubbed with a key's word after a link's @ read as a key, and the same again`, () => {
    assert.equal(scrubbed(text), expected);
    assert.equal(scrubbed(expected), expected);
  });
}

// Shapes like these that are no one's data are kept
for (const text of [
  'GET /api/games/abcdefghijklmnopqrstuvwxyz failed',
  'Took 0.412345678s',
  // A number after another that passes the Luhn check but starts as no card's does
  'Order 3 1111 1111 1111 1117 shipped',
  // A protocol's or a service's name glued on to a digit, though it holds a word of a secret's key
  'Sign-in failed: oauth2 popup closed',
  'OAuth2 popup closed',
  'Auth0 login failed',
  'Order 1234567890 shipped',
  'Retry 2 of game=g-42 at 1732870000001 (status: 503)',
  'Build 1.2.3.4 failed',
  'Join failed: ab12 cdef ghij',
  'Mayday at 12 then',
  // Shaped like an IBAN but of no country's, or too short for its country's
  'Order QZ43 1234 5678 9012 3456 shipped',
  'Order QZ431234567890123456 shipped',
  'Order DE52123456 shipped',
  // IDs that each of the checks on an IBAN, a card, a phone number, a number glued to a key word
  // and a month keeps
  'GET /api/games/A9C754BD4AE581A00256693222771B51/opt-out',
  'GET /api/games/be35f05758317681/opt-out',
  'GET /api/games/4A14E5E8-9F2D-4641-8337-964824792307/opt-out',
  'GET /api/games/934BB9FA-F160-4FFC-8E9A-640794972727/opt-out',
  'GET /api/games/acc1091ab4ab8aa9265aff5d6a3e25a0/opt-out',
  'GET /api/games/ACC43295-71D9-42E6-8743-16D5BB5A3D9A/opt-out',
  'GET /api/games/e93e4a91-febd-4890-8945-ccfce758a85e/opt-out',
]) {
  test(`"${text}" is kept as it is`, () => {
    assert.equal(scrubbed(text), text);
  });
}

// A key with an index or a path after it is read by its name and by what the index or path names
for (const [text, expected] of [
  ['Join failed: guestPlayerNames[]=Jane Citizen&guestPlayerNames[]=Bob Smith', 'Join failed: guestPlayerNames[]=[Filtered]'],
  ['Join failed: guestPlayerNames[1]=Bob Smith; then', 'Join failed: guestPlayerNames[1]=[Filtered]'],
  ["Join failed: guestPlayerNames['1']=Bob Smith; then", "Join failed: guestPlayerNames['1']=[Filtered]"],
  ['Join failed: guestPlayerNames.1: "Bob Smith"', 'Join failed: guestPlayerNames.1: "[Filtered]'],
  ['Join failed: name[first]=Jane&name[last]=Citizen', 'Join failed: name[first]=[Filtered]'],
  ['SMS failed: phone[0]=+61 412 345 678', 'SMS failed: phone[0]=[Filtered]'],
  ['Join failed: user[name]=Jane Citizen', 'Join failed: user[name]=[Filtered]'],
  ['Join failed: user.name.first=Jane', 'Join failed: user.name.first=[Filtered]'],
  ['Join failed: Player names[0]: Jane Citizen', 'Join failed: Player names[0]: [Filtered]'],
  // An index with spaces in it, or a name of words in quotes
  ['Join failed: names[ 1 ]=Bob Smith', 'Join failed: names[ 1 ]=[Filtered]'],
  ["Join failed: user['first name']=Jane", "Join failed: user['first name']=[Filtered]"],
  ['Join failed: user["first name"]: Jane', 'Join failed: user["first name"]: [Filtered]'],
  // Brackets and separators written as in a URL (%5B, %5D, %3D, %3A), in either case
  ['Join failed: guestPlayerNames%5B%5D=Jane%20Citizen', 'Join failed: guestPlayerNames%5B%5D=[Filtered]'],
  ['Join failed: guestPlayerNames%5b0%5d=Jane%20Citizen', 'Join failed: guestPlayerNames%5b0%5d=[Filtered]'],
  ['SMS failed: user%5Bphone%5D=0412345678', 'SMS failed: user%5Bphone%5D=[Filtered]'],
  ['Join failed: name%3DJane%20Citizen', 'Join failed: name%3D[Filtered]'],
  ['Join failed: user%5B%27name%27%5D=Jane', 'Join failed: user%5B%27name%27%5D=[Filtered]'],
  ['Join failed: user%5B%22first%20name%22%5D=Jane', 'Join failed: user%5B%22first%20name%22%5D=[Filtered]'],
  ['Join failed: name%3aJane%20Citizen', 'Join failed: name%3a[Filtered]'],
  ['Join failed: name%3dJane%20Citizen', 'Join failed: name%3d[Filtered]'],
  ['Join failed: names%5B 1 %5D=Bob Smith', 'Join failed: names%5B 1 %5D=[Filtered]'],
  ['Upload failed: fileNames%5B 0 %5D=a.txt', 'Upload failed: fileNames%5B 0 %5D=a.txt'],
  ['Login failed: password%3Dhunter2', 'Login failed: password%3D[Filtered]'],
  // A key named with no value after it is no key
  ['Validation failed: guestPlayerNames.1 must be shorter than 40 characters', 'Validation failed: guestPlayerNames.1 must be shorter than 40 characters'],
  ['Upload failed: fileNames[0]=a.txt', 'Upload failed: fileNames[0]=a.txt'],
  ['Upload failed: fileNames[ 0 ]=a.txt', 'Upload failed: fileNames[ 0 ]=a.txt'],
  ['Upload failed: fileNames%5B0%5D=a.txt', 'Upload failed: fileNames%5B0%5D=a.txt'],
]) {
  test(`"${text}" is filtered by the key its index or path is on`, () => {
    assert.equal(scrubbed(text), expected);
  });
}

// A key can start after a dot that follows no word (an ellipsis, a space, a "$"), with a dot or an
// index, or with a segment of digits before its path (a JSON path, an index of a list)
for (const [text, expected] of [
  ['Retrying...token=abc123', 'Retrying...token=[Filtered]'],
  ['Login failed...password=hunter2', 'Login failed...password=[Filtered]'],
  ['x .name=Jane Citizen', 'x .name=[Filtered]'],
  ['[0].name: Jane Citizen', '[0].name: [Filtered]'],
  ['guests.[0].name=Jane Citizen', 'guests.[0].name=[Filtered]'],
  ['x.[0].name=Jane Citizen', 'x.[0].name=[Filtered]'],
  ['body.guests[0].name: Jane Citizen', 'body.guests[0].name: [Filtered]'],
  ['a[ 0 ].name: Jane Citizen', 'a[ 0 ].name: [Filtered]'],
  ['.displayName: Jane Citizen', '.displayName: [Filtered]'],
  ['Retry 2.phone: 0412 345 678', 'Retry 2.phone: [Filtered]'],
  ['Retry 2[0].name: Jane Citizen', 'Retry 2[0].name: [Filtered]'],
  ['$.guestPlayerNames: ["Jane Citizen", "Bob Smith"]', '$.guestPlayerNames: [Filtered]'],
  // Digits with no word of their own after them are no key, and a number after a key still goes
  ['Payout failed: account 12.3456 7890', 'Payout failed: account [Filtered]'],
  ['Retry 2.5 of game=g-42', 'Retry 2.5 of game=g-42'],
]) {
  test(`"${text}" is filtered by a key that starts with a dot, an index or digits`, () => {
    assert.equal(scrubbed(text), expected);
  });
}

// A key glued on after a closing square bracket ("[object Object]", an index) is read from its
// first letter, as a key written after a space is
for (const [text, expected] of [
  ['Error: [object Object]password=hunter2', 'Error: [object Object]password=[Filtered]'],
  ['a[1]password=hunter2', 'a[1]password=[Filtered]'],
  ['users[0]email=jane@x', 'users[0]email=[Filtered]'],
  ['[object Object]name: Jane Citizen', '[object Object]name: [Filtered]'],
  ['users[0]name=Jane Citizen', 'users[0]name=[Filtered]'],
  ['x]password=hunter2', 'x]password=[Filtered]'],
]) {
  test(`"${text}" is filtered by the key glued on after a bracket`, () => {
    assert.equal(scrubbed(text), expected);
  });
}

// Random IDs as Sentry, the database (cuids) and the app write them, from a seeded generator so
// a failure can be run again
function randomIds(count) {
  let seed = 42;
  const next = () => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed / 2 ** 31; };
  const of = (alphabet, length) => Array.from({ length }, () => alphabet[Math.floor(next() * alphabet.length)]).join('');
  const hex = '0123456789abcdef';
  const ids = [];
  for (let i = 0; i < count; i += 1) {
    const uuid = `${of(hex, 8)}-${of(hex, 4)}-4${of(hex, 3)}-${of('89ab', 1)}${of(hex, 3)}-${of(hex, 12)}`;
    ids.push(uuid, uuid.toUpperCase(), of(hex, 32), of(hex, 16), `c${of('lmnop', 1)}${of('0123456789abcdefghijklmnopqrstuvwxyz', 23)}`);
  }
  return ids;
}

test("random IDs are kept, alone and in a link: Sentry's event, trace and span IDs, UUIDs and cuids", () => {
  const changed = randomIds(5000).flatMap((id) => [id, `GET /api/games/${id}/opt-out failed`]).filter((text) => scrubbed(text) !== text);
  assert.deepEqual(changed.slice(0, 5).map((text) => [text, scrubbed(text)]), []);
});

test('lists of IDs are kept, though a phone number can be read across the space between two', () => {
  const ids = randomIds(4000);
  const lines = ids.slice(1).map((id, i) => `Merged ${ids[i]} ${id} into one`);
  const changed = lines.filter((text) => scrubbed(text) !== text);
  assert.deepEqual(changed.slice(0, 5).map((text) => [text, scrubbed(text)]), []);
  assert.equal(scrubbed('Merged 9c1d2e3f4a5b6c7df0412 34567890-abcd-4bcd-8bcd-0123456789ab'), 'Merged 9c1d2e3f4a5b6c7df0412 34567890-abcd-4bcd-8bcd-0123456789ab');
  // A phone number glued on to an ID's run is still read, and the run is no ID
  assert.equal(scrubbed('Merged 9c1d2e3f4a5b6c7df0412 345 678 into one'), 'Merged 9c1d2e3f4a5b6c7df[phone] into one');
  assert.equal(scrubbed('Merged 9c1d2e3f4a5b6c7df0412 345678 into one'), 'Merged 9c1d2e3f4a5b6c7df[phone] into one');
  // and one between two runs of hex digits, with a group of its own between them: the runs are no
  // IDs side by side
  assert.doesNotMatch(scrubbed('Merged deadbeefdeadbeef0412 345 678abcdef0123456789 into one'), /412|345|678/);
});

test('cuids made over the coming months are kept, though their time part soon starts with letters', () => {
  // A cuid: "c", the time in base 36, a counter, a fingerprint and random letters and digits
  let seed = 7;
  const next = () => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed / 2 ** 31; };
  const of = (length) => Array.from({ length }, () => '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(next() * 36)]).join('');
  const day = 24 * 60 * 60 * 1000;
  const cuids = [];
  for (let at = Date.UTC(2026, 10, 30); at < Date.UTC(2027, 5, 1); at += day / 8) {
    cuids.push(`c${Math.floor(at + next() * day).toString(36)}${of(4)}${of(4)}${of(8)}`);
  }
  const changed = cuids.flatMap((id) => [id, `GET /api/games/${id}/opt-out failed`]).filter((text) => scrubbed(text) !== text);
  assert.deepEqual(changed.slice(0, 5).map((text) => [text, scrubbed(text)]), []);
});

test("Sentry's own fields are sent as they are", () => {
  const own = {
    event_id: '20f388fa22a469a8870196bee8edb88a',
    release: 'cincin-app@1.2.2024',
    environment: 'production',
    modules: { '@sentry/react': '11.20.0' },
    sdk: { name: 'sentry.javascript.react', version: '11.20.0' },
    user: { id: 'cx6yrmhx81fb12n27pus6iwh5' },
    transaction: '/api/games/cx6yrmhx81fb12n27pus6iwh5/opt-out',
    contexts: {
      trace: { trace_id: 'ac56152824ed41adb16f96b2ed78b8c2', span_id: '20a7fe78540c4f58' },
      device: { model: 'SM-G0412345678', memory_size: 4123456789 },
      os: { name: 'Android', version: '12.04.1990', build: '0412345678' },
      browser: { name: 'Chrome', version: '131.0.6778.04' },
      app: { app_start_time: '1990-04-12T00:00:00Z' },
    },
  };
  assert.deepEqual(scrubEvent(structuredClone(own)), own);
});

test("only the event's own fields are Sentry's: the same names deeper in, and what else its contexts hold, are scrubbed", () => {
  const event = scrubEvent({
    extra: { contexts: { password: 'hunter2', email: 'jane@example.com' }, environment: 'jane@example.com', release: '0412 345 678' },
    breadcrumbs: [{ data: { environment: '0412345678' } }],
    contexts: {
      runtime: { name: 'browser', version: 'password hunter2' },
      os: { name: 'jane@example.com', version: '15' },
      device: { model: 'Pixel 7', owner: 'Jane Citizen' },
      app: { note: 'jane@example.com' },
      trace: { trace_id: 'ac56152824ed41adb16f96b2ed78b8c2', op: 'token=abc123' },
    },
  });
  const sent = JSON.stringify(event);
  assert.deepEqual(['hunter2', 'jane@example.com', '0412', 'Jane', 'abc123'].filter((value) => sent.includes(value)), []);
  assert.deepEqual(event.contexts.os.version, '15');
  assert.deepEqual(event.contexts.trace.trace_id, 'ac56152824ed41adb16f96b2ed78b8c2');
});

test('a part of an event that cannot be read is filtered, and the rest of the event is sent', () => {
  const extra = { score: 42 };
  Object.defineProperty(extra, 'player', { enumerable: true, get() { throw new Error('detached'); } });
  const event = scrubEvent({ message: 'Join failed for jane@x.com', extra });
  assert.equal(event.message, 'Join failed for [email]');
  assert.deepEqual(event.extra, '[Filtered]');
});

test("a context of the SDK's that cannot be read is filtered, and the rest of the event is sent", () => {
  const device = { family: 'Pixel' };
  Object.defineProperty(device, 'model', { enumerable: true, get() { throw new Error('detached'); } });
  let event;
  assert.doesNotThrow(() => { event = scrubEvent({ message: 'Join failed for jane@x.com', contexts: { device, os: { name: 'Android' } } }); });
  assert.equal(event.message, 'Join failed for [email]');
  assert.deepEqual(event.contexts, { device: '[Filtered]', os: { name: 'Android' } });
});

test("a context of the SDK's that is no object is kept as it is", () => {
  const event = scrubEvent({ contexts: { device: null, os: ['Android', '14'], browser: 'Chrome' } });
  assert.deepEqual(event.contexts, { device: null, os: ['Android', '14'], browser: 'Chrome' });
});

test('a string that scrubbing fails on is filtered whole, and the rest of the event is sent', () => {
  // A text that makes scrubbing throw, as a bug in a pattern could, stood in for by replace failing
  // on it
  const replace = String.prototype.replace;
  String.prototype.replace = function (...args) {
    if (String(this).includes('unreadable')) throw new RangeError('Maximum call stack size exceeded');
    return replace.apply(this, args);
  };
  try {
    let event;
    assert.doesNotThrow(() => {
      event = scrubEvent({ message: 'unreadable for jane@x.com', breadcrumbs: [{ message: 'Join failed for jane@x.com' }], extra: { score: 42 } });
    });
    assert.equal(event.message, '[Filtered]');
    assert.equal(event.breadcrumbs[0].message, 'Join failed for [email]');
    assert.deepEqual(event.extra, { score: 42 });
  } finally {
    String.prototype.replace = replace;
  }
});

test('an object key that is an email or a phone number is filtered as it would be in text', () => {
  assert.deepEqual(
    scrubEvent({ extra: { invites: { 'jane@example.com': 'pending', '0412 345 678': 'sent', 'g-42': 'open' } } }).extra,
    { invites: { '[email]': 'pending', '[phone]': 'sent', 'g-42': 'open' } },
  );
});

test('a number shaped like a card or a phone number is filtered under any key, and other numbers are kept', () => {
  assert.deepEqual(
    scrubEvent({ extra: { value: 4242424242424242, to: 61412345678, score: 42, at: 1732870000001 }, breadcrumbs: [{ data: { n: 4242424242424242 } }] }),
    { extra: { value: '[card]', to: '[phone]', score: 42, at: 1732870000001 }, breadcrumbs: [{ message: undefined, data: { n: '[card]' } }] },
  );
});

test('a time in milliseconds and a size are kept as numbers, under any key and in text', () => {
  const times = Array.from({ length: 200 }, (_, i) => 1732870000000 + i * 7919);
  const sizes = [2025550123, 4123456789, 9876543210];
  const event = scrubEvent({ extra: { times, sizes }, breadcrumbs: [{ data: { request_body_size: 2025550123 } }], message: times.join(' ') });
  assert.deepEqual(event.extra, { times, sizes });
  assert.equal(event.breadcrumbs[0].data.request_body_size, 2025550123);
  // A number past what can be held exactly is no card's
  assert.deepEqual(scrubEvent({ extra: { n: 4242424242424248300 } }).extra, { n: 4242424242424248300 });
  assert.equal(event.message, times.join(' '));
});

test('an object key of words apart is read as the words joined', () => {
  assert.deepEqual(scrubEvent({ extra: { 'Pass word': 'hunter2' } }).extra, { 'Pass word': '[Filtered]' });
});

test('an object key with an index written as in a URL is read as one in brackets', () => {
  assert.deepEqual(
    scrubEvent({ extra: { 'guestPlayerNames%5B0%5D': 'Jane', 'user%5bname%5d': 'Jane', 'fileNames%5B0%5D': 'a.txt' } }).extra,
    { 'guestPlayerNames%5B0%5D': '[Filtered]', 'user%5bname%5d': '[Filtered]', 'fileNames%5B0%5D': 'a.txt' },
  );
});

test('an object key with an index or a path is read as its name and what the index or path names', () => {
  assert.deepEqual(
    scrubEvent({ extra: { 'guestPlayerNames[0]': 'Jane', 'user[name]': 'Jane', 'user.email': 'jane', 'fileNames[0]': 'a.txt', 'fileNames.1': 'b.txt' } }).extra,
    { 'guestPlayerNames[0]': '[Filtered]', 'user[name]': '[Filtered]', 'user.email': '[Filtered]', 'fileNames[0]': 'a.txt', 'fileNames.1': 'b.txt' },
  );
});

// Keys that only look like a sensitive one, each the whole key: their values stay, in text and
// under an object key
for (const key of ['spinner', 'pinot', 'mobileApp', 'mobile_os', 'phoneModel', 'telemetry', 'accountType', 'hotpot',
  'fileName', 'modelName', 'eventName', 'bottleName', 'bottleNames', 'fileNames', 'modelNames', 'eventNames', 'file_names', 'namespace',
  'errorCode', 'statusCode', 'status_code', 'httpCode', 'gameCode', 'countryCode', 'keyCode', 'primaryKey', 'foreignKey', 'sortKey',
  'cacheKey', 'accountTypes', 'phoneModels', 'keyboard', 'codec', 'className', 'class_name', 'pathname', 'pathNames']) {
  test(`a value under ${key} is kept, in text and under an object key`, () => {
    assert.equal(scrubbed(`Render (${key}=on, attempt 2)`), `Render (${key}=on, attempt 2)`);
    assert.deepEqual(scrubEvent({ extra: { [key]: 'on' } }).extra, { [key]: 'on' });
  });
}

// A list in text under any sensitive key goes with the rest of the line, so no value after the
// first is left (the shapes QA found leaking, L02 to L18)
for (const [text, expected] of [
  ['{"guestPlayerNames":["Jane Citizen","Bob Smith"],"game":"g-42"}', '{"guestPlayerNames":[Filtered]'],
  ['{"guestPlayerNames": ["Jane Citizen", "Bob Smith"]}', '{"guestPlayerNames": [Filtered]'],
  ['guestPlayerNames=["Jane Citizen","Bob Smith"]', 'guestPlayerNames=[Filtered]'],
  ["guestPlayerNames: [ 'Jane Citizen', 'Bob Smith' ]", 'guestPlayerNames: [Filtered]'],
  ['{"playerNames":["Jane Citizen","Bob Smith"]}', '{"playerNames":[Filtered]'],
  ['{"names":["Jane Citizen","Bob Smith"]}', '{"names":[Filtered]'],
  ['{"name":["Jane Citizen","Bob Smith"]}', '{"name":[Filtered]'],
  ['{"displayName":["Jane Citizen","Bob Smith"]}', '{"displayName":[Filtered]'],
  ['{"emails":["a@b.co","c@d.co"]}', '{"emails":[Filtered]'],
  ['{"cardNumber":["4242 4242 4242 4242","5555 5555 5555 4444"]}', '{"cardNumber":[Filtered]'],
  ['{"phone":["+61 412 345 678","+61 400 000 000"]}', '{"phone":[Filtered]'],
  ['{"password":["hunter2","hunter3"]}', '{"password":[Filtered]'],
  ['{"token":["abc123","def456"]}', '{"token":[Filtered]'],
  ['{"guestPlayerNames":{"0":"Jane Citizen","1":"Bob Smith"}}', '{"guestPlayerNames":[Filtered]'],
  ['Game create failed: {"bottleId":"seed-x","multiplayerType":"PASS_THE_PHONE","guestPlayerNames":["Jane Citizen","Bob Smith"]}',
    'Game create failed: {"bottleId":"seed-x","multiplayerType":"PASS_THE_PHONE","guestPlayerNames":[Filtered]'],
  // Lists in a list, and one cut off before it closes
  ['{"names":[["Jane","Citizen"],[["Bob","Smith"]]],"game":"g-42"}', '{"names":[Filtered]'],
  ['Join failed: names=["Jane Citizen", ["Bob', 'Join failed: names=[Filtered]'],
  // An object under a token goes, as one under a name does
  ['{"token":{"value":"abc123","next":"def456"},"game":"g-42"}', '{"token":[Filtered]'],
  ['{"address":{"home":{"line":{"street":"1 Main St"}}},"score":3}', '{"address":[Filtered]'],
  ['Save failed: address={"line":"1 Main St", {"city":"Perth"', 'Save failed: address=[Filtered]'],
]) {
  test(`${text} is filtered, every value of its list`, () => {
    assert.equal(scrubbed(text), expected);
  });
}

// A bare list runs on past its commas to the end of the line, and quoted values one after another
// go together
for (const [text, expected] of [
  ['guestPlayerNames=Jane Citizen, Bob Smith; then', 'guestPlayerNames=[Filtered]'],
  ['guestPlayerNames=Jane,Bob', 'guestPlayerNames=[Filtered]'],
  ['playerNames=Jane Citizen, Bob Smith', 'playerNames=[Filtered]'],
  ['Join failed (names: Jane Citizen, Bob Smith)', 'Join failed (names: [Filtered]'],
  ['firstNames=Jane, Bob\nnext', 'firstNames=[Filtered]\nnext'],
  ['SMS failed: phones=+61 412 345 678, +61 400 000 000; retrying', 'SMS failed: phones=[Filtered]'],
  ['Refresh failed: tokens=abc123, def456; retrying', 'Refresh failed: tokens=[Filtered]'],
  ['Save failed: address=1 Main St, Perth WA 6000; retrying', 'Save failed: address=[Filtered]'],
  ['Join failed: Player names: Jane Citizen, Bob Smith; retrying', 'Join failed: Player names: [Filtered]'],
  ['Save failed: Address no: 12 Main St, Perth; retrying', 'Save failed: Address no: [Filtered]'],
  ['Join failed: guestPlayerNames="Jane Citizen", "Bob Smith"; retrying', 'Join failed: guestPlayerNames="[Filtered]'],
  ['{"names":"Jane Citizen","game":"g-42"}', '{"names":"[Filtered]'],
]) {
  test(`${text} is filtered, every value of its list`, () => {
    assert.equal(scrubbed(text), expected);
  });
}

test("the guests' names a game is started with are filtered, every one", () => {
  assert.deepEqual(scrubEvent({ extra: { game: { guestPlayerNames: ['Jane Citizen', 'Guesty'], rounds: 3 } } }).extra, { game: { guestPlayerNames: '[Filtered]', rounds: 3 } });
});

// A bracket opened in a bare value goes with it, and no stray ) is left behind
for (const [text, expected] of [
  ['Login failed pin=1234 (attempt 2)', 'Login failed pin=[Filtered]'],
  ['Join failed name=Jane (JC) Citizen, game=g-42', 'Join failed name=[Filtered]'],
  ['Join failed (name=Jane (JC) Citizen)', 'Join failed (name=[Filtered]'],
  ['Join failed: guestPlayerNames=Jane (host), Bob Smith; retrying', 'Join failed: guestPlayerNames=[Filtered]'],
  // One never closed runs to the end of its line, and no further
  ['Login failed pin=1234 (attempt 2\nRetry 2 of game=g-42', 'Login failed pin=[Filtered]\nRetry 2 of game=g-42'],
]) {
  test(`"${text}" is filtered with the brackets in its value`, () => {
    assert.equal(scrubbed(text), expected);
  });
}

test("keys that only start with mobile keep their values, and each other's", () => {
  const text = 'Startup (mobileApp=v2 mobile_os=iOS)';
  assert.equal(scrubbed(text), text);
});

test('a bare number is kept', () => {
  const text = 'Checkout failed (number: 3)';
  assert.equal(scrubbed(text), text);
});

test('the word before a key is not part of it when the two together are no key', () => {
  assert.equal(scrubbed('Refund failed for account name=Jane Citizen'), 'Refund failed for account name=[Filtered]');
});

// A word before a key that makes no key with it, a token word among them, leaves the key's value
// to be read as the key alone reads it
for (const [text, expected] of [
  ['Join failed (session name: Jane Citizen)', 'Join failed (session name: [Filtered]'],
  ['invalid email name=Jane Citizen', 'invalid email name=[Filtered]'],
  ['Session tel: +61 412 345 678', 'Session tel: [Filtered]'],
  // A cookie's value can follow its word with no separator, so it runs from there
  ['Cookie dob=12 April 1990', 'Cookie [Filtered]'],
]) {
  test(`"${text}" is filtered to the end of its line, so no part of the value is left`, () => {
    assert.equal(scrubbed(text), expected);
  });
}

// A key after a word that is a key (a card, a password) is read as both
for (const [text, expected] of [
  ['Payment failed (card email=Jane Citizen, game=g-42)', 'Payment failed (card email=[Filtered]'],
  ['Login failed: password token: hunter2 hunter3; retrying', 'Login failed: password token: [Filtered]'],
]) {
  test(`"${text}" is filtered to the end of its line, so no part of the value is left`, () => {
    assert.equal(scrubbed(text), expected);
  });
}

// A key of up to five words, one of them in brackets, is sensitive when any of its words is, or any
// two of them side by side joined ("Pass word"), unless it is a key that is no one's data
for (const [text, expected] of [
  ['password was: hunter2', 'password was: [Filtered]'], // R130 (QA round 9)
  ['Your password is: hunter2', 'Your password is: [Filtered]'], // R131 (QA round 9)
  ['Card holder: Jane Citizen', 'Card holder: [Filtered]'], // R136 (QA round 9)
  ['Invalid phone format: 0412 345 678', 'Invalid phone format: [Filtered]'], // R143 (QA round 9)
  ['Username taken: janecitizen', 'Username taken: [Filtered]'], // R148 (QA round 9)
  ['Password attempt: hunter2', 'Password attempt: [Filtered]'], // R149 (QA round 9)
  ['Token value: abc123', 'Token value: [Filtered]'], // R155 (QA round 9)
  ['Phone verified: 0412 345 678', 'Phone verified: [Filtered]'], // R156 (QA round 9)
  ['Password for jane@x.com: hunter2', 'Password for [email]: [Filtered]'], // R132 (QA round 9)
  ['Password (old): hunter2', 'Password (old): [Filtered]'], // R133 (QA round 9)
  ['Phone (mobile): 0412 345 678', 'Phone (mobile): [Filtered]'], // R134 (QA round 9)
  // A name word before a bracket is read as the value's start, as in "Guest name (Jane Citizen) is taken"
  ['Name (as on card): Jane Citizen', 'Name [Filtered]'], // R135 (QA round 9)
  ['Account holder: Jane Citizen', 'Account holder: [Filtered]'], // R137 (QA round 9)
  ['Account owner: Jane Citizen', 'Account owner: [Filtered]'], // R138 (QA round 9)
  ['Name of guest: Jane Citizen', 'Name of guest: [Filtered]'], // R139 (QA round 9)
  ['name entered: Jane Citizen', 'name entered: [Filtered]'], // R140 (QA round 9)
  ['Guest name entered: Jane Citizen', 'Guest name entered: [Filtered]'], // R141 (QA round 9)
  ['Error in name field: Jane Citizen', 'Error in name field: [Filtered]'], // R142 (QA round 9)
  ['Phone number invalid: 0412 345 678', 'Phone number invalid: [Filtered]'], // R144 (QA round 9)
  ['Name too long: Jane Citizen', 'Name too long: [Filtered]'], // R145 (QA round 9)
  ['Guest name already taken: Jane Citizen', 'Guest name already taken: [Filtered]'], // R146 (QA round 9)
  ['Name already in use: Jane Citizen', 'Name already in use: [Filtered]'], // R147 (QA round 9)
  ['Name given: Jane Citizen', 'Name given: [Filtered]'], // R154 (QA round 9)
  // So a sensitive word before an ordinary one is a key too, though its value may be no one's data
  ['Session expired: please sign in again', 'Session expired: [Filtered]'],
  ['Card declined: insufficient funds', 'Card declined: [Filtered]'],
  // A key of several words is a token's only when each of its sensitive words is
  ['Join failed (session name: Jane&x=1 Citizen)', 'Join failed (session name: [Filtered]'],
  // Brackets holding a separator are no part of a key
  ['Failed (name=Jane Citizen): retry', 'Failed (name=[Filtered]'],
  ['Failed (name: Jane Citizen): retry', 'Failed (name: [Filtered]'],
  // A key ending alone is no key of words apart, but one with an index is a key
  ['Verify failed: code[0]=482913', 'Verify failed: code[0]=[Filtered]'],
]) {
  test(`"${text}" is filtered, under a key of words written apart`, () => {
    assert.equal(scrubbed(text), expected);
  });
}

// Keys that are no one's data, written as words apart, are kept, and so are words before them
for (const text of [
  'Join failed: Game code: ABCD12',
  'Lookup failed: Order number: 12345',
  'Scan failed: Bottle id: seed-x',
  'Request failed: Status code: 503',
  'Save failed: Primary key: id',
  'Request failed with status code: 503',
  'Request failed with errorCode: 500',
]) {
  test(`"${text}" is kept as it is`, () => {
    assert.equal(scrubbed(text), text);
  });
}

// Each case frontend QA found kept in its ninth round, as it is scrubbed now, that no row above
// has word for word (the rows that have one carry its id). R013, above, keeps its second line: an
// unindented line after a value that doesn't end with a comma or an opening bracket is no part of it.
for (const [id, text, expected] of [
  ['R021', 'names: - Jane\n - Bob', 'names: [Filtered]'],
  ['R105', 'names[ 1 ]=Bob Smith', 'names[ 1 ]=[Filtered]'],
  ['R108', "user['first name']=Jane", "user['first name']=[Filtered]"],
  ['R110', 'guestPlayerNames%5B%5D=Jane%20Citizen', 'guestPlayerNames%5B%5D=[Filtered]'],
  ['R111', 'name%3DJane%20Citizen', 'name%3D[Filtered]'],
  ['R123', 'phone0412345678', 'phone[Filtered]'],
  ['R124', 'my phone is 0412 345 678', 'my phone is [Filtered]'],
  ['R126', 'Phone number is 0412 345 678', 'Phone number is [Filtered]'],
  ['R127', 'pin was 1234', 'pin was [Filtered]'],
  ['R128', 'password was hunter2', 'password was [Filtered]'],
  ['R129', 'Call guest on 0412 345 678', 'Call guest on [phone]'],
  ['R159', '{\\\"password\\\":\\\"hunter2\\\"}', '{\\\"password\\\":\\\"[Filtered]'],
  ['R160', '{\\\"guestName\\\":\\\"Jane Citizen\\\",\\\"game\\\":\\\"g-42\\\"}', '{\\\"guestName\\\":\\\"[Filtered]'],
  ['R161', '\"body\":\"{\\\"guestName\\\":\\\"Jane Citizen\\\"}\"', '\"body\":\"{\\\"guestName\\\":\\\"[Filtered]'],
  ['R184', '\"password\":\n\"hunter2\"', '\"password\":[Filtered]'],
  ['R191', 'names:\n\n  - Jane Citizen', 'names:[Filtered]'],
  ['R193', 'password:\n\n  hunter2', 'password:[Filtered]'],
  ['R195', 'names:\n  - Jane Citizen\n\n  - Bob Smith', 'names:[Filtered]'],
  ['R196', 'names:\r\n\r\n  - Jane Citizen', 'names:[Filtered]'],
  ['R198', 'names: Jane Citizen\n  Bob Smith', 'names: [Filtered]'],
]) {
  test(`${id} (${JSON.stringify(text)}) is scrubbed`, () => {
    assert.equal(scrubbed(text), expected);
  });
}

test('addresses joined into one run are filtered whole, the last as well as the first', () => {
  for (const joiner of ['+', '-', '_', '%', '.']) {
    assert.equal(scrubbed(`Invite failed for jane@x.com${joiner}bob@y.com today`), 'Invite failed for [email] today', joiner);
  }
  assert.equal(scrubbed('Invite failed for a@x.com+b@y.org+c@z.net, d@w.io'), 'Invite failed for [email], [email]');
});

test('a JWT whose header holds "-eyJ" is filtered whole, header and all', () => {
  assert.equal(scrubbed('Refresh failed for eyJhbGc-eyJpX.eyJzdWIiOiIxIn0.c2ln today'), 'Refresh failed for [Filtered] today');
  // What comes before the token in the same word is not the token's
  assert.equal(scrubbed('Refresh failed for refresh-eyJhbGc.eyJzdWIiOiIxIn0.c2ln today'), 'Refresh failed for refresh-[Filtered] today');
  // Nor is a word that only has "eyJ" inside it
  assert.equal(scrubbed('Upload failed: heyJude.v2.mp3'), 'Upload failed: heyJude.v2.mp3');
});

test('a token runs to the end of its line, as any value does', () => {
  assert.equal(scrubbed('Refresh failed (token=abc123 expired)'), 'Refresh failed (token=[Filtered]');
  assert.equal(scrubbed('Sign-in failed (otp=123456 expired)'), 'Sign-in failed (otp=[Filtered]');
});

test('a token of digits in groups is filtered whole, every group of it', () => {
  // As a card number in free text would be, which a one-time code written as a card's digits is
  assert.equal(scrubbed('Sign-in failed (otp=4242 4242 4242 4242, attempt 2)'), 'Sign-in failed (otp=[Filtered]');
  // Its last group runs on to the end of its word, as a token does
  assert.equal(scrubbed('Sign-in failed (otp=123 456abc, attempt 2)'), 'Sign-in failed (otp=[Filtered]');
});

test('a card number in free text is filtered in groups of any spacing, from 13 to 19 digits', () => {
  assert.equal(scrubbed('Paid with 4242-4242-4242-4242 today'), 'Paid with [card] today');
  assert.equal(scrubbed('Paid with 6222 0000 0000 0000 004 today'), 'Paid with [card] today');
  assert.equal(scrubbed('Paid with 3782 822463 10005 today'), 'Paid with [card] today');
  assert.equal(scrubbed('Paid with 4222222222222 today'), 'Paid with [card] today');
  // but not digits in groups no card is printed in, though they pass the Luhn check
  assert.equal(scrubbed('Ref 424 2424 2424 24242 today'), 'Ref 424 2424 2424 24242 today');
});

test('an object written under a personal key is filtered, with the rest of its line', () => {
  assert.equal(
    scrubbed('Save failed: address: {"line":{"street":"1 Main St"},"city":"Perth"}, score: 3'),
    'Save failed: address: [Filtered]',
  );
});

test('what scrubbing put in place of a value is left as it is, with nothing stray beside it', () => {
  assert.equal(scrubbed('Invite failed for email=jane@example.com'), 'Invite failed for email=[email]');
  assert.equal(scrubbed('401 with authorization: Bearer abc.def'), '401 with authorization: Bearer [Filtered]');
  // But for a phone number, which goes as any value does
  assert.equal(scrubbed('SMS failed: mobile: [phone]'), 'SMS failed: mobile: [Filtered]');
});

test("a token of one word in a link is filtered up to the link's next parameter, and no further", () => {
  assert.equal(scrubbed('Redirect to /join?token=abc&next=/clubs#invite'), 'Redirect to /join?token=[Filtered]&next=/clubs#invite');
  assert.equal(scrubbed('Redirect to /join?token=abc,def&next=/clubs'), 'Redirect to /join?token=[Filtered]&next=/clubs');
  // As in any link, of a token, an auth, a session, a signature, a secret, a cookie, an OTP, a code or a key
  for (const key of ['access_token', 'auth', 'session_id', 'sid', 'signature', 'client_secret', 'cookie', 'otp', 'code', 'api_key']) {
    assert.equal(scrubbed(`GET /join?${key}=abc&page=2 failed`), `GET /join?${key}=[Filtered]&page=2 failed`, key);
  }
  // The next parameter's name can hold a path or an index
  assert.equal(scrubbed('GET /join?token=a&p.x=2 failed'), 'GET /join?token=[Filtered]&p.x=2 failed');
  assert.equal(scrubbed('GET /join?token=a&a[b]=2 failed'), 'GET /join?token=[Filtered]&a[b]=2 failed');
  // Any other value goes to the end of its line
  assert.equal(scrubbed('GET /join?name=Jane&page=2 failed'), 'GET /join?name=[Filtered]');
  // Anything else after it, as a second ? or a space, is no parameter of the link's: it goes too
  assert.equal(scrubbed('Redirect to /join?token=abc?next=/clubs#invite'), 'Redirect to /join?token=[Filtered]');
  assert.equal(scrubbed('Redirect to /join?token=abc def&next=/clubs'), 'Redirect to /join?token=[Filtered]');
  assert.equal(scrubbed('Redirect to /join?token=abc&Jane Citizen'), 'Redirect to /join?token=[Filtered]');
});

test('a sensitive key with nothing after it is left as it is', () => {
  assert.equal(scrubbed('GET /api/auth/verify-email?token=&page=2 failed for email:'), 'GET /api/auth/verify-email?token=&page=2 failed for email:');
});

test('a date, a card number or an IBAN written into a key is filtered before the key is read, so the key is read as it will be scrubbed again', () => {
  assert.equal(scrubbed('phone-12/04/1990 0412 345 678'), 'phone-[date] [Filtered]');
  assert.equal(scrubbed('account-4242424242424242 #12 3456'), 'account-[card] [Filtered]');
  assert.equal(scrubbed('pin-GB33BUKB20201555555555 1234'), 'pin-[iban] [Filtered]');
});

test('scrubbing an event twice gives the same event as scrubbing it once', () => {
  const once = scrubEvent(sampleEvent());
  assert.deepEqual(scrubEvent(once), once);
  const message = 'Sign-up failed (email=jane@example.com, name=Jane Citizen, token=abc) {"displayName":"Jane Citizen"} authorization: Bearer abc.def';
  assert.equal(scrubbed(scrubbed(message)), scrubbed(message));
  assert.equal(scrubbed(scrubbed('Invite failed for jane@x.com+bob@y.com')), 'Invite failed for [email]');
  const payment = 'Payout failed (iban=DE89 3704 0044 0532 0130 00, password=hunter2 hunter3) cardNumber=4242 4242 4242 4242 end';
  assert.equal(scrubbed(scrubbed(payment)), scrubbed(payment));
  const more = 'Payout failed (bankAccount=12 3456 7890, account number: 12 3456 7890, pwd=hunter2, pin=1234, mobile=+61 412 345 678)';
  assert.equal(scrubbed(scrubbed(more)), scrubbed(more));
  const pins = 'Declined (pinNumber=1234, pin_no=1234, userPin=1234, PIN code: 1234, contactMobile=+61 412 345 678, Mobile number: +61 412 345 678, account no: 12 3456, acct=12 3456, passcode=1234, otp=123456)';
  assert.equal(scrubbed(scrubbed(pins)), scrubbed(pins));
  const twoWords = 'SMS failed (Phone number: +61 412 345 678, Sort code: 20 00 00, account  number: 12 3456 7890)';
  assert.equal(scrubbed(scrubbed(twoWords)), scrubbed(twoWords));
  const lists = 'Join failed (guestPlayerNames=Jane Citizen, Bob Smith; {"names":["Jane","Bob"],"token":{"a":"b"}}; Phone no: +61 412 345 678; pin=1234 (attempt 2); card email=Jane Citizen)';
  assert.equal(scrubbed(scrubbed(lists)), scrubbed(lists));
  // Shapes glued together are each filtered the first time, as the second would filter them
  assert.equal(scrubbed('Call 0412 345 678-4242424242424242'), 'Call [phone]-[card]');
  assert.equal(scrubbed('Pay to DE89370400440532013000abc now'), 'Pay to [iban] now');
  assert.equal(scrubbed('Pay to de89-3704-0044-0532-0130-00 now'), 'Pay to [iban] now');
  assert.equal(scrubbed('Call guest_x0412-345-678 now'), 'Call guest_x[phone] now');
  assert.equal(scrubbed('Refresh failed: 0412 345 678eyJabc.def'), 'Refresh failed: [phone][Filtered]');
  assert.equal(scrubbed('Payout failed: DE89370400440532013000GB33BUKB20201555555555DE89370400440532013000'), 'Payout failed: [iban]');
  for (const glued of ['0412 345 678DE89370400440532013000', '4242424242424242eyJa.b', 'x 0412345678GB33BUKB20201555555555 y',
    '1990-04-12DE89370400440532013000', '4242424242424242DE89370400440532013000', '0412 345 678Bearer abc', '0412 345 678+61412345678',
    '0412 345 678-4242424242424242', 'GB33BUKB20201555555555-4242 4242 4242 4242',
    'DE89 3704 0044 0532 0130 004242424242424242DE89370400440532013000']) {
    assert.equal(scrubbed(scrubbed(glued)), scrubbed(glued), glued);
  }
  // A value in quotes over lines, as Prisma writes an object, is filtered to the quote's close, which
  // goes with it
  const prisma = 'Invalid `prisma.user.create()` invocation:\n{\n  data: {\n    email: "jane@example.com",\n    displayName: "Jane Citizen"\n  }\n}\n\nUnique constraint failed on the fields: (`email`)';
  assert.equal(scrubbed(scrubbed(prisma)), scrubbed(prisma));
  const lines = 'Join failed: names:\n  - Jane\n  - Bob\nRetry: names=Jane,\nBob\n{\n  "names": [\n    "Jane"\n  ]\n}\nemail:\nphone 0412 345 678\nGET /join?token=abc&page=2 guestPlayerNames[1]=Bob user.name.first=Jane';
  assert.equal(scrubbed(scrubbed(lines)), scrubbed(lines));
});

// A shape straight after a date or a phone number, where the date or number ends, is filtered the
// first time, as the second scrub would filter it
for (const [text, expected] of [
  ['1990-04-12sk_live_abc123', '[date][stripe key]'],
  ['Paid 12/04/1990sk_live_abc123 ok', 'Paid [date][stripe key] ok'],
  ['12/04/1990https://u:p@h/x', '[date]https://u:[Filtered]/x'],
  ['2026-11-29T10:00:00ZBearer abc12345', '[date]Bearer [Filtered]'],
  ['0412 345 678(02) 9876 5432', '[phone][phone]'],
  ['61412345678(02) 9876 5432', '[phone][phone]'],
  ['Call (02) 9876 5432(02) 9876 5433', 'Call [phone][phone]'],
  ['(02) 9876 5432Acc#12345678 address', '[phone]Acc#[Filtered]'],
  ['de89370400440532013000nameholder Phone', '[iban]nameholder [Filtered]'],
  ['#2:https://u:p@h/x.Error:.https://u:p@h/x Jane.', '#2:https://u:[Filtered]/x.Error:.https://u:[Filtered]/x Jane.'],
  ['2026-11-29T10:00:00Zsk_live_abc123 ok', '[date][stripe key] ok'],
  ['2026-11-29T10:00:00Zcus_N1234567890/x', '[date][stripe id]/x'],
  ['Paid 4242424242424242 062-000: x', 'Paid [card] [Filtered]'],
  ['GET https://u:p@h/x?q=@ops/x', 'GET https://u:[Filtered]/x'],
  // A password filtered is not read again, to an @ after its host further than a password is read
  [`postgres://u:a@${'b'.repeat(1100)}/x@y`, `postgres://u:[Filtered]/x@y`],
  // and are read the same the second time
  ['postgres://u:pw@db1 2345x:hunter2@h', 'postgres://u:[Filtered] 2345x:[Filtered]'],
  ['GET postgres://u:pw@db:5432 1234abc:hunter2@db failed', 'GET postgres://u:[Filtered] 1234abc:[Filtered]'],
  // A token's scheme, A/C or "signed in as" glued on after letters or digits
  ['Request failed: xBearer abc12345', 'Request failed: xBearer [Filtered]'],
  ['Request failed: xBasic dXNlcjpwYXNz', 'Request failed: xBasic [Filtered]'],
  ['Payout to 678A/C 12345678 failed', 'Payout to 678A/C [Filtered]'],
  ['Retry 9signed in as Jane Citizen', 'Retry 9signed in as [Filtered]'],
  // A key read on past a number or what scrubbing put in place of a shape, then its separator on the
  // next line, or a number after it: a second scrub reads it as the first did
  ['iban 0412 345 678\n: x', 'iban [Filtered]\n: x'],
  ['user.name 3704 [phone] 00:x', 'user.name 3704 [phone] 00:[Filtered]'],
  // A value on the line after its separator word, then a line that starts with a separator
  ['name is\nJane\n: x', 'name is[Filtered]\n: x'],
  ['password was\nhunter2\n=>code', 'password was[Filtered]\n=>code'],
  ['token is\nabc123\n%3A x', 'token is[Filtered]\n%3A x'],
  ['phone are\n0412 345 678\n=> text', 'phone are[Filtered]\n=> text'],
  // A key after what scrubbing put in place of a shape and a dot
  ['x 12/04/1990-+61412345678.password=hunter2', 'x [date]-[phone].password=[Filtered]'],
  ['x 1990-04-12.password=hunter2', 'x [date].password=[Filtered]'],
  // and a dash, or after what scrubbing put in place of a token, or before it with a dot or glued on
  ['user 0412345678-pin=1234', 'user [phone]-pin=[Filtered]'],
  ['Invite jane@example.com-name=Jane Citizen', 'Invite [email]-name=[Filtered]'],
  [`${JWT}.password=hunter2`, '[Filtered].password=[Filtered]'],
  ['key sk-ant-abc123.password=hunter2', 'key [Filtered].password=[Filtered]'],
  ['[Filtered]-password=hunter2', '[Filtered]-password=[Filtered]'],
  // or by a dash and a dot
  ['0412345678-.pin=hunter2xyz', '[phone]-.pin=[Filtered]'],
  ['[Filtered]-.pin=hunter2xyz', '[Filtered]-.pin=[Filtered]'],
  // joined on by any run of dots and dashes, the shape in quotes or brackets or not
  ['0412345678.-.pin=hunter2xyz', '[phone].-.pin=[Filtered]'],
  ['"0412345678"-.pin=hunter2xyz', '"[phone]"-.pin=[Filtered]'],
  ['(jane@x.com).-.name: Jane Citizen', '([email]).-.name: [Filtered]'],
  // a shape glued on after a word, or none, the run as long as it is
  ['abc0412345678-.-pin=hunter2xyz', 'abc[phone]-.-pin=[Filtered]'],
  ['abc0412345678-.pin=hunter2xyz', 'abc[phone]-.pin=[Filtered]'],
  ['x -.-pin=hunter2xyz', 'x -.-pin=[Filtered]'],
  ['-.-pin=hunter2xyz', '-.-pin=[Filtered]'],
  ['0412345678.-.-.-.-.-.-.-.-.-.pin=hunter2xyz', '[phone].-.-.-.-.-.-.-.-.-.pin=[Filtered]'],
  [`0412345678${'.-'.repeat(200)}pin=hunter2xyz`, `[phone]${'.-'.repeat(200)}pin=[Filtered]`],
  // in up to three quotes, backticks or brackets
  ['["0412345678"].-pin=hunter2xyz', '["[phone]"].-pin=[Filtered]'],
  ['`0412345678`-.pin=hunter2xyz', '`[phone]`-.pin=[Filtered]'],
  ['0412345678.-.-.pin=hunter2xyz', '[phone].-.-.pin=[Filtered]'],
  ['password.[Filtered]=hunter2', 'password.[Filtered]=[Filtered]'],
  ['password_[Filtered] is hunter2', 'password_[Filtered] is [Filtered]'],
  // or in brackets, or after a marker of any kind, or before a Stripe ID's or after a phone's word
  ['[jane@example.com]-password=hunter2', '[[email]]-password=[Filtered]'],
  ['x [[cut]].password=hunter2', 'x [[cut]].password=[Filtered]'],
  ['cus_abc123456password=hunter2', '[stripe id]=[Filtered]'],
  ['password.cus_abc123456 is hunter2', 'password.[stripe id] is [Filtered]'],
  ['phone 12/04/1990 hunter2xyz', 'phone [Filtered]'],
  // A token's padding is its own, but an = in it is a separator
  ['phoneBearer abc123=Jane Citizen', 'phoneBearer [Filtered]=[Filtered]'],
  ['Login failed: Basic dXNlcjpwYXNz==, retry', 'Login failed: Basic [Filtered], retry'],
  // A code or a secret glued on to its word, and the rest of its line, though a UUID is on it
  ['otp482913 3af51700-0412-4123-8123-ab12cd34ef56', 'otp[Filtered]'],
  ['Login: cvc123 (request 3af51700-0412-4123-8123-ab12cd34ef56)', 'Login: cvc[Filtered]'],
  ['Acc#12345678 3af51700-0412-4123-8123-ab12cd34ef56', 'Acc#[Filtered]'],
  ['token1abc234 for 3af51700-0412-4123-8123-ab12cd34ef56', 'token[Filtered]'],
  ['pin912345678-1234-4123-8123-ab12cd34ef56', 'pin[Filtered]'],
  // A date after a token, apart from it or glued on to it, goes whole
  ['Bearer abc123 12/04/1990', 'Bearer [Filtered] [date]'],
  ['pm_abc12345 12 April 1990', '[stripe id] [date]'],
  ['key sk_live_abc123 1990-04-12', 'key [stripe key] [date]'],
  ['Bearer abc123 12 04 1990', 'Bearer [Filtered] [date]'],
  ['sk-ant-abc_04/12/1990', '[Filtered]'],
  // but groups that only start as a date does, no whole date, are the token's
  ['sk-ant-abc_1.06.12.34.56.78', '[Filtered]'],
  ['sk_live_abc123 51.367.7282.2.953', '[stripe key]'],
  ['Bearer abc123 12/04/199', 'Bearer [Filtered]'],
  ['Bearer abc123 12 05 2018 345', 'Bearer [Filtered]'],
  ['Bearer abc123 12 April', 'Bearer [Filtered] April'],
  // A whole date with a month's name, a number after it or not, is a date, no group of the token
  ['Bearer abc123 12 April 1990 0412 345 678', 'Bearer [Filtered] [date] [phone]'],
  ['Bearer abc123 12th of April 1990 0412 345 678', 'Bearer [Filtered] [date] [phone]'],
  // but one whose year runs on into more digits is no date, and its day is a group of the token
  ['Bearer abc123 12 April 19901', 'Bearer [Filtered] April 19901'],
  ['pm_abc12345 12th April', '[stripe id] April'],
  // A number apart from a token, glued on to no digit of it, is kept
  ['Sent with Bearer abc 3 times', 'Sent with Bearer [Filtered] 3 times'],
  // A value after a ">" with no "<" before its key, which is no XML element's, goes on no further
  ['name>Jane\nnext\nmore </b>', 'name>[Filtered]\nnext\nmore </b>'],
  // A card number after a short number in groups of its own
  ['Paid qty 3 4242 4242 4242 4242 ok', 'Paid qty 3 [card] ok'],
  ['Paid 12 4242-4242-4242-4242', 'Paid 12 [card]'],
  // and after a number glued on before it, whose digits with the card's first groups make a run of
  // card digits that is no card number ("6379/5555 5555 5555" of a port and a path)
  ['GET /cache:6379/5555 5555 5555 4444 ok', 'GET /cache:6379/[card] ok'],
  ['Paid 5432 4242 4242 4242 4242', 'Paid 5432 [card]'],
  ['Paid 54321 42424242 42424242', 'Paid 54321 [card]'],
  // Phone numbers glued on to a run of hex digits by letters, one of them in groups that run out of
  // it or into it: the run is no ID
  ['Call 0412345678abc202-555-0123', 'Call [phone]abc[phone]'],
  ['Call 202-555-0123abc0412345678', 'Call [phone]abc[phone]'],
  // and a card number in groups that runs out of it
  ['0412345678abc4242 4242 4242 4242', '[phone]abc[card]'],
  ['ref 0412345678abc4242-4242-4242-4242 declined', 'ref [phone]abc[card] declined'],
  // but not digits in a card's groups that are no card number, which leave an ID whole
  ['Event 0123456789abcdef4242 4242 4242 4243', 'Event 0123456789abcdef4242 4242 4242 4243'],
  // A JWT glued on after a token that took a phone number's groups with it
  [`${JWT}0412 345 678${JWT}`, '[Filtered].[Filtered]'],
  [`Sent eyJabc.def4242 4242 4242 4242${JWT} ok`, 'Sent [Filtered].[Filtered] ok'],
  ['Paid 12sk_live_abc123', 'Paid 12[stripe key]'],
  ['Ref 12ghp_abcdefghijklmnopqrstuvwxyz0123', 'Ref 12[Filtered]'],
  ['Pay de89 3704 0044 0532 0130 00x ok', 'Pay [iban]x ok'],
  // Twelve digits in a card's groups, though they pass the Luhn check, are no card
  ['Ref 4242 0000 0000 0001 1 ok', 'Ref 4242 [phone] ok'],
  ['Paid (02) 9876 5432.4242424242424242 1. x', 'Paid [phone].[card] [Filtered]'],
  // A phone number whose groups run on into a UUID after it, up to the UUID (which a phone's marker
  // then reads as its value, as the backend does)
  ['SMS to 0412345678 3af51700-0412-4123-8123-ab12cd34ef56', 'SMS to [phone] [Filtered]'],
  ['SMS to +61 412 345 678 8c433548-0412-4123-8123-ab12cd34ef56', 'SMS to [phone] [Filtered]'],
  // and a card number's
  ['Paid 4242 4242 4242 4242 3af82ed8-2382-4823-8bcd-ab23cd38ef28', 'Paid [card] [Filtered]'],
  ['Paid 4242424242424242 3af82ed8-2382-4823-8bcd-ab23cd38ef28', 'Paid [card] [Filtered]'],
  ['Paid 5555 5555 5555 4444 8c833d28-2383-4823-8bcd-ab23cd38ef28', 'Paid [card] [Filtered]'],
  // but for one in an ID's run of hex digits
  ['id abcdef0123456789abcdef4242424242424242 3af82ed8-2382-4823-8bcd-ab23cd38ef28', 'id abcdef0123456789abcdef4242424242424242 3af82ed8-2382-4823-8bcd-ab23cd38ef28'],
  // A phone number a bank account's shape is read in is read so too, and a bank account's digits run
  // on into a UUID are filtered up to the UUID, which stays whole
  ['SMS to 0491 570 156 22833d28-2383-4823-8bcd-ab23cd38ef28', 'SMS to [phone] [Filtered]'],
  ['+1 202 915 701522833d28-2383-4823-8bcd-ab23cd38ef28', '+1 [Filtered]22833d28-2383-4823-8bcd-ab23cd38ef28'],
  // An IBAN after groups that hold none is read from the group after them
  ['Paid to GB33 BUKB de89370400440532013000 ok', 'Paid to GB33 BUKB [iban] ok'],
  ['postgresql://u:p@ss@db_on.GB33 BUKB de89370400440532013000_#2', 'postgresql://u:[Filtered] BUKB [iban]_#2'],
  // A token after a link's host and signs
  ['postgresql://u:p@ss@db::-ghp_abcdefghijklmnopqrstu_redis://:p#w@r', 'postgresql://u:[Filtered]:[Filtered]'],
]) {
  test(`"${text}" is filtered in one scrub, glued shapes and all`, () => {
    assert.equal(scrubbed(text), expected);
    assert.equal(scrubbed(expected), expected);
  });
}

// Error text can carry a player's input at any length, so each string is cut short, with a
// marker: to twice the length sent, then scrubbed, then to the length sent, so no shape is cut in
// two before it is read
const SENT_LENGTH = 8192;
const READ_LENGTH = 2 * SENT_LENGTH;
const SHAPES = ['+61 412 345 678', 'jane.citizen@example.com', JWT, 'DE89370400440532013000', 'GB33 BUKB 2020 1555 5555 55', '4242 4242 4242 4242'];

test('a message of a megabyte is sent cut to 8192 characters, with a marker, and holds nothing written past the cut', () => {
  const planted = ['jane.citizen@example.com', 'password=hunter2', '0412 345 678'];
  const message = `Sign-up failed: ${'x '.repeat(SENT_LENGTH)}${planted.join(' ')} ${'y '.repeat(2 ** 19)}${planted.join(' ')}`;
  const sent = scrubbed(message);
  assert.ok(sent.length <= SENT_LENGTH, `${sent.length} characters`);
  assert.match(sent, /^Sign-up failed: x x /);
  assert.match(sent, /\[cut\]$/);
  assert.deepEqual(['jane', 'hunter2', '0412', 'y y'].filter((part) => sent.includes(part)), []);
});

test('every string of an event is cut so: its exception, breadcrumbs, extra, tags and contexts', () => {
  const long = `Failed: ${'x '.repeat(2 ** 16)}`;
  const event = scrubEvent({
    message: long,
    exception: { values: [{ type: 'Error', value: long }] },
    breadcrumbs: [{ message: long, data: { body: long } }],
    extra: { body: long, list: [long] },
    tags: { note: long },
    contexts: { form: { body: long } },
  });
  const strings = [event.message, event.exception.values[0].value, event.breadcrumbs[0].message, event.breadcrumbs[0].data.body,
    event.extra.body, event.extra.list[0], event.tags.note, event.contexts.form.body];
  assert.deepEqual(strings.map((text) => text.length <= SENT_LENGTH && text.endsWith('[cut]')), strings.map(() => true));
});

test('a shape that either cut would split is filtered whole, or not sent at all', () => {
  for (const shape of SHAPES) {
    for (const cut of [SENT_LENGTH, READ_LENGTH]) {
      for (let into = 1; into < shape.length; into += 1) {
        // Spaces before the shape, so it starts where the cut is less `into`
        const sent = scrubbed(`${' '.repeat(cut - into)}${shape} after`);
        assert.deepEqual(partsOf(shape, 5).filter((part) => sent.includes(part)), [], `${shape} cut ${into} in at ${cut}`);
      }
    }
  }
});

test('a shape the read cuts in two is filtered whole, or not sent, after text that scrubs much shorter than it is', () => {
  // What comes before the shape scrubs to far less than is sent, so the text is read to its cut and
  // scrubbed short: the half of the shape read is still a half
  const SHRINKING = {
    'emails': 'guest.number.one@example.com, '.repeat(READ_LENGTH / 30),
    'JWTs': `${JWT} `.repeat(READ_LENGTH / 80),
    'a long password': `password=${'x'.repeat(12000)}\n`,
  };
  const shapes = [...SHAPES, 'sk_live_abcdefghijklmnop', 'postgresql://cincin:s3cretpass@db/x', '14/05/1990', 'password=hunter2xyz'];
  for (const [name, prefix] of Object.entries(SHRINKING)) {
    for (const shape of shapes) {
      for (let into = 1; into < shape.length; into += 1) {
        const sent = scrubbed(`${prefix.padEnd(READ_LENGTH - into, ' ')}${shape} after`);
        assert.ok(sent.length <= SENT_LENGTH && sent.endsWith('[cut]'), `${shape} after ${name}: ${sent.length} characters`);
        const secret = shape.startsWith('password=') ? 'hunter2xyz' : shape;
        assert.deepEqual(partsOf(secret, 5).filter((part) => sent.includes(part)), [], `${shape} cut ${into} in after ${name}`);
      }
    }
  }
});

test('a cut message is scrubbed again to itself, and is no longer than is sent, wherever the cut falls', () => {
  // A line after each, so what is left of the text is long once it is scrubbed, and the cut falls
  // in each place of what scrubbing put in place of the value
  for (const tail of ['name=Jane Citizen', 'email:', 'names=Jane,', 'password: [Filtered] and more', 'Call 0412 345 678']) {
    for (let into = 0; into < 96; into += 1) {
      const once = scrubbed(`${' '.repeat(SENT_LENGTH - 100 + into)}${tail}\n${'z '.repeat(SENT_LENGTH)}`);
      assert.ok(once.length <= SENT_LENGTH, `${tail} at ${into}: ${once.length} characters`);
      assert.equal(scrubbed(once), once, `${tail} at ${into}`);
      assert.ok(once.endsWith('\n[cut]'), `${tail} at ${into}: ${JSON.stringify(once.slice(-30))}`);
    }
  }
});

test('a cut splits no marker and no character written in two halves (an emoji)', () => {
  for (const unit of ['a@b.co ', '\u{1F600}', 'Call 0412 345 678, ', 'x\u{1F600}']) {
    for (let into = 0; into < 24; into += 1) {
      const sent = scrubbed(`${'.'.repeat(into)}${unit.repeat(READ_LENGTH / unit.length + 64)}`);
      const kept = sent.slice(0, -'\n[cut]'.length);
      assert.ok(sent.endsWith('\n[cut]') && sent.isWellFormed(), `${unit} at ${into}`);
      assert.doesNotMatch(kept, /\[[^\]]*$/, `${unit} at ${into}: ${JSON.stringify(kept.slice(-12))}`);
    }
  }
});

test('a string takes no longer to scrub however long it is past what is read', () => {
  const secondsToScrub = (text) => {
    let least = Infinity;
    for (let i = 0; i < 3; i += 1) {
      const started = performance.now();
      scrubbed(text);
      least = Math.min(least, (performance.now() - started) / 1000);
    }
    return least;
  };
  const long = (size) => 'Failed: a b c '.repeat(size / 14);
  const one = secondsToScrub(long(2 ** 20));
  const sixteen = secondsToScrub(long(2 ** 24));
  assert.ok(sixteen < 3 * one + 0.05, `${one.toFixed(3)}s for a megabyte, ${sixteen.toFixed(3)}s for 16`);
});

test('scrubbing takes time in proportion to the text: four times as much text that defeats a pattern takes less than eight times as long', () => {
  // Texts of about `size` characters. Each would make a pattern re-read the rest of the text from
  // every position it could start at.
  const textsOf = (size) => {
    const long = (unit) => unit.repeat(Math.ceil(size / unit.length));
    return {
      'one long word': long('a'),
      'an email address with no domain': long('a.'),
      'JWT starts': long('-eyJa'),
      'JWT starts in words of their own': long(' a-eyJa'),
      'a JWT header of JWT starts': `${long('eyJa-')}.x`,
      'an address whose domain never ends': `x@${long('a.')}`,
      'a word shaped like dates': long('1990-01-01T'),
      'unclosed quoted values': `token="${long('\\x')}`,
      'a query string that never ends': `${long('?')}\nx`,
      'a bare card number that never ends': `cardNumber=${long('4242 ')}`,
      'digits in groups that never end': long('4242 '),
      'digits in groups of four that hold no card number': long('5432 '),
      'many markers, each before a run of dots and dashes and a word': long('[phone].-.-.x'),
      'a run of dots and dashes after a marker': `[phone]${long('.-')}x=`,
      'many joined addresses': long('jane@x.com+'),
      'joined addresses with no domain after the first': `jane@x.com${long('+a@')}`,
      'account numbers with no value': long('account number '),
      'accounts with no number': long('account '),
      'words that could each start a key of two words': long('Mobile '),
      'a long run of spaces between two words': `phone${long(' ')}x`,
      'a long run of line breaks after a key': `name${long('\n')}x`,
      'many words, each on a line of its own': long('name\n'),
      'a long run of no-break spaces between two words': `phone${long('\u00a0')}x`,
      'many keys that are not sensitive': long('x: '),
      'one long key of many words in camel case': `${long('aB')}=1`,
      'one long key of many words that each hold PIN': `${long('aPin')}=1`,
      'many keys whose words make a PIN': long('userPin=1 '),
      'many mobile numbers that never end': `contactMobile=${long('+61 4 ')}`,
      'many account numbers': long('acct_no=12 3456; '),
      'a token of digits in groups that never ends': `otp=${long('1 ')}x`,
      'many tokens of digits in groups': long('otp=1 2-3x '),
      'many keys of two words that are no key of two words': long('Token refresh: '),
      'a list that never closes': `names=${long('["a", ')}`,
      'lists in lists that never close': `names=${long('[')}`,
      'many lists, each cut off': long('names=[a '),
      'many tokens of lists in lists': long('token=[[[a] '),
      'an object that never closes': `address=${long('{"a":1, ')}`,
      'objects in objects that never close': `token=${long('{')}`,
      'a list of names that never ends': `names=${long('Jane Citizen, ')}`,
      'many lists of names': long('names=a, b; '),
      'quoted names that never end': `names=${long('"a", ')}`,
      'quoted names, each followed by a long run of spaces': long(`names="a"${' '.repeat(1000)}`),
      'a name of brackets that never close': `name=${long('a (')}`,
      'many names, each with a bracket that never closes': long('name=a (b, '),
      'a list of names of brackets that never close': `names=${long('(a, ')}`,
      // Values to the end of the line, and the lines they go on to
      'a value whose line never ends': `name=${long('Jane Citizen, ')}`,
      'many lines, each a key and its value': long('name=Jane Citizen\n'),
      'many keys with nothing after them': long('email:\n'),
      'many keys with nothing after them but a line that goes on': long('email:\n  x\n'),
      'a value that goes on to many indented lines': `names:\n${long('  - Jane Citizen\n')}`,
      'a value that goes on to many lines, each ending with a comma': `names=${long('Jane,\n')}`,
      'a value that goes on to many blank lines': `names=[${long('\n')}`,
      'many keys, each with a blank line before its value': long('password:\n\nx\n'),
      'a key with nothing after it but lines of spaces': `password:${long('\n \t')}`,
      'many keys with nothing after them but lines of spaces': long('password:\n  \n'),
      'a value that goes on past many lines of spaces': `names:\n  - a${long('\n  ')}\n  - b`,
      'a value that goes on to many indented lines after it': `name=a${long('\n  b')}`,
      'many values, each with an indented line after it': long('name=a\n  b\n'),
      'many values, each ending with a comma and a long run of spaces': long(`names=a,${' '.repeat(1000)}\n`),
      'many tokens in a link': `?${long('token=a&')}`,
      'a token in a link that never ends': `token=${long('a')}&`,
      'many tokens followed by no parameter of a link': long('token=a&b '),
      // Keys with indexes and paths, and numbers after a key
      'a key of many indexes': `names${long('[1]')}=a`,
      'a key of many indexes in a dotted path': `names${long('.1')}=a`,
      'a key of many brackets that never close': `name${long('[')}`,
      'many words, each a bracket that never closes': `${long('a[')}=1`,
      'an index that never closes': `name[${long('a')}`,
      'a dotted path that never ends': `${long('a.')}=1`,
      'a dotted path with no separator': long('a.'),
      'a dotted path written from a dot': long('.a'),
      'words each after an ellipsis': long('..a'),
      'many indexes before a dot and no name': long('[0].'),
      'a long run of digits before a dot and a name': `${long('1')}.a`,
      'digits, each before a bracket that never closes': long('1['),
      'an index of digits that never closes': `[${long('1')}`,
      'many JSON paths with no separator': long('$.a '),
      'a key of many indexes with no separator': `names${long('[1]')}`,
      'a run of digits with no letter': long('1'),
      'a run of zeros': long('0'),
      'many short numbers that each start a phone number': long('+1 '),
      'many area codes': long('(1) '),
      'many short numbers glued to a phone word': long('phone1 '),
      'a long number glued to a phone word': `phone${long('1')}`,
      'many PINs glued to their word': long('pin1234\n'),
      'many short numbers glued to a code word': long('verificationcode12 '),
      'many short numbers glued to a security code word': long('cvc1 '),
      'many words before a number that are not keys of a number': long('game 1 '),
      'many words of three before a number': long('a b c 1 '),
      'many words of six before a number': long('a b c d e f 1 '),
      'many words, each with a word in brackets after it': long('a (b) '),
      'words in brackets that never close': `x (${long('b ')}`,
      'many keys of words apart that are no key': long('Name of guest '),
      'many words that each separate a key from its value': long('is was on '),
      'many arrows': long('=>->'),
      'a long run of backslashes after a key': `name${long('\\')}`,
      'many keys in escaped quotes with no value': long('\\"a\\":'),
      'many words in brackets': long('[a]'),
      'many brackets, each before a word': long('[a'),
      'many words, each glued on after a closing bracket': long(']a'),
      'many indexes, each with a word glued on after it': long('[0]a'),
      'many words, each glued on after a closing bracket and before a dot': long(']a.'),
      'many words in backticks': long('`a` '),
      'a key of many indexes written as in a URL, each opened one way and closed the other': `names${long('[1%5D')}=a`,
      'a key of many indexes with spaces in them': `names${long('[ 1 ]')}=a`,
      'a key of many indexes of quoted words': `names${long("['a b']")}=a`,
      'a key of many brackets written as in a URL that never close': `name${long('%5B')}`,
      'many separators written as in a URL': long('a%3D'),
      'many keys, each with a word separating it from its value': long('name is a, '),
      'many words in brackets, each cut off': long('a (b c d '),
      // Indexes and paths that alternate, each a place a key could start
      'a path of many names, each with an index': `a${long('.b[0]')}`,
      'a path of many indexes, each with a name': `a${long('[b].c')}`,
      'a path of many names, each with an index written as in a URL': `a${long('.b%5B0%5D')}`,
      'a key of many indexes of words written as in a URL': `a${long('%5Bb%5D')}`,
      'many indexes with spaces in them, each before a name': `a${long('[ 0 ].b')}`,
      'an index of spaces that never closes': `a[${long(' ')}`,
      'an index of tabs that never closes': `a[${long('\t')}`,
      'an index of no-break spaces that never closes': `names[${long('\u00a0')}`,
      'an index written as in a URL of spaces that never closes': `names%5B${long(' ')}`,
      'an index of spaces that never closes, in a message': `Error a[${long(' ')}`,
      // Shapes written as players and providers write them
      'many private key blocks that never end': long('-----BEGIN X-----'),
      'a private key block of many ends that are not ends': `-----BEGIN X-----${long('-----END')}`,
      'many token parts of a path': long('/token/a'),
      'a token part of a path that never ends': `/token/${long('a')}!`,
      'many long parts of a path': long('/aaaaaaaaaaaaaaaaaaaaaa'),
      'many numbers before words that could name a code': long('1234 is your a b c '),
      'many days and months with no year': long('12 April '),
      'many months and days with no year': long('April 12, '),
      'many days of a month with no year': long('12th of May '),
      'many days and months in numbers with no year': long('14 05 '),
      'many words shaped like an IBAN in lower case': long('ab12 cdef '),
      'an IBAN that never ends': `AB12${long('CDEF')}`,
      'many country codes before a bracket': long('+1 ('),
      'many country codes in brackets': long('(+61) '),
      'a phone number of dots that never ends': long('0412.'),
      'many numbers that start with a country code': long('6141 '),
      'many Stripe keys with no key': long('sk_live_'),
      'many Slack tokens with no token': long('xoxb-'),
      'many rows Postgres failed to write': long('Failing row contains (a)\n'),
      'many secrets glued on to their word': long('password1 '),
      'many keys of two words that end in key': long('a key b '),
      'many words of who is signed in': long('signed in as '),
      "a link's password that never ends": `a://b:${long('c')}`,
      'a run of digits and words, each after a digit': long('1990-01-01Tab'),
      'many links with a password and no host': long('a://:b'),
      'many links with a password and a host': long('a://b:c@d '),
      'a link with a password of many @': `a://b:${long('@c')}`,
      'a link with a password whose host never ends': `a://b:c@${long('d')}`,
      'many emails written as in a URL with no domain': long('a%40'),
      'many emails written as in HTML with no domain': long('a&#64;'),
      'a key of many indexes in quotes written as in a URL that never close': `a${long('%5B%27b')}`,
      // Separators and keys as written in more places
      'many keys before a dash with spaces around it': long('name - '),
      'many words before a bar': long('a | '),
      'many keys of a numbered name with no separator': long('Name #2 '),
      'many words each before a number': long('a 1 '),
      'many words after a quote written as in a URL': long('%22a'),
      'many words after a quote written as in HTML': long('&quot;a'),
      'many words after a quote written as in a JavaScript string': long('\\u0022a'),
      'many words after a bracket written as in a URL': long('%5Ba'),
      'many words before a set with no to': long('a set '),
      'many keys changed to nothing': long('Name changed '),
      'many plural keys with no separator': long('name(s)'),
      'many words with a star': long('a*'),
      'many words before the end of a tag': long('a>'),
      'many words before a separator word at the end of a line': long('a is\n'),
      'many secret words before a short word': long('token ab '),
      'many name words before one capitalised word': long('name Jane '),
      'many name words': long('name '),
      'many secret words before a word of a key': long('password a: '),
      'many keys with a quote that never closes': long('name="a\n'),
      'a key with a quote that never closes over many lines': `name="a${long('\nb')}`,
      'a value that goes on to many numbered items': `names:${long('\n1. a')}`,
      'many addresses, each of two lines': long('address: a\nb\n'),
      'an address over many lines': `address: a${long('\nb')}`,
      'a value that goes on past many backslashes': `names: a${long(' \\\nb')}`,
      'many keys of empty quotes': long('name: ""\n'),
      'many XML elements that never close': long('<name>\n'),
      'an XML element that never closes over many lines': `<name>${long('\nb')}`,
      // Shapes kept out of IDs
      'many phone numbers each before a dash': long('+61412345678-'),
      'many phone numbers glued together by letters': long('0412345678x'),
      'many phone numbers in a run of hex digits': long('ab0412345678'),
      'many phone numbers in UUIDs': long('3af51700-0412-4123-8337-964824792307'),
      'a phone number before a dash and a long run of digits': `x 0412345678-${long('1')}`,
      'a run shaped like many IBANs of hex': long('be12'),
      'many days before what could be a month': long('7-Febc-'),
      // Tokens with the groups of a number after them
      'a token before many groups of digits': `Bearer 1${long(' 1')}`,
      'many tokens each before a group of digits and a word': long('sk-ant-1 1a '),
      // What scrubbing puts in place of a token, and tokens, joined by dots, each a place a key could start
      'many markers of a filtered value joined by dots': long('[Filtered].'),
      'many markers of a filtered value, each before a dot and a word': long('[Filtered].x'),
      'many markers of a filtered value glued on after a word and a dash, each before a dot': long('x-[Filtered].x'),
      'many markers of a cut joined by dots': long('[cut].'),
      'many markers of a Stripe key joined by dots': long('[stripe key].'),
      'many Stripe customer IDs joined by dots': long('cus_N1234567890.'),
      'many Stripe payment method IDs joined by dots': long('pm_abc12345678.'),
      'many Stripe secret keys joined by dots': long('sk_live_abcdef1234567890.'),
      'many Anthropic keys joined by dots': long('sk-ant-abc123.'),
      'many Slack tokens joined by dots': long('xoxb-1234-abcd.'),
      // Markers in brackets and quotes spaced from them
      'many markers, each in brackets spaced from it': long('( [email] ) '),
      'many brackets spaced from each other': long('( '),
      'a marker in brackets before a long run of spaces': `( [email]${long(' ')})`,
      'many markers, each in three brackets': long('((([date]'),
    };
  };
  // Read whole, with no cut, as in an event a text is read up to the length it is cut to
  const secondsToScrub = (text) => {
    const started = performance.now();
    scrubWholeText(text);
    scrubWholeText(text.replace(/[?#][\s\S]*$/, '')); // as a URL is read
    return (performance.now() - started) / 1000;
  };
  const KB = 2 ** 10;
  const once = textsOf(64 * KB);
  const fourTimes = textsOf(256 * KB);
  // Time in proportion to the text takes four times as long; time in proportion to its square,
  // sixteen times
  const isLinear = (one, four) => four < 8 * one + 0.5;
  for (const name of Object.keys(once)) {
    // The least of three tries of each, taken in turn, and of up to three more rounds of them while
    // the times look out of proportion, so a busy machine (other test files run alongside) or a
    // garbage collection slows a try without failing the test, as it can't slow every one
    let [one, four] = [Infinity, Infinity];
    for (let round = 0; round < 4 && !(round > 0 && isLinear(one, four)); round += 1) {
      for (let i = 0; i < 3; i += 1) {
        one = Math.min(one, secondsToScrub(once[name]));
        assert.ok(one < 5, `${name}: ${one.toFixed(2)}s`);
        four = Math.min(four, secondsToScrub(fourTimes[name]));
      }
    }
    assert.ok(isLinear(one, four) && four < 5, `${name}: ${one.toFixed(3)}s, then ${four.toFixed(3)}s for four times the text`);
  }
});

test("a crumb as it is added has its message and a request's or a navigation's URLs scrubbed, and a console line's data left for its event", () => {
  const logged = { arguments: ['guest', { email: 'jane@example.com' }], logger: 'console' };
  const consoleCrumb = scrubAddedBreadcrumb({ category: 'console', message: 'guest jane@example.com', data: logged });
  assert.equal(consoleCrumb.message, 'guest [email]');
  assert.equal(consoleCrumb.data, logged);
  const fetchCrumb = scrubAddedBreadcrumb({ type: 'http', category: 'fetch', data: { method: 'GET', url: '/auth/verify-email?token=abc123def', status_code: 400 } });
  assert.deepEqual(fetchCrumb.data, { method: 'GET', url: '/auth/verify-email', status_code: 400 });
  const navigation = scrubAddedBreadcrumb({ category: 'navigation', data: { from: '/join?email=jane@example.com', to: '/reset-password/abcdefghijklmnopqrstuvwxyz' } });
  assert.deepEqual(navigation.data, { from: '/join', to: '/reset-password/[Filtered]' });
});
