import { Folder } from "lucide-react";
import { JournalDeleteItem, JournalPlaceChip } from "@/features/journal-navigation";
import type { ApiAlbum } from "@/shared/api/api";
import { JournalCreateAlbum } from "./journal-create-album";

export function JournalAlbums({
  country,
  accessToken,
  albums,
  selectedAlbumId,
  isPending,
  isError,
  onSelect,
  onCreated,
  onRemoved,
}: {
  country: string;
  accessToken: string | null;
  albums: ApiAlbum[];
  selectedAlbumId: string;
  isPending: boolean;
  isError: boolean;
  onSelect: (albumId: string) => void;
  onCreated: () => void;
  onRemoved?: (album: ApiAlbum) => Promise<void>;
}) {
  const hasChips = albums.length > 0 || Boolean(accessToken);
  const showStatus = !selectedAlbumId;

  if (!hasChips && !(showStatus && (isPending || isError))) return null;

  return (
    <div className="grid gap-1.5 sm:grid-cols-[5rem_minmax(0,1fr)] sm:items-start sm:gap-3">
      <span id="journal-albums-label" className="text-sm text-amber-50/67 sm:pt-2">
        Альбомы
      </span>
      <div className="min-w-0 space-y-1.5">
        {hasChips ? (
          <ul aria-labelledby="journal-albums-label" className="flex flex-wrap items-center gap-1.5">
            {albums.map((album) => (
              <li key={album.id} className="flex max-w-full min-w-0">
                <JournalPlaceChip
                  selected={selectedAlbumId === album.id}
                  onSelect={() => onSelect(album.id)}
                  action={accessToken && onRemoved && Number.isSafeInteger(album.postCount) ? (
                    <JournalDeleteItem target={{ kind: "album", id: album.id }} token={accessToken} name={album.title} onRemoved={() => onRemoved(album)} />
                  ) : null}
                >
                  <Folder aria-hidden="true" className="size-3.5 text-emerald-200/75 group-data-[selected=true]/place-chip:text-emerald-800" />
                  <span className="min-w-0 wrap-anywhere">{album.title}</span>
                </JournalPlaceChip>
              </li>
            ))}
            {accessToken ? (
              <li>
                <JournalCreateAlbum
                  accessToken={accessToken}
                  country={country}
                  onCreated={onCreated}
                />
              </li>
            ) : null}
          </ul>
        ) : null}
        {showStatus && isPending ? (
          <p role="status" className="text-sm text-amber-50/65">
            Загружаем альбомы…
          </p>
        ) : null}
        {showStatus && isError ? (
          <p role="alert" className="text-sm text-red-200">
            Не удалось загрузить альбомы.
          </p>
        ) : null}
      </div>
    </div>
  );
}
