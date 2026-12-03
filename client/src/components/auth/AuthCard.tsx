import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

/** Centered card used by the email verification and password reset pages. */
export function AuthCard({ icon: Icon, title, description, children, tone = 'default' }: {
  icon: LucideIcon;
  title: string;
  description?: string;
  children?: ReactNode;
  tone?: 'default' | 'success' | 'error';
}) {
  const toneClass =
    tone === 'success' ? 'border-primary/30 bg-primary/10 text-primary'
    : tone === 'error' ? 'border-red-400/30 bg-red-400/10 text-red-300'
    : 'border-primary/20 bg-primary/[0.07] text-primary';
  return (
    <section className="flex min-h-[70dvh] items-center justify-center px-4 py-12 sm:px-6">
      <div className="w-full max-w-md rounded-[24px] border border-white/15 bg-[#111e1a] p-6 text-center shadow-[0_30px_80px_rgba(0,0,0,.32)] sm:p-9">
        <div className={`mx-auto mb-5 flex size-14 items-center justify-center rounded-2xl border ${toneClass}`}>
          <Icon size={26} strokeWidth={1.7} aria-hidden="true" />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-white">{title}</h1>
        {description && <p className="mt-3 text-sm leading-6 text-white/60">{description}</p>}
        {children && <div className="mt-6 text-left">{children}</div>}
      </div>
    </section>
  );
}
