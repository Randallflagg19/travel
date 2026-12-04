"use client";

import { useAuthors } from "@/entities/author";
import { matchesJournalAuthor } from "./journal-url";

export function useSelectedAuthor(requested: string | null) {
  const authorsQuery = useAuthors();
  const authors = authorsQuery.data?.items ?? [];
  const match = authors.find((item) => matchesJournalAuthor(item, requested));
  const author = match ?? authors.find((item) => item.username.toLowerCase() === "tapir") ?? authors[0];

  return {
    author,
    authors,
    authorsQuery,
    // A default journal can load immediately. An unknown author needs its old filters cleared first.
    isAuthorReady: Boolean(author && (!requested || match)),
  };
}
