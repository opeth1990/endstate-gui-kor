/**
 * Settings control for scheduled daily setup checks.
 *
 * Bound to `settings.scheduleEnabled` / `scheduleTime` / `scheduleAutoPush`.
 * The main toggle IS the consent — no extra dialog; the caller invokes
 * `schedule enable` / `schedule disable` on change. Enabling requires a saved
 * capture to verify against (`manifestAvailable`); until one exists the toggle
 * is disabled with a "Save this computer first" hint, unless the notice below
 * already says what to do.
 *
 * The auto-push sub-toggle is only offered when the caller determines both the
 * engine capability (`features.schedule.autoPush`) and the auto-backup runtime
 * conditions hold (`autoPushAvailable`). Rendered only when the engine
 * advertises `features.schedule.supported` (the caller gates visibility).
 *
 * When the engine reports that it cannot register the schedule on this
 * computer (`registrationBlock`), the screen says why and what to do, and the
 * toggle cannot turn checks on and the time cannot be set. Turning them off
 * stays possible.
 */

import { useState } from 'react';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import type { ScheduleRegistrationBlock } from '@/lib/schedule-bridge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

export interface ContinuousProtectionSettingProps {
  /** Managed wording is only valid for engine-identified Endstate Cloud. */
  providerKind?: 'endstate-cloud' | 'self-hosted' | 'unknown';
  /** Whether the scheduled drift check is enabled (user preference). */
  enabled: boolean;
  /** Time-of-day (HH:MM, 24h) the daily check runs. */
  time: string;
  /** Whether auto-backup-on-drift is enabled (user preference). */
  autoPush: boolean;
  /** Whether the auto-push sub-toggle should be offered at all. */
  autoPushAvailable: boolean;
  /** Whether a saved capture exists to verify against. */
  manifestAvailable: boolean;
  /** Set when the engine cannot register the schedule here. */
  registrationBlock?: ScheduleRegistrationBlock | null;
  /** Disables controls while an enable/disable call is in flight. */
  busy?: boolean;
  /** Present only for a legacy ambiguous queued upload. */
  uploadUncertainArtifactSha256?: string;
  onDiscardAmbiguousUpload?: () => void;
  onToggle: (enabled: boolean) => void;
  onTimeChange: (time: string) => void;
  onAutoPushToggle: (enabled: boolean) => void;
}

/**
 * The wording for each reason the engine gives. The codes are the engine's own
 * closed set; a code this screen does not know still shows the engine's remedy.
 */
function registrationBlockText(block: ScheduleRegistrationBlock): { summary: string; remedy?: string } {
  if (block.reason === 'EPHEMERAL_EXECUTABLE') {
    // Always the screen's own line: the engine's remedy for this reason names a deb, and a deb is
    // no install on every system that runs an AppImage.
    return {
      summary: 'AppImage에서는 예약된 확인을 켤 수 없습니다.',
      remedy: '시스템 패키지나 CLI 도구로 Endstate를 설치한 뒤 다시 켜주세요.',
    };
  }
  return { summary: '이 컴퓨터에서는 예약된 확인을 켤 수 없습니다.', remedy: block.remedy };
}

