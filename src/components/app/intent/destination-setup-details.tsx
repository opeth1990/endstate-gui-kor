import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import type { ApplyAction, DestinationChoice, DestinationChoices, PortableSettingResult } from '@/types';
import { moduleNamesFromActions } from '@/lib/module-names';
import { packageRowIdentity } from '@/lib/source-inventory';

/** The reasons whose sentence names what the row is: an app, or a source package left to the person. */
const kindReasons = (noun: 'app' | 'package') => new Map(Object.entries({
  excluded_by_profile: noun === 'app' ? '이 앱을 건너뛰도록 선택했습니다.' : '이 패키지를 건너뛰도록 선택했습니다.',
  unsupported_on_linux: noun === 'app' ? '이 앱은 Linux에서 지원되지 않습니다.' : '이 패키지는 Linux에서 지원되지 않습니다.',
  unsupported_on_windows: noun === 'app' ? '이 앱은 Windows에서 지원되지 않습니다.' : '이 패키지는 Windows에서 지원되지 않습니다.',
  unsupported_on_darwin: noun === 'app' ? '이 앱은 macOS에서 지원되지 않습니다.' : '이 패키지는 macOS에서 지원되지 않습니다.',
}));

const reasons = new Map([...kindReasons('app'), ...Object.entries({
  host_provided: '이 컴퓨터에 이미 설치되어 있습니다.',
  native_unknown: '패키지 관리자에서 이 패키지를 확인할 수 없습니다.',
  native_missing: '구성된 저장소에 일치하는 패키지가 없습니다.',
  native_metadata_missing: '이 시스템에 대한 패키지 정보가 없습니다.',
  native_ambiguous: '이 앱과 일치하는 패키지가 여러 개 있습니다.',
  native_approval_unavailable: '이 시스템에서는 별도 패키지 승인을 지원하지 않습니다.',
  native_preview_required: 'endstate native 명령으로 이 패키지를 미리 확인하세요.',
  choose_playback_device: '이 컴퓨터의 재생 장치를 선택하세요.',
  playback_unavailable: '선택한 재생 장치를 이 컴퓨터에서 사용할 수 없습니다.',
  playback_discovery_failed: '재생 장치를 확인할 수 없습니다.',
  choose_in_system_settings: 'Windows 설정의 기본 앱에서 이 앱을 선택하세요.',
  handler_overridden: '데스크톱에 다른 기본 앱이 설정되어 있습니다.',
  handler_unavailable: '일치하는 데스크톱 항목이 없습니다.',
  conflicting_handlers: '두 앱이 동일한 기본 앱을 요청합니다. 하나를 선택하세요.',
  setting_write_failed: '이 설정을 적용하거나 확인할 수 없습니다.',
  setting_owner_unavailable: '이 설정은 원본 앱의 일치하는 설치가 필요합니다.',
  invalid_setting: '지원 범위를 벗어난 값입니다.',
  setting_unreadable: '이 설정을 읽을 수 없습니다.',
  missing: '이 컴퓨터에 아직 설치되지 않았습니다.',
  no_package_identity: '프로필에 이 앱의 패키지 ID가 없습니다.',
  conflicting_install_claim: '카탈로그에 충돌하는 패키지가 있습니다.',
  ambiguous_install: '카탈로그에 여러 설치 프로그램 후보가 있습니다.',
  consent_required: '이 매칭은 승인이 필요합니다.',
  unfree_consent_required: '이 패키지는 비자유 소프트웨어 승인이 필요합니다.',
  alternative_not_available: '저장된 대안 패키지를 사용할 수 없습니다.',
  duplicate_package: '이 설정의 다른 앱이 동일한 패키지를 사용합니다.',
  restore_disabled: '설정 복원이 꺼져 있습니다.',
  setting_unavailable: '여기서는 이 설정을 사용할 수 없습니다.',
  package_unavailable: '이 앱을 사용할 수 없습니다.',
  setting_conflict: '설정 이후 값이 변경되었습니다.',
  config_drift: '설정이 저장된 상태와 다릅니다.',
  restore_not_enabled: '설정 복원이 꺼져 있었습니다.',
})]);

export function reasonText(reason: string | undefined) {
  if (!reason) return null;
  return reasons.get(reason) ?? reason;
}

/**
 * Why a row is as it is, in plain words. A reason code the GUI knows reads as its own text. For a
 * code it does not know, the engine's sentence stands, without the `(module <id>)` and `: <note>`
 * parts that the engine appends: people do not read module ids, and the note has its own line.
 */
function rowReason(action: ApplyAction, noun: 'app' | 'package'): string | null {
  const mapping = action.mapping;
  const code = mapping?.reason ?? action.reason;
  const known = code ? kindReasons(noun).get(code) ?? reasons.get(code) : undefined;
  if (known) return known;
  let sentence = action.message?.trim() ?? '';
  if (mapping?.note && sentence.endsWith(`: ${mapping.note}`)) sentence = sentence.slice(0, -(mapping.note.length + 2));
  if (mapping?.moduleId) sentence = sentence.replace(` (module ${mapping.moduleId})`, '');
  return sentence || null;
}

