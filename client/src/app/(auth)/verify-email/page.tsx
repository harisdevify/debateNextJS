'use client';
import { AuthCard } from '@/components/auth/AuthCard';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { useAuth } from '@/hooks/useAuth';
import api from '@/lib/api';
import { takeTokenFromUrl } from '@/lib/emailLinkToken';
import { CheckCircle2, Loader2, MailX } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

type Phase = 'checking' | 'done' | 'failed' | 'missing';

export default function VerifyEmailPage() {
  const [phase, setPhase] = useState<Phase>('checking');
  const [message, setMessage] = useState('');
  const { user, retrySession } = useAuth();
  const started = useRef(false);

  useEffect(() => {
    // The link is read once; React may run this effect twice in development.
    if (started.current) return;
    started.current = true;
    const token = takeTokenFromUrl();
    // All state updates happen in promise callbacks, never synchronously in the effect.
    const request = token
      ? api.post<{ message: string }>('/auth/verify-email', { token }, { silent: true })
      : Promise.reject(new Error('missing'));
    request
      .then(async (res) => {
        setMessage(res.data.message);
        setPhase('done');
        await retrySession(); // refresh the profile so the banner disappears
      })
      .catch((error: { message?: string; response?: { data?: { message?: string } } }) => {
        if (!token) return setPhase('missing');
        setMessage(error.response?.data?.message ?? 'We could not confirm your email.');
        setPhase('failed');
      });
  }, [retrySession]);

  if (phase === 'checking') {
    return (
      <AuthCard icon={Loader2} title="Confirming your email…">
        <p role="status" className="text-center text-sm text-white/60">Please wait a moment.</p>
      </AuthCard>
    );
  }

  if (phase === 'done') {
    return (
      <AuthCard icon={CheckCircle2} tone="success" title="Email confirmed" description={`${message} You can now join debates.`}>
        <Link href={user ? '/video' : '/login'} className="block">
          <PrimaryButton type="button">{user ? 'Start a debate' : 'Log in'}</PrimaryButton>
        </Link>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      icon={MailX}
      tone="error"
      title={phase === 'missing' ? 'Link not found' : 'This link did not work'}
      description={
        phase === 'missing'
          ? 'Open the link from your email again, or request a new one.'
          : `${message} Links work once and expire after 24 hours.`
      }
    >
      <Link href={user ? '/profile' : '/login'} className="block">
        <PrimaryButton type="button">{user ? 'Go to profile and resend' : 'Log in to get a new link'}</PrimaryButton>
      </Link>
    </AuthCard>
  );
}
