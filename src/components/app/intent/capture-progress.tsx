import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { CaptureStage } from '@/lib/streaming-events';

const STAGE_COPY: Record<CaptureStage, string> = {
  inventory: '설치된 앱 확인 중…',
  settings: '설정 수집 중…',
  packaging: '설정 파일 패키징 중…',
};

const SLOW_CAPTURE_REASSURANCE =
  '계속 진행 중입니다 — 앱이 많은 시스템에서는 패키지 관리자 조회에 20초 이상 걸릴 수 있습니다.';

export interface CaptureProgressProps {
  stage: CaptureStage | null;
}

export function CaptureProgress({ stage }: CaptureProgressProps) {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  useEffect(() => {
    const interval = globalThis.setInterval(() => {
      setElapsedSeconds((seconds) => seconds + 1);
    }, 1_000);
    return () => globalThis.clearInterval(interval);
  }, []);

  const stageCopy = stage ? STAGE_COPY[stage] : '캡처 시작 중…';

  return (
    <div className="flex items-start gap-3">
      <div
        role="progressbar"
        aria-label="캡처 진행 중"
        aria-valuetext={stageCopy}
        className="mt-0.5"
      >
        <Loader2 className="h-5 w-5 text-blue-500 animate-spin" aria-hidden="true" />
      </div>
      <div className="min-w-0">
        <p className="text-sm font-medium" aria-live="polite">
          {stageCopy}
        </p>
        <p className="text-xs text-muted-foreground mt-0.5">경과 시간: {elapsedSeconds}초</p>
        {elapsedSeconds >= 8 && (
          <p className="text-xs text-muted-foreground mt-2">{SLOW_CAPTURE_REASSURANCE}</p>
        )}
      </div>
    </div>
  );
}
