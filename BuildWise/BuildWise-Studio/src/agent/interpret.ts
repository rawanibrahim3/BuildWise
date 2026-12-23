import type { AgentSpec } from './buildPlan.ts';

export interface Interpretation {
  spec: AgentSpec;
  done: string[];
  cannot: string[];
}

/** Sends the client's own words to the server, which holds the AI key. */
export async function interpretRequest(request: string, spec: AgentSpec): Promise<Interpretation> {
  const res = await fetch('/api/agent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ request, spec }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `سيرفر الـ Agent مش شغال (${res.status})`);
  }
  const data = (await res.json()) as Interpretation;
  if (!data.spec || !Array.isArray(data.spec.rooms)) throw new Error('رد الـ AI مش مفهوم');
  return { spec: data.spec, done: data.done ?? [], cannot: data.cannot ?? [] };
}
