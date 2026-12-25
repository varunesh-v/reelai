import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProfileView } from "@/components/ProfileView";
import { fetchUserProfileServer } from "@/lib/api";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ username: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { username } = await params;
  const profile = await fetchUserProfileServer(username);
  if (!profile) {
    return {
      title: "User Not Found — ReelAI",
    };
  }
  return {
    title: `@${profile.username} — ReelAI`,
    description: profile.bio || `Watch AI clips by @${profile.username} on ReelAI.`,
  };
}

export default async function UserProfilePage({ params }: PageProps) {
  const { username } = await params;
  const profile = await fetchUserProfileServer(username);

  if (!profile) {
    notFound();
  }

  return <ProfileView initialProfile={profile} />;
}
