export type ApiPostMedia = {
  id: string;
  position: number;
  media_type: "PHOTO" | "VIDEO" | "AUDIO";
  media_url: string;
  cloudinary_public_id: string | null;
  media_width: number | null;
  media_height: number | null;
};

export type ApiPost = {
  attachments?: ApiPostMedia[];
  id: string;
  user_id: string;
  media_type: "PHOTO" | "VIDEO" | "AUDIO" | "STORY";
  media_url: string | null;
  cloudinary_public_id: string | null;
  folder: string | null;
  text: string | null;
  title: string | null;
  food_price_rub?: number | null;
  layout: "STANDARD" | "FEATURED";
  media_width: number | null;
  media_height: number | null;
  country: string | null;
  city: string | null;
  lat: number | null;
  lng: number | null;
  pinned_at: string | null;
  created_at: string;
  like_count: number;
  comment_count: number;
  liked_by_me?: boolean;
};

export type PostsPage = {
  items: ApiPost[];
  nextCursor: string | null;
  hasMore: boolean;
};

export type PlacesResponse = {
  totals?: PostTypeStats;
  countries: Array<{
    country: string;
    aliases?: string[];
    label?: string;
    count: number;
    stats: PostTypeStats;
    cities: Array<{ city: string; count: number; stats: PostTypeStats }>;
  }>;
};

export type ApiAlbum = { id: string; country: string; title: string; slug?: string; postCount: number };
export type ApiCountryPlace = PlacesResponse["countries"][number];
export type JournalRemovalPreview = {
  version: string;
  blockedReason: string | null;
  albumCount: number;
  postCount: number;
};

export type ApiAuthor = {
  id: string;
  username: string;
  name: string | null;
};

export type AuthorsResponse = { items: ApiAuthor[] };

export type PostTypeStats = {
  posts: number;
  photos: number;
  videos: number;
  stories: number;
};

export type ApiComment = {
  id: string;
  post_id: string;
  user_id: string;
  text: string;
  created_at: string;
};

export type AuthUser = {
  id: string;
  username: string;
  email: string | null;
  role: "USER" | "AUTHOR" | "ADMIN" | "SUPERADMIN";
  name: string | null;
  created_at: string;
};

export type AuthResponse = {
  accessToken: string;
  user: AuthUser;
};

export function getApiBaseUrl(): string {
  const url = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (!url) {
    throw new Error(
      "NEXT_PUBLIC_API_URL is not set. Create .env.local from .env.local.example.",
    );
  }
  return url.replace(/\/+$/, "");
}

export async function readApiError(res: Response): Promise<string> {
  try {
    const data = (await res.clone().json()) as unknown;
    if (data && typeof data === "object") {
      const maybe = data as { message?: unknown; error?: unknown };
      const msg =
        typeof maybe.message === "string"
          ? maybe.message
          : Array.isArray(maybe.message)
            ? maybe.message.filter((x) => typeof x === "string").join(", ")
            : null;
      if (msg) return msg;
      if (typeof maybe.error === "string") return maybe.error;
    }
  } catch {
    // ignore
  }
  return await res.text().catch(() => "");
}

export async function fetchPostsPage(
  params: {
    limit: number;
    cursor?: string;
    order?: "asc" | "desc";
    country?: string;
    city?: string;
    authorId?: string;
    albumId?: string;
    foodOnly?: boolean;
  },
  accessToken?: string | null,
): Promise<PostsPage> {
  const api = getApiBaseUrl();
  const search = new URLSearchParams();
  search.set("limit", String(params.limit));
  if (params.cursor) search.set("cursor", params.cursor);
  if (params.order) search.set("order", params.order);
  if (params.country) search.set("country", params.country);
  if (params.city) search.set("city", params.city);
  if (params.authorId) search.set("authorId", params.authorId);
  if (params.albumId) search.set("albumId", params.albumId);
  if (params.foodOnly) search.set("food", "true");

  const headers: HeadersInit = { "Content-Type": "application/json" };
  if (accessToken) headers["Authorization"] = `Bearer ${accessToken}`;

  const res = await fetch(`${api}/posts?${search.toString()}`, {
    cache: "no-store",
    headers,
  });
  if (!res.ok) {
    const text = await readApiError(res);
    throw new Error(`Failed to load posts (${res.status}): ${text}`);
  }
  return (await res.json()) as PostsPage;
}

