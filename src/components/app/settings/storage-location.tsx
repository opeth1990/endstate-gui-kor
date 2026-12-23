import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { browseStorageFolder, getProfilesDirectory, invoke } from '@/lib/tauri-bridge';
import { isUnixHost, useHostOs } from '@/lib/host-os';
import { PROVIDER_NAMES, isWithinWindowsPath, syncDestination, unsupportedSyncFolders, type StorageDestination, type SyncProviderDiscovery } from '@/lib/storage-destination';

export function StorageLocation({ destination, onChange }: {
  destination: StorageDestination | null;
  onChange: (destination: StorageDestination | null) => void;
}) {
  const hostOs = useHostOs();
  const [providers, setProviders] = useState<SyncProviderDiscovery[]>([]);
  const [defaultPath, setDefaultPath] = useState('');
  const [error, setError] = useState('');
  const folderInput = useRef<HTMLInputElement>(null);
  // Typed text stays a draft until blur or Enter. Committing each keystroke
  // would list every partial path ("D:", "D:\S") and toast its errors.
  const [draft, setDraft] = useState(destination?.path || '');
  useEffect(() => { setDraft(destination?.path || ''); }, [destination?.path]);
  // A typed folder and a picked folder go through the same host check: the host makes the folder when it
  // is missing and refuses anything it cannot use, with one plain line.
  const keepFolder = async (path: string) => {
    let problem: string | null;
    try {
      problem = await invoke<string | null>('prepare_storage_folder', { path });
    } catch (e) {
      setError(String(e));
      return;
    }
    if (problem) { setError(problem); return; }
    setError('');
    onChange({ kind: 'folder', path });
  };
  const commitDraft = async () => {
    if (!draft.trim()) { setDraft(destination?.path || ''); setError(''); return; }
    if (draft === destination?.path) return;
    await keepFolder(draft);
  };
  // An arrow key selects the radio it moves onto, and focus has to stay there for the next arrow press.
  // Only a pointer choice of "Custom folder" moves on to the text box.
  const selectedByKey = useRef(false);
  useEffect(() => {
    let cancelled = false;
    getProfilesDirectory(null).then(path => { if (!cancelled) setDefaultPath(path); })
      .catch(e => { if (!cancelled) setError(String(e)); });
    invoke<SyncProviderDiscovery[]>('discover_sync_folders').then(results => {
      if (!cancelled) setProviders(results);
    }).catch(() => {
      if (!cancelled) setProviders(unsupportedSyncFolders().map(p => ({ ...p, status: 'error', message: '폴더 탐색에 실패했습니다. 사용자 지정 폴더를 선택하거나 설정을 다시 연 뒤 시도하세요.' })));
    });
    return () => { cancelled = true; };
  }, []);
  const locations = providers.flatMap(p => p.locations);
  // The radio shows the stored destination and nothing else: a refused entry changes neither.
  const selected = destination === null ? 'default' :
    locations.find(l => isWithinWindowsPath(destination.path, syncDestination(l.path).path) &&
      isWithinWindowsPath(syncDestination(l.path).path, destination.path))?.id || 'custom';
  // Sync-folder discovery only exists on Windows, so on Linux and macOS every
  // provider answers "unsupported" with the same text: show it once, unlabelled.
  const discoveryUnsupported = isUnixHost(hostOs) && providers.length > 0 && providers.every(p => p.status === 'unsupported');
  const syncedDefault = providers.find(p => p.provider === 'onedrive')?.locations.some(l => isWithinWindowsPath(defaultPath, l.path));
  return <Card>
    <CardHeader>
      <CardTitle>저장 위치</CardTitle>
      <CardDescription>Endstate가 설정 파일을 읽고 저장할 위치를 선택합니다.</CardDescription>
    </CardHeader>
    <CardContent className="space-y-4">
      <RadioGroup aria-label="저장 위치" value={selected}
        onKeyDown={() => { selectedByKey.current = true; }}
        onPointerDown={() => { selectedByKey.current = false; }}
        onValueChange={value => {
        if (value === 'default') onChange(null);
        else if (value === 'custom') { if (!selectedByKey.current) folderInput.current?.focus(); }
        else {
          const location = locations.find(l => l.id === value);
          if (location) onChange(syncDestination(location.path));
        }
      }}>
        <div className="flex items-start gap-2">
          <RadioGroupItem id="storage-default" value="default" />
          <label htmlFor="storage-default" className="text-sm">{isUnixHost(hostOs) ? '기본 폴더' : '문서 (기본값)'}
            {syncedDefault && <span className="block text-xs text-muted-foreground">OneDrive와 동기화됨</span>}
            <span className="block text-xs text-muted-foreground break-all">{defaultPath}</span>
          </label>
        </div>
        {providers.length === 0 && <p className="text-sm text-muted-foreground">동기화 폴더 검색 중...</p>}
        {discoveryUnsupported && <p className="text-xs text-muted-foreground">{providers[0].message}</p>}
        {!discoveryUnsupported && providers.map(provider => <div key={provider.provider} className="space-y-2">
          {provider.locations.map(location => <div key={location.id} className="flex items-start gap-2">
            <RadioGroupItem id={`storage-${location.id}`} value={location.id} />
            <label htmlFor={`storage-${location.id}`} className="text-sm">{location.label}
              <span className="block text-xs text-muted-foreground break-all">{syncDestination(location.path).path}</span>
            </label>
          </div>)}
          {(provider.status !== 'detected') && <p className="text-xs text-muted-foreground">
            {PROVIDER_NAMES[provider.provider]}: {provider.message || '감지되지 않았습니다. 동기화 앱을 설치·설정하거나 폴더를 직접 선택하세요.'}
          </p>}
        </div>)}
        <div className="flex items-center gap-2">
          <RadioGroupItem id="storage-custom" value="custom" />
          <label htmlFor="storage-custom" className="text-sm">사용자 지정 폴더</label>
        </div>
      </RadioGroup>
      <div className="flex gap-2">
        <Input ref={folderInput} aria-label="사용자 지정 저장 폴더" value={draft}
          placeholder="폴더 경로 입력"
          onChange={e => { setError(''); setDraft(e.target.value); }}
          onBlur={commitDraft}
          onKeyDown={e => { if (e.key === 'Enter') commitDraft(); }} />
        <Button variant="secondary" onClick={async () => {
          try {
            const folder = await browseStorageFolder();
            // Cancelling the picker changes nothing: a refused typed path keeps its alert, so the field
            // never shows a path that is not the folder in use while no alert says why.
            if (!folder) return;
            // The picked folder replaces the typed text, so the field and any alert name the same path,
            // also when the pick is the folder already in use and the stored destination does not change.
            setDraft(folder);
            await keepFolder(folder);
          } catch (e) {
            setDraft(destination?.path || '');
            setError(String(e));
          }
        }}>찾아보기</Button>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <p className="text-xs text-muted-foreground">이 위치의 파일은 원본 그대로 동기화되며 Endstate에서 암호화하지 않습니다.</p>
    </CardContent>
  </Card>;
}
