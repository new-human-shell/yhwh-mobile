import * as Background from 'expo-background-task';
import * as Tasks from 'expo-task-manager';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { isDraft, reconcile, type Cloud } from './cloud';
import { loadState, type Entry } from './files';
import { syncInBackground } from './cloud-jobs';

const taskName = 'yhwh-cloud-folders';
let active: AbortController | undefined;
let drafts: Entry[] = [];
let registration = Promise.resolve();

// Android can start the JS bundle without mounting the React tree. Reload
// bindings, grants and Samuel mode from the same state used by the editor.
Tasks.defineTask(taskName, async () => {
  const { Success, Failed } = Background.BackgroundTaskResult;
  if (active || AppState.currentState === 'active') return Success;
  const controller = new AbortController();
  active = controller;
  const expiration = Platform.OS === 'ios'
    ? Background.addExpirationListener(() => controller.abort()) : undefined;
  try {
    const { signal } = controller;
    const ok = await syncInBackground(await loadState({}), signal, cloud =>
      reconcile(cloud, signal, {
        status() {}, changed() {},
        busy: (root, path) => isDraft(drafts, root, path),
      }));
    return ok ? Success : Failed;
  } catch {
    return Failed;
  } finally {
    expiration?.remove();
    active = undefined;
  }
});

export function useCloudBackground(clouds: Cloud[], enabled: boolean, openDrafts: Entry[]) {
  useEffect(() => { drafts = openDrafts; }, [openDrafts]);
  useEffect(() => {
    active?.abort();
    const scheduled = enabled && clouds.some(cloud => cloud.folder);
    registration = registration.then(async () => {
      if (!await Tasks.isAvailableAsync()) return;
      if (scheduled) {
        await Background.registerTaskAsync(taskName, { minimumInterval: 15 });
      } else if (await Tasks.isTaskRegisteredAsync(taskName)) {
        await Background.unregisterTaskAsync(taskName);
      }
    }).catch(error => console.warn('Background sync unavailable', error));
  }, [clouds, enabled]);
}
