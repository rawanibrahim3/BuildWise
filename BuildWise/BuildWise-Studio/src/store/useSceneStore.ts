import { useCallback, useEffect, useState } from 'react';
import type { BuildWiseSceneV1 } from '../types/scene.ts';
import { createStarterScene } from '../data/defaultScene.ts';

const LOCAL_CACHE_KEY = 'buildwise_3d_active_scene_v1';
const MAX_HISTORY = 40;

export function useSceneStore() {
  const [scene, setScene] = useState<BuildWiseSceneV1>(() => createStarterScene());
  const [past, setPast] = useState<BuildWiseSceneV1[]>([]);
  const [future, setFuture] = useState<BuildWiseSceneV1[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'info' | 'error' } | null>(null);

  const showToast = useCallback((message: string, type: 'info' | 'error' = 'info') => {
    setToast({ message, type });
    window.setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 3200);
  }, []);

  // Load latest saved project from backend on first boot
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/projects');
        if (!res.ok) throw new Error('API unreachable');
        const data = await res.json();
        const firstId = data.projects?.[0]?.id;
        if (firstId) {
          const prRes = await fetch(`/api/projects/${encodeURIComponent(firstId)}`);
          if (prRes.ok) {
            const prData = await prRes.json();
            if (active && prData.project?.scene) {
              setScene(prData.project.scene);
              setPast([]);
              setFuture([]);
              setDirty(false);
              setLastSavedAt(prData.project.updatedAt);
              return;
            }
          }
        }
      } catch {
        const cached = localStorage.getItem(LOCAL_CACHE_KEY);
        if (cached && active) {
          try {
            setScene(JSON.parse(cached) as BuildWiseSceneV1);
          } catch {
            // keep starter scene
          }
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const commitScene = useCallback(
    (updater: (prev: BuildWiseSceneV1) => BuildWiseSceneV1) => {
      setScene((prev) => {
        const next = {
          ...updater(prev),
          updatedAt: new Date().toISOString(),
        };
        setPast((p) => [...p.slice(-(MAX_HISTORY - 1)), prev]);
        setFuture([]);
        setDirty(true);
        try {
          localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(next));
        } catch {
          // ignore storage quota errors
        }
        return next;
      });
    },
    []
  );

  const loadScene = useCallback((nextScene: BuildWiseSceneV1, savedAt?: string) => {
    setScene(nextScene);
    setPast([]);
    setFuture([]);
    setDirty(false);
    setLastSavedAt(savedAt ?? nextScene.updatedAt);
    try {
      localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(nextScene));
    } catch {
      // ignore
    }
  }, []);

  const undo = useCallback(() => {
    setPast((p) => {
      if (p.length === 0) return p;
      const previous = p[p.length - 1];
      setFuture((f) => [scene, ...f.slice(0, MAX_HISTORY - 1)]);
      setScene(previous);
      setDirty(true);
      return p.slice(0, -1);
    });
  }, [scene]);

  const redo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setPast((p) => [...p.slice(-(MAX_HISTORY - 1)), scene]);
      setScene(next);
      setDirty(true);
      return f.slice(1);
    });
  }, [scene]);

  const saveProject = useCallback(async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(scene.projectId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scene }),
      });
      if (!res.ok) {
        // Fallback create project if not yet stored
        if (res.status === 404) {
          const impRes = await fetch('/api/projects/import', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ scene }),
          });
          if (!impRes.ok) throw new Error('Could not persist project');
          const impData = await impRes.json();
          setScene(impData.project.scene);
          setLastSavedAt(impData.project.updatedAt);
          setDirty(false);
          showToast('Project saved to studio database.');
          return;
        }
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      setLastSavedAt(data.project.updatedAt);
      setDirty(false);
      showToast('Project saved.');
    } catch (err) {
      showToast(err instanceof Error ? `Save failed: ${err.message}` : 'Save failed.', 'error');
    } finally {
      setSaving(false);
    }
  }, [scene, showToast]);

  return {
    scene,
    commitScene,
    loadScene,
    undo,
    redo,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    dirty,
    saving,
    lastSavedAt,
    saveProject,
    toast,
    showToast,
  };
}
