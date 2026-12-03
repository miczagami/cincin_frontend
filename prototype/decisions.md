# Decisions after clicking through the #9 / #28 prototype

Prototype: `index.html` in this folder. Open it in a browser and use the top bar to jump to a screen, the A/B buttons (or `V`) to flip variants, and ← / → to step through the screens. "What we store" shows the records the backend would keep, and its "API calls" tab shows the calls each step would make. The URL hash keeps the screen and the variants, so you can share a link to a state.

Every wording tagged **[LEGAL CHECK]** needs a lawyer to sign it off. The questions for that lawyer are in `research/australian-launch-legal.md` › "Questions for a lawyer" on `claude/sharp-gauss-5tdzpq`.

Today's backend, which several decisions change: `User` has `ageVerified`, `ageVerifiedAt`, `ageVerifyRef`, `ageVerifyRegion`, `dateOfBirth` and the `notif*` booleans (`notifEmail` and `notifPush` default to **true**). Nothing records consent. `/age-verify/status` returns only `verified: true|false`. `requireAgeVerified` already blocks games, scan, clubs and bottles.

---

## Sign-up (#28)

### 1. How do players accept the Terms and the Privacy Policy? (screen `signup`, A/B)
- **A: ticks on the sign-up form.** Two separate ticks above the Apple/Google buttons, plus the marketing tick. Nothing works until both are ticked. It's the shortest path for email sign-up, but the Apple and Google buttons look broken until the boxes are ticked.
- **B: a separate "Two quick things" step** after the form or after Apple/Google. Each document gets a 3-line summary, a "Read in full" link and its own tick. It costs one more tap, but email, Apple and Google all go through the same step.
- C: clickwrap, where a single "Agree and create account" button names both documents. This is the least friction, but it is not *separate* acceptance, which #28 asks for.

**Recommendation: B.** Apple and Google sign-up return without passing our form, so a step after them is the only place every path collects the same consent. The summaries also make the Privacy Policy's overseas and ID-check points visible.
Sub-decision for the lawyer: should the Privacy Policy be **"agree to"** or **"I've read"**? A privacy policy is a notice, not a contract. The prototype uses "I've read".

**Backend (either A or B):**
- A new append-only `ConsentRecord` table: `id, userId, type (terms | privacy_policy | marketing_email | marketing_push | biometric_id_check), version, granted, source, wording?, ip, userAgent, createdAt`.
- `POST /auth/register` and the social-login endpoint accept `consents[]`, and the server refuses to create the account if `terms` or `privacy_policy` is missing.
- Keep a current snapshot on `User` (`termsVersion`, `privacyVersion`) so a version bump can force re-acceptance: middleware returns `409 consent_required`, and the app shows the agreement step again.
- Versions are strings such as `terms-2026-12-01`, and the matching documents must stay published on playcincin.com.

### 2. Where does the marketing-email opt-in live?
- **A: an unticked box at sign-up, mirrored in onboarding and Settings.** This is what the prototype does.
- B: only on the notifications screen, which shortens sign-up.
- C: only in Settings, which means almost nobody opts in.

**Recommendation: A**, as the legal research's checklist suggests (an unticked box at sign-up with a stored record). Store a record **even when the box is left unticked** (`granted:false`). That proves the box was offered unticked, at almost no cost.
**Backend:**
- New `notifMarketingEmail Boolean @default(false)`, kept separate from `notifEmail`. Today `notifEmail` defaults to true and must never cover marketing.
- SendGrid suppression groups for marketing.
- A tokenised one-click unsubscribe endpoint that needs no login. It sets the flag and writes a `ConsentRecord` with `granted:false, source:'unsubscribe_link'`, so an unsubscribe is honoured well within 5 business days.

## Notifications (#28)

### 3. What does onboarding look like? (screen `notifs`, A/B)
- **A: a detailed list in two groups.** "Games and clubs" (invites and club activity on) and "Offers and news" (push and email marketing as separate switches, both off).
- **B: two switches.** "Invites and game activity" and "News and offers". The second turns on push and email marketing together.

