export type CloudSyncTrigger =
  | 'auth_hydrate'
  | 'manual_sync'
  | 'realtime_snapshot'
  | 'visibility_resume';

export type CloudSyncDecision = 'pull_cloud' | 'push_local' | 'clear_local' | 'noop';

export interface CloudSyncReconcileInput {
  trigger: CloudSyncTrigger;
  cloudExists: boolean;
  cloudUpdatedAtMs: number | null;
  lastSyncedCloudUpdatedAtMs: number | null;
  hasUnsyncedLocalChanges: boolean;
  hasPreviouslySyncedAccount: boolean;
  isLocalSaveInFlight?: boolean;
}

export interface StoredCloudSyncMeta {
  uid: string;
  lastSyncedCloudUpdatedAtMs: number | null;
  hasUnsyncedLocalChanges: boolean;
}

/**
 * Pure, deterministic cross-device cloud sync decision engine.
 *
 * Guarantees that:
 * 1. An in-flight local save or unsynced local edit is NEVER overwritten by a
 *    self-echo or background real-time snapshot while saving to Firestore.
 * 2. Deleting/clearing cloud data on Device A is ALWAYS pulled down to Device B
 *    (via real-time snapshot, app open, visibility resume, or pressing "مزامنة")
 *    instead of Device B re-uploading its stale cached portfolio.
 * 3. Even if an older version deleted `/users/{uid}` completely (`cloudExists === false`),
 *    a previously synced device with no local edits clears its stale local data
 *    instead of resurrecting deleted stocks into the cloud.
 * 4. A brand-new user signing in for the first time still uploads their local portfolio.
 * 5. Offline edits on a device are pushed when the cloud has not advanced past
 *    the last synced version.
 */
export function decideCloudSyncAction(input: CloudSyncReconcileInput): CloudSyncDecision {
  const {
    trigger,
    cloudExists,
    cloudUpdatedAtMs,
    lastSyncedCloudUpdatedAtMs,
    hasUnsyncedLocalChanges,
    hasPreviouslySyncedAccount,
    isLocalSaveInFlight = false,
  } = input;

  // Never let a background snapshot or tab-focus resume race with an active local save
  if (isLocalSaveInFlight && (trigger === 'realtime_snapshot' || trigger === 'visibility_resume')) {
    return 'noop';
  }

  const cloudIsNewer =
    cloudUpdatedAtMs !== null &&
    (lastSyncedCloudUpdatedAtMs === null || cloudUpdatedAtMs > lastSyncedCloudUpdatedAtMs);

  const cloudUnchangedOrOlder =
    cloudUpdatedAtMs !== null &&
    lastSyncedCloudUpdatedAtMs !== null &&
    cloudUpdatedAtMs <= lastSyncedCloudUpdatedAtMs;

  if (!cloudExists) {
    if (hasUnsyncedLocalChanges) {
      return 'push_local';
    }
    if (hasPreviouslySyncedAccount) {
      return 'clear_local';
    }
    if (trigger === 'auth_hydrate' || trigger === 'manual_sync') {
      return 'push_local';
    }
    return 'noop';
  }

  // Cloud document exists (including authoritative empty snapshots after "Delete All")
  if (trigger === 'realtime_snapshot') {
    if (hasUnsyncedLocalChanges || cloudUnchangedOrOlder) {
      return 'noop';
    }
    return 'pull_cloud';
  }

  if (trigger === 'visibility_resume') {
    if (hasUnsyncedLocalChanges && !cloudIsNewer) {
      return 'push_local';
    }
    if (!cloudUnchangedOrOlder) {
      return 'pull_cloud';
    }
    return 'noop';
  }

  if (trigger === 'auth_hydrate') {
    if (hasUnsyncedLocalChanges && cloudUnchangedOrOlder) {
      return 'push_local';
    }
    return 'pull_cloud';
  }

  // trigger === 'manual_sync'
  if (hasUnsyncedLocalChanges) {
    if (cloudIsNewer) {
      return 'pull_cloud';
    }
    return 'push_local';
  }

  // No unsynced local changes: manual sync ALWAYS pulls fresh state from cloud
  return 'pull_cloud';
}

/**
 * Returns true only when it is safe to apply a fetched cloud snapshot to local React state.
 * Aborts if the user performed any local mutation while the cloud read was in-flight,
 * or if a local cloud save is currently running/queued.
 */
export function shouldApplyPulledCloudSnapshot(params: {
  mutationSeqAtStart: number;
  currentMutationSeq: number;
  isLocalSaveInFlight: boolean;
  hasPendingLocalSave: boolean;
}): boolean {
  return (
    params.mutationSeqAtStart === params.currentMutationSeq &&
    !params.isLocalSaveInFlight &&
    !params.hasPendingLocalSave
  );
}

/**
 * Determines whether a realtime snapshot that arrived during an in-flight local save
 * actually represents a newer change from ANOTHER device and should be reconciled after the save completes.
 */
export function shouldProcessDeferredRealtimeSnapshot(params: {
  deferredExists: boolean;
  deferredUpdatedAtMs: number | null;
  committedUpdatedAtMs: number | null;
  hasUnsyncedLocalChanges: boolean;
}): boolean {
  if (params.hasUnsyncedLocalChanges) return false;
  if (!params.deferredExists) return true;
  if (params.deferredUpdatedAtMs === null) return false;
  if (params.committedUpdatedAtMs === null) return true;
  return params.deferredUpdatedAtMs > params.committedUpdatedAtMs;
}

export function parseStoredCloudSyncMeta(raw: string | null): StoredCloudSyncMeta | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredCloudSyncMeta>;
    if (!parsed || typeof parsed.uid !== 'string' || !parsed.uid.trim()) {
      return null;
    }
    return {
      uid: parsed.uid.trim(),
      lastSyncedCloudUpdatedAtMs:
        typeof parsed.lastSyncedCloudUpdatedAtMs === 'number' &&
        Number.isFinite(parsed.lastSyncedCloudUpdatedAtMs)
          ? parsed.lastSyncedCloudUpdatedAtMs
          : null,
      hasUnsyncedLocalChanges: Boolean(parsed.hasUnsyncedLocalChanges),
    };
  } catch {
    return null;
  }
}
