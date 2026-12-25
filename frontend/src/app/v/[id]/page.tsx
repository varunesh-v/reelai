import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SingleVideoView } from "@/components/SingleVideoView";
import { fetchVideoServer } from "@/lib/api";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const video = await fetchVideoServer(id);

  if (!video) {
    return {
      title: "Clip Not Found — ReelAI",
      description: "This short-form AI clip is unavailable.",
    };
  }

  const title = `${video.title} — @${video.creator.username}`;
  const description =
    video.caption ||
    `Watch this ${video.duration_sec ? `${Math.round(video.duration_sec)}s ` : ""}AI video by @${video.creator.username} on ReelAI.`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "video.other",
      url: `/v/${video.id}`,
      images: video.thumbnail_url
        ? [
            {
              url: video.thumbnail_url,
              width: 720,
              height: 1280,
              alt: video.title,
            },
          ]
        : undefined,
    },
    twitter: {
      card: video.thumbnail_url ? "summary_large_image" : "summary",
      title,
      description,
      images: video.thumbnail_url ? [video.thumbnail_url] : undefined,
    },
  };
}

export default async function ShareVideoPage({ params }: PageProps) {
  const { id } = await params;
  const video = await fetchVideoServer(id);

  if (!video) {
    notFound();
  }

  return <SingleVideoView video={video} />;
}
