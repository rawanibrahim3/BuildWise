import { useState } from 'react';
import { Check, DoorOpen, Loader2, Pause, Play, Send, SkipForward, Sparkles, Undo2, Camera, X } from 'lucide-react';
import { areaByFloor, specFromBrief, type AgentBrief, type AgentSpec, type RoomSpec } from './buildPlan.ts';
import { SizeEditor } from './SizeEditor.tsx';
import { interpretRequest } from './interpret.ts';
import type { useAgentRunner } from './useAgentRunner.ts';

interface Choice { label: string; value: string | number | boolean }
interface Question {
  key: keyof AgentBrief | 'wishes';
  text: string;
  kind: 'text' | 'number' | 'choice' | 'color';
  choices?: Choice[] | ((a: Record<string, unknown>) => Choice[]);
  when?: (a: Record<string, unknown>) => boolean;
  min?: number;
  max?: number;
}

const nums = (...n: number[]) => n.map((v) => ({ label: String(v), value: v }));

const QUESTIONS: Question[] = [
  { key: 'projectName', kind: 'text', text: 'أهلاً! هنصمم بيتك سوا. تسمي المشروع إيه؟' },
  { key: 'landLength', kind: 'number', min: 8, max: 1000, text: 'طول الأرض كام متر؟ (من 8 لـ 1000)' },
  { key: 'landWidth', kind: 'number', min: 8, max: 1000, text: 'وعرضها كام متر؟ (من 8 لـ 1000)' },
  { key: 'floors', kind: 'choice', text: 'كام دور؟', choices: [{ label: 'دور واحد', value: 1 }, { label: 'دورين', value: 2 }, { label: '3 أدوار', value: 3 }] },
  { key: 'dining', kind: 'choice', text: 'محتاج أوضة سفرة؟', choices: [{ label: 'أيوه', value: true }, { label: 'لأ', value: false }] },
  { key: 'bedrooms', kind: 'choice', text: 'كام أوضة نوم؟', choices: nums(1, 2, 3, 4) },
  { key: 'secondKitchen', kind: 'choice', text: 'تحب مطبخ تاني في الدور اللي فوق؟', when: (a) => Number(a.floors) > 1,
    choices: [{ label: 'أيوه', value: true }, { label: 'لأ', value: false }] },
  { key: 'ensuites', kind: 'choice', text: 'كام أوضة نوم يبقى ليها حمام خاص جواها؟',
    choices: (a) => nums(...Array.from({ length: Number(a.bedrooms) + 1 }, (_, i) => i)) },
  { key: 'bathrooms', kind: 'choice', text: 'وكام حمام عام بره الأوض؟', choices: nums(1, 2, 3) },
  { key: 'office', kind: 'choice', text: 'محتاج أوضة مكتب؟', choices: [{ label: 'أيوه', value: true }, { label: 'لأ', value: false }] },
  { key: 'wallColor', kind: 'color', text: 'لون الحيطان؟' },
  { key: 'floorColor', kind: 'color', text: 'لون الأرضيات؟' },
  { key: 'furnitureColor', kind: 'color', text: 'لون العفش الأساسي؟' },
  { key: 'garden', kind: 'choice', text: 'عايز جنينة؟', choices: [
    { label: 'لأ', value: 'none' }, { label: 'جنينة', value: 'garden' }, { label: 'جنينة وحمام سباحة', value: 'pool' },
  ] },
  { key: 'wishes', kind: 'text', text: 'عندك أي طلبات تانية؟ اكتبها بكلامك زي ما إنت عايز. (أو اكتب "لأ")' },
];

const SWATCHES: Partial<Record<keyof AgentBrief, string[]>> = {
  wallColor: ['#F2EEE6', '#D9CFC1', '#AEBFC4', '#B9C4A9', '#E3C6BC', '#5E6673'],
  floorColor: ['#C8A57A', '#8B6240', '#4E3629', '#D8D5CF', '#8C8F93'],
  furnitureColor: ['#E8E1D5', '#6B7A8F', '#3F5F4F', '#A4553A', '#2E3138', '#C9A36A'],
};

const toNumber = (s: string) =>
  Number(s.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace('٫', '.').trim());

interface AgentPanelProps {
  runner: ReturnType<typeof useAgentRunner>;
  /** Returns an error message, or null when the agent started. */
  onBuild: (spec: AgentSpec, onSkipped: (items: string[]) => void) => string | null;
  onRestore: () => void;
  onClose: () => void;
  onEnterHouse: () => void;
  onTakePhotos: () => void;
}

