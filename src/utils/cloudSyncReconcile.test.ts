import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  decideCloudSyncAction,
  parseStoredCloudSyncMeta,
  shouldApplyPulledCloudSnapshot,
  shouldProcessDeferredRealtimeSnapshot,
} from './cloudSyncReconcile.ts';

describe('decideCloudSyncAction', () => {
  it('pulls empty/cleared cloud snapshot on Phone when Laptop deletes all data and Phone taps manual sync', () => {
    const decision = decideCloudSyncAction({
      trigger: 'manual_sync',
      cloudExists: true,
      cloudUpdatedAtMs: 2000,
      lastSyncedCloudUpdatedAtMs: 1000,
      hasUnsyncedLocalChanges: false,
      hasPreviouslySyncedAccount: true,
    });
    assert.equal(decision, 'pull_cloud');
  });

  it('pulls immediately on realtime snapshot when another device writes or clears cloud data', () => {
    const decision = decideCloudSyncAction({
      trigger: 'realtime_snapshot',
      cloudExists: true,
      cloudUpdatedAtMs: 2000,
      lastSyncedCloudUpdatedAtMs: 1000,
      hasUnsyncedLocalChanges: false,
      hasPreviouslySyncedAccount: true,
    });
    assert.equal(decision, 'pull_cloud');
  });

  it('ignores self-echo realtime snapshots with same or older timestamp', () => {
    const decision = decideCloudSyncAction({
      trigger: 'realtime_snapshot',
      cloudExists: true,
      cloudUpdatedAtMs: 1000,
      lastSyncedCloudUpdatedAtMs: 1000,
      hasUnsyncedLocalChanges: false,
      hasPreviouslySyncedAccount: true,
    });
    assert.equal(decision, 'noop');
  });

  it('never clobbers a newly saved buy when a realtime snapshot arrives while a local save is in-flight', () => {
    const decision = decideCloudSyncAction({
      trigger: 'realtime_snapshot',
      cloudExists: true,
      cloudUpdatedAtMs: 2500,
      lastSyncedCloudUpdatedAtMs: 1000,
      hasUnsyncedLocalChanges: false,
      hasPreviouslySyncedAccount: true,
      isLocalSaveInFlight: true,
    });
    assert.equal(decision, 'noop');
  });

  it('never clobbers unsynced local buy edits when a background realtime snapshot arrives before save completes', () => {
    const decision = decideCloudSyncAction({
      trigger: 'realtime_snapshot',
      cloudExists: true,
      cloudUpdatedAtMs: 2500,
      lastSyncedCloudUpdatedAtMs: 1000,
      hasUnsyncedLocalChanges: true,
      hasPreviouslySyncedAccount: true,
    });
    assert.equal(decision, 'noop');
  });

  it('skips visibility_resume sync while a local save is actively writing to Firestore', () => {
    const decision = decideCloudSyncAction({
      trigger: 'visibility_resume',
      cloudExists: true,
      cloudUpdatedAtMs: 2500,
      lastSyncedCloudUpdatedAtMs: 1000,
      hasUnsyncedLocalChanges: false,
      hasPreviouslySyncedAccount: true,
      isLocalSaveInFlight: true,
    });
    assert.equal(decision, 'noop');
  });

  it('clears stale local data instead of resurrecting it if legacy deletion removed the cloud doc completely', () => {
    const decision = decideCloudSyncAction({
      trigger: 'manual_sync',
      cloudExists: false,
      cloudUpdatedAtMs: null,
      lastSyncedCloudUpdatedAtMs: 1000,
      hasUnsyncedLocalChanges: false,
      hasPreviouslySyncedAccount: true,
    });
    assert.equal(decision, 'clear_local');

    const hydrateDecision = decideCloudSyncAction({
      trigger: 'auth_hydrate',
      cloudExists: false,
      cloudUpdatedAtMs: null,
      lastSyncedCloudUpdatedAtMs: 1000,
      hasUnsyncedLocalChanges: false,
      hasPreviouslySyncedAccount: true,
    });
    assert.equal(hydrateDecision, 'clear_local');
  });

  it('pushes local portfolio when a brand-new user signs in for the very first time', () => {
    const decision = decideCloudSyncAction({
      trigger: 'auth_hydrate',
      cloudExists: false,
      cloudUpdatedAtMs: null,
      lastSyncedCloudUpdatedAtMs: null,
      hasUnsyncedLocalChanges: false,
      hasPreviouslySyncedAccount: false,
    });
    assert.equal(decision, 'push_local');
  });

  it('pushes pending offline edits when cloud has not changed since last sync', () => {
    const decision = decideCloudSyncAction({
      trigger: 'manual_sync',
      cloudExists: true,
      cloudUpdatedAtMs: 1000,
      lastSyncedCloudUpdatedAtMs: 1000,
      hasUnsyncedLocalChanges: true,
      hasPreviouslySyncedAccount: true,
    });
    assert.equal(decision, 'push_local');
  });

  it('prefers newer cloud state over older local state when cloud advanced on manual sync', () => {
    const decision = decideCloudSyncAction({
      trigger: 'manual_sync',
      cloudExists: true,
      cloudUpdatedAtMs: 3000,
      lastSyncedCloudUpdatedAtMs: 1000,
      hasUnsyncedLocalChanges: true,
      hasPreviouslySyncedAccount: true,
    });
    assert.equal(decision, 'pull_cloud');
  });

  it('pulls newer cloud updates on visibility resume when returning to phone tab', () => {
    const decision = decideCloudSyncAction({
      trigger: 'visibility_resume',
      cloudExists: true,
      cloudUpdatedAtMs: 2500,
      lastSyncedCloudUpdatedAtMs: 1000,
      hasUnsyncedLocalChanges: false,
      hasPreviouslySyncedAccount: true,
    });
    assert.equal(decision, 'pull_cloud');
  });
});