export async function likePost(
  accessToken: string,
  postId: string,
): Promise<{ ok: boolean }> {
  const api = getApiBaseUrl();
  const res = await fetch(`${api}/posts/${postId}/like`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const text = await readApiError(res);
    throw new Error(`Like failed (${res.status}): ${text}`);
  }
  return (await res.json()) as { ok: boolean };
}

export async function unlikePost(
  accessToken: string,
  postId: string,
): Promise<{ ok: boolean }> {
  const api = getApiBaseUrl();
  const res = await fetch(`${api}/posts/${postId}/like`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const text = await readApiError(res);
    throw new Error(`Unlike failed (${res.status}): ${text}`);
  }
  return (await res.json()) as { ok: boolean };
}

export async function fetchPlaces(authorId?: string): Promise<PlacesResponse> {
  const api = getApiBaseUrl();
  const search = new URLSearchParams();
  if (authorId) search.set("authorId", authorId);
  const res = await fetch(`${api}/places${search.size ? `?${search}` : ""}`, { cache: "no-store" });
  if (!res.ok) {
    const text = await readApiError(res);
    throw new Error(`Failed to load places (${res.status}): ${text}`);
  }
  return (await res.json()) as PlacesResponse;
}

export async function addJournalCountry(accessToken: string, name: string): Promise<{ country: { country: string; label: string } }> {
  const res = await fetch(`${getApiBaseUrl()}/places/countries`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) throw new Error(await readApiError(res));
  return (await res.json()) as { country: { country: string; label: string } };
}

export async function addJournalCity(accessToken: string, country: string, name: string): Promise<{ country: string; city: string }> {
  const res = await fetch(`${getApiBaseUrl()}/places/cities`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ country, name }),
  });
  if (!res.ok) throw new Error(await readApiError(res));
  return (await res.json()) as { country: string; city: string };
}

export type JournalRemovalTarget =
  | { kind: "country"; country: string }
  | { kind: "city"; country: string; city: string }
  | { kind: "album"; id: string };

function journalRemovalUrl(target: JournalRemovalTarget, version?: string) {
  const search = new URLSearchParams();
  const path = target.kind === "album"
    ? `albums/${encodeURIComponent(target.id)}`
    : target.kind === "country" ? "countries" : "cities";
  if (target.kind !== "album") search.set("country", target.country);
  if (target.kind === "city") search.set("city", target.city);
  if (version !== undefined) search.set("version", version);
  const action = version === undefined ? "/deletion" : "";
  return `${getApiBaseUrl()}/places/${path}${action}${search.size ? `?${search}` : ""}`;
}

