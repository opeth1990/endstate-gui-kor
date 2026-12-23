/**
 * IntentLanding - Full-viewport binary intent selector (ADR-001)
 *
 * The app's entry point. Two large interactive regions:
 *   - "Save this computer" → Capture flow
 *   - "Set up this computer" → Import + apply flow
 *
 * No sidebar, no navigation chrome. Full immersive viewport.
 */

import { motion } from 'framer-motion';
import markUrl from '../../../../assets/brand/mark-sidebar.svg?url';
import { HardDrive, Download } from 'lucide-react';
import { prefersReducedMotion, DURATIONS, EASING } from '@/lib/motion';
import { pluralize } from '@/lib/pluralize';
import { computerNoun, useHostOs } from '@/lib/host-os';

interface IntentLandingProps {
  onSelectSave: () => void;
  onSelectSetup: () => void;
  engineConnected?: boolean;
  saveHasSession?: boolean;
  setupHasSession?: boolean;
  /**
   * Drifted-app count from the last scheduled drift check (engine `schedule
   * status`). When > 0 the amber drift chip takes precedence over the
   * "Scan complete" session chip. Absent/0 → no drift chip.
   */
  driftCount?: number;
  /** ISO timestamp of the last scheduled drift check (tooltip only). */
  driftCheckedAt?: string;
  /** True when the last scheduled drift check failed to complete. */
  driftCheckFailing?: boolean;
  /** Upload truth from the engine; absent status is intentionally local-only. */
  scheduleAttention?: 'capture-pending' | 'upload-pending' | 'sign-in-required' | 'subscription-required' | 'setup-required' | 'upload-uncertain' | 'upload-failed' | 'offline' | 'local-only';
  /** Whether subscription language refers to managed Endstate Cloud. */
  managedBackupService?: boolean;
  backupProviderKind?: 'endstate-cloud' | 'self-hosted' | 'unknown';
  /** Additive queue size from newer engines; absent remains compatible with one pending upload. */
  pendingUploadCount?: number;
}

