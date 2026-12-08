import { beforeEach, describe, expect, it } from 'vitest';
import { createDemoGroup } from '../demoData';
import {
  exportGroupToJson,
  GROUPS_STORAGE_KEY,
  importGroupFromJson,
  loadGroups,
  saveGroups,
} from '../localStore';

describe('localStore', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('saves and loads valid groups cleanly', () => {
    const demo = createDemoGroup();
    expect(saveGroups([demo])).toEqual({ ok: true });
    const loaded = loadGroups();
    expect(loaded.recoveredFromError).toBe(false);
    expect(loaded.groups).toEqual([demo]);
  });

  it('recovers gracefully from corrupted JSON in localStorage', () => {
    window.localStorage.setItem(GROUPS_STORAGE_KEY, '{corrupted');
    const loaded = loadGroups();
    expect(loaded.recoveredFromError).toBe(true);
    expect(loaded.groups).toEqual([]);
  });

  it('salvages valid groups when one entry in localStorage is corrupted', () => {
    const demo = createDemoGroup();
    window.localStorage.setItem(
      GROUPS_STORAGE_KEY,
      JSON.stringify([demo, { id: 'bad', name: '' }]),
    );
    const loaded = loadGroups();
    expect(loaded.recoveredFromError).toBe(true);
    expect(loaded.groups).toHaveLength(1);
    expect(loaded.groups[0]?.id).toBe(demo.id);
  });

  it('exports and imports JSON with a fresh group ID to prevent collisions', () => {
    const demo = createDemoGroup();
    const raw = exportGroupToJson(demo);
    const imported = importGroupFromJson(raw);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    expect(imported.group.id).not.toBe(demo.id);
    expect(imported.group.name).toBe(demo.name);
    expect(imported.group.expenses).toEqual(demo.expenses);
  });

  it('rejects invalid JSON or invalid schema on import', () => {
    expect(importGroupFromJson('not json')).toMatchObject({ ok: false });
    expect(importGroupFromJson(JSON.stringify({ hello: 'world' }))).toMatchObject({
      ok: false,
    });
  });
});
