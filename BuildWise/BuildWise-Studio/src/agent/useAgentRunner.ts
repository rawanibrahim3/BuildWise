import { useCallback, useEffect, useState } from 'react';
import type { BuildWiseSceneV1 } from '../types/scene.ts';
import type { AgentStep } from './buildPlan.ts';

export type AgentStatus = 'idle' | 'running' | 'paused' | 'done';

interface Options {
  commitScene: (updater: (prev: BuildWiseSceneV1) => BuildWiseSceneV1) => void;
  onStep: (step: AgentStep) => void;
}

export function useAgentRunner({ commitScene, onStep }: Options) {
  const [steps, setSteps] = useState<AgentStep[]>([]);
  const [done, setDone] = useState(0);
  const [status, setStatus] = useState<AgentStatus>('idle');
  const [delay, setDelay] = useState(1100);

  const runNext = useCallback(() => {
    const step = steps[done];
    if (!step) return;
    commitScene(step.apply);
    onStep(step);
    setDone(done + 1);
    if (done + 1 >= steps.length) setStatus('done');
  }, [steps, done, commitScene, onStep]);

  useEffect(() => {
    if (status !== 'running') return;
    const t = window.setTimeout(runNext, delay);
    return () => window.clearTimeout(t);
  }, [status, delay, runNext]);

  const start = useCallback((next: AgentStep[]) => {
    setSteps(next);
    setDone(0);
    setStatus('running');
  }, []);
  const pause = useCallback(() => setStatus('paused'), []);
  const resume = useCallback(() => setStatus('running'), []);
  const reset = useCallback(() => {
    setSteps([]);
    setDone(0);
    setStatus('idle');
  }, []);

  return { steps, done, status, delay, setDelay, start, pause, resume, stepOnce: runNext, reset };
}