export function ContinuousProtectionSetting({
  providerKind = 'endstate-cloud',
  enabled,
  time,
  autoPush,
  autoPushAvailable,
  manifestAvailable,
  registrationBlock = null,
  busy = false,
  uploadUncertainArtifactSha256,
  onDiscardAmbiguousUpload,
  onToggle,
  onTimeChange,
  onAutoPushToggle,
}: ContinuousProtectionSettingProps) {
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);
  // Turning OFF is always allowed; turning ON requires a saved capture and a
  // scheduler the engine can register with.
  const switchDisabled = busy || (!enabled && (!manifestAvailable || !!registrationBlock));
  const blockText = registrationBlock ? registrationBlockText(registrationBlock) : null;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div className="flex flex-col pr-4">
          <span id="continuous-protection-label" className="text-sm font-medium">
            매일 이 컴퓨터의 변경 사항 확인
          </span>
          <span className="text-xs text-muted-foreground">
            매일 마지막으로 저장된 스냅샷과 현재 컴퓨터를 비교해 변경된 항목을 표시합니다.
          </span>
          {!manifestAvailable && !registrationBlock && (
            <span
              className="text-xs text-muted-foreground mt-1"
              data-testid="continuous-protection-hint"
            >
              먼저 이 컴퓨터를 저장하세요
            </span>
          )}
        </div>
        <Switch
          checked={enabled}
          disabled={switchDisabled}
          onCheckedChange={onToggle}
          aria-labelledby="continuous-protection-label"
        />
      </div>

      {blockText && (
        <div
          className="rounded-md border border-warning/30 bg-warning/10 p-3 text-sm"
          data-testid="continuous-protection-registration-block"
        >
          <p className="font-medium">{blockText.summary}</p>
          {blockText.remedy && <p className="mt-1 text-muted-foreground">{blockText.remedy}</p>}
        </div>
      )}

      <div className="flex items-center justify-between gap-4">
        <label htmlFor="continuous-protection-time" className="text-sm text-muted-foreground">
          확인 시각
        </label>
        <Input
          id="continuous-protection-time"
          type="time"
          className="w-32"
          value={time}
          disabled={busy || !!registrationBlock}
          onChange={(e) => {
            if (e.target.value) onTimeChange(e.target.value);
          }}
        />
      </div>

      {autoPushAvailable && (
        <div className="flex items-center justify-between gap-4">
          <div className="flex flex-col pr-4">
            <span id="continuous-protection-autopush-label" className="text-sm font-medium">
              {providerKind === 'self-hosted'
                ? '저장된 설정을 구성된 백업 서비스에 업로드'
                : providerKind === 'endstate-cloud' ? '저장된 설정을 Endstate Cloud에 업로드' : '저장된 설정을 백업 서비스에 업로드'}
            </span>
            <span className="text-xs text-muted-foreground">
              매일 확인 시 변경 사항이 발견되면 새 로컬 버전을 캡처하여 {providerKind === 'self-hosted' ? '구성된 백업 서비스' : providerKind === 'endstate-cloud' ? 'Endstate Cloud' : '백업 서비스'}에 업로드합니다. 변경되지 않은 설정은 다시 업로드하지 않습니다.
            </span>
          </div>
          <Switch
            checked={autoPush}
            disabled={busy}
            onCheckedChange={onAutoPushToggle}
            aria-labelledby="continuous-protection-autopush-label"
          />
        </div>
      )}

      {uploadUncertainArtifactSha256 && onDiscardAmbiguousUpload && (
        <div className="rounded-md border border-warning/30 bg-warning/10 p-3 text-sm">
          <p className="font-medium">업로드가 이미 수락되었을 수 있습니다</p>
          <p className="mt-1 text-muted-foreground">
            {providerKind === 'endstate-cloud' ? 'Endstate Cloud' : '백업 서비스'}를 확인하거나 새 버전을 수동으로 저장하세요. 중복 방지를 위해 자동 재시도가 일시 중지되었습니다.
          </p>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="mt-3"
            disabled={busy}
            onClick={() => setDiscardConfirmOpen(true)}
          >
            불확실한 업로드 버리기
          </Button>
        </div>
      )}

      <Dialog open={discardConfirmOpen} onOpenChange={setDiscardConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>불확실한 업로드를 버리시겠습니까?</DialogTitle>
            <DialogDescription>
              대기 중인 업로드만 제거됩니다. 로컬 캡처와 예약 기준선은 유지됩니다. 해당 버전이 이미 저장되었는지 백업 서비스에서 먼저 확인하세요.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setDiscardConfirmOpen(false)}>
              취소
            </Button>
            <Button
              type="button"
              variant="danger"
              onClick={() => {
                onDiscardAmbiguousUpload?.();
                setDiscardConfirmOpen(false);
              }}
            >
              업로드 버리기
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