export function IntentLanding({
  onSelectSave,
  onSelectSetup,
  engineConnected = true,
  saveHasSession,
  setupHasSession,
  driftCount,
  driftCheckedAt,
  driftCheckFailing,
  scheduleAttention,
  pendingUploadCount,
  managedBackupService = false,
  backupProviderKind = 'unknown',
}: IntentLandingProps) {
  const hostOs = useHostOs();
  const reduced = prefersReducedMotion();
  const disabled = !engineConnected;

  const transition = reduced
    ? { duration: 0.01 }
    : { duration: DURATIONS.normal, ease: EASING.easeInOut };

  const childDelay = reduced ? 0 : 0.1;

  return (
    <div className="flex flex-col items-center justify-center min-h-[calc(100vh-4rem)] px-6">
      {/* Title */}
      <motion.div
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...transition, delay: 0 }}
        className="text-center mb-12"
      >
        <div className="flex justify-center mb-4">
          <img src={markUrl} className="h-14 w-14" alt="" aria-hidden="true" />
        </div>
        <h1 className="text-4xl font-bold tracking-tight mb-3">Endstate</h1>
        <p className="text-base text-muted-foreground">
          어떤 작업을 하시겠습니까?
        </p>
      </motion.div>

      {/* Intent Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 w-full max-w-2xl">
        {/* Save this computer */}
        <motion.button
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ ...transition, delay: childDelay }}
          onClick={onSelectSave}
          disabled={disabled}
          className={`group relative flex flex-col items-center text-center gap-6 p-10 rounded-2xl border-2 transition-all duration-200 outline-none ${
            disabled
              ? 'opacity-50 cursor-not-allowed border-border'
              : 'border-blue-500/30 hover:border-blue-500 hover:shadow-xl hover:shadow-blue-500/10 hover:-translate-y-1 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-blue-500/50 cursor-pointer'
          }`}
          data-testid="intent-save"
        >
          <div className={`p-5 rounded-2xl transition-colors duration-200 ${
            disabled ? 'bg-muted' : 'bg-blue-500/10 group-hover:bg-blue-500/20'
          }`}>
            <HardDrive className={`h-10 w-10 ${disabled ? 'text-muted-foreground' : 'text-blue-500'}`} />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-semibold">이 컴퓨터 저장하기</h2>
            <p className="text-sm text-muted-foreground leading-relaxed max-w-[240px]">
              기존 {computerNoun(hostOs)}에서 앱과 설정을 스캔해 휴대용 파일로 저장합니다
            </p>
          </div>
          {/* Chip slot — one chip at a time. Drift (engine-reported, amber)
              takes precedence over a failing drift check (muted), which takes
              precedence over the transient "Scan complete" session chip.
              Clean / never-run scheduled states render nothing. */}
          {driftCount != null && driftCount > 0 ? (
            <motion.div
              className="absolute top-3 right-3"
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.3, duration: 0.2 }}
              data-testid="drift-chip"
            >
              <span
                className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-500/15 text-amber-500"
                title={driftCheckedAt ? `마지막 확인: ${driftCheckedAt}` : undefined}
              >
                스냅샷 이후 {driftCount}개 앱 변경됨
              </span>
            </motion.div>
          ) : driftCheckFailing ? (
            <motion.div
              className="absolute top-3 right-3"
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.3, duration: 0.2 }}
              data-testid="drift-check-failing-chip"
            >
              <span
                className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-muted text-muted-foreground"
                title={driftCheckedAt ? `마지막 확인: ${driftCheckedAt}` : undefined}
              >
                변경 사항 확인 실패
              </span>
            </motion.div>
          ) : scheduleAttention ? (
            <motion.div
              className="absolute top-3 right-3"
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.2 }}
              data-testid="schedule-attention-chip"
            >
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-muted text-muted-foreground">
                {pendingUploadCount != null && pendingUploadCount > 1 && scheduleAttention === 'upload-pending'
                  ? `업로드 대기 중 (${pendingUploadCount}개)`
                  : scheduleAttention === 'capture-pending'
                    ? '설정 확인 진행 중'
                  : pendingUploadCount != null && pendingUploadCount > 1 && scheduleAttention === 'sign-in-required'
                    ? `${pendingUploadCount}개 버전 업로드를 위해 로그인 필요`
                    : scheduleAttention === 'subscription-required'
                      ? managedBackupService
                        ? '업로드하려면 구독이 필요합니다'
                        : backupProviderKind === 'self-hosted'
                          ? '자체 호스팅 백업 서비스에서 업로드가 제한됨'
                          : '백업 서비스에서 업로드가 제한됨'
                    : scheduleAttention === 'setup-required'
                      ? managedBackupService
                        ? 'Endstate Cloud를 열어 첫 클라우드 버전을 저장하세요'
                        : backupProviderKind === 'self-hosted'
                          ? '자체 호스팅 백업 서비스에 초기 버전 저장이 필요합니다'
                          : '백업 서비스에 초기 버전 저장이 필요합니다'
                    : scheduleAttention === 'upload-uncertain'
                      ? managedBackupService
                        ? 'Endstate Cloud에 이미 저장되었을 수 있습니다 — 중복 방지를 위해 자동 재시도가 일시 중지되었습니다'
                        : '백업 서비스에 이미 저장되었을 수 있습니다 — 중복 방지를 위해 자동 재시도가 일시 중지되었습니다'
                    : pendingUploadCount != null && pendingUploadCount > 1 && scheduleAttention === 'upload-failed'
                      ? `업로드 실패 (${pendingUploadCount}개)`
                      : pendingUploadCount != null && pendingUploadCount > 1 && scheduleAttention === 'offline'
                        ? `오프라인 — 로컬 버전 ${pendingUploadCount}개 저장됨 (온라인 시 재시도)`
                    : {
                        'upload-pending': '업로드 대기 중',
                        'capture-pending': '설정 확인 진행 중',
                        'sign-in-required': '업로드를 위해 로그인 필요',
                        'upload-failed': '업로드 실패',
                        offline: '오프라인 — 로컬 버전 저장됨 (온라인 시 업로드 재시도)',
                        'local-only': '로컬에만 저장됨',
                      }[scheduleAttention]}
              </span>
            </motion.div>
          ) : saveHasSession ? (
            <motion.div
              className="absolute top-3 right-3"
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.3, duration: 0.2 }}
            >
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-blue-500/15 text-blue-500">
                스캔 완료
              </span>
            </motion.div>
          ) : null}
        </motion.button>

        {/* Set up this computer */}
        <motion.button
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ ...transition, delay: childDelay * 2 }}
          onClick={onSelectSetup}
          disabled={disabled}
          className={`group relative flex flex-col items-center text-center gap-6 p-10 rounded-2xl border-2 transition-all duration-200 outline-none ${
            disabled
              ? 'opacity-50 cursor-not-allowed border-border'
              : 'border-green-500/30 hover:border-green-500 hover:shadow-xl hover:shadow-green-500/10 hover:-translate-y-1 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-green-500/50 cursor-pointer'
          }`}
          data-testid="intent-setup"
        >
          <div className={`p-5 rounded-2xl transition-colors duration-200 ${
            disabled ? 'bg-muted' : 'bg-green-500/10 group-hover:bg-green-500/20'
          }`}>
            <Download className={`h-10 w-10 ${disabled ? 'text-muted-foreground' : 'text-green-500'}`} />
          </div>
          <div className="space-y-2">
            <h2 className="text-xl font-semibold">이 컴퓨터 설정하기</h2>
            <p className="text-sm text-muted-foreground leading-relaxed max-w-[240px]">
              새 {computerNoun(hostOs)}에서 저장된 설정 파일을 가져오거나 기존 프로필을 선택해 앱을 설치합니다
            </p>
          </div>
          {setupHasSession && (
            <motion.div
              className="absolute top-3 right-3"
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.3, duration: 0.2 }}
            >
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-green-500/15 text-green-500">
                결과 준비됨
              </span>
            </motion.div>
          )}
        </motion.button>
      </div>
    </div>
  );
}
