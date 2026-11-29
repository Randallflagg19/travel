import { ChevronDown } from "lucide-react";
import { displayCountryName, matchesCountry } from "@/entities/place";
import type { PlacesResponse } from "@/shared/api/api";
import { useAuth } from "@/entities/session";
import { useJournalRoutes } from "../model/use-journal-routes";
import { JournalCreateCountry } from "./journal-create-country";
import { JournalDeleteCountry } from "./journal-delete-country";

export function MobileChapters({
  selectedCountry,
  places,
  isLoading,
  countryEditorAuthorId,
  deleteMode,
}: {
  selectedCountry: string;
  places?: PlacesResponse;
  isLoading?: boolean;
  countryEditorAuthorId?: string;
  deleteMode: boolean;
}) {
  const { selectAll, selectCountry } = useJournalRoutes();
  const { accessToken } = useAuth();
  const countries = places?.countries ?? [];
  const selectedPlace = countries.find((place) => matchesCountry(place, selectedCountry));

  if (isLoading) {
    return (
      <div
        className="h-9 animate-pulse rounded-xl border border-white/10 bg-white/[0.055] lg:hidden"
        aria-label="Загрузка глав"
      />
    );
  }

  if (!countries.length && !countryEditorAuthorId) return null;

  return (
    <div className="flex flex-wrap items-center gap-2 lg:hidden">
      {countries.length ? (
        <label className="relative min-w-36 flex-1">
          <span className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-[0.65rem] text-white/48">
            Страна:
          </span>
          <select
            value={selectedPlace?.country ?? ""}
            onChange={(event) => {
              const country = event.target.value;
              if (!country) selectAll();
              else selectCountry(country);
            }}
            className="h-9 w-full appearance-none rounded-lg border border-emerald-300/20 bg-[#061014]/88 pl-[4.35rem] pr-8 text-xs text-amber-50 outline-none focus:border-emerald-300/55"
            aria-label="Выбрать страну"
          >
            <option value="">Все посты</option>
            {countries.map(({ country, label }) => (
              <option key={country} value={country}>
                {label ?? displayCountryName(country)}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-amber-100/70" />
        </label>
      ) : null}
      {countryEditorAuthorId ? (
        <JournalCreateCountry key={countryEditorAuthorId} authorId={countryEditorAuthorId} />
      ) : null}
      {deleteMode && countryEditorAuthorId && accessToken && selectedPlace ? (
        <JournalDeleteCountry key={selectedPlace.country} place={selectedPlace} authorId={countryEditorAuthorId} token={accessToken} />
      ) : null}
    </div>
  );
}
