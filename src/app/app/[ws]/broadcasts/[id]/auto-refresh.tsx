"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Re-render the server page periodically while a broadcast is in progress. */
export function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}
