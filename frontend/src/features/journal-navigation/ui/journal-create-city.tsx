import * as Dialog from "@radix-ui/react-dialog";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { addJournalCity } from "@/shared/api/api";
import { Button } from "@/shared/ui/button";
import { useJournalRoutes } from "../model/use-journal-routes";

export function JournalCreateCity({ authorId, accessToken, country, countryTitle }: {
  authorId: string;
  accessToken: string;
  country: string;
  countryTitle: string;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const submitting = useRef(false);
  const queryClient = useQueryClient();
  const { selectCity } = useJournalRoutes();
  const add = useMutation({
    mutationFn: (name: string) => addJournalCity(accessToken, country, name),
    retry: false,
    onSuccess: async (place) => {
      await queryClient.invalidateQueries({ queryKey: ["places", authorId], exact: true });
      const route = new URLSearchParams(window.location.search);
      if (route.get("author") === authorId && route.get("country") === country) {
        selectCity(place.country, place.city);
      }
      setOpen(false);
    },
    onSettled: () => { submitting.current = false; },
  });

  function changeOpen(next: boolean) {
    if (submitting.current) return;
    if (next) {
      setName("");
      add.reset();
    }
    setOpen(next);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = name.trim();
    if (submitting.current || !title) return;
    submitting.current = true;
    add.mutate(title);
  }

  return (
    <Dialog.Root open={open} onOpenChange={changeOpen}>
      <Dialog.Trigger asChild>
        <Button type="button" variant="ghost" aria-label="Добавить город" className="min-h-11 rounded-full border border-dashed border-emerald-200/28 bg-[#071014]/55 px-3 text-emerald-100/90 hover:border-emerald-200/50 hover:bg-emerald-200/10 hover:text-emerald-50 lg:min-h-9">
          <Plus aria-hidden="true" className="size-3.5" />
          Город
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-[71] max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-amber-100/20 bg-[#0b1517] p-5 text-amber-50 shadow-2xl focus:outline-none">
          <Dialog.Title className="font-serif text-2xl">Добавить город</Dialog.Title>
          <Dialog.Description className="mt-1 text-sm text-amber-50/70">{countryTitle}</Dialog.Description>
          <form className="mt-4 space-y-4" onSubmit={submit} aria-busy={add.isPending}>
            <label className="block text-sm text-amber-50/85">
              Название города
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={200}
                required
                disabled={add.isPending}
                className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0b1517] px-3 py-2 text-amber-50 focus-visible:border-amber-100/60 focus-visible:outline-none disabled:opacity-60"
              />
            </label>
            {add.isError ? <p role="alert" className="text-sm text-red-200">{add.error.message}</p> : null}
            <div className="flex justify-end gap-2">
              <Dialog.Close asChild>
                <Button type="button" variant="ghost" disabled={add.isPending}>Отмена</Button>
              </Dialog.Close>
              <Button type="submit" variant="secondary" disabled={!name.trim() || add.isPending}>
                {add.isPending ? "Сохраняем…" : "Сохранить"}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
