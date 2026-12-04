import { useQuery } from "@tanstack/react-query";
import { fetchPlaces } from "@/shared/api/api";

export function usePlaces(authorId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: ["places", authorId],
    queryFn: () => fetchPlaces(authorId),
    // The sidebar and the journal can mount a moment apart for the same author.
    staleTime: 1_000,
    enabled,
  });
}
