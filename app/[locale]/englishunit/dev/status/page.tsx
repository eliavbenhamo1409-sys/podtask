import { euBackendKind } from "@/lib/english-unit/server/backend";
import { euPrefetch } from "@/lib/english-unit/server/call";
import { StatusClient } from "./status-client";

/** Development only: what the unit's data layer sees (backend, who is signed in). */
export default function DevStatusPage() {
  return <StatusClient backend={euBackendKind()} initial={euPrefetch("account.whoami", {})} />;
}
