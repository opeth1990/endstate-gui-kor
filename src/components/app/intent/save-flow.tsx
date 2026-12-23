/**
 * SaveFlow - Stateless guided capture flow (ADR-001)
 *
 * Scan → curate → produce output → save dialog.
 * No in-GUI capture history. Session-scoped result display only.
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, HardDrive, Loader2, CheckCircle2, X, XCircle, Save, Settings2, Cloud, FolderOpen, AlertTriangle } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { FilterChip } from '@/components/ui/filter-chip';
import { NavButton } from '@/components/ui/nav-button';
import { Card, CardContent } from '@/components/ui/card';
import { prefersReducedMotion, DURATIONS, EASING } from '@/lib/motion';
import {
  type AppEvent,
  type StatusKey,
  getColorClasses,
  getPhaseAwareStatusForEvent,
} from '@/lib/apply-utils';
import { formatAppIdentity } from '@/lib/app-identity';
import { computerNoun, thisComputer, useHostOs } from '@/lib/host-os';
import type { CaptureConfigModule, CaptureWarning, SubscriptionStatus } from '@/types';
import { packageCountPhrases, type SourceInventoryCounts } from '@/lib/source-inventory';
import { DetailsDisclosure } from '@/components/ui/details-disclosure';
import { CommandWarningDetails } from '@/components/app/command-warning-list';
import {
  NON_APP_SETTINGS_KINDS,
  SETTINGS_GROUP_COPY,
  joinPhrases,
  settingIdsOfModules,
  settingsKind,
  settingsModulesParts,
  settingsModulesPhrase,
} from '@/lib/settings-kind';
import { HostedBackupChip } from '@/components/app/backup/hosted-backup-chip';
import { CaptureProgress } from './capture-progress';
import type { CaptureStage } from '@/lib/streaming-events';
import { useOneRun } from '@/lib/use-one-run';

type CapturePhase = 'idle' | 'scanning' | 'done' | 'error' | 'saving' | 'saved';
type ErrorOrigin = 'scan' | 'save' | null;

interface CaptureAppEntry {
  settingIds?: string[];
  id: string;
  name?: string;
  source?: string;
}

interface CaptureResult {
  portable?: boolean;
  count: number;
  draftText: string;
  apps: CaptureAppEntry[];
  /** Engine output path (zip or jsonc) - used for file copy on save */
  outputPath?: string;
  /** Engine output format: 'zip' or 'jsonc' */
  outputFormat?: 'zip' | 'jsonc';
  /** Config module IDs successfully captured into the bundle */
  configsIncluded?: string[];
  /** Structured config module metadata */
  configModules?: CaptureConfigModule[];
  /** Engine-authored non-fatal warnings; success remains authoritative. */
  warnings?: CaptureWarning[];
  /** Native packages the capture recorded, per package manager. Absent when the engine reported none. */
  sourceInventoryCounts?: SourceInventoryCounts;
}

// `code` is the engine's documented warning enum (cli-json-contract.md, "Command Warnings").
function captureWarningText(warning: CaptureWarning, configModules: readonly CaptureConfigModule[]): string {
  switch (warning.code) {
    case 'store_source_unavailable':
      return '이번 캡처에는 Microsoft Store 앱을 포함할 수 없습니다.';
    case 'winget_source_unavailable':
      return '이번 캡처에는 커뮤니티 저장소 앱을 포함할 수 없습니다.';
    case 'store_version_unpinned':
      return '해당 Microsoft Store 앱은 캡처된 버전이 아닌 최신 버전으로 복원됩니다.';
    case 'config_secret_scope_conflict': {
      // The engine message names a registry location, which the default UI
      // never shows; Details keeps the code and the module ID.
      const name = configModules.find((mod) => mod.id === warning.moduleId)?.displayName;
      return name
        ? `${name} 설정 중 개인 정보가 포함될 수 있는 일부 항목은 캡처되지 않았습니다. 나머지 설정은 캡처되었습니다.`
        : '개인 정보가 포함될 수 있는 일부 설정은 캡처되지 않았습니다. 나머지 설정은 캡처되었습니다.';
    }
    default:
      return warning.message;
  }
}

export interface SaveOutcome {
  saved: boolean;
  path?: string;
}

interface CloudInvitationConditions {
  /** Persisted ISO timestamp of the single prior presentation, or null. */
  cloudInvitationShownAt: string | null;
  /** Persisted: the user has already answered the invitation. */
  cloudInvitationDismissed: boolean;
  endstateCloudAvailable: boolean;
  cloudInvitationManagedAccountSeen: boolean;
  hostedBackupSignedIn: boolean;
  /** The one-time auto-backup consent dialog is open, or still owed. */
  autoBackupConsentPending: boolean;
}

