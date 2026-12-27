'use client';

import { DsaArenaShell } from '@/components/dsa/arena/dsa-arena-shell';
import { ARENA_VISUAL_QA_MODEL } from '@/components/dsa/arena/arena-visual-qa-model';

/** Local visual QA only — not under /dsa auth gate. Disabled in production builds. */
export default function ArenaVisualQaPage() {
  if (process.env.NODE_ENV === 'production') {
    return (
      <div className="arena-shell flex min-h-[100dvh] items-center justify-center text-sm text-slate-400">
        Visual QA preview is unavailable in production.
      </div>
    );
  }

  return <DsaArenaShell model={ARENA_VISUAL_QA_MODEL} previewOnly />;
}
