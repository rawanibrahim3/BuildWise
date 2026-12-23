import { useState } from 'react';
import { Camera, RotateCcw, X } from 'lucide-react';

interface CompareOverlayProps {
  beforeUrl: string;
  afterUrl: string;
  onRecaptureBefore: () => void;
  onClose: () => void;
}

export function CompareOverlay({
  beforeUrl,
  afterUrl,
  onRecaptureBefore,
  onClose,
}: CompareOverlayProps) {
  const [splitPct, setSplitPct] = useState(50);

  return (
    <div className="fixed inset-0 z-40 bg-[#05070A]/92 flex flex-col">
      {/* Header bar */}
      <div className="h-12 shrink-0 px-4 bg-[#0D1015] border-b border-white/[0.08] flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="text-[12px] font-semibold uppercase tracking-[0.05em] text-[#E5C896]">
            Before / After Comparison
          </span>
          <span className="hidden sm:inline text-[11px] text-[#848E9F]">
            Drag slider to compare saved design vs current view
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRecaptureBefore}
            className="h-8 px-3 bg-[#151A22] hover:bg-[#1E2531] border border-white/[0.1] text-[11px] text-[#DCE1E9] flex items-center gap-1.5 cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5 text-[#C9A36A]" />
            <span>Update Before</span>
          </button>
          <button
            type="button"
            onClick={() => setSplitPct(50)}
            className="h-8 px-2.5 bg-[#151A22] hover:bg-[#1E2531] border border-white/[0.1] text-[11px] text-[#B8C1CE] flex items-center gap-1 cursor-pointer"
            title="Reset divider to center"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3 bg-[#C9A36A] hover:bg-[#D8B67F] text-[#0B0D11] text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Close</span>
          </button>
        </div>
      </div>

      {/* Interactive split viewport */}
      <div className="flex-1 min-h-0 flex items-center justify-center p-4">
        <div className="relative w-full max-w-6xl aspect-video bg-[#090B0F] border border-white/[0.1] overflow-hidden select-none">
          {/* After (base layer) */}
          <img
            src={afterUrl}
            alt="Current design (After)"
            className="w-full h-full object-contain pointer-events-none"
          />

          {/* Before (clipped overlay) */}
          <div
            className="absolute inset-0 overflow-hidden pointer-events-none"
            style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
          >
            <img
              src={beforeUrl}
              alt="Saved baseline (Before)"
              className="w-full h-full object-contain"
            />
          </div>

          {/* Brass divider line */}
          <div
            className="absolute top-0 bottom-0 w-[2px] bg-[#C9A36A] pointer-events-none"
            style={{ left: `${splitPct}%` }}
          >
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 px-2 py-1 bg-[#0B0D11] border border-[#C9A36A] text-[10px] font-mono-tabular text-[#E5C896] whitespace-nowrap">
              {splitPct}%
            </div>
          </div>

          {/* Corner labels */}
          <div className="absolute top-3 left-3 px-2.5 py-1 bg-[#0B0D11]/90 border border-white/[0.15] text-[11px] font-medium text-[#EEF0F4] pointer-events-none">
            Before
          </div>
          <div className="absolute top-3 right-3 px-2.5 py-1 bg-[#0B0D11]/90 border border-[#C9A36A]/45 text-[11px] font-medium text-[#E5C896] pointer-events-none">
            After (Live)
          </div>

          {/* Smooth full-area drag slider */}
          <input
            type="range"
            min={0}
            max={100}
            value={splitPct}
            onChange={(e) => setSplitPct(Number(e.target.value))}
            aria-label="Before and after comparison split"
            className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize"
          />
        </div>
      </div>
    </div>
  );
}
