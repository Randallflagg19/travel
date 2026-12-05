"use client";

import { ChevronDown } from "lucide-react";

type FeedHeaderProps = {
  headerTitle: string;
  isSelectionReady: boolean;
  showPostFilters: boolean;
  foodOnly: boolean;
  onFoodOnlyChange: (next: boolean) => void;
  order: "asc" | "desc";
  onOrderChange: (next: "asc" | "desc") => void;
};

const postFilterClassName = "min-h-11 cursor-pointer rounded-full border border-amber-100/15 bg-[#071014]/60 px-1.5 text-xs font-medium text-amber-50/82 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-200 aria-pressed:border-emerald-100/65 aria-pressed:bg-emerald-100 aria-pressed:text-emerald-950 sm:px-3 sm:text-sm lg:min-h-9";

export function FeedHeader({
  headerTitle,
  isSelectionReady,
  showPostFilters,
  foodOnly,
  onFoodOnlyChange,
  order,
  onOrderChange,
}: FeedHeaderProps) {
  if (!isSelectionReady) return null;

  return (
    <header className={`flex flex-wrap items-center gap-x-1.5 gap-y-2 ${showPostFilters ? "justify-between border-t border-amber-100/10 pt-2.5" : "justify-end"}`}>
      <span className="sr-only">{headerTitle}</span>
      {showPostFilters ? (
        <div role="group" aria-label="Тип записей" className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            aria-pressed={!foodOnly}
            onClick={() => onFoodOnlyChange(false)}
            className={postFilterClassName}
          >
            Все записи
          </button>
          <button
            type="button"
            aria-pressed={foodOnly}
            onClick={() => onFoodOnlyChange(true)}
            className={postFilterClassName}
          >
            Еда
          </button>
        </div>
      ) : null}
      <label className="relative inline-flex min-h-11 items-center gap-2 rounded-full border border-amber-100/15 bg-[#071014]/60 px-2 text-xs text-amber-50/82 focus-within:ring-2 focus-within:ring-emerald-200/70 sm:px-3 sm:text-sm lg:min-h-9">
        {!showPostFilters ? <span className="text-amber-50/55">Показывать:</span> : null}
        <select
          value={order}
          onChange={(event) =>
            onOrderChange(event.target.value as "asc" | "desc")
          }
          className="min-h-10 appearance-none bg-transparent pr-5 font-medium text-amber-50/82 outline-none lg:min-h-8"
          aria-label="Порядок постов"
        >
          <option value="desc">Сначала новые</option>
          <option value="asc">Сначала старые</option>
        </select>
        <ChevronDown className="pointer-events-none absolute right-2.5 size-3.5 text-amber-100/65 sm:right-3" />
      </label>
    </header>
  );
}
