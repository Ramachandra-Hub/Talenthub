'use client';

import Link from 'next/link';
import { Flame, Coins, Trophy, ArrowRight, Zap, Shield } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { ArenaAchievement, ArenaDashboardModel } from '@/components/dsa/arena/arena-types';

function XpBar({ xp, xpToNext }: { xp: number; xpToNext: number }) {
  const pct = Math.min(100, Math.round((xp / xpToNext) * 100));
  return (
    <div className="mt-2.5 h-1.5 overflow-hidden rounded-sm bg-black/40">
      <div
        className="h-full rounded-sm bg-gradient-to-r from-cyan-400 via-sky-400 to-blue-500 transition-all duration-500 shadow-[0_0_10px_rgba(34,211,238,0.45)]"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

function AchievementRow({ item }: { item: ArenaAchievement }) {
  const tone =
    item.tone === 'green'
      ? 'border-emerald-400/25 bg-emerald-500/10'
      : item.tone === 'blue'
        ? 'border-cyan-400/25 bg-cyan-500/10'
        : item.tone === 'orange'
          ? 'border-orange-400/25 bg-orange-500/10'
          : 'border-violet-400/25 bg-violet-500/10';
  const gem =
    item.tone === 'green'
      ? 'from-emerald-300 to-emerald-700'
      : item.tone === 'blue'
        ? 'from-cyan-300 to-blue-700'
        : item.tone === 'orange'
          ? 'from-amber-300 to-orange-700'
          : 'from-violet-300 to-purple-800';

  return (
    <div
      className={cn(
        'flex items-start gap-2.5 rounded-md border px-2.5 py-2',
        tone,
        !item.unlocked && 'opacity-35 grayscale',
      )}
    >
      <span
        className={cn(
          'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-gradient-to-br text-[10px] font-bold text-white shadow-inner',
          gem,
        )}
      >
        <Shield className="h-3.5 w-3.5" />
      </span>
      <div>
        <p className="text-[12px] font-semibold text-white leading-tight">{item.title}</p>
        <p className="mt-0.5 text-[10px] leading-snug text-slate-400">{item.description}</p>
      </div>
    </div>
  );
}

export function ArenaRightPanel({ model }: { model: ArenaDashboardModel }) {
  const first = model.studentName.split(/\s+/)[0] || 'Student';
  const questPct = Math.round((model.dailyQuest.progress / model.dailyQuest.total) * 100);

  return (
    <aside className="space-y-3.5">
      <div className="arena-panel rounded-lg p-3.5">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-md bg-gradient-to-br from-cyan-400 to-indigo-700 text-sm font-bold text-white shadow-[0_0_16px_rgba(34,211,238,0.35)]">
            {first.slice(0, 1).toUpperCase()}
          </span>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-cyan-300/90">
              Level {model.level}
            </p>
            <p className="text-[14px] font-semibold text-white leading-tight">{model.studentName}</p>
          </div>
        </div>
        <div className="mt-3 flex items-end justify-between gap-2">
          <p className="text-[10px] uppercase tracking-wider text-slate-400">Progress</p>
          <p className="text-[11px] font-semibold tabular-nums text-slate-200">
            {model.xp} <span className="text-slate-500">/</span> {model.xpToNext} XP
          </p>
        </div>
        <XpBar xp={model.xp} xpToNext={model.xpToNext} />
      </div>

      <div className="grid grid-cols-3 gap-2">
        {[
          { icon: Flame, label: 'Day Streak', value: model.streak, ring: 'border-orange-400/30 bg-orange-500/10 text-orange-300' },
          { icon: Coins, label: 'Coins', value: model.coins, ring: 'border-amber-400/30 bg-amber-500/10 text-amber-300' },
          { icon: Trophy, label: 'Badges', value: model.badges, ring: 'border-cyan-400/30 bg-cyan-500/10 text-cyan-300' },
        ].map((stat) => (
          <div
            key={stat.label}
            className={cn('rounded-md border px-1.5 py-2.5 text-center', stat.ring)}
          >
            <stat.icon className="mx-auto h-3.5 w-3.5" />
            <p className="mt-1.5 text-[13px] font-bold tabular-nums text-white">{stat.value}</p>
            <p className="text-[9px] text-slate-400 leading-tight">{stat.label}</p>
          </div>
        ))}
      </div>

      <div className="arena-panel rounded-lg px-3.5 py-3">
        <p className="font-[family-name:var(--font-hub-display),Georgia,serif] text-[13px] italic leading-relaxed text-slate-200/95 whitespace-pre-line">
          {model.quote}
        </p>
      </div>

      <div className="rounded-lg border border-amber-500/25 bg-gradient-to-br from-amber-500/[0.12] via-[#0a1424]/90 to-[#0a1424] p-3.5 shadow-[0_0_24px_rgba(245,158,11,0.08)]">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-amber-200/90">
            Today&apos;s Quest
          </p>
          <Zap className="h-3.5 w-3.5 text-amber-300" />
        </div>
        <p className="mt-2 text-[13px] font-semibold text-white">{model.dailyQuest.title}</p>
        <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
          <span>
            {model.dailyQuest.progress} / {model.dailyQuest.total}
          </span>
          <span className="font-semibold text-amber-200/85">
            +{model.dailyQuest.xpReward} XP · +{model.dailyQuest.coinsReward} Coins
          </span>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-sm bg-black/35">
          <div
            className="h-full rounded-sm bg-amber-400 transition-all duration-500"
            style={{ width: `${questPct}%` }}
          />
        </div>
      </div>

      <div className="arena-panel rounded-lg p-3.5">
        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">Weekly Progress</p>
        <p className="mt-2 text-[13px] font-semibold text-white">{model.currentWeekTitle}</p>
        <div className="mt-3 flex items-center gap-3">
          <div
            className="relative flex h-[52px] w-[52px] items-center justify-center rounded-full"
            style={{
              background: `conic-gradient(#22d3ee ${model.weekProgressPercent}%, rgba(255,255,255,0.08) 0)`,
            }}
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#07111d] text-[11px] font-bold text-white">
              {model.weekProgressPercent}%
            </div>
          </div>
          <p className="text-[12px] text-slate-400 leading-snug">
            {model.daysCompleted}/{model.daysTotal} days cleared
          </p>
        </div>
      </div>

      <div className="arena-panel rounded-lg p-3.5 space-y-2">
        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
          Recent Achievements
        </p>
        {model.achievements.map((a) => (
          <AchievementRow key={a.id} item={a} />
        ))}
      </div>

      <Link
        href="/dsa/history"
        className="group flex items-center justify-between rounded-lg border border-cyan-500/20 bg-gradient-to-r from-cyan-500/[0.08] to-indigo-900/25 p-3.5 transition-all duration-200 hover:border-cyan-400/35 hover:shadow-[0_0_24px_rgba(34,211,238,0.1)]"
      >
        <div>
          <p className="text-[13px] font-semibold text-white">Compete with Friends</p>
          <p className="mt-1 text-[11px] text-slate-400 leading-snug">
            Climb the leaderboard and show your skills!
          </p>
          <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-cyan-300">
            View Leaderboard
            <ArrowRight className="h-3 w-3 transition-transform duration-200 group-hover:translate-x-0.5" />
          </span>
        </div>
        <Trophy className="h-8 w-8 text-amber-300/75" />
      </Link>
    </aside>
  );
}
