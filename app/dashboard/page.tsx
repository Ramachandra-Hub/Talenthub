'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import type { User } from '@/lib/types';
import { cn } from '@/lib/utils';
import {
  averageScorePercent,
  formatScorePercentLabel,
  roundScorePercent,
} from '@/lib/format-score';
import {
  getClientDashboardAttempts,
  type DashboardAttemptView,
} from '@/lib/test-attempts';
import { StatCard } from '@/components/ui/stat-card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { getClientUser } from '@/lib/client-auth';

export default function DashboardPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [attempts, setAttempts] = useState<DashboardAttemptView[]>([]);
  const [loading, setLoading] = useState(true);
  const [isAdminUser, setIsAdminUser] = useState(false);

  useEffect(() => {
    const fetchDashboardData = async () => {
      try {
        const authUser = await getClientUser();
        if (!authUser) {
          router.replace('/auth/login/student');
          return;
        }

        const meRes = await fetch('/api/admin/me', { credentials: 'include' });
        if (meRes.ok) {
          const me = (await meRes.json()) as { isAdmin?: boolean };
          if (me.isAdmin) {
            setIsAdminUser(true);
            router.replace('/admin/dashboard');
            return;
          }
        }

        const localAttempts = getClientDashboardAttempts(authUser.id);
        setAttempts(localAttempts);

        const profileRes = await fetch('/api/student/profile', {
          credentials: 'include',
          cache: 'no-store',
        });
        if (profileRes.ok) {
          const json = (await profileRes.json()) as {
            profile?: {
              id?: string;
              email?: string;
              full_name?: string | null;
              phone?: string | null;
              created_at?: string;
              updated_at?: string;
              subscription_status?: User['subscription_status'];
              subscription_end_date?: string | null;
            };
          };
          const profile = json.profile;
          setUser({
            id: profile?.id ?? authUser.id,
            email: profile?.email ?? authUser.email ?? '',
            full_name: profile?.full_name ?? null,
            phone: profile?.phone ?? null,
            subscription_status: profile?.subscription_status ?? 'free',
            subscription_end_date: profile?.subscription_end_date ?? null,
            created_at: profile?.created_at ?? new Date().toISOString(),
            updated_at: profile?.updated_at ?? new Date().toISOString(),
          });
        } else {
          setUser({
            id: authUser.id,
            email: authUser.email ?? '',
            full_name: null,
            phone: null,
            subscription_status: 'free',
            subscription_end_date: null,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          });
        }

        const attemptsRes = await fetch('/api/student/test-attempts', {
          credentials: 'include',
          cache: 'no-store',
        });
        if (attemptsRes.ok) {
          const json = (await attemptsRes.json()) as { attempts?: DashboardAttemptView[] };
          if (Array.isArray(json.attempts)) setAttempts(json.attempts);
        }
      } catch {
        /* Keep the dashboard usable with whatever profile and results already loaded. */
      } finally {
        setLoading(false);
      }
    };

    void fetchDashboardData();
  }, [router]);

  if (loading) {
    return (
      <div className="app-page">
        <div className="max-w-6xl mx-auto px-4 py-8 space-y-6">
          <div className="grid md:grid-cols-4 gap-4">
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
          </div>
          <Skeleton className="h-48" />
          <Skeleton className="h-64" />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <p className="text-muted-foreground">Unable to load user data</p>
      </div>
    );
  }

  const completedAttempts = attempts.filter((a) => a.status === 'completed');
  const averageScore =
    attempts.length > 0
      ? formatScorePercentLabel(averageScorePercent(attempts.map((a) => Number(a.score) || 0)))
      : '0.00';
  const bestScore =
    attempts.length > 0
      ? formatScorePercentLabel(roundScorePercent(Math.max(...attempts.map((a) => Number(a.score) || 0))))
      : '0.00';

  return (
    <div className="app-page">
      <header className="app-page-header">
        <div className="mx-auto max-w-6xl px-4 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-2 min-w-0">
            <span className="app-eyebrow">Student dashboard</span>
            <h1 className="app-title-xl">Welcome back, {user.full_name || user.email}</h1>
            <p className="app-subtitle">
              Track your progress, review past attempts, and prepare for upcoming assessments.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            {!isAdminUser ? (
              <Link href="/home">
                <Button variant="outline">← Home</Button>
              </Link>
            ) : null}
            {isAdminUser ? (
              <Link href="/admin">
                <Button variant="outline">Open admin panel</Button>
              </Link>
            ) : null}
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 py-8">
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          <StatCard label="Tests attempted" value={attempts.length} accent="navy" />
          <StatCard label="Completed" value={completedAttempts.length} accent="blue" />
          <StatCard label="Average score" value={averageScore} accent="emerald" />
          <StatCard label="Best score" value={bestScore} accent="indigo" />
        </div>

        <Card className="p-6 mb-8">
          <div className="flex items-start justify-between gap-3 mb-5">
            <div>
              <h2 className="app-section-title">Profile information</h2>
              <p className="app-muted mt-1">Used for placement tests and the AI interview studio.</p>
            </div>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">Email</p>
              <p className="font-medium text-slate-900 truncate">{user.email}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">Full name</p>
              <p className="font-medium text-slate-900">{user.full_name || 'Not set'}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">Phone</p>
              <p className="font-medium text-slate-900">{user.phone || 'Not set'}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1">Member since</p>
              <p className="font-medium text-slate-900">
                {new Date(user.created_at).toLocaleDateString()}
              </p>
            </div>
          </div>
          <div className="lux-divider mt-6 mb-5" />
          <div className="flex flex-wrap gap-2">
            <Link href="/profile">
              <Button variant="outline">Edit profile</Button>
            </Link>
            <Link href="/exams">
              <Button variant="outline">View examinations</Button>
            </Link>
            <Link href="/ai/interview">
              <Button>AI Interview Studio</Button>
            </Link>
          </div>
        </Card>

        <Card className="p-6">
          <div className="flex items-start justify-between gap-3 mb-5">
            <div>
              <h2 className="app-section-title">Recent test attempts</h2>
              <p className="app-muted mt-1">
                {attempts.length === 0
                  ? 'No attempts yet — start with any module to see results here.'
                  : `${attempts.length} attempt${attempts.length === 1 ? '' : 's'} on record`}
              </p>
            </div>
            {attempts.length > 0 ? (
              <Link href="/exams">
                <Button variant="outline" size="sm">
                  View examinations
                </Button>
              </Link>
            ) : null}
          </div>

          {attempts.length === 0 ? (
            <div className="text-center py-10 rounded-xl border border-dashed border-slate-200 bg-slate-50/40">
              <p className="text-slate-600 mb-4">You haven&apos;t taken any tests yet.</p>
              {!isAdminUser ? (
                <Link href="/exams">
                  <Button>Go to examinations</Button>
                </Link>
              ) : (
                <Link href="/admin/tests">
                  <Button variant="outline">View student test monitoring</Button>
                </Link>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto -mx-2 sm:mx-0">
              <table className="app-table">
                <thead>
                  <tr>
                    <th>Test</th>
                    <th>Score</th>
                    <th>Status</th>
                    <th>Date</th>
                    <th aria-label="actions" />
                  </tr>
                </thead>
                <tbody>
                  {attempts.map((attempt) => {
                    const score = Number(attempt.score) || 0;
                    const passed = score >= 40;
                    const statusLabel = String(attempt.status ?? '').toLowerCase();
                    return (
                      <tr key={attempt.id}>
                        <td className="font-medium text-[#0c2340]">{attempt.test?.name}</td>
                        <td>
                          <span
                            className={cn(
                              'font-semibold tabular-nums',
                              passed ? 'text-emerald-700' : 'text-red-600',
                            )}
                          >
                            {formatScorePercentLabel(attempt.score)}
                          </span>
                        </td>
                        <td>
                          <Badge
                            tone={
                              statusLabel === 'completed'
                                ? 'success'
                                : statusLabel === 'in_progress'
                                  ? 'warning'
                                  : 'neutral'
                            }
                            className="capitalize"
                          >
                            {statusLabel.replace('_', ' ') || 'pending'}
                          </Badge>
                        </td>
                        <td className="text-slate-500 whitespace-nowrap">
                          {new Date(attempt.created_at).toLocaleDateString()}
                        </td>
                        <td>
                          <Link
                            href={`/tests/result/${encodeURIComponent(String(attempt.id))}`}
                            className="text-[#1e3a5f] hover:underline font-semibold"
                          >
                            View →
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