export async function fetchJournalRemoval(accessToken: string, target: JournalRemovalTarget): Promise<JournalRemovalPreview> {
  const res = await fetch(journalRemovalUrl(target), {
    cache: "no-store",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error(await readApiError(res));
  const preview = (await res.json()) as JournalRemovalPreview;
  if (!/^[0-9a-f]{64}$/.test(preview.version)) {
    throw new Error("Сервер пока не поддерживает эту проверку удаления.");
  }
  return preview;
}

export async function deleteJournalItem(accessToken: string, target: JournalRemovalTarget, version: string): Promise<void> {
  const res = await fetch(journalRemovalUrl(target, version), {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error(await readApiError(res));
}

export async function fetchAlbums(
  authorId: string,
  country: string,
  signal?: AbortSignal,
): Promise<{ albums: ApiAlbum[] }> {
  const api = getApiBaseUrl();
  const search = new URLSearchParams({ authorId, country });
  const res = await fetch(`${api}/places/albums?${search}`, {
    cache: "no-store",
    signal,
  });
  if (!res.ok) {
    throw new Error(await readApiError(res));
  }
  return (await res.json()) as { albums: ApiAlbum[] };
}

export async function createAlbum(
  accessToken: string,
  body: { country: string; title: string },
): Promise<{ album: Omit<ApiAlbum, "postCount"> }> {
  const api = getApiBaseUrl();
  const res = await fetch(`${api}/places/albums`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(await readApiError(res));
  }
  return (await res.json()) as { album: Omit<ApiAlbum, "postCount"> };
}

export async function fetchAuthors(): Promise<AuthorsResponse> {
  const api = getApiBaseUrl();
  const res = await fetch(`${api}/authors`, { cache: "no-store" });
  if (!res.ok) {
    const text = await readApiError(res);
    throw new Error(`Failed to load authors (${res.status}): ${text}`);
  }
  return (await res.json()) as AuthorsResponse;
}

export async function fetchAuthorCandidates(accessToken: string): Promise<AuthorsResponse> {
  const api = getApiBaseUrl();
  const res = await fetch(`${api}/authors/candidates`, {
    cache: "no-store",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const text = await readApiError(res);
    throw new Error(`Failed to load author candidates (${res.status}): ${text}`);
  }
  return (await res.json()) as AuthorsResponse;
}

export async function grantAuthorRole(
  accessToken: string,
  userId: string,
): Promise<{ user: ApiAuthor & { role: "AUTHOR" } }> {
  const api = getApiBaseUrl();
  const res = await fetch(`${api}/authors/${encodeURIComponent(userId)}/role`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ role: "AUTHOR" }),
  });
  if (!res.ok) {
    const text = await readApiError(res);
    throw new Error(`Failed to grant author role (${res.status}): ${text}`);
  }
  return (await res.json()) as { user: ApiAuthor & { role: "AUTHOR" } };
}

export async function authRegister(params: {
  username: string;
  password: string;
  email?: string;
  name?: string;
}): Promise<AuthResponse> {
  const api = getApiBaseUrl();
  const res = await fetch(`${api}/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      username: params.username,
      email: params.email,
      password: params.password,
      name: params.name,
    }),
  });

  if (!res.ok) {
    const text = await readApiError(res);
    throw new Error(`Register failed (${res.status}): ${text}`);
  }

  return (await res.json()) as AuthResponse;
}

export class AuthLoginError extends Error {
  constructor(readonly status: number) {
    super(`Login failed (${status})`);
  }
}

export async function authLogin(params: {
  login: string;
  password: string;
}): Promise<AuthResponse> {
  const api = getApiBaseUrl();
  const res = await fetch(`${api}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      login: params.login,
      password: params.password,
    }),
  });

  if (!res.ok) {
    throw new AuthLoginError(res.status);
  }

  return (await res.json()) as AuthResponse;
}

export async function authMe(accessToken: string): Promise<{ user: AuthUser }> {
  const api = getApiBaseUrl();
  const res = await fetch(`${api}/auth/me`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });

  if (!res.ok) {
    const text = await readApiError(res);
    throw new Error(`Me failed (${res.status}): ${text}`);
  }

  return (await res.json()) as { user: AuthUser };
}

export type AuthorCloudinaryStatus = {
  connected: boolean;
  cloudName: string | null;
};

export async function fetchAuthorCloudinaryStatus(
  accessToken: string,
  signal?: AbortSignal,
): Promise<AuthorCloudinaryStatus> {
  const res = await fetch(`${getApiBaseUrl()}/users/me/cloudinary`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
    signal,
  });

  if (!res.ok) {
    const message = await readApiError(res);
    throw new Error(`Cloudinary status failed (${res.status}): ${message}`);
  }

  return (await res.json()) as AuthorCloudinaryStatus;
}

export type AuthorCloudinaryCredentials = {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
};

export class AuthorCloudinarySaveError extends Error {
  constructor(readonly status: number) {
    super(`Cloudinary save failed (${status})`);
  }
}

export async function saveAuthorCloudinaryConnection(
  accessToken: string,
  credentials: AuthorCloudinaryCredentials,
): Promise<AuthorCloudinaryStatus> {
  const res = await fetch(`${getApiBaseUrl()}/users/me/cloudinary`, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(credentials),
  });

  if (!res.ok) throw new AuthorCloudinarySaveError(res.status);

  return (await res.json()) as AuthorCloudinaryStatus;
}

