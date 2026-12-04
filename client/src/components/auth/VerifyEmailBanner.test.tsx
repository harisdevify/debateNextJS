import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import VerifyEmailBanner from './VerifyEmailBanner';

const mocks = vi.hoisted(() => ({
  post: vi.fn(),
  auth: { user: null as unknown, loading: false },
  pathname: '/profile',
  success: vi.fn(),
}));
vi.mock('@/lib/api', () => ({ default: { post: mocks.post } }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => mocks.auth }));
vi.mock('next/navigation', () => ({ usePathname: () => mocks.pathname }));
vi.mock('sonner', () => ({ toast: { success: mocks.success, error: vi.fn() } }));

const user = (emailVerifiedAt: string | null) => ({ id: 1, email: 'me@example.test', emailVerifiedAt });
beforeEach(() => {
  mocks.post.mockReset();
  mocks.auth = { user: user(null), loading: false };
  mocks.pathname = '/profile';
});

it('asks an unverified user to confirm their email and resends the link', async () => {
  mocks.post.mockResolvedValue({ data: { message: 'Verification email sent. Please check your inbox.' } });
  render(<VerifyEmailBanner />);
  expect(screen.getByRole('status').textContent).toContain('me@example.test');
  fireEvent.click(screen.getByRole('button', { name: 'Resend email' }));
  await waitFor(() => expect(mocks.post).toHaveBeenCalledWith('/auth/resend-verification', {}));
  await screen.findByRole('button', { name: 'Send again' });
  expect(mocks.success).toHaveBeenCalledWith('Verification email sent. Please check your inbox.');
});

it('stays hidden for verified users, guests, while loading and on the link pages', () => {
  mocks.auth = { user: user('2026-12-03T00:00:00.000Z'), loading: false };
  const { container, rerender } = render(<VerifyEmailBanner />);
  expect(container.innerHTML).toBe('');
  mocks.auth = { user: null, loading: false };
  rerender(<VerifyEmailBanner />);
  expect(container.innerHTML).toBe('');
  mocks.auth = { user: user(null), loading: true };
  rerender(<VerifyEmailBanner />);
  expect(container.innerHTML).toBe('');
  mocks.auth = { user: user(null), loading: false };
  for (const path of ['/verify-email', '/reset-password', '/forgot-password']) {
    mocks.pathname = path;
    rerender(<VerifyEmailBanner />);
    expect(container.innerHTML).toBe('');
  }
});

it('stays hidden when the platform runs with email verification switched off', () => {
  mocks.auth = {
    user: { ...user(null), emailVerificationRequired: false },
    loading: false,
  };
  const { container } = render(<VerifyEmailBanner />);
  expect(container.innerHTML).toBe('');
});
