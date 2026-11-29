import * as Dialog from "@radix-ui/react-dialog";
import { useMutation } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { type ReactElement, useRef, useState } from "react";
import { deleteJournalItem, fetchJournalRemoval, type JournalRemovalTarget } from "@/shared/api/api";
import { Button } from "@/shared/ui/button";

const deletionLabels = {
  country: {
    noun: "страну",
    description: "Вместе со страной удалятся все её города, альбомы, публикации и их вложения в Cloudinary.",
  },
  city: {
    noun: "город",
    description: "Удалятся публикации этого города и их вложения, в том числе из альбомов. Альбомы сохранятся.",
  },
  album: {
    noun: "альбом",
    description: "Вместе с альбомом удалятся все его публикации и их вложения в Cloudinary.",
  },
};

export function JournalDeleteItem({
  target,
  token,
  name,
  onRemoved,
  trigger,
}: {
  target: JournalRemovalTarget;
  token: string;
  name: string;
  onRemoved: () => void | Promise<void>;
  trigger?: ReactElement;
}) {
  const [open, setOpen] = useState(false);
  const submitting = useRef(false);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const preview = useMutation({
    mutationFn: () => fetchJournalRemoval(token, target),
    retry: false,
  });
  const remove = useMutation({
    mutationFn: (version: string) => deleteJournalItem(token, target, version),
    retry: false,
    onSuccess: () => {
      setOpen(false);
      return onRemoved();
    },
    onSettled: () => {
      submitting.current = false;
    },
  });

  function changeOpen(nextOpen: boolean) {
    if (submitting.current) return;
    if (nextOpen) {
      remove.reset();
      preview.mutate();
    } else {
      preview.reset();
    }
    setOpen(nextOpen);
  }

  const info = preview.data;
  const message = remove.error?.message ?? preview.error?.message ?? info?.blockedReason;
  const canRemove = info && !info.blockedReason && !remove.isPending && !remove.isError;
  const { noun, description } = deletionLabels[target.kind];

  function confirm() {
    if (submitting.current || !canRemove) return;
    submitting.current = true;
    remove.mutate(info.version);
  }

  return (
    <Dialog.Root open={open} onOpenChange={changeOpen}>
      <Dialog.Trigger asChild>
        {trigger ?? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-auto min-h-11 w-11 rounded-none rounded-e-full border-s border-amber-100/12 text-amber-50/65 hover:bg-red-300/10 hover:text-red-200 focus-visible:ring-red-300/60 focus-visible:ring-inset group-data-[selected=true]/place-chip:border-emerald-950/15 group-data-[selected=true]/place-chip:text-emerald-950/65 group-data-[selected=true]/place-chip:hover:bg-red-900/10 group-data-[selected=true]/place-chip:hover:text-red-900 lg:min-h-9 lg:w-8"
            aria-label={`Удалить ${noun} ${name}`}
            title={`Удалить ${noun}`}
          >
            <Trash2 aria-hidden="true" className="size-3.5" />
          </Button>
        )}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm" />
        <Dialog.Content
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            cancelButton.current?.focus();
          }}
          onInteractOutside={(event) => event.preventDefault()}
          className="fixed top-1/2 left-1/2 z-[71] max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-amber-100/20 bg-[#0b1517] p-5 text-amber-50 shadow-2xl focus:outline-none"
        >
          <Dialog.Title className="font-serif text-2xl [overflow-wrap:anywhere]">
            Удалить {noun} «{name}»?
          </Dialog.Title>
          <Dialog.Description className="mt-3 text-sm text-amber-50/70">
            {description}
          </Dialog.Description>
          {preview.isPending ? <p className="mt-3 text-sm" role="status">Проверяем, что будет удалено…</p> : null}
          {info ? (
            <p className="mt-3 text-sm">
              {target.kind === "country" ? `Альбомов — ${info.albumCount}. ` : null}
              Публикаций — {info.postCount}.
            </p>
          ) : null}
          {message ? <p role="alert" className="mt-3 text-sm text-red-200">{message}</p> : null}
          <div className="mt-5 flex justify-end gap-2">
            <Dialog.Close asChild>
              <Button ref={cancelButton} type="button" variant="ghost" disabled={remove.isPending}>
                Отмена
              </Button>
            </Dialog.Close>
            <Button type="button" variant="destructive" disabled={!canRemove} onClick={confirm}>
              {remove.isPending ? "Удаляем…" : "Удалить"}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