**Recommendation: A.** Consent for marketing email has to be specific and provable. One switch that covers two channels mixes an unclear rule (push) with a clear one (email), so keep the two channels apart. If B's brevity matters, use B's look but split "News and offers" into two switches.
**Backend:**
- New `notifMarketingPush Boolean @default(false)`.
- Tag each notification type in the push and email senders as `service` or `marketing`, and check the matching preference before sending.
- Write a `ConsentRecord` whenever a marketing preference changes, from onboarding or from Settings.
- Account, security, age-check and billing messages stay "always on".

### 4. When does the app ask for the phone's notification permission?
- **A: when the player taps Next on the notifications screen, and only if a push switch is on.** This is what the prototype does.
- B: the first time an invite arrives or a game starts.
- C: on the waiting screen, framed as "we'll tell you when your check is done".

**Recommendation: A, plus C** when the player opens notifications from the waiting screen. "Tell me when I'm verified" is the strongest reason to say yes.
**Backend:** none. `PushToken` already exists. Store `osPushPermission` for analytics, if you want it.

## Age check (#9 + #28)

### 5. Are the intro and the biometric consent one screen or two? (screen `av-intro` / `av-consent`, A/B)
- **A: one screen.** The intro, the consent detail and the tick sit together, with one tap less.
- **B: two screens.** A light intro ("2 minutes, ID + selfie"), then a dedicated consent screen.

**Recommendation: B.** Consent to sensitive information should be express and specific, and not bundled with other text. A dedicated screen makes that obvious and gives the record a clear `source`.
**Backend:**
- A `ConsentRecord` of type `biometric_id_check` (with version, provider and region).
- `/age-verify/initiate` refuses to start without a granted biometric consent for the current version. Enforce this on the server, not only in the app.
- Sub-decision: re-ask on every retry (what the prototype does) or once per verification? I recommend **once per verification, valid for 30 days**, with a one-line reminder on each retry.

### 6. What happens after "Not now" on consent? (screen `av-consent-no`)
- **A: keep the unverified account indefinitely.**
- **B: keep it for 90 days, send one reminder, then delete it.**
- C: delete it straight away.

**Recommendation: B.** APP 11 says not to keep data that has no use, and a single reminder recovers players who drop off. Whether a "finish your check" email counts as transactional needs a **[LEGAL CHECK]**.
**Backend:** a scheduled purge job for accounts that have been unverified for 90 days, and a reminder job.

### 7. What can the player do while the check is pending? (screen `av-pending`, A/B)
- **A: waiting room.** Play, scan and clubs are locked. The player can set up notifications, see how a game works, or edit their profile.
- **B: look around.** The home screen in preview, a demo round with a sample bottle, and locked tabs.
- C: allow real solo play or scanning before the result.

**Recommendation: A.** The ABAC research says the whole app should be age-restricted. B shows alcohol content to someone whose age is unconfirmed, which needs a **[LEGAL CHECK]**. C contradicts `requireAgeVerified`. Most checks finish in under a minute, so the wait is usually short.
**Backend:**
- A: none beyond the status work (decision 9).
- B: a client-only demo or a public demo endpoint.
- C: relax `requireAgeVerified` on solo routes. I advise against this.
- All three need **result notifications**: a socket event `age_verify:updated` to the user's room, polling `/status` as the fallback (2 s → 5 s → 10 s), and a transactional push and email when the result arrives.

### 8. How many automated attempts?
- **A: 3 attempts**, then manual review only. This is what the prototype does.
- B: 5 attempts.
- C: unlimited attempts, with a 24-hour cooldown after each decline.

**Recommendation: A.** Each attempt is a billed Onfido check. SDK errors, offline failures and exits do **not** count.
**Backend:**
- `/initiate` enforces the limit (`429` with `attemptsLeft:0`).
- Reuse one Onfido applicant per user (new column `onfidoApplicantId`).
- Resume an abandoned Studio workflow run instead of creating a new one.

