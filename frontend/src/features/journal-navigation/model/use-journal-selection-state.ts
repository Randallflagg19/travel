import { useMemo } from "react";
import { matchesCountry } from "@/entities/place";
import type { PlacesResponse } from "@/shared/api/api";

export function useJournalSelectionState({
  places,
  selectedCountry,
  selectedCity,
  all,
}: {
  places?: PlacesResponse;
  selectedCountry: string;
  selectedCity: string;
  all: boolean;
}) {
  const selectedCountryPlace = useMemo(
    () => places?.countries.find((place) => matchesCountry(place, selectedCountry)),
    [places, selectedCountry],
  );

  const hasCountryOnlySelection = Boolean(
    selectedCountry && !selectedCity && !all,
  );

  const isCountryFeed = Boolean(
    hasCountryOnlySelection && selectedCountryPlace,
  );

  const canLoadPosts = Boolean(all || selectedCity || isCountryFeed);

  return {
    selectedCountryPlace,
    isCountryFeed,
    canLoadPosts,
  };
}
