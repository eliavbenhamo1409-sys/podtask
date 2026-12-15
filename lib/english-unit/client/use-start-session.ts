"use client";

/**
 * Starts a session and goes to its room. The button that calls it shows that
 * it is working from the moment it is pressed until the room is on screen;
 * pressing twice starts one session (the server also returns the open one
 * for the same request).
 */
import { useCallback, useState } from "react";
import { useRouter } from "@/lib/i18n/navigation";
import type { SessionStartInput } from "@/lib/english-unit/types";
import type { EuClientError } from "./errors";
import { useEuAction } from "./provider";
import { euRoutes } from "./routes";

export interface SessionStarter {
  start(input: SessionStartInput): Promise<boolean>;
  open(sessionId: string): void;
  pending: boolean;
  error: EuClientError | null;
  reset(): void;
}

export function useStartSession(): SessionStarter {
  const router = useRouter();
  const action = useEuAction("student.session_start", { invalidates: ["student.home", "student.practice_view", "student.simulation_view"] });
  // After the server answered, the page is on its way: the button stays busy until this screen is replaced.
  const [leaving, setLeaving] = useState(false);

  const open = useCallback(
    (sessionId: string) => {
      setLeaving(true);
      router.push(euRoutes.session(sessionId));
    },
    [router],
  );

  const start = useCallback(
    async (input: SessionStartInput) => {
      const output = await action.run(input);
      if (!output) return false;
      open(output.session_id);
      return true;
    },
    [action, open],
  );

  return { start, open, pending: action.pending || leaving, error: action.error, reset: action.reset };
}