### 9. How are verification outcomes stored? (prerequisite for every outcome screen)
- **A: columns on `User`** (`ageVerifyStatus`, `ageVerifyReason`, `ageVerifyAttempts`, `ageVerifyDecidedAt`).
- **B: an `AgeVerificationAttempt` table**, one row per attempt (`workflowRunId, status, reason, startedAt, captureCompletedAt, decidedAt, decidedBy: automated|manual`), plus a status snapshot on `User`.

**Recommendation: B.** The manual review path needs to point at a specific attempt, the automated-decision disclosure benefits from a history, and the attempt limit is a count of rows.
**Backend:**
- Switch to a Studio workflow and act on the `workflow_run.completed` webhook. Persist `approved`, `declined` (with a reason), `review`, `abandoned` and `error`.
- Keep our own age ≥ 18 calculation from the date of birth, and map an approved check with an under-18 date of birth to `underage`.
- `/status` returns `{ status, reason, attemptsLeft, reviewRequest }`.

### 10. How prominent is manual review on a decline? (screen `av-declined`, A/B)
- **A: "Try again" first, with review as a link.** Review becomes the main button once the tries run out.
- **B: two equal cards**, "Try again" and "Ask a person".

**Recommendation: B.** The legal research reads the automated pass/fail as an automated decision that significantly affects the player, and it calls for a manual review path. A path of equal weight is easier to defend than a link, and the extra review requests are a small cost before launch. Choose A only if review volume worries you.

### 11. How does manual review work? (screens `av-appeal`, `av-appeal-sent`)
- **A: a request form**, then an admin queue in the backend, with a person checking the attempt in the Onfido dashboard.
- B: a request form that sends an email to the support inbox, with no tracking.
- C: Onfido's own manual review service, if it is offered.

**Recommendation: A, kept small.** Store requests so you can prove the review path exists and meet a reply time (the prototype says 5 business days **[LEGAL CHECK]**).
**Backend:**
- An `AgeReviewRequest` table: `ref, userId, attemptId, reason, note, status (open|approved|upheld), decidedBy, decidedAt, replyBy`.
- `POST /age-verify/review-requests` for the player, and an admin endpoint to resolve a request. Resolving sets the user verified with `decidedBy: manual`.
- An email to the player when the request is resolved. If the decision is upheld, the email includes the OAIC complaint route.

### 12. What happens on an under-18 result? (screen `av-underage`, A/B)
- **A: close the account and delete it now.** Keep only a hashed-email blocklist entry for N months.
- **B: lock the account, allow 30 days to ask for a review, then delete it.**
- C: lock the account and keep it until the player turns 18.

**Recommendation: B.** It keeps a review path for a misread date of birth, which matters given the automated-decision rule, and it deletes quickly.
**Backend:**
- `lockedAt` and `scheduledDeletionAt` on `User`, and a deletion job that also deletes the Onfido applicant.
- An optional `SignupBlocklist(emailHash, until)` table.

### 13. What does CinCin keep after approval?
- **A: the verified flag, the date checked and the full date of birth.** This is what the backend stores today and what the prototype copy says.
- B: the verified flag, the date checked and the birth year.
- C: the verified flag and the date checked only.

**Recommendation: C**, unless the date of birth has a use. APP 3 limits collection to what's necessary, and a move into a region with a different drinking age (the US, at 21) can trigger a new check. If you choose C, the consent and approved copy change to "CinCin keeps only the result".
**Backend:** stop writing `dateOfBirth`, and keep the date-of-birth arithmetic in memory in the webhook.

---

## Facts the copy needs before it is final (not owner choices, but they block the [LEGAL CHECK] tags)
- **Onfido region:** EU by default, and there is no Australian region. This sets "Processed in the EU (Ireland)".
- **Onfido retention:** the "[N] days" figure in four places.
- **Final document versions and URLs** for the Terms and the Privacy Policy (both 404 today).
- **Reply time for manual review**, and who does the reviewing.
