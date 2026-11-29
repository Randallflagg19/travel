import * as Dialog from "@radix-ui/react-dialog";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { useAuth } from "@/entities/session";
import { addJournalCountry } from "@/shared/api/api";
import { Button } from "@/shared/ui/button";
import { useJournalRoutes } from "../model/use-journal-routes";

export function JournalCreateCountry({
  authorId,
}: {
  authorId: string;
}) {
  const { user, accessToken } = useAuth();
  const { selectCountry } = useJournalRoutes();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const submitting = useRef(false);
  const add = useMutation({
    mutationFn: ({ token, name }: { token: string; name: string }) => addJournalCountry(token, name),
    retry: false,
    onSuccess: async ({ country }) => {
      await queryClient.invalidateQueries({ queryKey: ["places", authorId], exact: true });
      if (new URLSearchParams(window.location.search).get("author") === authorId) {
        selectCountry(country.country);
      }
      setOpen(false);
    },
    onSettled: () => {
      submitting.current = false;
    },
  });

  if (!accessToken || user?.id !== authorId || user.role === "USER") return null;

  function changeOpen(nextOpen: boolean) {
    if (submitting.current) return;
    if (nextOpen) {
      setName("");
      add.reset();
    }
    setOpen(nextOpen);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = name.trim();
    if (submitting.current || !title || !accessToken) return;
    submitting.current = true;
    add.mutate({ token: accessToken, name: title });
  }

  return (
    <Dialog.Root open={open} onOpenChange={changeOpen}>
      <Dialog.Trigger asChild>
        <Button type="button" variant="ghost" className="min-h-10 w-fit rounded-full border border-dashed border-emerald-200/35 bg-[#071014]/60 px-3 text-emerald-100/90 hover:bg-emerald-200/10 hover:text-emerald-50">
          <Plus aria-hidden="true" className="size-4" />
          Добавить страну
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm" />
        <Dialog.Content aria-describedby={undefined} className="fixed top-1/2 left-1/2 z-[71] max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-amber-100/20 bg-[#0b1517] p-5 text-amber-50 shadow-2xl focus:outline-none">
          <Dialog.Title className="font-serif text-2xl">Добавить страну</Dialog.Title>
          <form className="mt-4 space-y-4" onSubmit={submit} aria-busy={add.isPending}>
            <label className="block text-sm text-amber-50/85">
              Название страны
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={200}
                required
                disabled={add.isPending}
                className="mt-1.5 w-full rounded-lg border border-white/15 bg-[#0b1517] px-3 py-2 text-amber-50 focus-visible:border-amber-100/60 focus-visible:outline-none disabled:opacity-60"
              />
            </label>
            {add.isError ? (
              <p role="alert" className="text-sm text-red-200">Не удалось добавить страну. {add.error.message}</p>
            ) : null}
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
