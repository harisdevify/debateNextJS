'use client';
import api from '@/lib/api';
import { MailWarning } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { useAuth } from '@/hooks/useAuth';

// These pages deal with the email link themselves.
const HIDDEN_ON = ['/verify-email', '/reset-password', '/forgot-password'];

export default function VerifyEmailBanner() {
  const { user, loading } = useAuth();
  const pathname = usePathname();
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  if (
    loading ||
    !user ||
    user.emailVerifiedAt ||
    user.emailVerificationRequired === false ||
    HIDDEN_ON.includes(pathname)
  ) {
    return null;
  }

  const resend = async () => {
    try {
      setSending(true);
      const res = await api.post<{ message: string }>('/auth/resend-verification', {});
      toast.success(res.data.message);
      setSent(true);
    } catch {
      // the api interceptor already shows the error toast
    } finally {
      setSending(false);
    }
  };

  return (
    <div role="status" className="border-b border-amber-300/20 bg-amber-300/10 px-4 py-2.5 text-sm text-amber-100">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-center">
        <span className="inline-flex items-center gap-2">
          <MailWarning size={16} aria-hidden="true" />
          Confirm your email to join debates. We sent a link to <strong className="font-semibold">{user.email}</strong>.
        </span>
        <button
          type="button"
          onClick={resend}
          disabled={sending}
          className="rounded-md border border-amber-200/30 px-2.5 py-1 text-xs font-semibold text-amber-50 transition-colors hover:bg-amber-200/10 focus-visible:outline-2 focus-visible:outline-amber-200 disabled:opacity-60"
        >
          {sending ? 'Sending…' : sent ? 'Send again' : 'Resend email'}
        </button>
      </div>
    </div>
  );
}