describe('shouldApplyPulledCloudSnapshot', () => {
  it('allows applying a pulled snapshot when no local mutations happened during fetch', () => {
    assert.equal(
      shouldApplyPulledCloudSnapshot({
        mutationSeqAtStart: 3,
        currentMutationSeq: 3,
        isLocalSaveInFlight: false,
        hasPendingLocalSave: false,
      }),
      true
    );
  });

  it('aborts applying a stale cloud pull if the user recorded a buy while the fetch was in-flight', () => {
    assert.equal(
      shouldApplyPulledCloudSnapshot({
        mutationSeqAtStart: 3,
        currentMutationSeq: 4,
        isLocalSaveInFlight: false,
        hasPendingLocalSave: false,
      }),
      false
    );
  });

  it('aborts applying a cloud pull while a local save is in-flight or queued', () => {
    assert.equal(
      shouldApplyPulledCloudSnapshot({
        mutationSeqAtStart: 3,
        currentMutationSeq: 3,
        isLocalSaveInFlight: true,
        hasPendingLocalSave: false,
      }),
      false
    );
    assert.equal(
      shouldApplyPulledCloudSnapshot({
        mutationSeqAtStart: 3,
        currentMutationSeq: 3,
        isLocalSaveInFlight: false,
        hasPendingLocalSave: true,
      }),
      false
    );
  });
});

describe('shouldProcessDeferredRealtimeSnapshot', () => {
  it('ignores self-echo deferred snapshot whose timestamp matches or precedes our just-committed save', () => {
    assert.equal(
      shouldProcessDeferredRealtimeSnapshot({
        deferredExists: true,
        deferredUpdatedAtMs: 5000,
        committedUpdatedAtMs: 5000,
        hasUnsyncedLocalChanges: false,
      }),
      false
    );
  });

  it('processes deferred snapshot if another device wrote a strictly newer timestamp while we were saving', () => {
    assert.equal(
      shouldProcessDeferredRealtimeSnapshot({
        deferredExists: true,
        deferredUpdatedAtMs: 6500,
        committedUpdatedAtMs: 5000,
        hasUnsyncedLocalChanges: false,
      }),
      true
    );
  });
});

describe('parseStoredCloudSyncMeta', () => {
  it('parses valid stored sync metadata cleanly', () => {
    const parsed = parseStoredCloudSyncMeta(
      JSON.stringify({
        uid: 'user-123',
        lastSyncedCloudUpdatedAtMs: 1700000000000,
        hasUnsyncedLocalChanges: false,
      })
    );
    assert.deepEqual(parsed, {
      uid: 'user-123',
      lastSyncedCloudUpdatedAtMs: 1700000000000,
      hasUnsyncedLocalChanges: false,
    });
  });

  it('returns null for corrupt or empty input', () => {
    assert.equal(parseStoredCloudSyncMeta(null), null);
    assert.equal(parseStoredCloudSyncMeta('{bad json'), null);
    assert.equal(parseStoredCloudSyncMeta(JSON.stringify({ uid: '' })), null);
  });
});
