'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { PROCTOR_MAX_VIOLATIONS } from '@/lib/exam-v2/proctoring-config';
import { installPlayAbortGuard, safeVideoPlay, clearVideoStream } from '@/lib/media/safe-video-play';

type Props = {
  onReady: () => void;
  startWhenReady?: boolean;
  onCancel: () => void;
};

function releasePreview(video: HTMLVideoElement | null) {
  const stream = video?.srcObject as MediaStream | null;
  stream?.getTracks().forEach((t) => t.stop());
  clearVideoStream(video);
}

export function ProctorConsentGate({ onReady, onCancel, startWhenReady = false }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [mediaOk, setMediaOk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    return installPlayAbortGuard();
  }, []);

  useEffect(() => {
    const preview = videoRef.current;
    return () => {
      releasePreview(preview);
    };
  }, []);

  const enableMedia = async () => {
    setLoading(true);
    setError(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Camera and microphone are not supported in this browser.');
        return;
      }
      releasePreview(videoRef.current);
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: true,
      });
      const video = videoRef.current;
      if (!video) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      video.srcObject = stream;
      if (!(await safeVideoPlay(video)) || videoRef.current !== video ||
          !stream.getVideoTracks().some(t => t.readyState === 'live') ||
          !stream.getAudioTracks().some(t => t.readyState === 'live')) {
        releasePreview(video);
        throw Error('Media unavailable');
      }
      if (startWhenReady) {
        releasePreview(video);
        onReady();
        return;
      }
      setMediaOk(true);
    } catch {
      releasePreview(videoRef.current);
      setError('Allow camera and microphone access to continue. Proctored exams require both.');
    } finally {
      setLoading(false);
    }
  };

  const handleStart = () => {
    releasePreview(videoRef.current);
    onReady();
  };

  return (
    <div className="mb-6 rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-4">
      <div>
        <p className="text-sm font-semibold text-[#0c2340]">Proctored exam — camera and microphone required</p>
        <p className="text-xs text-slate-600 mt-1 leading-relaxed">
          Allow the camera and microphone to start. Your camera stays on during the exam for identity
          verification (preview only — not recorded). Tab switches are flagged; after{' '}
          {PROCTOR_MAX_VIOLATIONS} tab switches the test auto-submits. If your face is not visible you
          will see a red reminder only (not counted as a flag).
        </p>
      </div>

      <div className="relative mx-auto max-w-xs aspect-[4/3] rounded-lg overflow-hidden bg-slate-900 border border-slate-300">
        <video
          ref={videoRef}
          className="h-full w-full object-cover scale-x-[-1]"
          playsInline
          muted
          aria-label="Camera check preview"
        />
        {!mediaOk ? (
          <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-300 p-3 text-center">
            Enable camera and microphone to continue
          </div>
        ) : null}
      </div>

      {error ? <p className="text-xs text-red-700">{error}</p> : null}

      <div className="flex flex-wrap gap-2">
        {!mediaOk ? (
          <Button type="button" onClick={() => void enableMedia()} disabled={loading}>
            {loading ? 'Enabling camera and microphone…' : startWhenReady ? 'Enable camera and microphone and start exam' : 'Enable camera and microphone'}
          </Button>
        ) : (
          <Button type="button" onClick={handleStart}>
            Camera and microphone ready — continue to exam
          </Button>
        )}
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
