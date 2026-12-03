'use client';
import { AuthCard } from '@/components/auth/AuthCard';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { TextField } from '@/components/ui/TextField';
import api from '@/lib/api';
import { ArrowLeft, KeyRound, Mail, MailCheck } from 'lucide-react';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    try {
      setLoading(true);
      await api.post('/auth/forgot-password', { email });
      setSent(true);
    } catch {
      // the api interceptor already shows the error toast
    } finally {
      setLoading(false);
    }
  };

  if (sent) {
    return (
      <AuthCard
        icon={MailCheck}
        tone="success"
        title="Check your email"
        description="If an account exists for that email, we sent a link to reset the password. The link works once and expires in 1 hour."
      >
        <p className="mb-5 text-center text-xs text-white/45">Nothing arrived? Check your spam folder, or try again in a few minutes.</p>
        <Link href="/login" className="flex items-center justify-center gap-2 text-sm font-medium text-primary hover:underline">
          <ArrowLeft size={15} aria-hidden="true" /> Back to login
        </Link>
      </AuthCard>
    );
  }

  return (
    <AuthCard icon={KeyRound} title="Forgot your password?" description="Enter your email and we will send you a link to choose a new one.">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField label="Email" icon={Mail} type="email" name="email" autoComplete="email" placeholder="Enter your email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <PrimaryButton type="submit" busy={loading} busyLabel="Sending…">Send reset link</PrimaryButton>
      </form>
      <Link href="/login" className="mt-5 flex items-center justify-center gap-2 text-sm font-medium text-white/60 transition-colors hover:text-white">
        <ArrowLeft size={15} aria-hidden="true" /> Back to login
      </Link>
    </AuthCard>
  );
}
