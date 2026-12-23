import { useState, type RefObject } from 'react';
import type { FacadeStyle } from '../engine/houseExtras.ts';
import type { Viewport3DHandle } from './Viewport3D.tsx';

export function HouseTools({ viewport }: { viewport: RefObject<Viewport3DHandle | null> }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [facade, setFacade] = useState<FacadeStyle>('none');
  const [entry, setEntry] = useState('0');
  const btn = 'px-3 py-2 rounded-lg bg-[#1A202B] text-[#E8E6E1] text-xs border border-white/15 cursor-pointer';
  const engine = () => viewport.current?.engine();
  const floor = (dir: number) => setNote(engine()?.changeFloor(dir) ? '' : dir > 0 ? 'مفيش دور فوق. ضيفي دور الأول من New' : 'إنتي في أول دور');
  return (
    <div dir="rtl" className="absolute left-3 top-28 lg:top-16 z-30 flex flex-col items-start gap-2">
      <button className={btn} onClick={() => setOpen(!open)}>{open ? '✕' : '🏠 البيت'}</button>
      {open && (
        <div className="flex flex-col gap-2 p-2 rounded-xl bg-[#0D1015]/95 w-48">
          <select className={btn} value={facade} onChange={(e) => { const v = e.target.value as FacadeStyle; setFacade(v); engine()?.setFacade(v); }}>
            <option value="modern">سقف وواجهة مودرن</option>
            <option value="classic">سقف وواجهة كلاسيك</option>
            <option value="arabic">سقف وواجهة عربي</option>
            <option value="none">من غير سقف</option>
          </select>
          <select className={btn} value={entry} onChange={(e) => { setEntry(e.target.value); engine()?.setEntrySteps(e.target.value === '1'); }}>
            <option value="0">مدخل عادي</option>
            <option value="1">مدخل بسلم</option>
          </select>
          <div className="grid grid-cols-2 gap-2">
            <button className={btn} onClick={() => floor(1)}>دور ▲</button>
            <button className={btn} onClick={() => floor(-1)}>دور ▼</button>
          </div>
          <button className={btn} onClick={() => engine()?.printFloorPlan()}>المسقط والمجسم</button>
          {note && <p className="text-[11px] text-amber-300">{note}</p>}
        </div>
      )}
    </div>
  );
}
