'use client';

import { Suspense, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { MissionResult, type MissionResultData } from '@/components/student/portal/coding/mission-result';

function MissionResultVisualQaInner() {
  const search = useSearchParams();
  const modeParam = search.get('mode');
  const mode = modeParam === 'fail' ? 'fail' : modeParam === 'compile' ? 'compile' : 'pass';

  const [open, setOpen] = useState(true);
  const [active, setActive] = useState<'pass' | 'fail' | 'compile'>(mode);

  const result: MissionResultData = useMemo(() => {
    if (active === 'pass') {
      return {
        problemId: 'p1',
        problemTitle: 'Two Sum',
        passed: 3,
        total: 3,
        status: 'passed',
        compileOk: true,
        scorePercent: 100,
        language: 'java',
        publicResults: [{ passed: true }, { passed: true }, { passed: true }],
      };
    }
    if (active === 'compile') {
      return {
        problemId: 'p1',
        problemTitle: 'Two Sum',
        passed: 0,
        total: 3,
        status: 'failed',
        compileOk: false,
        scorePercent: 0,
        language: 'java',
        publicResults: [{ passed: false, stderr: 'error: cannot find symbol' }],
      };
    }
    return {
      problemId: 'p1',
      problemTitle: 'Two Sum',
      passed: 1,
      total: 3,
      status: 'failed',
      compileOk: true,
      scorePercent: 33.33,
      language: 'java',
      publicResults: [
        { passed: true },
        { passed: false, stderr: 'Wrong answer on a sample test' },
        { passed: false, stderr: 'Wrong answer on a sample test' },
      ],
    };
  }, [active]);

  return (
    <div className="code-lab min-h-screen p-4">
      <p className="mb-3 text-[10px] text-amber-200/80">
        DEV ONLY — Mission Result visual QA · ?mode=pass|fail|compile
      </p>
      <div className="mb-4 flex flex-wrap gap-2">
        {(['pass', 'fail', 'compile'] as const).map((m) => (
          <button
            key={m}
            type="button"
            className="code-lab-btn code-lab-btn-ghost"
            onClick={() => {
              setActive(m);
              setOpen(true);
            }}
          >
            Show {m}
          </button>
        ))}
        {!open ? (
          <button type="button" className="code-lab-btn code-lab-btn-primary" onClick={() => setOpen(true)}>
            Reopen result
          </button>
        ) : null}
      </div>
      <div className="code-lab-panel rounded-sm p-6 text-sm text-slate-400">
        Simulated Code Lab workspace behind the Mission Result overlay.
      </div>
      <MissionResult
        open={open}
        result={result}
        onBackToCodeLab={() => setOpen(false)}
        onReturnToArena={() => {
          window.location.href = '/dsa-arena';
        }}
        showFinishDay={active === 'pass'}
        finishDayDisabled={false}
        onFinishDay={() => alert('Finish Day would call existing completeDay()')}
      />
    </div>
  );
}

/** Local visual QA — Mission Result overlay fixtures. Disabled in production. */
export default function MissionResultVisualQaPage() {
  if (process.env.NODE_ENV === 'production') {
    return (
      <div className="code-lab flex min-h-[100dvh] items-center justify-center text-sm text-slate-400">
        Visual QA unavailable in production.
      </div>
    );
  }

  return (
    <Suspense
      fallback={
        <div className="code-lab flex min-h-[100dvh] items-center justify-center text-sm text-slate-400">
          Loading…
        </div>
      }
    >
      <MissionResultVisualQaInner />
    </Suspense>
  );
}
