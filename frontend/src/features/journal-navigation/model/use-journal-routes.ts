"use client";

import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import type { AuthorsResponse } from "@/shared/api/api";
import { buildJournalUrl, currentJournalRoute, isAlbumPath, matchesJournalAuthor, type JournalChange } from "./journal-url";

/** URL controls do not subscribe to or refetch the list of authors. */
export function useJournalRoutes() {
  const router = useRouter();
  const queryClient = useQueryClient();

  // Editors and non-album routes still identify journals by their database ID.
  function readCurrentRoute() {
    const route = currentJournalRoute();
    const ref = route.get("author");
    const authors = queryClient.getQueryData<AuthorsResponse>(["authors"]);
    const author = authors?.items.find((item) => matchesJournalAuthor(item, ref));
    if (author) route.set("author", author.id);
    return route;
  }

  function navigate(change: JournalChange) {
    // Async editor callbacks can finish after the user has changed the current filters.
    const keepAlbumPath = change.type === "toggle-delete" && isAlbumPath(window.location.pathname);
    const route = keepAlbumPath ? currentJournalRoute() : readCurrentRoute();
    router.push(buildJournalUrl(route.toString(), change, keepAlbumPath), { scroll: false });
  }

  return {
    readCurrentRoute,
    selectCountry: (country: string) => navigate({ type: "country", country }),
    selectCity: (country: string, city: string) => navigate({ type: "city", country, city }),
    selectAlbum: (username: string, album: { id: string; country: string; slug?: string }) =>
      navigate({ type: "album", username, country: album.country, albumId: album.id, slug: album.slug }),
    selectAll: () => navigate({ type: "all" }),
    toggleDeleteMode: () => navigate({ type: "toggle-delete" }),
  };
}
