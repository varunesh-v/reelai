import { VideoFeed } from "@/components/VideoFeed";
import { fetchFeedServer } from "@/lib/api";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const initialFeed = await fetchFeedServer(10);

  return (
    <VideoFeed
      initialItems={initialFeed.items}
      initialHasMore={initialFeed.has_more}
    />
  );
}
