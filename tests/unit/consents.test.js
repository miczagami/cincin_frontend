/**
 * The consents the app sends, and how it reads the API's consent answers (frontend #73).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { consentErrorOf, agreementConsents, changedPrefs, wantsPush } from '../../src/utils/consents.js';

const VERSIONS = {
  terms: 'terms-2026-12-01', privacy_policy: 'privacy-2026-12-01', marketing_email: 'marketing-email-1', marketing_push: 'marketing-push-1',
};

const refused = (status, data) => ({ response: { status, data } });

test('a 409 consent_required names the documents to agree to', () => {
  const required = [{ type: 'terms', version: 'terms-2026-12-01' }];
  assert.deepEqual(consentErrorOf(refused(409, { error: 'consent_required', details: { required } })), { kind: 'required', required });
});

test('a 409 consent_version_stale says the versions sent are out of date', () => {
  assert.deepEqual(consentErrorOf(refused(409, { error: 'consent_version_stale', details: { required: [] } })), { kind: 'stale', required: [] });
});

test('any other error is not about consent', () => {
  assert.equal(consentErrorOf(refused(409, { error: 'Email already registered' })), null);
  assert.equal(consentErrorOf(refused(400, { error: 'consent_required' })), null);
  assert.equal(consentErrorOf(new Error('Network Error')), null);
  assert.equal(consentErrorOf(undefined), null);
});

test('a consent_required with no list of documents still asks for consent', () => {
  assert.deepEqual(consentErrorOf(refused(409, { error: 'consent_required' })), { kind: 'required', required: [] });
});

test('sign-up agrees to both documents at their current versions, and sends the marketing box either way', () => {
  assert.deepEqual(agreementConsents(VERSIONS, { marketingEmail: false }), [
    { type: 'terms', version: 'terms-2026-12-01', granted: true },
    { type: 'privacy_policy', version: 'privacy-2026-12-01', granted: true },
    { type: 'marketing_email', version: 'marketing-email-1', granted: false },
  ]);
  assert.equal(agreementConsents(VERSIONS, { marketingEmail: true })[2].granted, true);
});

test('agreeing again to changed documents leaves marketing as the player set it', () => {
  assert.deepEqual(agreementConsents(VERSIONS).map(({ type }) => type), ['terms', 'privacy_policy']);
});

test('onboarding sends only the switches the player changed', () => {
  const saved = { notifGameInvites: true, notifMarketingPush: false, notifMarketingEmail: true };
  assert.deepEqual(changedPrefs(saved, { ...saved, notifMarketingPush: true }), { notifMarketingPush: true });
  assert.deepEqual(changedPrefs(saved, { ...saved }), {});
});

test('a switch sent by push being on is what makes the app ask for the phone\'s permission', () => {
  const off = {
    notifGameInvites: false, notifCellarClubActivity: false, notifSeasonReminders: false, notifPalateUpdates: false,
    notifWeeklyDigests: false, notifMarketingPush: false, notifMarketingEmail: true,
  };
  assert.equal(wantsPush(off), false, 'marketing email alone comes by email');
  assert.equal(wantsPush({ ...off, notifGameInvites: true }), true);
  assert.equal(wantsPush({ ...off, notifMarketingPush: true }), true);
});
