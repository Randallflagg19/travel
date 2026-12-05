/* eslint-disable @next/next/no-img-element -- previews are local object URLs */
"use client";

import { useEffect, useState } from "react";

// Decode one full-resolution photo at a time when a batch is selected.
let pendingDecode = Promise.resolve();

export function LocalPhotoPreview({ file, url }: { file: File; url: string }) {
  const [src, setSrc] = useState(url);
  const [status, setStatus] = useState<"image" | "converting" | "failed">("image");

  useEffect(() => {
    if (status !== "converting") return;
    let active = true;
    pendingDecode = pendingDecode.then(async () => {
      if (!active) return;
      const { heicTo } = await import("heic-to/next");
      if (!active) return;
      const jpeg = await heicTo({ blob: file, type: "image/jpeg", quality: 0.7 });
      if (active) {
        setSrc(URL.createObjectURL(jpeg));
        setStatus("image");
      }
    }).catch(() => { if (active) setStatus("failed"); });
    return () => { active = false; };
  }, [file, status]);

  useEffect(() => () => {
    if (src !== url) URL.revokeObjectURL(src);
  }, [src, url]);

  if (status !== "image") {
    return <span className="grid h-full place-items-center p-3 text-center text-xs text-white/65">
      {status === "converting" ? "Готовим миниатюру…" : "Предпросмотр недоступен"}
    </span>;
  }
  return <img src={src} alt={file.name} className="h-full w-full object-contain" onError={() => {
    const heic = /\.(heic|heif)$/i.test(file.name) || /^image\/hei[cf]/i.test(file.type);
    setStatus(src === url && heic ? "converting" : "failed");
  }} />;
}
