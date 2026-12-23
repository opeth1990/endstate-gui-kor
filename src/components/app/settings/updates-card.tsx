import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { runUpdateCheck } from '@/components/UpdatePrompt';
import { useHostOs } from '@/lib/host-os';
import { isTauriRuntime } from '@/lib/tauri-bridge';

export function UpdatesCard() {
  const desktop = isTauriRuntime();
  const hostOs = useHostOs();
  // No signed Linux updater entries are published yet, so the check would only fail
  // with the updater's raw platform error. describe-cross-os-setup task 2.4
  // (openspec/changes/describe-cross-os-setup) publishes them and removes this branch.
  if (hostOs === 'linux') {
    return <Card>
      <CardHeader>
        <CardTitle>업데이트</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted-foreground">Linux용 업데이트는 아직 제공되지 않습니다.</p>
      </CardContent>
    </Card>;
  }
  return <Card>
    <CardHeader>
      <CardTitle>업데이트</CardTitle>
      <CardDescription>
        Endstate는 실행 시 자동으로 업데이트를 확인합니다. 수동으로도 확인할 수 있습니다.
      </CardDescription>
    </CardHeader>
    <CardContent>
      <Button variant="secondary" onClick={() => { void runUpdateCheck({ manual: true }); }} disabled={!desktop}>
        업데이트 확인
      </Button>
      {!desktop && (
        <p className="text-xs text-muted-foreground mt-2">
          업데이트는 데스크톱 앱에서만 사용할 수 있습니다.
        </p>
      )}
    </CardContent>
  </Card>;
}
