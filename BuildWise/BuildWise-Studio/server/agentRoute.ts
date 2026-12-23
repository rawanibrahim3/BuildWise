import type { Request, Response } from 'express';
// POST /api/agent  { request, spec } -> { spec, done, cannot }
// Needs GEMINI_API_KEY in .env (optional GEMINI_MODEL).

const SYSTEM = `You edit a house design spec according to the client's request (often Egyptian Arabic).
Return JSON only: {"spec": <full updated spec>, "done": [..], "cannot": [..]}.
Spec: {projectName, landLength, landWidth (metres, 8-1000), floors (1-3), wallColor, floorColor, furnitureColor (hex),
garden: "none"|"garden"|"pool", rooms: [{name (Arabic), kind: "living"|"kitchen"|"bedroom"|"bathroom"|"office"|"dining"|"other",
floor (0 = ground), length?, width? (metres), ensuite? (private bathroom inside), wallColor?, floorColor?,
furnitureColor?, furniture?: ["sofas"|"beds"|"dressing"|"kitchen"|"bathroom"|"office"|"tables"|"chairs"|"climate"|"storage"]}]}.
The spec may start with no rooms: then design the whole house from the request, choosing sensible floors, rooms and furniture without asking questions.
Rules: change only what the client asked for and keep everything else. Set length/width only when the client gives a size.
"done" lists, in Egyptian Arabic, each change you made. "cannot" lists, in Egyptian Arabic, every part of the request
this spec cannot express (for example stairs, a specific window position, or an item outside the furniture categories).
Never claim something in "done" that the spec does not contain.`;

export async function agentRoute(req: Request, res: Response) {
  try {
    const { request, spec } = req.body ?? {};
    if (typeof request !== 'string' || !request.trim() || request.length > 2000 || !spec) {
      return res.status(400).json({ error: 'bad request' });
    }
    const key = process.env.GEMINI_API_KEY;
    if (!key || key === 'MY_GEMINI_API_KEY') {
      return res.status(503).json({ error: 'مفيش مفتاح Gemini في ملف .env' });
    }
    const model = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents: [{ role: 'user', parts: [{ text: JSON.stringify({ spec, request }) }] }],
        generationConfig: { responseMimeType: 'application/json' },
      }),
    });
    if (!r.ok) return res.status(502).json({ error: `Gemini ${r.status}` });
    const data = await r.json();
    const text = data.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? '').join('') ?? '';
    res.json(JSON.parse(text));
  } catch (e) {
    res.status(500).json({ error: e instanceof Error ? e.message : String(e) });
  }
}
