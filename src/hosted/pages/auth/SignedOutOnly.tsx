import type { ReactNode } from 'react';
import { Navigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { meQuery } from '../../session/me';
import { CheckingSession } from './BootScreens';

/**
 * /signup and /recover are for someone signed out (MUT-368): a signed-in person who opens one goes Home.
 */
export function SignedOutOnly({ children }: { children: ReactNode }) {
  const session = useQuery({ ...meQuery, retryOnMount: false });
  if (session.isPending) return <CheckingSession />;
  if (session.data) return <Navigate to="/" replace />;
  return children;
}
