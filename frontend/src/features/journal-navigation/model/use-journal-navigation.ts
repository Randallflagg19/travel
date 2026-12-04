"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { skipToken, useQuery } from "@tanstack/react-query";
import { fetchAlbums } from "@/shared/api/api";
import { useJournalParams } from "./journal-params";
import { useSelectedAuthor } from "./use-selected-author";
import { buildJournalUrl, journalHref } from "./journal-url";
import { useJournalRoutes } from "./use-journal-routes";

export function useJournalNavigation({ canonicalize = false } = {}) {
  const router = useRouter();
  const params = useJournalParams();
  const { routeParams, onAlbumPath } = params;
  const requestedAuthor = routeParams.get("author");
  const selected = useSelectedAuthor(requestedAuthor);
  const { author, isAuthorReady } = selected;
  const routes = useJournalRoutes();
  const { selectedCountry, albumRef } = params;
  const albumsKey = ["albums", author?.id, selectedCountry];
  const albumsQuery = useQuery({
    queryKey: albumsKey,
    queryFn: author && isAuthorReady && selectedCountry && (canonicalize || albumRef)
      ? ({ signal }) => fetchAlbums(author.id, selectedCountry, signal)
      : skipToken,
    staleTime: 30_000,
  });
  const albums = albumsQuery.data?.albums ?? [];
  const selectedAlbum = onAlbumPath
    ? albums.find((album) => album.slug === albumRef)
    : albums.find((album) => album.id === albumRef) ?? albums.find((album) => album.slug === albumRef);
  const homeHref = buildJournalUrl("", { type: "home", authorId: author?.id });

  useEffect(() => {
    if (!canonicalize || !author) return;
    if (isAuthorReady && albumRef && albumsQuery.isPending) return;
    const next = new URLSearchParams(routeParams);
    const useAlbumPath = isAuthorReady && (onAlbumPath || Boolean(selectedAlbum?.slug));
    next.set("author", useAlbumPath ? author.username.toLowerCase() : author.id);
    if (!isAuthorReady) {
      next.delete("country");
      next.delete("city");
      next.delete("album");
      next.set("all", "true");
    } else if (selectedAlbum?.slug) {
      next.set("album", selectedAlbum.slug);
      next.set("country", selectedAlbum.country);
    } else if (!requestedAuthor && !next.has("all") && !next.has("country")) {
      next.set("all", "true");
    }

    const href = journalHref(next, useAlbumPath);
    if (href !== window.location.pathname + window.location.search) {
      router.replace(href + window.location.hash, { scroll: false });
    }
  }, [canonicalize, author, isAuthorReady, albumRef, albumsQuery.isPending, selectedAlbum,
    requestedAuthor, routeParams, onAlbumPath, router]);

  function selectAuthor(id: string) {
    const next = selected.authors.find((item) => item.id === id);
    if (!next || next.id === author?.id) return;
    router.push(buildJournalUrl(routeParams.toString(), {
      type: "author", authorId: next.id,
    }), { scroll: false });
  }

  return {
    ...params,
    ...selected,
    ...routes,
    selectAuthor,
    selectedAlbum,
    albums,
    albumsKey,
    albumsQuery,
    selectHome: () => router.push(homeHref),
    homeHref,
  };
}
