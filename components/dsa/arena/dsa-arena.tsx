'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { getClientUser } from '@/lib/client-auth';
import { adaptDsaDashboardToArena, type ApiDashboard } from '@/components/dsa/arena/arena-data';
import type { ArenaDashboardModel } from '@/components/dsa/arena/arena-types';
import { DsaArenaShell } from '@/components/dsa/arena/dsa-arena-shell';

export function DsaArena() {
  const router = useRouter();
  const [model, setModel] = useState<ArenaDashboardModel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const boot = async () => {
      const user = await getClientUser();
      if (!user) {
        router.replace('/auth/login/student');
        return;
      }

      try {
        const [dashRes, hubRes] = await Promise.all([
          fetch('/api/student/dsa/dashboard', { credentials: 'include', cache: 'no-store' }),
          fetch('/api/student/hub', { credentials: 'include', cache: 'no-store' }),
        ]);

        const dashJson = (await dashRes.json()) as ApiDashboard & { error?: string };
        if (!dashRes.ok) {
          setError(
            dashJson.error ??
              (dashRes.status === 403
                ? 'DSA is not assigned to your roll number.'
                : 'Could not load Adventure Map'),
          );
          return;
        }

        let student: { name?: string; rollNumber?: string } | null = null;
        if (hubRes.ok) {
          const hubJson = (await hubRes.json()) as {
            student?: { name?: string; rollNumber?: string };
          };
          student = hubJson.student ?? null;
        }

        setModel(adaptDsaDashboardToArena({ dashboard: dashJson, student }));
      } catch {
        setError('Adventure Map is offline. Try again in a moment.');
      } finally {
        setLoading(false);
      }
    };
    void boot();
  }, [router]);

  if (loading) {
    return (
      <div className="arena-shell flex min-h-[100dvh] items-center justify-center">
        <div className="text-center">
          <div className="mx-auto h-10 w-10 animate-pulse rounded-full border-2 border-cyan-400/40 border-t-cyan-300" />
          <p className="mt-4 text-sm text-slate-400">Loading your adventure map…</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="arena-shell flex min-h-[100dvh] items-center justify-center px-4">
        <div className="w-full max-w-md rounded-xl border border-rose-500/30 bg-[#0a1424]/90 p-6 text-center backdrop-blur-md">
          <p className="text-lg font-semibold text-white">Adventure Map locked</p>
          <p className="mt-2 text-sm text-slate-400">{error}</p>
          <button
            type="button"
            className="mt-5 rounded-md border border-cyan-400/40 bg-cyan-500/15 px-5 py-2 text-sm font-semibold text-cyan-100 hover:bg-cyan-500/25"
            onClick={() => window.location.reload()}
          >
            Retry
          </button>
          <Link href="/home" className="mt-3 block text-sm text-slate-400 hover:text-cyan-300">
            Back to foyer
          </Link>
        </div>
      </div>
    );
  }

  if (!model) return null;
  return <DsaArenaShell model={model} />;
}
