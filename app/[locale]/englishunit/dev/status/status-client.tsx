"use client";

import { useEuQuery, type EuPrefetched } from "@/lib/english-unit/client/provider";

export function StatusClient({ backend, initial }: { backend: string; initial: Promise<EuPrefetched<"account.whoami">> }) {
  const who = useEuQuery("account.whoami", {}, { initial });
  return (
    <main dir="ltr" lang="en" style={{ padding: 24, font: "14px/1.6 ui-monospace, monospace" }}>
      <h1 style={{ fontSize: 18 }}>English Unit: data layer</h1>
      <p data-testid="backend">backend: {backend}</p>
      <p data-testid="state">{who.loading ? "loading" : who.error ? `error: ${who.error.code} (${who.error.status})` : `signed in as ${who.data?.name ?? "(no name)"} with roles ${who.data?.roles.join(", ")}`}</p>
      <button type="button" onClick={() => void who.refresh()}>
        refresh
      </button>
    </main>
  );
}
