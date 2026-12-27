'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Clock, Layers } from 'lucide-react';
import { getClientUser } from '@/lib/client-auth';
import type { PortalExamItem, StudentPortalPayload } from '@/lib/student-portal';
import { PortalShell } from '@/components/student/portal/portal-shell';
import { PortalHudCard, PortalQuickLinks } from '@/components/student/portal/portal-hud';
import { derivePortalGamification } from '@/components/student/portal/portal-gamification';

type PortalResponse = StudentPortalPayload & { studentName?: string | null };

export function ExamCenterView() {
  const router = useRouter();
  const [data, setData] = useState<PortalResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('Student');

  useEffect(() => {
    const boot = async () => {
      const user = await getClientUser();
      if (!user) {
        router.replace('/auth/login/student');
        return;
      }
      try {
        await fetch('/api/student/sync-profile', { method: 'POST', credentials: 'include' }).catch(
          () => null,
        );
        const [hubRes, portalRes] = await Promise.all([
          fetch('/api/student/hub', { credentials: 'include', cache: 'no-store' }),
          fetch('/api/student/portal', { credentials: 'include', cache: 'no-store' }),
        ]);
        if (hubRes.ok) {
          const hub = (await hubRes.json()) as { student?: { name?: string } };
          if (hub.student?.name) setName(hub.student.name);
        }
        if (portalRes.ok) {
          setData((await portalRes.json()) as PortalResponse);
        }
      } finally {
        setLoading(false);
      }
    };
    void boot();
  }, [router]);

  const g = derivePortalGamification({ rollNumber: name, completedDays: 3 });

  if (loading) {
    return (
      <div className="ex-portal flex min-h-[100dvh] items-center justify-center text-sm text-slate-400">
        Loading Exam Center…
      </div>
    );
  }

  const live = data?.live ?? [];
  const upcoming = data?.upcoming ?? [];
  const featured = data?.featured;

  return (
    <PortalShell
      title="EXAM CENTER"
      subtitle="Professional assessments. Placement-ready focus."
      studentName={name}
      gamification={g}
      rightPanel={
        <div className="space-y-3.5">
          <PortalHudCard gamification={g} studentName={name} />
          <div className="ex-panel rounded-lg p-3.5">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
              Assessment tip
            </p>
            <p className="mt-2 text-[12px] leading-relaxed text-slate-300">
              Clarity beats speed. Read once, decide once, then lock your answer.
            </p>
          </div>
          <PortalQuickLinks />
        </div>
      }
    >
      <div className="space-y-5">
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: 'Featured', href: '#featured' },
            { label: 'Live', href: '#live' },
            { label: 'Upcoming', href: '#upcoming' },
            { label: 'Placement Prep', href: '/placement/assessment' },
          ].map((c) => (
            <a
              key={c.label}
              href={c.href}
              className="ex-panel rounded-lg px-4 py-3 text-[13px] font-semibold text-slate-200 transition-colors hover:border-cyan-400/30 hover:text-cyan-100"
            >
              {c.label}
            </a>
          ))}
        </section>

        {featured ? (
          <section id="featured" className="ex-panel overflow-hidden rounded-xl">
            <div className="border-b border-white/10 bg-gradient-to-r from-cyan-500/15 to-transparent px-5 py-3">
              <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-cyan-300">
                Featured exam
              </p>
            </div>
            <ExamCard item={featured} emphasize />
          </section>
        ) : null}

        <ExamList id="live" title="Live now" items={live} empty="No live exams right now." />
        <ExamList
          id="upcoming"
          title="Upcoming"
          items={upcoming}
          empty="Nothing scheduled yet. Check back soon."
        />

        <section className="ex-panel rounded-xl p-5">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
            Practice tracks
          </p>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            {[
              { title: 'DSA Basics Assessment', meta: '25 Q · 45 min', reward: '+100 XP · +50 Coins', href: '/dsa-arena' },
              { title: 'Aptitude Mock', meta: 'Topic-wise', reward: '+80 XP', href: '/exams' },
              { title: 'ElevateX Placement', meta: 'Full battery', reward: '+200 XP', href: '/placement/assessment' },
            ].map((card) => (
              <Link
                key={card.title}
                href={card.href}
                className="rounded-md border border-white/10 bg-white/[0.03] p-4 transition-all duration-200 hover:-translate-y-0.5 hover:border-cyan-400/30"
              >
                <p className="text-[14px] font-semibold text-white">{card.title}</p>
                <p className="mt-1 text-[11px] text-slate-400">{card.meta}</p>
                <p className="mt-2 text-[11px] font-semibold text-amber-300/90">{card.reward}</p>
                <span className="mt-3 inline-flex items-center gap-1 text-[12px] font-semibold text-cyan-300">
                  Start <ArrowRight className="h-3 w-3" />
                </span>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </PortalShell>
  );
}

function ExamList({
  id,
  title,
  items,
  empty,
}: {
  id: string;
  title: string;
  items: PortalExamItem[];
  empty: string;
}) {
  return (
    <section id={id} className="space-y-3">
      <h2 className="text-lg font-semibold text-white">{title}</h2>
      {items.length ? (
        <div className="space-y-3">
          {items.map((item) => (
            <div key={item.id} className="ex-panel rounded-xl overflow-hidden">
              <ExamCard item={item} />
            </div>
          ))}
        </div>
      ) : (
        <p className="ex-panel rounded-lg px-4 py-5 text-[13px] text-slate-500">{empty}</p>
      )}
    </section>
  );
}

function ExamCard({ item, emphasize }: { item: PortalExamItem; emphasize?: boolean }) {
  return (
    <div className={`flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between ${emphasize ? '' : ''}`}>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          {item.badge ? (
            <span className="rounded-sm border border-cyan-400/30 bg-cyan-500/15 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-cyan-100">
              {item.badge}
            </span>
          ) : null}
          <span className="rounded-sm border border-white/10 bg-white/5 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-slate-300">
            {item.kind}
          </span>
        </div>
        <h3 className="mt-2 text-[16px] font-semibold text-white">{item.title}</h3>
        <p className="mt-1 text-[13px] text-slate-400 line-clamp-2">{item.description}</p>
        <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-slate-400">
          {item.duration_minutes ? (
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3" /> {item.duration_minutes} min
            </span>
          ) : null}
          <span className="inline-flex items-center gap-1">
            <Layers className="h-3 w-3" /> {item.source === 'evalora' ? 'ElevateX' : 'Faculty'}
          </span>
        </div>
      </div>
      <Link href={item.href} className="ex-btn-primary shrink-0 self-start sm:self-center">
        {item.kind === 'live' ? 'Enter Exam' : 'View details'} <ArrowRight className="h-3.5 w-3.5" />
      </Link>
    </div>
  );
}
