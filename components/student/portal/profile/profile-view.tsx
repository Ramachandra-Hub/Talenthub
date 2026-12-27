'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getClientUser } from '@/lib/client-auth';
import { PortalShell } from '@/components/student/portal/portal-shell';
import { PortalHudCard } from '@/components/student/portal/portal-hud';
import { derivePortalGamification } from '@/components/student/portal/portal-gamification';

const SKILLS = [
  { name: 'Arrays', pct: 72 },
  { name: 'Strings', pct: 40 },
  { name: 'Sorting', pct: 25 },
  { name: 'Linked Lists', pct: 10 },
  { name: 'Trees', pct: 5 },
  { name: 'Graphs', pct: 0 },
  { name: 'Python', pct: 55 },
  { name: 'SQL', pct: 30 },
];

export function ProfileView() {
  const router = useRouter();
  const [name, setName] = useState('Student');
  const [meta, setMeta] = useState({ roll: '', branch: '', year: '' });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const boot = async () => {
      const user = await getClientUser();
      if (!user) {
        router.replace('/auth/login/student');
        return;
      }
      try {
        const hubRes = await fetch('/api/student/hub', { credentials: 'include', cache: 'no-store' });
        if (hubRes.ok) {
          const hub = (await hubRes.json()) as {
            student?: { name?: string; rollNumber?: string; branch?: string | null; year?: string | null };
          };
          if (hub.student?.name) setName(hub.student.name);
          setMeta({
            roll: hub.student?.rollNumber ?? '',
            branch: hub.student?.branch ?? '',
            year: hub.student?.year ?? '',
          });
        }
      } finally {
        setLoading(false);
      }
    };
    void boot();
  }, [router]);

  const g = derivePortalGamification({ rollNumber: meta.roll || name, completedDays: 4 });

  if (loading) {
    return (
      <div className="ex-portal flex min-h-[100dvh] items-center justify-center text-sm text-slate-400">
        Loading profile…
      </div>
    );
  }

  return (
    <PortalShell
      title="PROFILE"
      subtitle="Skill overview and progress — not a social feed."
      studentName={name}
      gamification={g}
      rightPanel={<PortalHudCard gamification={g} studentName={name} />}
    >
      <div className="space-y-5">
        <section className="ex-panel rounded-xl p-5">
          <div className="flex items-center gap-4">
            <span className="flex h-14 w-14 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-400 to-indigo-700 text-lg font-bold text-white">
              {name.slice(0, 1).toUpperCase()}
            </span>
            <div>
              <h2 className="text-xl font-bold text-white">{name}</h2>
              <p className="mt-1 text-[12px] text-slate-400">
                {[meta.roll, meta.branch, meta.year].filter(Boolean).join(' · ') || 'Student'}
              </p>
            </div>
          </div>
        </section>

        <section className="ex-panel rounded-xl p-5">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
            Skill overview
          </p>
          <div className="mt-4 space-y-3">
            {SKILLS.map((s) => (
              <div key={s.name}>
                <div className="mb-1 flex justify-between text-[12px]">
                  <span className="text-slate-200">{s.name}</span>
                  <span className="tabular-nums text-slate-400">{s.pct}%</span>
                </div>
                <div className="ex-progress">
                  <span style={{ width: `${s.pct}%` }} />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="ex-panel rounded-xl p-5">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
            Account
          </p>
          <p className="mt-2 text-[13px] text-slate-400">
            Update your contact details and resume for placement assessments.
          </p>
          <a href="/profile/edit" className="ex-btn-primary mt-4 inline-flex">
            Edit account &amp; resume
          </a>
        </section>

        <section className="ex-panel rounded-xl p-5">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
            Recent activity
          </p>
          <ul className="mt-3 space-y-2 text-[13px] text-slate-300">
            <li className="rounded-md border border-white/10 bg-white/[0.03] px-3 py-2">
              Continued Arrays zone in DSA Arena
            </li>
            <li className="rounded-md border border-white/10 bg-white/[0.03] px-3 py-2">
              Opened Exam Center
            </li>
            <li className="rounded-md border border-white/10 bg-white/[0.03] px-3 py-2">
              Unlocked First Step achievement
            </li>
          </ul>
        </section>
      </div>
    </PortalShell>
  );
}
