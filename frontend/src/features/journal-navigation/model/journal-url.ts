export type JournalChange =
  | { type: "author"; username: string }
  | { type: "country"; country: string }
  | { type: "city"; country: string; city: string }
  | { type: "album"; country: string; albumId: string; username: string; slug?: string }
  | { type: "all" }
  | { type: "home"; username?: string }
  | { type: "food"; foodOnly: boolean }
  | { type: "order"; order: "asc" | "desc" }
  | { type: "toggle-delete" };

const albumPathPattern = /^\/([^/]+)\/([^/]+)\/([^/]+)\/?$/;
const reservedAuthorPaths = new Set(["api-proxy", "_next"]);

export function isAlbumPath(pathname: string) {
  return albumPathPattern.test(pathname);
}

function decodeSegment(segment: string) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function readJournalRoute(pathname: string, search: string | URLSearchParams) {
  const params = new URLSearchParams(search);
  const path = albumPathPattern.exec(pathname);
  if (path) {
    params.set("author", decodeSegment(path[1]));
    params.set("country", decodeSegment(path[2]));
    params.set("album", decodeSegment(path[3]));
    params.delete("all");
    params.delete("city");
  }
  return params;
}

export function journalHref(params: URLSearchParams, useAlbumPath = true): string {
  const next = new URLSearchParams(params);
  const author = next.get("author")?.toLowerCase();
  const country = next.get("country");
  const album = next.get("album");
  let pathname = "/";
  // Keep the readable query form when a segment would be consumed by the browser or proxy.
  if (
    useAlbumPath && author && country && album &&
    !reservedAuthorPaths.has(author) &&
    [author, country, album].every((segment) => segment !== "." && segment !== "..")
  ) {
    pathname += [author, country, album].map(encodeURIComponent).join("/");
    for (const key of ["author", "country", "album", "all", "city"]) next.delete(key);
  }
  const query = next.toString();
  return query ? `${pathname}?${query}` : pathname;
}

export function buildJournalUrl(search: string, change: JournalChange, useAlbumPath = false): string {
  const next = new URLSearchParams(search);
  switch (change.type) {
    case "author":
      next.set("author", change.username.toLowerCase());
      next.delete("country");
      next.delete("city");
      next.delete("album");
      next.delete("delete");
      next.set("all", "true");
      break;
    case "country":
      next.delete("all");
      next.delete("city");
      next.delete("album");
      next.set("country", change.country);
      break;
    case "city":
      next.delete("all");
      next.delete("album");
      next.set("country", change.country);
      next.set("city", change.city);
      break;
    case "album":
      next.delete("all");
      next.delete("city");
      next.set("author", change.username.toLowerCase());
      next.set("country", change.country);
      next.set("album", change.slug || change.albumId);
      return journalHref(next, Boolean(change.slug));
    case "all":
      next.delete("country");
      next.delete("city");
      next.delete("album");
      next.set("all", "true");
      break;
    case "home":
      return change.username
        ? `/?author=${encodeURIComponent(change.username.toLowerCase())}`
        : "/";
    case "food":
      if (change.foodOnly) next.set("food", "true");
      else next.delete("food");
      break;
    case "order":
      next.set("order", change.order);
      break;
    case "toggle-delete":
      if (next.get("delete") === "1") next.delete("delete");
      else next.set("delete", "1");
      break;
  }
  return journalHref(next, useAlbumPath);
}

export function currentJournalRoute() {
  return readJournalRoute(window.location.pathname, window.location.search);
}

export function matchesJournalAuthor(author: { id: string; username: string }, ref: string | null) {
  return author.id === ref || author.username.toLowerCase() === ref?.toLowerCase();
}