/**
 * Eligibility for the one-time post-capture Endstate Cloud invitation.
 *
 * Deliberately narrow: this is an invitation, not a nag (PRINCIPLES.md §1 —
 * "There will never be a nag screen"). It is offered at most once, only after a
 * capture the user actually saved, only when the engine identifies the managed
 * service and no managed account has been seen, and never alongside the
 * auto-backup consent dialog.
 * The caller additionally restricts it to the `saved` phase, so a failed,
 * cancelled, or unsaved capture can never reach here.
 *
 * Missing or unknown capability is deliberately ineligible. The GUI does not
 * infer a provider from an issuer URL; the engine owns that normalization.
 */
function isCloudInvitationEligible(c: CloudInvitationConditions): boolean {
  if (c.cloudInvitationShownAt !== null) return false;
  if (c.cloudInvitationDismissed) return false;
  if (!c.endstateCloudAvailable) return false;
  if (c.cloudInvitationManagedAccountSeen) return false;
  if (c.hostedBackupSignedIn) return false;
  // Never two prompts from one capture.
  if (c.autoBackupConsentPending) return false;
  return true;
}

export interface SaveFlowProps {
  onBack: () => void;
  engineConnected: boolean;
  isRunning: boolean;
  captureStage: CaptureStage | null;
  liveAppEvents: AppEvent[];
  portableSupported?: boolean;
  onStartCapture: (portable?: boolean) => Promise<CaptureResult>;
  onSaveToFile: (result: CaptureResult) => Promise<SaveOutcome>;
  onOpenSavedFolder?: (savedPath: string) => void | Promise<void>;
  /** Reports that the current capture has a durable saved copy. */
  onSaved?: (savedPath?: string) => void;
  /** Increment to reset internal state (used when parent keeps component mounted) */
  resetKey?: number;
  /** Called when the flow returns to idle (save completed, scan again, etc.) */
  onFlowReset?: () => void;
  /**
   * When set, render a secondary "Push to Endstate Cloud" button in the done
   * card that invokes this handler with the captured manifest path. Parent
   * gates visibility via subscription state — if undefined, the button is
   * hidden entirely (no soft upsell). See plan §1 decision 3.
   */
  onPushToHostedBackup?: (capturedPath: string) => void;
  /** Hosted-backup capability gate. False → hide the toolbar chip. */
  hostedBackupSupported?: boolean;
  /** Engine-owned identity of the configured backup provider. */
  hostedBackupProviderKind?: 'endstate-cloud' | 'self-hosted' | 'unknown';
  /** Whether the user is signed in to Hosted Backup. */
  hostedBackupSignedIn?: boolean;
  /** Current subscription status, if known. */
  hostedBackupSubscriptionStatus?: SubscriptionStatus;
  /** Routes to the Backup pane (sidebar). The chip click handler uses this. */
  onOpenHostedBackup?: () => void;
  /**
   * Inline automatic-backup status shown in the capture-complete summary.
   * 'idle' renders nothing. Capability-gated upstream — stays 'idle' until
   * auto-backup is active.
   */
  autoBackupState?: 'idle' | 'backing-up' | 'backed-up' | 'paused';
  /**
   * Persisted ISO timestamp of the single post-capture Endstate Cloud
   * invitation, or null when it has never been presented.
   */
  cloudInvitationShownAt?: string | null;
  /** Persisted: the user already answered the invitation — never offer again. */
  cloudInvitationDismissed?: boolean;
  /** Positive engine capability result; absent or unknown is ineligible. */
  endstateCloudAvailable?: boolean;
  /** Durable evidence that this device has already used managed Endstate Cloud. */
  cloudInvitationManagedAccountSeen?: boolean;
  /**
   * True while the one-time auto-backup consent dialog is open or still owed
   * for this capture. Suppresses the invitation so one capture never produces
   * two prompts.
   */
  autoBackupConsentPending?: boolean;
  /**
   * Record-before-present: called synchronously, before the invitation card
   * renders, so the parent can persist `cloudInvitationShownAt`. A crash during
   * presentation therefore cannot turn this into a recurring prompt.
   */
  onCloudInvitationShown?: () => boolean;
  /**
   * Called when the user answers the invitation in any way (protect, keep it
   * local, dismiss). The parent persists `cloudInvitationDismissed`.
   */
  onCloudInvitationDismissed?: () => boolean;
}

