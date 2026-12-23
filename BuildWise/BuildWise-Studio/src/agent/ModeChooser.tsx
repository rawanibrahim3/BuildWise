interface ModeChooserProps {
  onPickAgent: () => void;
  onPickManual: () => void;
}

export function ModeChooser({ onPickAgent, onPickManual }: ModeChooserProps) {
  const card = 'flex-1 text-right p-5 border border-white/[0.14] hover:border-[#C9A36A] cursor-pointer';
  return (
    <div dir="rtl" role="dialog" aria-modal="true" aria-label="طريقة التصميم"
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="w-full max-w-xl bg-[#0D1015] border border-white/[0.1] p-6 text-[#F4F2EE]">
        <h2 className="text-lg font-semibold mb-4">تحب تصمم بيتك إزاي؟</h2>
        <div className="flex flex-col sm:flex-row gap-3">
          <button type="button" className={card} onClick={onPickAgent}>
            <span className="block font-semibold mb-1">الـ Agent يصمملي</span>
            <span className="text-[13px] text-[#A9B1BE]">جاوب على كام سؤال واتفرج عليه وهو بيبني.</span>
          </button>
          <button type="button" className={card} onClick={onPickManual}>
            <span className="block font-semibold mb-1">هصمم بنفسي</span>
            <span className="text-[13px] text-[#A9B1BE]">كل أدوات الاستوديو في إيدك.</span>
          </button>
        </div>
      </div>
    </div>
  );
}
