'use client';

import Link from 'next/link';
import { ArrowRight, Lock, BookOpen, Brain, Code2, Swords, Crown } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ArenaMission, ArenaMissionType } from '@/components/dsa/arena/arena-types';

const TABS: Array<{ id: 'all' | ArenaMissionType; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'learn', label: 'Learn' },
  { id: 'brain_candy', label: 'Brain Candy' },
  { id: 'code', label: 'Code Missions' },
  { id: 'challenge', label: 'Challenges' },
  { id: 'boss', label: 'Boss Fight' },
];

const TYPE_META: Record<
  ArenaMissionType,
  { badge: string; artClass: string; Icon: typeof BookOpen }
> = {
  learn: { badge: 'LEARN', artClass: 'arena-mission-art--learn', Icon: BookOpen },
  brain_candy: { badge: 'BRAIN CANDY', artClass: 'arena-mission-art--brain', Icon: Brain },
  code: { badge: 'CODE MISSION', artClass: 'arena-mission-art--code', Icon: Code2 },
  challenge: { badge: 'CHALLENGE', artClass: 'arena-mission-art--challenge', Icon: Swords },
  boss: { badge: 'BOSS FIGHT', artClass: 'arena-mission-art--boss', Icon: Crown },
};

type Props = {
  missions: ArenaMission[];
  tab: 'all' | ArenaMissionType;
  onTabChange: (tab: 'all' | ArenaMissionType) => void;
  weekTitle: string;
  topicName: string;
  daysCompleted: number;
  daysTotal: number;
};

export function MissionSection({
  missions,
  tab,
  onTabChange,
  weekTitle,
  topicName,
  daysCompleted,
  daysTotal,
}: Props) {
  const filtered = tab === 'all' ? missions : missions.filter((m) => m.type === tab);
  const pct = daysTotal ? Math.round((daysCompleted / daysTotal) * 100) : 0;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-[20px] font-bold tracking-tight text-white">{weekTitle}</h2>
          <p className="mt-1 max-w-xl text-[13px] text-slate-400">
            Master the building blocks. {topicName} power real interview problems.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div
            className="relative flex h-14 w-14 items-center justify-center rounded-full"
            style={{ background: `conic-gradient(#22d3ee ${pct}%, rgba(255,255,255,0.08) 0)` }}
          >
            <div className="flex h-10 w-10 flex-col items-center justify-center rounded-full bg-[#07111d] text-[10px] font-bold leading-tight text-white">
              <span>
                {daysCompleted}/{daysTotal}
              </span>
              <span className="text-[8px] font-medium text-slate-400">Done</span>
            </div>
          </div>
          <span className="text-[12px] font-semibold text-cyan-300">View Learning Path →</span>
        </div>
      </div>

      <div
        className="flex flex-wrap gap-1 border-b border-white/[0.07] pb-px"
        role="tablist"
        aria-label="Mission filters"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => onTabChange(t.id)}
            className={cn(
              'relative -mb-px rounded-t-md px-3.5 py-2 text-[11px] font-semibold tracking-wide transition-colors duration-200',
              tab === t.id
                ? 'text-cyan-100 after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-cyan-400 after:shadow-[0_0_8px_#22d3ee]'
                : 'text-slate-500 hover:text-slate-200',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {filtered.map((mission) => (
          <MissionCard key={mission.id} mission={mission} />
        ))}
        {!filtered.length ? (
          <p className="rounded-lg border border-white/10 bg-white/[0.03] px-4 py-6 text-center text-sm text-slate-500">
            No missions in this category yet.
          </p>
        ) : null}
      </div>
    </section>
  );
}

function MissionCard({ mission }: { mission: ArenaMission }) {
  const meta = TYPE_META[mission.type];
  const locked = mission.status === 'locked';
  const done = mission.status === 'completed';
  const Icon = meta.Icon;

  const body = (
    <article
      className={cn(
        'group relative overflow-hidden rounded-lg border border-white/[0.08] bg-[#0a1420]/85 transition-all duration-200',
        !locked &&
          'hover:-translate-y-0.5 hover:border-cyan-400/25 hover:shadow-[0_14px_36px_rgba(8,145,178,0.14)]',
        locked && 'opacity-75',
      )}
    >
      <div className="relative flex min-h-[108px]">
        <div
          className={cn(
            'arena-mission-art relative hidden w-[132px] shrink-0 sm:block',
            meta.artClass,
          )}
        >
          <div className="absolute inset-0 bg-gradient-to-r from-transparent via-transparent to-[#0a1420]/95" />
          <div className="absolute inset-0 opacity-30 bg-[radial-gradient(circle_at_30%_40%,rgba(255,255,255,0.2),transparent_55%)]" />
          <Icon className="absolute left-1/2 top-1/2 h-8 w-8 -translate-x-1/2 -translate-y-1/2 text-white/60 drop-shadow" />
        </div>

        <div className="relative flex flex-1 flex-col justify-center gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:pr-5">
          <div className="min-w-0 flex-1">
            <span className="inline-flex rounded-sm border border-white/15 bg-black/35 px-2 py-0.5 text-[9px] font-bold uppercase tracking-[0.16em] text-slate-200">
              {meta.badge}
            </span>
            <h3 className="mt-1.5 text-[15px] font-semibold text-white sm:text-[16px]">
              {mission.title}
            </h3>
            <p className="mt-1 text-[13px] leading-relaxed text-slate-400">{mission.description}</p>
            <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
              {mission.xp > 0 ? (
                <span className="font-semibold text-amber-300/90">+{mission.xp} XP</span>
              ) : null}
              {mission.coins > 0 ? (
                <span className="font-semibold text-cyan-300/80">+{mission.coins} Coins</span>
              ) : null}
              {mission.progressLabel ? (
                <span className="text-slate-400">{mission.progressLabel}</span>
              ) : null}
              {locked && mission.lockReason ? (
                <span className="inline-flex items-center gap-1 text-slate-500">
                  <Lock className="h-3 w-3" /> {mission.lockReason}
                </span>
              ) : null}
            </div>
          </div>
          <div className="shrink-0">
            {locked ? (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-white/[0.04] px-3.5 py-2 text-[12px] font-semibold text-slate-500">
                <Lock className="h-3.5 w-3.5" /> Locked
              </span>
            ) : done ? (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-400/30 bg-emerald-500/15 px-3.5 py-2 text-[12px] font-semibold text-emerald-200">
                Review <ArrowRight className="h-3.5 w-3.5" />
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-cyan-400/40 bg-cyan-500/20 px-3.5 py-2 text-[12px] font-semibold text-cyan-100 transition-colors duration-200 group-hover:bg-cyan-500/30">
                Start <ArrowRight className="h-3.5 w-3.5" />
              </span>
            )}
          </div>
        </div>
      </div>
    </article>
  );

  if (!mission.href || locked) return body;
  return (
    <Link
      href={mission.href}
      className="block rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-400"
    >
      {body}
    </Link>
  );
}