export function SaveFlow({
  onBack,
  engineConnected,
  isRunning,
  captureStage,
  liveAppEvents,
  portableSupported = false,
  onStartCapture,
  onSaveToFile,
  onOpenSavedFolder,
  onSaved,
  resetKey,
  onFlowReset,
  onPushToHostedBackup,
  hostedBackupSupported = false,
  hostedBackupProviderKind,
  hostedBackupSignedIn = false,
  hostedBackupSubscriptionStatus,
  onOpenHostedBackup,
  autoBackupState = 'idle',
  cloudInvitationShownAt = null,
  cloudInvitationDismissed = false,
  endstateCloudAvailable = false,
  cloudInvitationManagedAccountSeen = false,
  autoBackupConsentPending = false,
  onCloudInvitationShown,
  onCloudInvitationDismissed,
}: SaveFlowProps) {
  const hostOs = useHostOs();
  const [portable, setPortable] = useState(false);
  const [phase, setPhase] = useState<CapturePhase>('idle');
  const oneRun = useOneRun();
  const [result, setResult] = useState<CaptureResult | null>(null);
  const [savedPath, setSavedPath] = useState<string | null>(null);
  const [hasSavedCopy, setHasSavedCopy] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [errorOrigin, setErrorOrigin] = useState<ErrorOrigin>(null);
  const [activeFilters, setActiveFilters] = useState<Set<string>>(new Set());
  /**
   * Session latch for the cloud invitation. Eligibility is evaluated once, at
   * the moment a save succeeds; the persisted `cloudInvitationShownAt` is
   * written at that same moment, so it can no longer be used to decide whether
   * to keep rendering. This latch carries that decision through the render.
   */
  const [cloudInvitationVisible, setCloudInvitationVisible] = useState(false);
  const cloudInvitationRef = useRef<HTMLDivElement>(null);
  /**
   * Spent for the lifetime of this mount, set the moment the invitation is
   * presented. The persisted flags are the durable guard, but they only take
   * effect once the parent has written and propagated them; this makes a second
   * presentation impossible in the meantime — including "Save another copy",
   * which re-enters the save path within the same capture. Deliberately not
   * cleared by `resetKey` or "Scan again": once offered, it is offered.
   */
  const cloudInvitationSpent = useRef(false);
  const cloudInvitationConditionsRef = useRef<CloudInvitationConditions>({
    cloudInvitationShownAt,
    cloudInvitationDismissed,
    endstateCloudAvailable,
    cloudInvitationManagedAccountSeen,
    hostedBackupSignedIn,
    autoBackupConsentPending,
  });
  cloudInvitationConditionsRef.current = {
    cloudInvitationShownAt,
    cloudInvitationDismissed,
    endstateCloudAvailable,
    cloudInvitationManagedAccountSeen,
    hostedBackupSignedIn,
    autoBackupConsentPending,
  };
  const [scanCooldown, setScanCooldown] = useState(false);
  const cooldownTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 5-second cooldown after scan completes to prevent winget database lock contention
  useEffect(() => {
    if (phase === 'done') {
      setScanCooldown(true);
      cooldownTimer.current = setTimeout(() => setScanCooldown(false), 5000);
    }
    return () => {
      if (cooldownTimer.current) clearTimeout(cooldownTimer.current);
    };
  }, [phase]);

  // Reset internal state when resetKey changes (parent signals a fresh start)
  useEffect(() => {
    if (resetKey !== undefined && resetKey > 0) {
      setPhase('idle');
      setPortable(false);
      setResult(null);
      setSavedPath(null);
      setHasSavedCopy(false);
      setErrorMessage('');
      setErrorOrigin(null);
      setActiveFilters(new Set());
      setCloudInvitationVisible(false);
    }
  }, [resetKey]);
  const reduced = prefersReducedMotion();
  const transition = reduced
    ? { duration: 0.01 }
    : { duration: DURATIONS.normal, ease: EASING.easeInOut };

  const dismissCloudInvitation = useCallback((): boolean => {
    if (onCloudInvitationDismissed?.() !== true) return false;
    setCloudInvitationVisible(false);
    return true;
  }, [onCloudInvitationDismissed]);

  useEffect(() => {
    if (!cloudInvitationVisible) return;

    const dismiss = () => {
      dismissCloudInvitation();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismiss();
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!cloudInvitationRef.current?.contains(event.target as Node)) dismiss();
    };

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [cloudInvitationVisible, dismissCloudInvitation]);

  const toggleFilter = (key: string) => {
    setActiveFilters(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const clearFilters = () => setActiveFilters(new Set());

  /** Filter captured apps based on active filter set (OR logic). */
  const filterApps = (apps: CaptureAppEntry[]) => {
    if (activeFilters.size === 0) return apps;
    return apps.filter(app => {
      for (const f of activeFilters) {
        if (f === 'settings' && settingsByApp.has(app.id)) return true;
        if (f === 'detected') return true;
      }
      return false;
    });
  };

  const handleStartScan = () => oneRun(async () => {
    setPhase('scanning');
    setResult(null);
    setSavedPath(null);
    setHasSavedCopy(false);
    setErrorMessage('');
    setErrorOrigin(null);
    setActiveFilters(new Set());
    setCloudInvitationVisible(false);
    try {
      const transfer = portableSupported && portable;
      const captureResult = await onStartCapture(transfer);
      setResult(transfer ? { ...captureResult, portable: true } : captureResult);
      setPhase('done');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : '캡처에 실패했습니다');
      setErrorOrigin('scan');
      setPhase('error');
    }
  });

  const handleSave = async () => {
    if (!result) return;
    const cancelledPhase: CapturePhase = hasSavedCopy ? 'saved' : 'done';
    setPhase('saving');
    setErrorMessage('');
    setErrorOrigin(null);
    try {
      const outcome = await onSaveToFile(result);
      if (outcome.saved) {
        // RECORD BEFORE PRESENT. The persisted flag is written synchronously,
        // ahead of every state update that could render the card, so a crash
        // mid-presentation leaves the invitation spent rather than pending.
        if (
          !result.portable &&
          !cloudInvitationSpent.current &&
          isCloudInvitationEligible(cloudInvitationConditionsRef.current)
        ) {
          // Rendering before this durable write succeeds would make a storage
          // failure look like a permanently consumed invitation. Fail closed.
          if (onCloudInvitationShown?.() === true) {
            cloudInvitationSpent.current = true;
            setCloudInvitationVisible(true);
          }
        }
        setSavedPath(outcome.path ?? null);
        setHasSavedCopy(true);
        setPhase('saved');
        onSaved?.(outcome.path);
      } else {
        // User cancelled save dialog
        setPhase(cancelledPhase);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : '저장에 실패했습니다');
      setErrorOrigin('save');
      setPhase('error');
    }
  };

  const handleScanAgain = () => {
    setPhase('idle');
    setResult(null);
    setSavedPath(null);
    setHasSavedCopy(false);
    setErrorMessage('');
    setErrorOrigin(null);
    setCloudInvitationVisible(false);
    onFlowReset?.();
  };

  const handleAcceptCloudInvitation = () => {
    if (dismissCloudInvitation()) onOpenHostedBackup?.();
  };

  const handleRetry = () => {
    if (errorOrigin === 'save' && result) {
      void handleSave();
      return;
    }
    handleScanAgain();
  };

  // Tail of live events for activity display (filter out phase separator headers)
  const recentEvents = liveAppEvents
    .filter((e) => e.app !== '── APPLY ──' && e.app !== '── VERIFY ──')
    .slice(-8);

  // Config modules with "captured" status (settings bundled into the zip).
  // Fall back to configsIncluded IDs when structured configModules aren't available.
  const capturedConfigs = (result?.configModules ?? []).filter(m => m.status === 'captured');
  const settingsToShow: { id: string; displayName: string; filesCaptured?: number; wingetRefs?: string[] }[] =
    capturedConfigs.length > 0
      ? capturedConfigs
      : (result?.configsIncluded ?? []).map(id => ({ id, displayName: id }));
  // The settings the engine lists for a captured module are the portable
  // settings of the apps it covers. Counted by setting, as setup counts them;
  // a module it lists none for counts once.
  const settingRows = new Map<string, number>();
  const appsWithSettingRows = new Set<string>();
  for (const mod of settingsToShow) {
    const refs = new Set((mod.wingetRefs ?? []).map((ref) => ref.toLowerCase()));
    for (const app of result?.apps ?? []) {
      if (!refs.has(app.id.toLowerCase()) || !app.settingIds?.length) continue;
      settingRows.set(mod.id, (settingRows.get(mod.id) ?? 0) + app.settingIds.length);
      appsWithSettingRows.add(app.id);
    }
  }
  const capturedSettingIds = settingIdsOfModules(settingsToShow.map((mod) => mod.id), settingRows);
  const settingsCount = settingsToShow.length;
  const capturedSettingsPhrase = settingsModulesPhrase(capturedSettingIds);

  // Build lookup: winget ID → has captured settings (for inline icon on app row)
  const preferences = (result?.apps ?? []).flatMap(app => app.settingIds ?? []);
  // Preferences that a captured module already counts are not counted twice.
  const otherPreferencesCount = (result?.apps ?? [])
    .filter((app) => !appsWithSettingRows.has(app.id))
    .reduce((total, app) => total + (app.settingIds?.length ?? 0), 0);
  const appsOnlyTransfer = result?.portable && result.count > 0 && preferences.length === 0;
  // A capture that holds packages and no app says the packages, not "0 apps". Packages are named
  // only when the engine reported them: an absent count says nothing about packages.
  const packagePhrases = packageCountPhrases(result?.sourceInventoryCounts);
  const holdsApps = !!result && (result.count > 0 || packagePhrases.length === 0);
  const foundPhrase = joinPhrases([
    ...(holdsApps && result ? [`앱 ${result.count}개`] : []),
    ...packagePhrases,
  ]);
  const settingsByApp = new Set((result?.apps ?? []).filter(app => app.settingIds?.length).map(app => app.id));
  for (const mod of settingsToShow) {
    for (const ref of mod.wingetRefs ?? []) {
      settingsByApp.add(ref);
    }
  }
  // The settings chip counts the app rows its filter shows.
  const appsWithSettingsCount = (result?.apps ?? []).filter((app) => settingsByApp.has(app.id)).length;

  // Build name lookup: winget ID → friendly display name
  // Sources: configModules (all, not just captured) provide displayName via wingetRefs
  const nameByAppId = new Map<string, string>();
  for (const mod of result?.configModules ?? []) {
    for (const ref of mod.wingetRefs ?? []) {
      nameByAppId.set(ref, mod.displayName);
    }
  }

  // Config-only modules: captured app settings with no winget match in the app
  // list. Settings that belong to no app (e.g. Windows settings) have their own
  // section: they are not an app whose installer is missing.
  const appIds = new Set((result?.apps ?? []).map(a => a.id.toLowerCase()));
  const configOnlyModules = capturedConfigs.filter(mod => {
    if (settingsKind(mod.id) !== 'app') return false;
    const refs = mod.wingetRefs ?? [];
    if (refs.length === 0) return true;
    return !refs.some(ref => appIds.has(ref.toLowerCase()));
  });
  const nonAppSettingsGroups = NON_APP_SETTINGS_KINDS
    .map((kind) => ({ kind, modules: capturedConfigs.filter((mod) => settingsKind(mod.id) === kind) }))
    .filter((group) => group.modules.length > 0);
  const visibleWarnings = (result?.warnings ?? []).filter(
    warning => warning.code !== 'optional_driver_unavailable',
  );

  return (
    <motion.div
      initial={{ opacity: 0, x: -16 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -16 }}
      transition={transition}
      className="min-h-[calc(100vh-4rem)]"
      data-testid="save-flow"
    >
      {/* Back navigation */}
      <NavButton
        onClick={onBack}
        className="mb-6"
        data-testid="save-flow-back"
        disabled={phase === 'scanning'}
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        뒤로
      </NavButton>

      {/* Flow header */}
      <div className="flex items-center justify-between gap-3 mb-8">
        <div className="flex items-center gap-3">
          <div className="p-3 rounded-xl bg-blue-500/10">
            <HardDrive className="h-6 w-6 text-blue-500" />
          </div>
          <div>
            <h2 className="text-2xl font-semibold">이 컴퓨터 저장하기</h2>
            <p className="text-sm text-muted-foreground mt-0.5">
              앱과 설정을 파일로 저장합니다.
            </p>
          </div>
        </div>
        {phase === 'idle' && onOpenHostedBackup && (
          <HostedBackupChip
            hostedBackupSupported={hostedBackupSupported}
            providerKind={hostedBackupProviderKind}
            signedIn={hostedBackupSignedIn}
            subscriptionStatus={hostedBackupSubscriptionStatus}
            onOpen={onOpenHostedBackup}
          />
        )}
      </div>

      <AnimatePresence mode="wait">
        {/* Idle: Start scan */}
        {phase === 'idle' && (
          <motion.div
            key="idle"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={transition}
          >
            <Card className="border-l-2 border-l-blue-500/50">
              <CardContent className="py-12 px-6 text-center">
                <p className="text-muted-foreground">
                  이 컴퓨터를 스캔해 설치된 앱과 설정을 찾습니다.
                </p>
                <p className="text-sm text-muted-foreground mt-2">
                  스캔 결과를 파일로 저장할 수 있습니다.
                </p>
                {portableSupported && (
                  <label
                    className="mt-5 mx-auto flex max-w-sm items-start gap-3 text-left text-sm"
                    title="앱과 지원되는 환경설정만 저장합니다. 전체 구성 파일은 이 컴퓨터에 남습니다."
                  >
                    <Checkbox
                      className="mt-1"
                      checked={portable}
                      onCheckedChange={checked => setPortable(checked === true)}
                    />
                    <span className="font-medium">다른 운영체제로 이동</span>
                  </label>
                )}
                <Button
                  className="mt-6 bg-blue-600 hover:bg-blue-700 text-white ring-blue-600/30 hover:ring-blue-600/50"
                  onClick={handleStartScan}
                  disabled={!engineConnected || isRunning}
                  data-testid="save-flow-start-scan"
                >
                  스캔 시작
                </Button>
              </CardContent>
            </Card>
          </motion.div>
        )}

        {/* Scanning: Progress display */}
        {phase === 'scanning' && (
          <motion.div
            key="scanning"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={transition}
            className="space-y-4"
          >
            <Card className="border-l-2 border-l-blue-500/50">
              <CardContent className="py-6 px-6">
                <div className="mb-4">
                  <CaptureProgress stage={captureStage} />
                </div>

                {/* Live activity tail */}
                {recentEvents.length > 0 && (
                  <div className="mt-3 space-y-1 border-t pt-3">
                    {recentEvents.map((event, i) => {
                      const statusKey: StatusKey = event.statusKey || 'detected';
                      const uiStatus = getPhaseAwareStatusForEvent({ statusKey, phase: 'capture', reason: event.reason });
                      const colors = getColorClasses(uiStatus.color);
                      return (
                        <div
                          key={`${event.app}-${event.timestamp}-${i}`}
                          className="flex items-center gap-2 text-xs pt-0.5"
                        >
                          <span className={`w-16 text-right font-medium ${colors.text}`}>
                            {uiStatus.shortLabel}
                          </span>
                          <span className="truncate flex-1">
                            {event.name || formatAppIdentity(event.app)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </motion.div>
        )}

        {/* Done: Result summary + Save */}
        {(phase === 'done' || phase === 'saving') && result && (
          <motion.div
            key="done"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={transition}
            className="space-y-4"
          >
            <Card className="border-l-2 border-l-blue-500/50">
              <CardContent className="py-6 px-6">
                <div className="flex items-center gap-3 mb-4">
                  <CheckCircle2 className="h-5 w-5 text-blue-500" />
                  <div>
                    <p className="text-sm font-medium">스캔 완료</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      찾은 항목: {foundPhrase}
                      {/* The headline and the cloud invitation count the same
                          captured settings (`capturedSettingIds`), one number
                          per settings group. `settingsToShow` falls back to
                          `configsIncluded` when the engine omits structured
                          `configModules`. The settings chip counts the app rows
                          its filter shows. */}
                      {appsOnlyTransfer && <> &middot; 캡처된 이식 가능 환경설정 없음</>}
                      {otherPreferencesCount > 0 && (
                        <> &middot; 이식 가능 환경설정 {otherPreferencesCount}개</>
                      )}
                      {settingsCount > 0 && (
                        <> &middot; {capturedSettingsPhrase} 캡처됨</>
                      )}
                    </p>
                  </div>
                  {autoBackupState !== 'idle' && (
                    <span
                      data-testid="auto-backup-chip"
                      className="ml-auto flex items-center gap-1.5 text-xs font-medium"
                    >
                      {autoBackupState === 'backing-up' && (
                        <>
                          <Loader2 className="h-3 w-3 animate-spin text-blue-500" />
                          <span className="text-muted-foreground">백업 중…</span>
                        </>
                      )}
                      {autoBackupState === 'backed-up' && (
                        <>
                          <Cloud className="h-3 w-3 text-blue-500" />
                          <span className="text-blue-600">백업됨</span>
                        </>
                      )}
                      {autoBackupState === 'paused' && (
                        <span className="text-warning/90">백업 일시 중지됨</span>
                      )}
                    </span>
                  )}
                </div>

                {visibleWarnings.length > 0 && (
                  <div className="mt-3 border-t pt-3" aria-label="캡처 경고">
                    <ul className="space-y-2">
                      {visibleWarnings.map((warning, index) => (
                        <li
                          key={`${warning.code}-${warning.source}-${index}`}
                          className="flex items-start gap-2 text-xs text-warning"
                        >
                          <AlertTriangle className="h-3.5 w-3.5 mt-0.5 flex-shrink-0" aria-hidden="true" />
                          <div className="min-w-0">
                            <span>{captureWarningText(warning, result.configModules ?? [])}</span>
                            <CommandWarningDetails warning={warning} />
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Unified app + settings list */}
                {result.apps.length > 0 && (
                  <div className="mt-3 border-t pt-3">
                    <div className="mb-2">
                      <p className="text-xs font-medium">{thisComputer(hostOs)}에서 찾은 앱</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        이 앱들은 다른 컴퓨터에 설정할 때 포함됩니다.
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 mb-2">
                      <FilterChip
                        onClick={clearFilters}
                        pressed={activeFilters.size === 0}
                        dimmed={activeFilters.size > 0}
                        className={`${getColorClasses('detected').bg} ${getColorClasses('detected').text}`}
                      >
                        앱 {result.apps.length}개
                      </FilterChip>
                      {appsWithSettingsCount > 0 && (
                        <>
                          <FilterChip
                            onClick={() => toggleFilter('settings')}
                            pressed={activeFilters.has('settings')}
                            dimmed={activeFilters.size > 0 && !activeFilters.has('settings')}
                            className={`${getColorClasses('success').bg} ${getColorClasses('success').text}`}
                          >
                            설정 {appsWithSettingsCount}개
                          </FilterChip>
                          <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                            <Settings2 className={`h-3 w-3 ${getColorClasses('success').text}`} aria-hidden="true" />
                            설정 캡처됨
                          </span>
                        </>
                      )}
                    </div>
                    <div className="space-y-1 max-h-64 overflow-y-auto">
                      {filterApps(result.apps).map((app) => {
                        const colors = getColorClasses('detected');
                        const hasSettings = settingsByApp.has(app.id);
                        const displayLabel = app.name || nameByAppId.get(app.id) || formatAppIdentity(app.id);
                        return (
                          <div key={app.id} className="flex items-center gap-2 text-xs pt-0.5" data-capture-app>
                            <span className={`w-16 flex-shrink-0 text-right font-medium ${colors.text}`}>감지됨</span>
                            <span className="w-4 flex-shrink-0 flex justify-center">
                              {hasSettings && (
                                <Settings2
                                  className={`h-3 w-3 ${getColorClasses('success').text}`}
                                  aria-label="이 앱의 설정이 캡처됨"
                                />
                              )}
                            </span>
                            <span className="truncate">
                              <span>{displayLabel}</span>
                            </span>
                            <span
                              className={`ml-auto flex-shrink-0 text-[10px] ${
                                hasSettings ? getColorClasses('success').text : 'text-muted-foreground'
                              }`}
                            >
                              {app.settingIds?.length ? app.settingIds.join(', ') : hasSettings ? '설정 포함됨' : '앱 설치만 포함'}
                            </span>
                            {app.source === 'msstore' && (
                              <span
                                aria-label="출처: Microsoft Store"
                                className="flex-shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground"
                              >
                                Microsoft Store
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Config-only modules: detected via settings, not winget */}
                {configOnlyModules.length > 0 && (
                  <div className="mt-3 border-t pt-3" data-testid="config-only-section">
                    <p className="text-xs font-medium text-muted-foreground">
                      설정만 포함 — 앱 설치 파일 제외
                    </p>
                    <p className="text-[11px] text-muted-foreground mt-0.5 mb-2">
                      설정은 캡처되었지만, 이 백업에는 해당 앱 설치 프로그램이 포함되지 않습니다.
                    </p>
                    <div className="space-y-1">
                      {configOnlyModules.map(mod => (
                        <div key={mod.id} className="flex items-center gap-2 text-xs">
                          <Settings2 className={`h-3 w-3 flex-shrink-0 ${getColorClasses('success').text}`} />
                          <span className="truncate">{mod.displayName}</span>
                          {mod.filesCaptured > 0 && (
                            <span className="text-muted-foreground flex-shrink-0">
                              (파일 {mod.filesCaptured}개)
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {nonAppSettingsGroups.map(({ kind, modules }) => {
                  // Engine notes per module (e.g. a value not set on this PC)
                  // name registry values, so they stay behind Details.
                  const notes = modules.flatMap((mod) => mod.warnings ?? []);
                  return (
                    <div key={kind} className="mt-3 border-t pt-3" data-testid={`captured-settings-${kind}`}>
                      <p className="text-xs font-medium text-muted-foreground">
                        {SETTINGS_GROUP_COPY[kind].heading}
                      </p>
                      <p className="text-[11px] text-muted-foreground mt-0.5 mb-2">
                        이 설정과 함께 저장됩니다. 새 {computerNoun(hostOs)}에서 복원 여부를 선택할 수 있습니다.
                      </p>
                      <div className="space-y-1">
                        {modules.map(mod => (
                          <div key={mod.id} className="flex items-center gap-2 text-xs">
                            <Settings2 className={`h-3 w-3 flex-shrink-0 ${getColorClasses('success').text}`} />
                            <span className="truncate">{mod.displayName}</span>
                          </div>
                        ))}
                      </div>
                      {notes.length > 0 && (
                        <DetailsDisclosure className="mt-2">
                          <ul className="space-y-1 text-xs text-muted-foreground">
                            {notes.map((note, index) => (
                              <li key={`${kind}-note-${index}`}>{note}</li>
                            ))}
                          </ul>
                        </DetailsDisclosure>
                      )}
                    </div>
                  );
                })}

                <div className="flex items-center gap-3 mt-6">
                  <Button
                    onClick={handleSave}
                    disabled={phase === 'saving'}
                    className="bg-blue-600 hover:bg-blue-700 text-white ring-blue-600/30 hover:ring-blue-600/50"
                    data-testid="save-flow-save-file"
                  >
                    {phase === 'saving' ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        저장 중...
                      </>
                    ) : (
                      <>
                        <Save className="h-4 w-4 mr-2" />
                        파일로 저장
                      </>
                    )}
                  </Button>
                  {/* Manual push is the fallback. Hide it once auto-backup has
                      already handled this capture (the chip shows "Backing up…"
                      / "Backed up") — showing both is contradictory. Stays
                      visible on 'idle' (auto-backup off / not eligible / consent
                      pending) and 'paused' (auth lost), where it's the recovery. */}
                  {onPushToHostedBackup &&
                    result.outputPath &&
                    !result.portable &&
                    autoBackupState !== 'backing-up' &&
                    autoBackupState !== 'backed-up' && (
                    <Button
                      variant="secondary"
                      onClick={() => onPushToHostedBackup(result.outputPath!)}
                      disabled={phase === 'saving'}
                      data-testid="save-flow-push-to-backup"
                    >
                      <Cloud className="h-4 w-4 mr-2" />
                      {hostedBackupProviderKind === 'self-hosted'
                        ? '자체 호스팅 백업에 업로드'
                        : hostedBackupProviderKind === 'endstate-cloud' ? 'Endstate Cloud에 업로드' : '백업 서비스에 업로드'}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    onClick={handleScanAgain}
                    disabled={phase === 'saving' || scanCooldown}
                  >
                    {scanCooldown ? '잠시 대기...' : '다시 스캔'}
                  </Button>
                </div>
              </CardContent>
            </Card>
          </motion.div>
        )}

        {/* Saved: durable completion state with explicit next actions */}
        {phase === 'saved' && result && (
          <motion.div
            key="saved"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={transition}
          >
            <Card className="border-l-2 border-l-green-500/50">
              <CardContent className="py-8 px-6">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="h-5 w-5 text-green-500 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{result.portable ? '이동용 파일 저장됨' : '백업 저장됨'}</p>
                    {!result.portable && (
                      <p className="text-xs text-muted-foreground mt-1">다른 컴퓨터에서 어떤 앱과 설정을 복원할 수 있는지 확인하세요.</p>
                    )}
                    {appsOnlyTransfer && <p className="text-xs text-muted-foreground mt-1">캡처된 이식 가능 환경설정 없음</p>}
                    {savedPath && (
                      <p className="text-xs text-muted-foreground mt-3 break-all">{savedPath}</p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 mt-6">
                  <Button onClick={onBack}>홈으로 돌아가기</Button>
                  {savedPath && onOpenSavedFolder && (
                    <Button
                      variant="secondary"
                      onClick={() => void onOpenSavedFolder(savedPath)}
                    >
                      <FolderOpen className="h-4 w-4 mr-2" />
                      폴더 열기
                    </Button>
                  )}
                  <Button variant="ghost" onClick={handleSave}>다른 사본 저장</Button>
                </div>

                {/* One-time Endstate Cloud invitation. Non-blocking, offered at
                    most once in the product's lifetime, and retired forever by
                    any answer. Not a gate: the local backup above is already
                    complete and fully usable without it. No price is shown —
                    the GUI has no reliable price source, and quoting one here
                    would turn an invitation into a sales surface.
                    Visual shell follows subscription-banner.tsx's BannerShell
                    tone pattern inline rather than extracting it; the codebase
                    deliberately duplicates that shell (see quota-notice.tsx). */}
                {cloudInvitationVisible && (
                  <motion.div
                    ref={cloudInvitationRef}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={transition}
                    className="mt-6"
                  >
                    <Card
                      role="status"
                      aria-live="polite"
                      data-testid="save-flow-cloud-invitation"
                      className="border-primary/30 bg-primary/10"
                    >
                      <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-start sm:justify-between">
                        <div className="flex items-start gap-3">
                          <Cloud className="h-5 w-5 mt-0.5 text-primary" aria-hidden="true" />
                          <div className="min-w-0">
                            <p className="text-sm font-medium">설정이 로컬에 저장되었습니다</p>
                            <p className="text-xs text-muted-foreground mt-0.5">
                              {joinPhrases([
                                ...(holdsApps ? [`앱 ${result.count}개`] : []),
                                ...packagePhrases,
                                ...settingsModulesParts(capturedSettingIds),
                              ])} 항목이 캡처되었습니다.
                            </p>
                            <p className="text-sm font-medium mt-4">
                              Endstate Cloud에 암호화된 버전 보관
                            </p>
                            <p className="text-xs text-muted-foreground mt-0.5">
                              백업 위치를 직접 관리하지 않고도 보호된 버전을 저장할 수 있습니다.
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-shrink-0 flex-wrap items-center gap-2">
                          <Button
                            type="button"
                            variant="primary"
                            onClick={handleAcceptCloudInvitation}
                            data-testid="save-flow-cloud-invitation-accept"
                          >
                            Endstate Cloud 열기
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            onClick={dismissCloudInvitation}
                            data-testid="save-flow-cloud-invitation-dismiss"
                          >
                            로컬에만 보관
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label="Endstate Cloud 안내 닫기"
                            onClick={dismissCloudInvitation}
                          >
                            <X className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  </motion.div>
                )}
              </CardContent>
            </Card>
          </motion.div>
        )}

        {/* Error state */}
        {phase === 'error' && (
          <motion.div
            key="error"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={transition}
          >
            <Card className="border-l-2 border-l-red-500/50">
              <CardContent className="py-6 px-6">
                <div className="flex items-center gap-3 mb-4">
                  <XCircle className="h-5 w-5 text-red-500" />
                  <div>
                    <p className="text-sm font-medium">
                      {errorOrigin === 'save' ? '저장 실패' : '스캔 실패'}
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {errorMessage}
                    </p>
                  </div>
                </div>
                <Button
                  variant="secondary"
                  onClick={handleRetry}
                  className="mt-2"
                >
                  다시 시도
                </Button>
              </CardContent>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
