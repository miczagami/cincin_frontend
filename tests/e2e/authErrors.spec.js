/**
 * Sign-up and sign-in say why they were turned away, and keep what the player typed. The screens
 * stay on the page while the server answers: a spinner in their place would come back to an empty
 * form, with the server's answer lost.
 */
import { test, expect } from '@playwright/test';
import { PASSWORD } from './helpers';

test('signing up with an email that already has an account says so, and keeps the form', async ({ page }) => {
  await page.goto('/auth/signup');
  await page.getByPlaceholder('Your name').fill('Second Host');
  await page.getByPlaceholder('you@example.com').fill('host@test.com');
  await page.getByPlaceholder('••••••••').fill(PASSWORD);
  await page.getByRole('button', { name: /create/i }).first().click();

  await expect(page.getByText('Email already registered')).toBeVisible();
  await expect(page).toHaveURL(/\/auth\/signup/);
  await expect(page.getByPlaceholder('you@example.com')).toHaveValue('host@test.com');
  await expect(page.getByPlaceholder('Your name')).toHaveValue('Second Host');
});

test('signing in with the wrong password says so, and keeps the email', async ({ page }) => {
  await page.goto('/auth/login');
  await page.locator('input[type="email"]').fill('host@test.com');
  await page.locator('input[type="password"]').fill('WrongPass9');
  await page.getByRole('button', { name: /sign in/i }).click();

  await expect(page.getByText('Invalid email or password')).toBeVisible();
  await expect(page).toHaveURL(/\/auth\/login/);
  await expect(page.locator('input[type="email"]')).toHaveValue('host@test.com');
});

test('the Create Account button shows it is working while the server answers', async ({ page }) => {
  let answer;
  await page.route('**/api/auth/signup', async (route) => { await new Promise((r) => { answer = r; }); await route.continue(); });
  await page.goto('/auth/signup');
  await page.getByPlaceholder('Your name').fill('Slow Network');
  await page.getByPlaceholder('you@example.com').fill(`slow${Date.now()}@test.com`);
  await page.getByPlaceholder('••••••••').fill(PASSWORD);
  const create = page.getByRole('button', { name: /create/i }).first();
  await create.click();

  await expect(create).toBeDisabled();
  await expect(page.getByPlaceholder('Your name')).toHaveValue('Slow Network');
  answer();
  await expect(page).toHaveURL(/\/auth\/age-verify/);
});
