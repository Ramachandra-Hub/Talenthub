'use client';

import { useCallback, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { ArenaDashboardModel, ArenaMissionType, ArenaZone } from '@/components/dsa/arena/arena-types';
import { ArenaSidebar } from '@/components/dsa/arena/arena-sidebar';
import { ArenaHeader } from '@/components/dsa/arena/arena-header';
import { AdventureMap } from '@/components/dsa/arena/adventure-map';
import { ArenaRightPanel } from '@/components/dsa/arena/arena-right-panel';
import { MissionSection } from '@/components/dsa/arena/mission-section';

type Toast = { message: string; tone: 'info' | 'lock' } | null;

type Props = {
  model: ArenaDashboardModel;
  /** When true, zone navigation shows feedback but does not leave the page */
  previewOnly?: boolean;
};

export function DsaArenaShell({ model, previewOnly = false }: Props) {
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [tab, setTab] = useState<'all' | ArenaMissionType>('all');
  const [toast, setToast] = useState<Toast>(null);
  const [focusZoneId, setFocusZoneId] = useState<string | null>(model.currentZoneId);

  const showToast = useCallback((message: string, tone: 'info' | 'lock' = 'info') => {
    setToast({ message, tone });
    window.setTimeout(() => setToast(null), 2800);
  }, []);

  const onSelectZone = useCallback(
    (zone: ArenaZone) => {
      setFocusZoneId(zone.id);

      if (zone.status === 'locked' || (zone.status === 'boss' && zone.lockReason)) {
        showToast(zone.lockReason ?? `Complete the previous zone to unlock ${zone.title}.`, 'lock');
        return;
      }

      if (zone.id === 'basics') {
        showToast('Basics cleared. Your journey continues in the current zone.', 'info');
        return;
      }

      if (previewOnly) {
        showToast(`${zone.title} selected — scroll to missions below.`, 'info');
        document.getElementById('arena-missions')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }

      if (zone.entryHref) {
        showToast(`Entering ${zone.title}…`, 'info');
        window.setTimeout(() => router.push(zone.entryHref!), 350);
        return;
      }

      if (zone.weekId) {
        showToast(`${zone.title} zone selected. Scroll to missions below.`, 'info');
        document.getElementById('arena-missions')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }

      showToast(zone.lockReason ?? `${zone.title} unlocks in a future season.`, 'lock');
    },
    [previewOnly, router, showToast],
  );

  const displayZoneId = focusZoneId ?? model.currentZoneId;
  const displayTopic =
    model.zones.find((z) => z.id === displayZoneId)?.title ?? model.currentTopicName;

  return (
    <div className="arena-shell relative z-[1] min-h-[100dvh] text-slate-100">
      <div className="arena-shell-mist" aria-hidden />
      <div className="relative z-[1]">
      <ArenaSidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />

          <div className="lg:pl-[196px]">
        <ArenaHeader
          studentName={model.studentName}
          level={model.level}
          onMenu={() => setSidebarOpen(true)}
        />

        <div className="mx-auto grid max-w-[1680px] gap-5 px-3 py-4 sm:gap-6 sm:px-5 xl:grid-cols-[minmax(0,1fr)_292px] xl:px-6">
          <main className="min-w-0 space-y-5 sm:space-y-6">
            <AdventureMap
              zones={model.zones}
              currentZoneId={model.currentZoneId}
              currentTopicName={displayTopic}
              onSelectZone={onSelectZone}
            />

            <div id="arena-missions">
              <MissionSection
                missions={model.missions}
                tab={tab}
                onTabChange={setTab}
                weekTitle={model.currentWeekTitle}
                topicName={model.currentTopicName}
                daysCompleted={model.daysCompleted}
                daysTotal={model.daysTotal}
              />
            </div>
          </main>

          <div className="xl:sticky xl:top-3 xl:self-start xl:max-h-[calc(100dvh-1.5rem)] xl:overflow-y-auto xl:pr-1 arena-right-scroll">
            <ArenaRightPanel model={model} />
          </div>
        </div>
      </div>
      </div>

      {toast ? (
        <div
          role="status"
          className={`fixed bottom-6 left-1/2 z-[60] max-w-sm -translate-x-1/2 rounded-lg border px-4 py-3 text-center text-sm shadow-[0_16px_40px_rgba(0,0,0,0.55)] backdrop-blur-md transition-opacity duration-200 ${
            toast.tone === 'lock'
              ? 'border-amber-500/40 bg-[#1a1208]/95 text-amber-100'
              : 'border-cyan-500/40 bg-[#0a1628]/95 text-cyan-50'
          }`}
        >
          {toast.message}
        </div>
      ) : null}
    </div>
  );
}
