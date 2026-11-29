"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "@/lib/i18n/navigation";
import { createClient } from "@/lib/supabase/client";
import { clearCachedProfileInitial } from "@/lib/student/profile-initial";
import { MOCK_MODE } from "@/lib/env";

export function LogoutButton({
  label,
  icon,
  className = "btn btn-secondary",
}: {
  label: string;
  icon?: ReactNode;
  /** Button classes; the Ocean profile passes a quiet variant. */
  className?: string;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function handleLogout() {
    setPending(true);
    try {
      if (!MOCK_MODE) {
        await createClient().auth.signOut();
      }
    } catch {
      // Fall through: the login screen clears any stale session cookie.
    } finally {
      clearCachedProfileInitial();
      router.push("/login");
    }
  }

  return (
    <button
      type="button"
      className={className}
      onClick={() => void handleLogout()}
      disabled={pending}
    >
      {icon}
      {label}
    </button>
  );
}
