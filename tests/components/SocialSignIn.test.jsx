// Component tests: npm run test:components
// The Apple and Google buttons of sign-up and login (cincin_frontend#113): each shows only when the
// build offers that provider, and hands the provider's ID token to the backend. The providers'
// scripts are stood in for here; tests/e2e/consent.spec.js runs the flow in a browser.
import { describe, test, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '../../src/i18n';

const provider = vi.hoisted(() => ({
  offered: { apple: false, google: false },
  appleAnswer: null,
  googleCredential: null,
}));
vi.mock('../../src/services/socialSignIn', async (importActual) => ({
  ...(await importActual()),
  offeredProviders: () => provider.offered,
  prepareApple: () => Promise.resolve(),
  signInWithApple: () => Promise.resolve(provider.appleAnswer),
  renderGoogleButton: (element, { onCredential }) => {
    provider.googleCredential = onCredential;
    return Promise.resolve(() => {});
  },
}));

const { default: SocialSignIn } = await import('../../src/components/auth/SocialSignIn');
const { appleDisplayName } = await vi.importActual('../../src/services/socialSignIn');
const { default: useAuthStore } = await import('../../src/context/authStore');

let socialLogin;
beforeEach(() => {
  provider.offered = { apple: false, google: false };
  provider.appleAnswer = null;
  provider.googleCredential = null;
  socialLogin = vi.fn().mockResolvedValue({ success: true, needsConsent: true });
  useAuthStore.setState({ socialLogin, isSubmitting: false });
});

describe('SocialSignIn', () => {
  test('a build that offers neither provider shows no buttons and no "or"', () => {
    const { container } = render(<SocialSignIn onResult={() => {}} />);
    expect(container.innerHTML).toBe('');
  });

  test('a build that offers only Google shows no Apple button', () => {
    provider.offered = { apple: false, google: true };
    render(<SocialSignIn onResult={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Continue with Apple' })).toBeNull();
    expect(screen.getByText('or')).toBeTruthy();
  });

  test("Apple's ID token and the name Apple gives go to the backend, and the page gets the result", async () => {
    provider.offered = { apple: true, google: false };
    provider.appleAnswer = { token: 'apple-id-token', displayName: 'Ada Lovelace' };
    const onResult = vi.fn();
    render(<SocialSignIn onResult={onResult} />);

    const apple = screen.getByRole('button', { name: 'Continue with Apple' });
    await waitFor(() => expect(apple.disabled).toBe(false));
    fireEvent.click(apple);

    await waitFor(() => expect(onResult).toHaveBeenCalledWith({ success: true, needsConsent: true }, 'Apple'));
    expect(socialLogin).toHaveBeenCalledWith('apple', 'apple-id-token', 'Ada Lovelace');
  });

  test('closing Apple\'s popup is not an error: nothing goes to the backend', async () => {
    provider.offered = { apple: true, google: false };
    const onResult = vi.fn();
    render(<SocialSignIn onResult={onResult} />);

    const apple = screen.getByRole('button', { name: 'Continue with Apple' });
    await waitFor(() => expect(apple.disabled).toBe(false));
    fireEvent.click(apple);

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(socialLogin).not.toHaveBeenCalled();
    expect(onResult).not.toHaveBeenCalled();
  });

  test("Google's ID token goes to the backend when the player picks their account", async () => {
    provider.offered = { apple: false, google: true };
    const onResult = vi.fn();
    render(<SocialSignIn onResult={onResult} />);

    await waitFor(() => expect(provider.googleCredential).toBeTypeOf('function'));
    provider.googleCredential('google-id-token');

    await waitFor(() => expect(onResult).toHaveBeenCalledWith({ success: true, needsConsent: true }, 'Google'));
    expect(socialLogin).toHaveBeenCalledWith('google', 'google-id-token', undefined);
  });
});

describe('appleDisplayName', () => {
  test("joins the first and last name Apple gives, trimmed", () => {
    expect(appleDisplayName({ name: { firstName: ' Ada ', lastName: 'Lovelace' } })).toBe('Ada Lovelace');
    expect(appleDisplayName({ name: { firstName: 'Ada' } })).toBe('Ada');
  });

  test('is undefined when Apple gives no name (every sign-in after the first)', () => {
    expect(appleDisplayName(undefined)).toBeUndefined();
    expect(appleDisplayName({ name: { firstName: '', lastName: ' ' } })).toBeUndefined();
  });

  test('keeps to the 50 characters the backend takes', () => {
    expect(appleDisplayName({ name: { firstName: 'A'.repeat(40), lastName: 'B'.repeat(40) } })).toHaveLength(50);
  });
});
