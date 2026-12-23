import {
  Footprints,
  HelpCircle,
  Lock,
  Map as MapIcon,
  Move,
  Palette,
  PenTool,
  PlusSquare,
  SplitSquareHorizontal,
  X,
} from 'lucide-react';

interface QuickGuideModalProps {
  onClose: () => void;
}

const STEPS = [
  {
    icon: PlusSquare,
    title: '1. ابدأ بالغرف والحديقة',
    desc: 'من قائمة Structure اختار قالب فيلا جاهز أو أضف غرفة جديدة (ماستر، حمام، دريسنج، مطبخ) أو مساحة جاردن بحمام سباحة.',
  },
  {
    icon: PenTool,
    title: '2. ارسم الحوائط بحرية (W)',
    desc: 'اضغط Draw Wall وحدد نقطتين بالماوس أو اللمس لرسم حائط داخلي مع التقاط تلقائي للزوايا وقياس الطول مباشرة.',
  },
  {
    icon: MapIcon,
    title: '3. راجع المخطط الهندسي (P)',
    desc: 'بدّل بين 2D Plan و 3D لمشاهدة مساحة كل غرفة بالمتر المربع وأطوال جميع الحوائط بوضوح.',
  },
  {
    icon: Move,
    title: '4. اختر الأثاث وعدّل مكانه',
    desc: 'من تبويب Furniture اضغط أي قطعة (أو اضغط أيقونة العين لمعاينتها أولاً)، وحركها بالأسهم أو بالماوس داخل المشهد.',
  },
  {
    icon: Palette,
    title: '5. غيّر الألوان والخامات بحرية',
    desc: 'حدد أي حائط أو أرضية أو قطعة أثاث، وافتح تبويب Materials لتغيير اللون أو الخامة (رخام، خشب، قماش، زجاج).',
  },
  {
    icon: Lock,
    title: '6. قفل وإخفاء العناصر',
    desc: 'ثبّت مكان أي قطعة بأيقونة القفل (Lock) لمنع تحريكها بالخطأ، أو أخفها مؤقتاً بأيقونة العين.',
  },
  {
    icon: Footprints,
    title: '7. تجوّل داخل بيتك (Walk)',
    desc: 'اضغط أيقونة المشي بجانب أي غرفة أو زر Walk وتحرك بالأسهم (أو W/A/S/D) كأنك داخل البيت فعلاً.',
  },
  {
    icon: SplitSquareHorizontal,
    title: '8. قارن قبل وبعد التعديل',
    desc: 'احفظ لقطة Before بزر Compare، عدّل التصميم والألوان، وبعدها اسحب الفاصل لمقارنة النتيجة فوراً.',
  },
];

const SHORTCUTS = [
  { key: 'W', label: 'رسم الحوائط' },
  { key: 'P', label: '2D Plan / 3D' },
  { key: 'G / R / S', label: 'تحريك / تدوير / تكبير' },
  { key: 'F', label: 'إظهار كامل البيت' },
  { key: 'Ctrl+Z / Y', label: 'تراجع / إعادة' },
  { key: 'Ctrl+C / V', label: 'نسخ / لصق عنصر' },
  { key: 'Delete', label: 'حذف العنصر المحدد' },
  { key: 'Esc', label: 'إلغاء الأداة النشطة' },
];

export function QuickGuideModal({ onClose }: QuickGuideModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 bg-[#05070A]/80 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        dir="rtl"
        className="w-full max-w-2xl bg-[#0D1015] border border-[#C9A36A]/35 shadow-[0_24px_64px_rgba(0,0,0,0.65)] max-h-[88vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <HelpCircle className="w-4 h-4 text-[#C9A36A]" />
            <div>
              <h2 className="text-[14px] font-semibold text-[#F4F2EE]">
                دليل الاستخدام السريع — صمّم بيتك في خطوات بسيطة
              </h2>
              <p className="text-[11px] text-[#848E9F]">
                BuildWise Studio Quick Start Guide
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center text-[#9AA4B4] hover:text-white cursor-pointer"
            aria-label="Close guide"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {STEPS.map((step) => {
              const Icon = step.icon;
              return (
                <div
                  key={step.title}
                  className="p-3 bg-[#12161E] border border-white/[0.07] space-y-1.5"
                >
                  <div className="flex items-center gap-2 text-[#E5C896] text-[12px] font-semibold">
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{step.title}</span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-[#AAB3C2]">{step.desc}</p>
                </div>
              );
            })}
          </div>

          <div className="pt-3 border-t border-white/[0.08]">
            <h3 className="text-[11px] font-semibold text-[#E5C896] mb-2.5">
              اختصارات سريعة للكيبورد
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {SHORTCUTS.map((sc) => (
                <div
                  key={sc.key}
                  className="px-2.5 py-2 bg-[#090B0F] border border-white/[0.07] flex flex-col gap-0.5"
                >
                  <span dir="ltr" className="font-mono-tabular text-[11px] font-semibold text-[#D9B982]">
                    {sc.key}
                  </span>
                  <span className="text-[10px] text-[#9AA4B4]">{sc.label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-white/[0.08] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 bg-[#C9A36A] hover:bg-[#D8B67F] text-[#0B0D11] text-[12px] font-semibold cursor-pointer"
          >
            ابدأ التصميم الآن
          </button>
        </div>
      </div>
    </div>
  );
}
