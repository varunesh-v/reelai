"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ChatIcon,
  FeedIcon,
  PlusIcon,
  SearchIcon,
  UserIcon,
} from "@/components/Icons";

export function BottomNav() {
  const pathname = usePathname();
  const isFeed = pathname === "/";
  const isSearch = pathname === "/search" || pathname.startsWith("/search/");
  const isUpload = pathname === "/upload";
  const isChat = pathname === "/chat" || pathname.startsWith("/chat/");
  const isProfile = pathname.startsWith("/u/");

  const navItems = [
    {
      href: "/",
      label: "Feed",
      active: isFeed,
      cta: false,
      icon: <FeedIcon className="h-4 w-4 shrink-0" />,
    },
    {
      href: "/search",
      label: "Search",
      active: isSearch,
      cta: false,
      icon: <SearchIcon className="h-4 w-4 shrink-0" />,
    },
    {
      href: "/upload",
      label: "Create",
      active: isUpload,
      cta: true,
      icon: <PlusIcon className="h-4 w-4 shrink-0" />,
    },
    {
      href: "/chat",
      label: "Chat",
      active: isChat,
      cta: false,
      icon: <ChatIcon className="h-4 w-4 shrink-0" />,
    },
    {
      href: "/u/me",
      label: "Profile",
      active: isProfile,
      cta: false,
      icon: <UserIcon className="h-4 w-4 shrink-0" />,
    },
  ];

  return (
    <nav
      aria-label="Primary navigation"
      className="pointer-events-auto flex items-center justify-around gap-1 rounded-2xl border border-white/10 bg-[#0d0e13]/85 px-1.5 py-1.5 backdrop-blur-xl shadow-2xl shadow-black/60"
    >
      {navItems.map((item) => {
        const toneClass = item.cta
          ? item.active
            ? "bg-cyan-400 text-zinc-950"
            : "bg-cyan-400/15 text-cyan-300 hover:bg-cyan-400/25"
          : item.active
            ? "bg-white text-zinc-950"
            : "text-zinc-300 hover:bg-white/5 hover:text-white";

        return (
          <Link
            key={item.href}
            href={item.href}
            className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-[10px] font-medium whitespace-nowrap transition-colors sm:flex-row sm:gap-1 sm:px-2 sm:py-2 sm:text-xs ${toneClass}`}
          >
            {item.icon}
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
