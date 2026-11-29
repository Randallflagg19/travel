import type { ReactNode } from "react";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";

export function JournalPlaceChip({ selected, onSelect, children, action }: {
  selected: boolean;
  onSelect: () => void;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <span
      data-selected={selected}
      className="group/place-chip inline-flex max-w-full min-w-0 items-stretch rounded-full border border-amber-100/15 bg-[#071014]/60 text-amber-50/88 transition-colors hover:border-emerald-200/35 data-[selected=true]:border-emerald-100/65 data-[selected=true]:bg-emerald-100 data-[selected=true]:text-emerald-950"
    >
      <Button
        type="button"
        variant="ghost"
        aria-pressed={selected}
        onClick={onSelect}
        className={cn(
          "h-auto min-h-11 min-w-0 shrink gap-1.5 rounded-full px-3 py-1.5 whitespace-normal hover:bg-emerald-200/10 hover:text-inherit focus-visible:ring-emerald-400/60 focus-visible:ring-inset lg:min-h-9",
          action && "rounded-e-none",
        )}
      >
        {children}
      </Button>
      {action}
    </span>
  );
}