export function DestinationSetupDetails({
  actions,
  choices,
  onChange,
}: {
  actions: ApplyAction[] | undefined;
  choices?: DestinationChoices;
  onChange?: (sourceId: string, choice: DestinationChoice | null, scope?: 'app' | 'device') => void;
}) {
  const mapped = actions?.filter(action => action.mapping) ?? [];
  if (!mapped.length) return null;
  const packageNames = new Map(mapped.flatMap(action => {
    const native = action.mapping?.native;
    return native ? [[native.ref, native.package] as const] : [];
  }));
  return (
    <section aria-label="대상 PC 매칭" className="mt-4 space-y-3">
      <p className="text-sm font-medium">대상 PC 매칭</p>
      <div className="max-h-72 space-y-2 overflow-y-auto">
      {mapped.map(action => {
        const mapping = action.mapping!;
        const sourceId = mapping.sourceId;
        const choice = sourceId && choices && Object.prototype.hasOwnProperty.call(choices, sourceId) ? choices[sourceId] : undefined;
        const lossyApproved = !!choice && 'allowLossy' in choice && choice.allowLossy === true;
        const unfreeApproved = mapping.requiresUnfree === true && !!choice && 'allowUnfree' in choice && choice.allowUnfree === true;
        let selected = 'default';
        if (choice && 'skip' in choice) selected = 'skip';
        if (lossyApproved) selected = 'allow-lossy';
        if (choice && 'alternative' in choice) selected = `alternative:${choice.alternative}`;
        const suggestions = mapping.suggestions ?? [];
        const allowLossy = mapping.reason === 'consent_required' || lossyApproved;
        // The engine names a source package it leaves to the person by `<manager>:<name>`: the row shows the package, its manager beside it, and speaks of a package.
        const identity = packageRowIdentity({ id: action.id, name: action.name }, sourceId);
        const noun = identity ? 'package' : 'app';
        const name = identity?.name ?? (action.name || sourceId || action.id);
        const reason = rowReason(action, noun);
        const native = mapping.native;
        return (
          <div key={action.id} className="rounded-md border p-3 text-xs">
            <p className="break-words font-medium">
              {name}
              {identity && <span className="font-normal text-muted-foreground"> · {identity.manager}</span>}
            </p>
            <p className="break-words text-muted-foreground">
              {reason ?? (mapping.class === 'exact' ? '정확히 일치' : mapping.class === 'lossy' ? '차이점이 허용된 매칭' : '매칭 상태 알 수 없음')}
            </p>
            {!native && action.ref && <p className="break-words text-muted-foreground">매칭된 패키지 · {action.ref}</p>}
            {mapping.note && <p className="mt-1 break-words text-muted-foreground">{mapping.note}</p>}
            {native && (
              <details className="mt-2 break-words">
                <summary className="cursor-pointer">System package · {native.package}</summary>
                <p>{[native.distribution, native.release, native.architecture].filter(Boolean).join(' · ')}</p>
                {native.transport && <p>Installer · {native.transport}</p>}
                {native.replaces?.map(pkg => <p key={pkg}>Conflicts with {pkg}</p>)}
                {native.simulation && <p>{native.simulation === 'complete' ? 'Estimated package changes' : 'Package preview incomplete'}</p>}
                {native.simulationGroup && (
                  <p>{native.simulationGroup === native.ref
                    ? 'This preview includes all selected system packages.'
                    : `See ${packageNames.get(native.simulationGroup) ?? native.simulationGroup} for the combined preview.`}</p>
                )}
                {native.effects?.map(effect => (
                  <p key={JSON.stringify([effect.action, effect.packageId])}>{effect.action} · {effect.packageId}</p>
                ))}
                {native.restarts?.map(pkg => <p key={pkg}>Restart required · {pkg}</p>)}
              </details>
            )}
            {sourceId && choices && onChange && (
              <>
              <Select value={selected} onValueChange={(value) => {
                if (value === 'default') onChange(sourceId, unfreeApproved ? { allowUnfree: true } : null);
                else if (value === 'skip') onChange(sourceId, { skip: true });
                else if (value === 'allow-lossy' && allowLossy) {
                  onChange(sourceId, unfreeApproved ? { allowLossy: true, allowUnfree: true } : { allowLossy: true });
                }
                else {
                  const alternative = suggestions.find(option => value === `alternative:${option.id}`);
                  if (alternative) onChange(sourceId, { alternative: alternative.id });
                }
              }}>
                <SelectTrigger aria-label={`Destination choice for ${name}`} className="mt-2 h-8">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="default">기본 매칭 사용</SelectItem>
                  <SelectItem value="skip">{noun === 'app' ? '이 앱 건너뛰기' : '이 패키지 건너뛰기'}</SelectItem>
                  {allowLossy && <SelectItem value="allow-lossy">차이점이 있어도 이 매칭 허용</SelectItem>}
                  {suggestions.map(option => (
                    <SelectItem key={option.id} value={`alternative:${option.id}`}>
                      {option.note ? `${option.name} · ${option.note}` : option.name}
                    </SelectItem>
                  ))}
                  {choice && 'alternative' in choice && !suggestions.some(option => option.id === choice.alternative) && (
                    <SelectItem value={`alternative:${choice.alternative}`} disabled>저장된 대안을 사용할 수 없음</SelectItem>
                  )}
                </SelectContent>
              </Select>
              {mapping.requiresUnfree && !(choice && ('skip' in choice || 'alternative' in choice)) && (
                <label className="mt-2 flex items-center gap-2">
                  <Checkbox
                    checked={unfreeApproved}
                    onCheckedChange={checked => {
                      if (checked === true) {
                        onChange(sourceId, lossyApproved ? { allowLossy: true, allowUnfree: true } : { allowUnfree: true });
                      } else {
                        onChange(sourceId, lossyApproved ? { allowLossy: true } : null);
                      }
                    }}
                  />
                  Allow non-free software
                </label>
              )}
              </>
            )}
          </div>
        );
      })}
      </div>
    </section>
  );
}