export function AgentPanel({ runner, onBuild, onRestore, onClose, onEnterHouse, onTakePhotos }: AgentPanelProps) {
  const [answers, setAnswers] = useState<{ value: string | number | boolean; label: string }[]>([]);
  const [draft, setDraft] = useState('');
  const [color, setColor] = useState('#FFFFFF');
  const [error, setError] = useState('');

  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<{ done: string[]; cannot: string[] } | null>(null);
  const [spec, setSpec] = useState<AgentSpec | null>(null);

  // questions can depend on earlier answers, so walk them in order
  const asked: Question[] = [];
  const given: Record<string, unknown> = {};
  for (const x of QUESTIONS) {
    if (x.when && !x.when(given)) continue;
    asked.push(x);
    const a = answers[asked.length - 1];
    if (!a) break;
    given[x.key] = a.value;
  }
  const q = asked[answers.length];

  const [sizes, setSizes] = useState<Record<string, number>>({});
  const draftSpec = (): AgentSpec => {
    const { wishes: _, ...brief } = given;
    const base = specFromBrief(brief as unknown as AgentBrief);
    return {
      ...base,
      gardenDepth: sizes.garden,
      rooms: base.rooms.map((r: RoomSpec) => ({
        ...r,
        length: sizes[`${r.name}.length`],
        width: sizes[`${r.name}.width`],
        ensuiteLength: sizes[`${r.name}.ensuiteLength`],
      })),
    };
  };
  const planned = q ? null : draftSpec();
  const tooBig = planned ? areaByFloor(planned).some((f) => f.used > f.land + 0.01) : false;
  const answer = (value: string | number | boolean, label: string) => {
    setAnswers([...answers, { value, label }]);
    setDraft('');
    setError('');
  };
  const submitText = () => {
    if (!q) return;
    if (q.kind === 'number') {
      const n = toNumber(draft);
      if (!(n >= q.min! && n <= q.max!)) return setError(`اكتب رقم من ${q.min} لـ ${q.max}`);
      answer(n, `${n} م`);
    } else if (draft.trim()) {
      answer(draft.trim(), draft.trim());
    }
  };
  const run = async (base: AgentSpec, request: string) => {
    setError('');
    setBusy(true);
    try {
      let next = base;
      if (request && !/^(لأ|لا|no)$/i.test(request)) {
        try {
          const result = await interpretRequest(request, base);
          next = result.spec;
          setReport({ done: result.done, cannot: result.cannot });
        } catch (e) {
          setReport({ done: [], cannot: [`ما نفذتش طلبك "${request}": ${(e as Error).message}`] });
        }
      }
      const problem = onBuild(next, (skipped) =>
        setReport((r) => ({ done: r?.done ?? [], cannot: [...(r?.cannot ?? []), ...skipped] })));
      if (problem) setError(problem);
      else {
        setSpec(next);
        setDraft('');
      }
    } catch (e) {
      setError(`معرفتش أنفذ الطلب: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  const build = () => {
    run(draftSpec(), String(given.wishes ?? ''));
  };

  const [wish, setWish] = useState('');
  const { status, steps, done } = runner;
  const chip = 'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-white/15 text-[12.5px] text-[#E8E6E1] hover:border-[#C9A36A] hover:bg-[#C9A36A]/10 disabled:opacity-40 cursor-pointer';
  const primary = 'inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-[#C9A36A] text-[#0B0D11] text-[12.5px] font-semibold disabled:opacity-40 cursor-pointer';
  const botBubble = 'w-fit max-w-[88%] rounded-2xl rounded-tr-md bg-[#1A202B] px-3.5 py-2.5 leading-relaxed';
  const userBubble = 'w-fit max-w-[80%] mr-auto rounded-2xl rounded-tl-md bg-[#C9A36A] text-[#14100A] px-3.5 py-2 font-medium flex items-center gap-2';
  const field = 'flex-1 min-w-0 rounded-full bg-[#090B0F] border border-white/10 px-4 py-2.5 text-[13px] outline-none focus:border-[#C9A36A]';
  const scrollToMe = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest' });
  const sendButton = (
    <button type="submit" aria-label="ابعت" disabled={busy || !draft.trim()}
      className="w-10 h-10 shrink-0 rounded-full bg-[#C9A36A] text-[#0B0D11] flex items-center justify-center disabled:opacity-40 cursor-pointer">
      {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4 -scale-x-100" />}
    </button>
  );
  const percent = steps.length ? Math.round((done / steps.length) * 100) : 0;

  return (
    <aside dir="rtl" className="w-full lg:w-[360px] h-full shrink-0 flex flex-col bg-[#0D1015] border-l border-white/[0.07] text-[#E8E6E1]">
      <div className="flex items-center gap-3 px-4 py-3 border-b border-white/[0.07]">
        <span className="w-9 h-9 rounded-full bg-[#C9A36A] text-[#0B0D11] flex items-center justify-center"><Sparkles className="w-4 h-4" /></span>
        <div className="flex-1">
          <p className="text-[14px] font-semibold">مهندس BuildWise</p>
          <p className="text-[11px] text-[#8E99AA]">
            {status === 'idle' ? 'بيسألك ويصمم بيتك' : status === 'running' ? 'بيبني دلوقتي' : status === 'paused' ? 'واقف مؤقتًا' : 'خلّص التصميم'}
          </p>
        </div>
        <button type="button" aria-label="اقفل" className="w-8 h-8 rounded-full hover:bg-white/10 flex items-center justify-center cursor-pointer" onClick={() => { runner.reset(); onClose(); }}>
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3 text-[13px]">
        {status === 'idle' ? (
          <>
      {!spec && answers.length === 0 && (
        <div dir="rtl" className="p-3 flex flex-col gap-2">
          <textarea value={wish} onChange={(e) => setWish(e.target.value)} rows={4} maxLength={2000}
            placeholder="اكتبي كل اللي عايزاه: كام دور، وكل دور فيه إيه، والمقاسات لو عندك"
            className="w-full rounded-xl bg-[#1A202B] text-[#E8E6E1] p-3 text-[13px]" />
          <button disabled={busy || !wish.trim()} className="rounded-full bg-[#C9A36A] text-[#0B0D11] py-2 text-[13px] font-semibold disabled:opacity-40"
            onClick={() => run({ projectName: 'بيتي', landLength: 15, landWidth: 12, floors: 1, wallColor: '#F2EDE4', floorColor: '#B08D63', furnitureColor: '#8C8478', garden: 'none', rooms: [] }, wish.trim())}>
            {busy ? 'بفهم طلبك…' : 'نفّذ'}
          </button>
          {report?.cannot.map((c) => <p key={c} className="text-[12px] text-amber-300">{c}</p>)}
        </div>
      )}
            {asked.map((x, i) => (
              <div key={x.key} className="space-y-3">
                <p ref={answers[i] ? undefined : scrollToMe} className={botBubble}>{x.text}</p>
                {answers[i] && (
                  <p className={userBubble}>
                    {x.kind === 'color' && <span className="w-4 h-4 rounded-full border border-black/30" style={{ background: String(answers[i].value) }} />}
                    {x.kind === 'color' ? 'اخترت اللون ده' : answers[i].label}
                  </p>
                )}
              </div>
            ))}
            {planned && <div className="rounded-2xl bg-[#141922] p-3"><SizeEditor spec={planned} sizes={sizes} onChange={setSizes} /></div>}
            {!q && <p ref={scrollToMe} className={botBubble}>معايا كل البيانات. التصميم الحالي هيتبدل، وتقدر ترجّعه بعدين.</p>}
          </>
        ) : (
          <>
            <div className="rounded-2xl bg-[#141922] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-[12px]">
                <span className="font-semibold">{status === 'done' ? 'البيت جاهز' : 'ببني البيت'}</span>
                <span className="text-[#8E99AA]">{done} من {steps.length}</span>
              </div>
              <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div className="h-full rounded-full bg-[#C9A36A] transition-all" style={{ width: `${percent}%` }} />
              </div>
              <ol className="space-y-2 pt-1">
                {/* only the latest few steps; the full list is in the fold below */}
                {steps.slice(Math.max(0, done - 3), done + 1).map((s) => {
                  const finished = steps.indexOf(s) < done;
                  return (
                    <li key={steps.indexOf(s)} className={`flex items-start gap-2 text-[12.5px] ${finished ? 'text-[#8E99AA]' : 'text-[#F4F2EE]'}`}>
                      {finished ? <Check className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#C9A36A]" /> : <Loader2 className="w-3.5 h-3.5 mt-0.5 shrink-0 animate-spin" />}
                      <span>{s.title}</span>
                    </li>
                  );
                })}
              </ol>
              {done > 4 && (
                <details className="text-[12px] text-[#8E99AA]">
                  <summary className="cursor-pointer">كل الخطوات</summary>
                  <ol className="mt-2 space-y-1">{steps.slice(0, done).map((s, i) => <li key={i}>{s.title}</li>)}</ol>
                </details>
              )}
            </div>
            {status === 'done' && (
              <>
                <p ref={scrollToMe} className={botBubble}>خلصت. ادخل لف في البيت، أو صوّر كل الأوض. ولو عايز تغيّر حاجة اكتبها تحت.</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={primary} onClick={onEnterHouse}><DoorOpen className="w-4 h-4" />ادخل البيت</button>
                  <button type="button" className={chip} onClick={onTakePhotos}><Camera className="w-4 h-4" />صور الأوض</button>
                </div>
              </>
            )}
          </>
        )}
        {report && (report.done.length > 0 || report.cannot.length > 0) && (
          <div className="rounded-2xl bg-[#1A202B] px-3.5 py-3 space-y-1.5">
            {report.done.map((t) => <p key={t}>✓ {t}</p>)}
            {report.cannot.map((t) => <p key={t} className="text-amber-300">• {t}</p>)}
          </div>
        )}
      </div>

      <div className="p-3 border-t border-white/[0.07] space-y-3">
        {error && <p className="text-red-300 text-[12px]">{error}</p>}

        {status === 'idle' && q?.kind === 'choice' && (
          <div className="flex flex-wrap gap-2">
            {(typeof q.choices === 'function' ? q.choices(given) : q.choices!).map((c) => (
              <button key={c.label} type="button" className={chip} onClick={() => answer(c.value, c.label)}>{c.label}</button>
            ))}
          </div>
        )}
        {status === 'idle' && q?.kind === 'color' && (
          <div className="flex flex-wrap items-center gap-2">
            {SWATCHES[q.key as keyof AgentBrief]!.map((hex) => (
              <button key={hex} type="button" aria-label={hex} title={hex} onClick={() => answer(hex, hex)}
                className="w-9 h-9 rounded-full border-2 border-white/20 hover:border-[#C9A36A] cursor-pointer" style={{ background: hex }} />
            ))}
            <input type="color" aria-label="لون تاني" value={color} onChange={(e) => setColor(e.target.value)} className="w-9 h-9 cursor-pointer" />
            <button type="button" className={chip} onClick={() => answer(color, color)}>اختار اللون ده</button>
          </div>
        )}
        {status === 'idle' && q && (q.kind === 'text' || q.kind === 'number') && (
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); submitText(); }}>
            <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} inputMode={q.kind === 'number' ? 'decimal' : 'text'}
              placeholder="اكتب ردك" className={field} />
            {sendButton}
          </form>
        )}
        {status === 'idle' && answers.length > 0 && (
          <div className="flex gap-2">
            {!q && <button type="button" className={primary} onClick={build} disabled={busy || tooBig}><Play className="w-3.5 h-3.5" />{busy ? 'بفهم طلباتك…' : 'ابدأ التنفيذ'}</button>}
            <button type="button" className={chip} onClick={() => { setAnswers(answers.slice(0, -1)); setError(''); }}>ارجع خطوة</button>
          </div>
        )}

        {status !== 'idle' && (
          <>
            <div className="flex flex-wrap gap-2">
              {status !== 'done' && (status === 'running'
                ? <button type="button" className={primary} onClick={runner.pause}><Pause className="w-3.5 h-3.5" />وقّف</button>
                : <button type="button" className={primary} onClick={runner.resume}><Play className="w-3.5 h-3.5" />كمّل</button>)}
              {status === 'paused' && <button type="button" className={chip} onClick={runner.stepOnce}><SkipForward className="w-3.5 h-3.5" />خطوة</button>}
              {status !== 'done' && (
                <button type="button" className={chip} onClick={() => runner.setDelay(runner.delay === 1100 ? 350 : 1100)}>
                  {runner.delay === 1100 ? 'أسرع' : 'أبطأ'}
                </button>
              )}
              {status !== 'running' && (
                <button type="button" className={chip} onClick={() => { runner.reset(); onRestore(); }}>
                  <Undo2 className="w-3.5 h-3.5" />رجّع القديم
                </button>
              )}
              {status === 'done' && <button type="button" className={chip} onClick={() => { runner.reset(); onClose(); }}>هكمّل بنفسي</button>}
            </div>
            {status === 'done' && spec && (
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (draft.trim() && !busy) run(spec, draft.trim()); }}>
                <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="عايز تغيّر إيه؟" className={field} />
                {sendButton}
              </form>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
