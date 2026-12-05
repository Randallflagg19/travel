"use client";

import { useCallback, useMemo } from "react";
import { buildJournalUrl, isAlbumPath, readJournalRoute } from "./journal-url";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { readPlaceSelection } from "./place-selection";
import { displayCountryName, displayPlaceTitle } from "@/entities/place";

export type JournalOrder = "asc" | "desc";

export type JournalParams = {
  order: JournalOrder;
  setOrder: (next: JournalOrder) => void;
  foodOnly: boolean;
  deleteMode: boolean;
  selectedCountry: string;
  selectedCity: string;
  albumRef: string;
  isJournalPage: boolean;
  onAlbumPath: boolean;
  routeParams: URLSearchParams;
  all: boolean;
  headerTitle: string;
  isSelectionReady: boolean;
};

export function useJournalParams(): JournalParams {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const onAlbumPath = isAlbumPath(pathname);
  const searchParams = useMemo(() => readJournalRoute(pathname, search), [pathname, search]);

  const order: JournalOrder =
    searchParams.get("order") === "asc" ? "asc" : "desc";
  const foodOnly = searchParams.get("food") === "true";
  const deleteMode = searchParams.get("delete") === "1";
  const { selectedCountry, selectedCity: city, all } =
    readPlaceSelection(searchParams);
  const albumRef = selectedCountry ? (searchParams.get("album") ?? "") : "";
  const selectedCity = albumRef ? "" : city;

  const headerTitle = all
    ? "Все посты"
    : selectedCountry && selectedCity
      ? displayPlaceTitle(selectedCountry, selectedCity)
      : selectedCountry
        ? displayCountryName(selectedCountry)
        : "Tapir Travel";

  const isSelectionReady = Boolean(all || selectedCountry);

  const setOrder = useCallback(
    (next: JournalOrder) => {
      router.push(
        buildJournalUrl(searchParams.toString(), {
          type: "order",
          order: next,
        }, onAlbumPath),
        { scroll: false },
      );
    },
    [router, searchParams, onAlbumPath],
  );

  return {
    order,
    setOrder,
    foodOnly,
    deleteMode,
    selectedCountry,
    selectedCity,
    albumRef,
    isJournalPage: pathname === "/" || onAlbumPath,
    onAlbumPath,
    routeParams: searchParams,
    all,
    headerTitle,
    isSelectionReady,
  };
}
