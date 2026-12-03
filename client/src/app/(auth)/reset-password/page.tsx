'use client';
import { AuthCard } from '@/components/auth/AuthCard';
import { PrimaryButton } from '@/components/ui/PrimaryButton';
import { TextField } from '@/components/ui/TextField';
import api from '@/lib/api';
import { takeTokenFromUrl } from '@/lib/emailLinkToken';
import { CheckCircle2, Eye, EyeOff, KeyRound, Lock, MailX } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';

type Phase = 'loading' | 'form' | 'done' | 'missing';

export default function ResetPasswordPage() {
  const [phase, setPhase] = useState<Phase>('loading');
  const [token, setToken] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [expired, setExpired] = useState(false);
  const read = useRef(false);

  useEffect(() => {
    // Read once: the token is removed from the address bar right away.
    if (read.current) return;
    read.current = true;
    const found = takeTokenFromUrl();
    void Promise.resolve().then(() => {
      setToken(found);
      setPhase(found ? 'form' : 'missing');
    });
  }, []);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (password.length < 8) return toast.error('Password must be at least 8 characters!');
    if (password !== confirm) return toast.error('The two passwords do not match.');
    try {
      setBusy(true);
      await api.post('/auth/reset-password', { token, password }, { silent: true });
      setPhase('done');
    } catch (error) {
      const data = (error as { response?: { status?: number; data?: { message?: string | string[] } } }).response;
      const raw = data?.data?.message;
      const message = (Array.isArray(raw) ? raw[0] : raw) ?? 'Could not reset the password.';
      if (data?.status === 400 && /invalid or has expired/i.test(message)) setExpired(true);
      else toast.error(message);
    } finally {
      setBusy(false);
    }
  };

  if (phase === 'loading') {
    return <AuthCard icon={KeyRound} title="Reset your password"><p role="status" className="text-center text-sm text-white/60">Loading…</p></AuthCard>;
  }

  if (phase === 'done') {
    return (
      <AuthCard icon={CheckCircle2} tone="success" title="Password changed" description="You were signed out on all devices. Log in with your new password.">
        <Link href="/login" className="block"><PrimaryButton type="button">Go to login</PrimaryButton></Link>
      </AuthCard>
    );
  }

  if (phase === 'missing' || expired) {
    return (
      <AuthCard
        icon={MailX}
        tone="error"
        title={expired ? 'This link has expired' : 'Link not found'}
        description="Reset links work once and expire after 1 hour. Request a new one to continue."
      >
        <Link href="/forgot-password" className="block"><PrimaryButton type="button">Get a new link</PrimaryButton></Link>
      </AuthCard>
    );
  }

  return (
    <AuthCard icon={KeyRound} title="Choose a new password" description="Use at least 8 characters. You will be signed out everywhere after this.">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <TextField
          label="New password" icon={Lock} type={show ? 'text' : 'password'} name="password"
          autoComplete="new-password" placeholder="At least 8 characters" required minLength={8} maxLength={128}
          value={password} onChange={(e) => setPassword(e.target.value)}
          trailing={<button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-white/60 hover:text-primary focus-visible:outline-2 focus-visible:outline-primary">{show ? <EyeOff size={17} /> : <Eye size={17} />}</button>}
        />
        <TextField
          label="Confirm password" icon={Lock} type={show ? 'text' : 'password'} name="confirm"
          autoComplete="new-password" placeholder="Type it again" required minLength={8} maxLength={128}
          value={confirm} onChange={(e) => setConfirm(e.target.value)}
        />
        <PrimaryButton type="submit" busy={busy} busyLabel="Saving…">Change password</PrimaryButton>
      </form>
    </AuthCard>
  );
}
