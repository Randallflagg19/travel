import type { Metadata, ResolvingMetadata } from "next";

export { default } from "../../../page";

export async function generateMetadata(
  { params }: PageProps<"/[username]/[country]/[album]">,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  const { username, country, album } = await params;
  const url = "/" + [username.toLowerCase(), country, album].map(encodeURIComponent).join("/");
  const { openGraph } = await parent;
  return {
    alternates: { canonical: url },
    openGraph: {
      type: "website",
      title: openGraph?.title?.absolute,
      description: openGraph?.description,
      siteName: openGraph?.siteName,
      images: openGraph?.images,
      url,
    },
  };
}