export async function adminCloudinaryConfig(accessToken: string): Promise<{
  cloudName: string;
  apiKey: string;
}> {
  const api = getApiBaseUrl();
  const res = await fetch(`${api}/admin/cloudinary/config`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await readApiError(res);
    throw new Error(`Cloudinary config failed (${res.status}): ${text}`);
  }
  return (await res.json()) as { cloudName: string; apiKey: string };
}

export async function adminCloudinarySignUpload(
  accessToken: string,
  paramsToSign: Record<string, unknown>,
): Promise<{ signature: string; timestamp: number }> {
  const api = getApiBaseUrl();
  const res = await fetch(`${api}/admin/cloudinary/sign-upload`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ paramsToSign }),
  });
  if (!res.ok) {
    const text = await readApiError(res);
    throw new Error(`Cloudinary sign failed (${res.status}): ${text}`);
  }
  return (await res.json()) as { signature: string; timestamp: number };
}

export async function createPost(
  accessToken: string,
  body: {
    mediaType: "PHOTO" | "VIDEO" | "AUDIO" | "STORY";
    mediaUrl?: string;
    cloudinaryPublicId?: string;
    folder?: string;
    text?: string;
    title?: string;
    country?: string;
    city?: string;
    lat?: number;
    lng?: number;
    mediaWidth?: number;
    mediaHeight?: number;
  },
): Promise<{ post: ApiPost }> {
  const api = getApiBaseUrl();
  const res = await fetch(`${api}/posts`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(await readApiError(res) || "Не удалось создать публикацию.");
  }
  return (await res.json()) as { post: ApiPost };
}

export async function updatePostMetadata(
  accessToken: string,
  postId: string,
  body: {
    title?: string | null;
    text?: string | null;
    layout?: "STANDARD" | "FEATURED";
  },
): Promise<{ post: ApiPost }> {
  const api = getApiBaseUrl();
  const res = await fetch(`${api}/posts/${postId}`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await readApiError(res);
    throw new Error(`Update post metadata failed (${res.status}): ${text}`);
  }
  return (await res.json()) as { post: ApiPost };
}

export async function setPostPinned(
  accessToken: string,
  postId: string,
  pinned: boolean,
): Promise<{ post: ApiPost }> {
  const api = getApiBaseUrl();
  const res = await fetch(`${api}/posts/${postId}/pin`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ pinned }),
  });
  if (!res.ok) {
    const text = await readApiError(res);
    throw new Error(`Pin post failed (${res.status}): ${text}`);
  }
  return (await res.json()) as { post: ApiPost };
}

export async function deletePost(
  accessToken: string,
  postId: string,
): Promise<{ ok: boolean; pendingMediaDeletions?: number }> {
  const api = getApiBaseUrl();
  const res = await fetch(`${api}/posts/${postId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const text = await readApiError(res);
    throw new Error(`Delete post failed (${res.status}): ${text}`);
  }
  return (await res.json()) as { ok: boolean; pendingMediaDeletions?: number };
}

export async function fetchComments(postId: string): Promise<{
  items: ApiComment[];
}> {
  const api = getApiBaseUrl();
  const res = await fetch(`${api}/posts/${postId}/comments`, {
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await readApiError(res);
    throw new Error(`Comments failed (${res.status}): ${text}`);
  }
  return (await res.json()) as { items: ApiComment[] };
}

export async function addComment(
  accessToken: string,
  postId: string,
  text: string,
): Promise<{ comment: ApiComment }> {
  const api = getApiBaseUrl();
  const res = await fetch(`${api}/posts/${postId}/comments`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) {
    const text = await readApiError(res);
    throw new Error(`Add comment failed (${res.status}): ${text}`);
  }
  return (await res.json()) as { comment: ApiComment };
}

export async function deleteComment(
  accessToken: string,
  postId: string,
  commentId: string,
): Promise<{ ok: boolean }> {
  const api = getApiBaseUrl();
  const res = await fetch(`${api}/posts/${postId}/comments/${commentId}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const text = await readApiError(res);
    throw new Error(`Delete comment failed (${res.status}): ${text}`);
  }
  return (await res.json()) as { ok: boolean };
}
