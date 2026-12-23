import { Camera } from 'lucide-react';

export type WorkspaceView = 'studio' | 'assets' | 'projects' | 'render';

interface TopNavProps {
  activeView: WorkspaceView;
  onChangeView: (view: WorkspaceView) => void;
  onOpenRender: () => void;
  projectName?: string;
  builtAreaSqm?: number;
  dirty?: boolean;
}

const NAV_ITEMS: { id: WorkspaceView; label: string }[] = [
  { id: 'studio', label: 'Studio' },
  { id: 'assets', label: 'Assets' },
  { id: 'projects', label: 'Projects' },
  { id: 'render', label: 'Render' },
];

export function TopNav({
  activeView,
  onChangeView,
  onOpenRender,
  projectName,
  builtAreaSqm,
  dirty,
}: TopNavProps) {
  return (
    <header className="min-h-14 py-2 min-[700px]:py-0 flex-wrap min-[700px]:flex-nowrap min-[700px]:h-14 shrink-0 bg-[#0D1015] border-b border-white/[0.07] px-4 lg:px-7 flex items-center justify-between gap-4 lg:gap-8 z-30">
      {/* Zone 1: Refined Architectural Atelier Wordmark + Quiet Project Context */}
      <div className="flex items-center gap-4 min-w-0 shrink-0">
        <button
          type="button"
          onClick={() => onChangeView('studio')}
          className="flex items-center gap-2.5 text-[13px] lg:text-[14px] font-semibold tracking-[0.06em] uppercase text-[#F4F2EE] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#C9A36A]"
        >
          <span className="w-2 h-2 bg-[#C9A36A] rotate-45 shrink-0" aria-hidden="true" />
          <span>BuildWise Studio</span>
        </button>

        {projectName && (
          <div className="hidden xl:flex items-center gap-2.5 pl-4 border-l border-white/[0.08] min-w-0">
            <span className="text-[12px] text-[#C8CFD9] font-medium truncate max-w-[180px]">
              {projectName}
            </span>
            {typeof builtAreaSqm === 'number' && (
              <span className="font-mono-tabular text-[11px] text-[#7F8A9C] whitespace-nowrap">
                {builtAreaSqm.toFixed(0)} m²
              </span>
            )}
            <span
              className={`text-[10px] tracking-[0.04em] uppercase whitespace-nowrap ${
                dirty ? 'text-[#E5C896]' : 'text-[#677285]'
              }`}
            >
              {dirty ? 'Unsaved' : 'Saved'}
            </span>
          </div>
        )}
      </div>

      {/* Zone 2: Minimal Typography Navigation */}
      <nav className="order-last w-full justify-around min-[700px]:order-none min-[700px]:w-auto flex items-center gap-5 lg:gap-8">
        {NAV_ITEMS.map((item) => {
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeView(item.id)}
              className={`relative py-2.5 min-[700px]:py-4 text-[11px] lg:text-[12px] tracking-[0.05em] uppercase font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                active ? 'text-[#F5F3EF]' : 'text-[#7F8898] hover:text-[#D5DAE3]'
              }`}
            >
              {item.label}
              {active && (
                <span className="absolute left-0 right-0 bottom-0 h-[1.5px] bg-[#C9A36A]" />
              )}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: Single Bespoke Primary Action */}
      <button
        type="button"
        onClick={onOpenRender}
        className="px-3.5 lg:px-4 py-2 bg-[#C9A36A] hover:bg-[#D8B67F] text-[#0B0D11] text-[11px] lg:text-[12px] font-semibold tracking-[0.03em] whitespace-nowrap shrink-0 flex items-center gap-2 transition-colors cursor-pointer"
      >
        <Camera className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Render Photo</span>
        <span className="sm:hidden">Render</span>
      </button>
    </header>
  );
}
