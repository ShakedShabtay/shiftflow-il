'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';

export default function AuthGuard({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const isPublicCheckin = pathname.startsWith('/checkin/');
  const isPublicPage =
    pathname === '/' ||
    pathname === '/login' ||
    pathname === '/signup' ||
    pathname === '/terms' ||
    pathname === '/privacy' ||
    isPublicCheckin;
  const [sessionChecked, setSessionChecked] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  useEffect(() => {
    let active = true;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      setIsAuthenticated(Boolean(session?.user));
      setSessionChecked(true);
    });

    void supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          console.error('Failed to check the Supabase session:', error);
          setIsAuthenticated(false);
        } else {
          setIsAuthenticated(Boolean(data.session?.user));
        }
        setSessionChecked(true);
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.error('Failed to check the Supabase session:', error);
        setIsAuthenticated(false);
        setSessionChecked(true);
      });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!sessionChecked) return;
    if (!isAuthenticated && !isPublicPage) {
      router.replace('/login');
    } else if (isAuthenticated && pathname === '/login') {
      router.replace('/dashboard');
    } else if (isAuthenticated && pathname === '/signup') {
      router.replace('/onboarding');
    }
  }, [sessionChecked, isAuthenticated, pathname, router, isPublicPage]);

  if (
    !isPublicPage &&
    (!sessionChecked ||
      (!isAuthenticated && pathname !== '/login') ||
      (isAuthenticated && pathname === '/login'))
  ) {
    return (
      <div
        className="flex min-h-screen items-center justify-center text-sm text-slate-500"
        dir="rtl"
        role="status"
      >
        בודק התחברות…
      </div>
    );
  }

  return children;
}
