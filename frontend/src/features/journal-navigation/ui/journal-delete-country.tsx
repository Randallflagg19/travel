import { Trash2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { matchesCountry } from "@/entities/place";
import type { ApiCountryPlace } from "@/shared/api/api";
import { cn } from "@/shared/lib/utils";
import { Button } from "@/shared/ui/button";
import { useJournalRoutes } from "../model/use-journal-routes";
import { JournalDeleteItem } from "./journal-delete-item";

export function JournalDeleteCountry({ place, authorId, token, className, iconOnly = false }: {
  place: ApiCountryPlace;
  authorId: string;
  token: string;
  className?: string;
  iconOnly?: boolean;
}) {
  const queryClient = useQueryClient();
  const { selectAll } = useJournalRoutes();
  const label = place.label ?? place.country;

  function onRemoved() {
    const route = new URLSearchParams(window.location.search);
    if (route.get("author") === authorId && matchesCountry(place, route.get("country") ?? "")) {
      selectAll();
    }
    void queryClient.invalidateQueries({ queryKey: ["places"] });
    void queryClient.invalidateQueries({ queryKey: ["albums", authorId] });
    void queryClient.invalidateQueries({ queryKey: ["posts"] });
  }

  return (
    <JournalDeleteItem
      target={{ kind: "country", country: place.country }}
      token={token}
      name={label}
      onRemoved={onRemoved}
      trigger={
        <Button
          type="button"
          variant="ghost"
          size={iconOnly ? "icon-sm" : "sm"}
          className={cn(
            "rounded-full border border-amber-100/15 bg-[#071014]/85 text-amber-50/70 hover:border-red-300/35 hover:bg-[#251c21] hover:text-red-200 focus-visible:ring-red-300/60",
            !iconOnly && "min-h-9",
            className,
          )}
          aria-label={`Удалить страну ${label}`}
        >
          <Trash2 aria-hidden="true" className="size-3.5" />
          {iconOnly ? null : "Удалить страну"}
        </Button>
      }
    />
  );
}
