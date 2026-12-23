import { areaByFloor, defaultSize, type AgentSpec } from './buildPlan.ts';

interface SizeEditorProps {
  spec: AgentSpec;
  sizes: Record<string, number>;
  onChange: (sizes: Record<string, number>) => void;
}

/** The client sets any size; empty fields keep the suggested one. */
export function SizeEditor({ spec, sizes, onChange }: SizeEditorProps) {
  const field = (key: string, suggested: number, label: string) => (
    <input
      type="number" inputMode="decimal" step={0.1} min={1.5} aria-label={label}
      placeholder={String(Number(suggested.toFixed(1)))}
      value={sizes[key] ?? ''}
      onChange={(e) => {
        const next = { ...sizes };
        if (e.target.value === '') delete next[key];
        else next[key] = Number(e.target.value);
        onChange(next);
      }}
      className="w-16 bg-white/[0.06] px-2 py-1 outline-none focus:ring-1 focus:ring-[#C9A36A]"
    />
  );

  return (
    <div className="space-y-2">
      <p className="bg-white/[0.05] px-3 py-2">حدد المقاسات بالمتر (طول × عرض). اللي تسيبه فاضي هاخد المقاس المقترح.</p>
      {spec.rooms.map((r) => {
        const d = defaultSize(r.kind);
        return (
          <div key={r.name} className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="flex-1">{r.name}</span>
              {field(`${r.name}.length`, d.length, `طول ${r.name}`)}×{field(`${r.name}.width`, d.width, `عرض ${r.name}`)}
            </div>
            {r.ensuite && (
              <div className="flex items-center gap-2 text-[#A9B1BE]">
                <span className="flex-1">طول الحمام الخاص (عرضه زي الأوضة)</span>
                {field(`${r.name}.ensuiteLength`, 2, `طول حمام ${r.name}`)}
              </div>
            )}
          </div>
        );
      })}
      {spec.garden !== 'none' && (
        <div className="flex items-center gap-2">
          <span className="flex-1">عمق الجنينة (بعرض الأرض كله)</span>
          {field('garden', Math.max(3, spec.landWidth * 0.28), 'عمق الجنينة')}
        </div>
      )}
      {areaByFloor(spec).map((f) => (
        <p key={f.floor} className={f.used > f.land + 0.01 ? 'text-red-300' : 'text-[#E5C896]'}>
          {f.floor === 0 ? 'الدور الأرضي' : `الدور ${f.floor}`}: {f.used.toFixed(1)} من {f.land} م²
          {f.used > f.land + 0.01 ? ' (أكبر من الأرض، صغّر حاجة)' : ''}
        </p>
      ))}
    </div>
  );
}
