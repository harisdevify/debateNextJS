import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import ForgotPasswordPage from './forgot-password/page';
import ResetPasswordPage from './reset-password/page';
import VerifyEmailPage from './verify-email/page';

const TOKEN = 'abcDEF123_-abcDEF123_-abcDEF123_-abcDEF1234';
const mocks = vi.hoisted(() => ({
  post: vi.fn(),
  retrySession: vi.fn(),
  error: vi.fn(),
  auth: { user: null as unknown },
}));
vi.mock('@/lib/api', () => ({ default: { post: mocks.post } }));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: mocks.auth.user, retrySession: mocks.retrySession }),
}));
vi.mock('sonner', () => ({ toast: { error: mocks.error, success: vi.fn() } }));

beforeEach(() => {
  mocks.post.mockReset();
  mocks.retrySession.mockReset().mockResolvedValue(undefined);
  mocks.auth = { user: null };
});
afterEach(() => window.history.replaceState(null, '', '/'));

const rejection = (status: number, message: string) =>
  Object.assign(new Error(message), { response: { status, data: { message } } });

it('verify-email sends the token from the link and refreshes the profile', async () => {
  window.history.replaceState(null, '', `/verify-email#token=${TOKEN}`);
  mocks.post.mockResolvedValue({ data: { message: 'Your email has been verified.' } });
  render(<VerifyEmailPage />);
  await screen.findByRole('heading', { name: 'Email confirmed' });
  expect(mocks.post).toHaveBeenCalledTimes(1);
  expect(mocks.post).toHaveBeenCalledWith('/auth/verify-email', { token: TOKEN }, { silent: true });
  expect(mocks.retrySession).toHaveBeenCalled();
  expect(window.location.hash).toBe('');
  expect(screen.getByRole('button', { name: 'Log in' })).toBeTruthy();
});

it('verify-email explains an expired link and a missing link', async () => {
  window.history.replaceState(null, '', `/verify-email#token=${TOKEN}`);
  mocks.post.mockRejectedValue(rejection(400, 'This link is invalid or has expired.'));
  const { unmount } = render(<VerifyEmailPage />);
  await screen.findByRole('heading', { name: 'This link did not work' });
  expect(screen.getByText(/invalid or has expired/i)).toBeTruthy();
  unmount();

  mocks.post.mockReset();
  window.history.replaceState(null, '', '/verify-email');
  render(<VerifyEmailPage />);
  await screen.findByRole('heading', { name: 'Link not found' });
  expect(mocks.post).not.toHaveBeenCalled();
});

it('reset-password checks the two passwords match before calling the API', async () => {
  window.history.replaceState(null, '', `/reset-password#token=${TOKEN}`);
  render(<ResetPasswordPage />);
  const password = await screen.findByLabelText('New password');
  fireEvent.change(password, { target: { value: 'a-brand-new-password' } });
  fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'different-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
  expect(mocks.error).toHaveBeenCalledWith('The two passwords do not match.');
  expect(mocks.post).not.toHaveBeenCalled();
});

it('reset-password sends the token and new password, then asks the user to log in', async () => {
  window.history.replaceState(null, '', `/reset-password#token=${TOKEN}`);
  mocks.post.mockResolvedValue({ data: { message: 'Your password has been changed. Please log in.' } });
  render(<ResetPasswordPage />);
  fireEvent.change(await screen.findByLabelText('New password'), { target: { value: 'a-brand-new-password' } });
  fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'a-brand-new-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
  await screen.findByRole('heading', { name: 'Password changed' });
  expect(mocks.post).toHaveBeenCalledWith(
    '/auth/reset-password', { token: TOKEN, password: 'a-brand-new-password' }, { silent: true });
  expect(screen.getByRole('button', { name: 'Go to login' })).toBeTruthy();
});

it('reset-password offers a new link when the old one expired, or none was given', async () => {
  window.history.replaceState(null, '', `/reset-password#token=${TOKEN}`);
  mocks.post.mockRejectedValue(rejection(400, 'This link is invalid or has expired.'));
  const { unmount } = render(<ResetPasswordPage />);
  fireEvent.change(await screen.findByLabelText('New password'), { target: { value: 'a-brand-new-password' } });
  fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'a-brand-new-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
  await screen.findByRole('heading', { name: 'This link has expired' });
  expect(screen.getByRole('button', { name: 'Get a new link' })).toBeTruthy();
  unmount();

  window.history.replaceState(null, '', '/reset-password');
  render(<ResetPasswordPage />);
  await screen.findByRole('heading', { name: 'Link not found' });
});

it('forgot-password shows the same neutral confirmation for any email', async () => {
  mocks.post.mockResolvedValue({ data: { message: 'If an account exists for that email, we sent a link to reset the password.' } });
  render(<ForgotPasswordPage />);
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'someone@example.test' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
  await screen.findByRole('heading', { name: 'Check your email' });
  expect(mocks.post).toHaveBeenCalledWith('/auth/forgot-password', { email: 'someone@example.test' });
  expect(screen.getByText(/If an account exists/)).toBeTruthy();
  await waitFor(() => expect(screen.queryByLabelText('Email')).toBeNull());
});