const settingStatuses = new Map(Object.entries({
  planned: '복원 예정',
  present: '이미 일치',
  drift: '이 기기와 다름',
  applied: '복원됨',
  reverted: '실행 취소됨',
  kept: '유지됨',
  skipped: '건너뜀',
  failed: '실패',
  pass: '확인됨',
  skip: '건너뜀',
  fail: '실패',
}));

function PlaybackDeviceChoice({ sourceId, appName, devices, choices, onChange }: {
  sourceId: string;
  appName: string;
  devices: string[];
  choices: DestinationChoices;
  onChange: (sourceId: string, choice: DestinationChoice | null, scope?: 'app' | 'device') => void;
}) {
  const saved = choices[sourceId];
  const selected = saved && 'playbackDevice' in saved ? saved.playbackDevice : '';
  return (
    <Select value={selected || 'keep'} onValueChange={(id) => {
      if (id === 'keep') onChange(sourceId, null, 'device');
      else if (devices.includes(id)) onChange(sourceId, { playbackDevice: id }, 'device');
    }}>
      <SelectTrigger aria-label={`Playback device for ${appName}`} className="mt-2 h-8">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="keep">Keep current output</SelectItem>
        {selected && !devices.includes(selected) && (
          <SelectItem disabled value={selected}>Saved output unavailable</SelectItem>
        )}
        {devices.map(id => <SelectItem key={id} value={id}>{id}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

/**
 * The app a setting belongs to, as a person knows it. `appId` is the id of one of the run's
 * apps, and that app carries the display name; the ids are the fallback when the run has none.
 */
export function settingAppName(
  item: { appId?: string; moduleId?: string; name?: string },
  actions: ReadonlyArray<Pick<ApplyAction, 'id' | 'name' | 'mapping'>> | undefined,
): string | undefined {
  return (item.appId && actions?.find(action => action.id === item.appId)?.name)
    || item.name
    || (item.moduleId && moduleNamesFromActions(actions).get(item.moduleId))
    || item.appId || item.moduleId || undefined;
}

export function SetupSettingResults({ items, actions, undo = false, choices, onChange }: {
  choices?: DestinationChoices;
  /** The run's apps, to name the app that a setting belongs to: `settings[].appId` is `actions[].id`. */
  actions?: ApplyAction[];
  onChange?: (sourceId: string, choice: DestinationChoice | null, scope?: 'app' | 'device') => void;
  items: Array<Pick<PortableSettingResult, 'id' | 'status' | 'reason' | 'sourceId' | 'playbackDevices'> & { appId?: string; moduleId?: string; name?: string }> | undefined;
  undo?: boolean;
}) {
  if (!items?.length) return null;
  return (
    <section aria-label="설정 결과" className="mt-4">
      <p className="mb-1 text-sm font-medium">설정</p>
      <ul className="max-h-64 space-y-1 overflow-y-auto text-xs">
        {items.map((item, index) => (
          <li key={JSON.stringify([item.appId, item.moduleId, item.id, index])} className="break-words rounded-md border px-2 py-1.5">
            <span className="font-medium">{[settingAppName(item, actions), item.id].filter(Boolean).join(' · ')}</span>
            <span className="text-muted-foreground">
              {' · '}{undo && item.status === 'planned' ? '되돌릴 예정' : settingStatuses.get(item.status) ?? '알 수 없음'}
              {item.reason ? ` · ${reasonText(item.reason)}` : ''}
            </span>
            {choices && onChange && item.sourceId && item.playbackDevices?.length ? (
              <PlaybackDeviceChoice
                sourceId={item.sourceId}
                appName={settingAppName(item, actions) || item.sourceId}
                devices={item.playbackDevices}
                choices={choices}
                onChange={onChange}
              />
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
