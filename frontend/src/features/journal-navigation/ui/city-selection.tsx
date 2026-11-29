import { useJournalRoutes } from "../model/use-journal-routes";
import { JournalCreateCity } from "./journal-create-city";
import { JournalDeleteItem } from "./journal-delete-item";
import { JournalPlaceChip } from "./journal-place-chip";

export function CitySelection({
  country,
  cities,
  selectedCity,
  editor,
  onRemoved,
}: {
  country: string;
  cities: { city: string; count: number }[];
  selectedCity: string | null;
  editor?: { authorId: string; accessToken: string; countryTitle: string };
  onRemoved?: (city: string) => void;
}) {
  const { selectCountry, selectCity } = useJournalRoutes();
  const choices = [
    { city: "", label: "Вся страна" },
    ...cities.map(({ city }) => ({ city, label: city })),
  ];

  return (
    <div className="grid gap-1.5 sm:grid-cols-[5rem_minmax(0,1fr)] sm:items-start sm:gap-3">
      <span id="journal-cities-label" className="text-sm text-amber-50/67 sm:pt-2">
        Города
      </span>
      <div role="group" aria-labelledby="journal-cities-label" className="flex min-w-0 flex-wrap gap-1.5">
        {choices.map(({ city, label }) => (
          <JournalPlaceChip
            key={city}
            selected={city === selectedCity}
            onSelect={() => city ? selectCity(country, city) : selectCountry(country)}
            action={city && editor && onRemoved ? (
              <JournalDeleteItem target={{ kind: "city", country, city }} token={editor.accessToken} name={city} onRemoved={() => onRemoved(city)} />
            ) : null}
          >
            <span className="min-w-0 wrap-anywhere">{label}</span>
          </JournalPlaceChip>
        ))}
        {editor ? <JournalCreateCity key={country} country={country} {...editor} /> : null}
      </div>
    </div>
  );
}
