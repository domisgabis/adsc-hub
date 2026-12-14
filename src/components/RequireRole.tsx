import type { ReactNode } from 'react';
import { useAuthAndProfile } from '../hooks/useAuthAndProfile';
import type { UserRole } from '../types/database';
import { AccessDenied } from './ui';

/** Strażnik trasy: renderuje dzieci tylko dla ról spełniających warunek. */
export function RequireRole({ allow, children }: { allow: (role: UserRole | null) => boolean; children: ReactNode }) {
  const { profile } = useAuthAndProfile();
  if (!allow(profile?.role ?? null)) return <AccessDenied />;
  return <>{children}</>;
}
