"use client";

/**
 * Development only. The local gate has no sign-in: this bar chooses who the
 * gate treats as signed in (a cookie), so that every role and state can be
 * opened on a developer's machine. It is rendered only when the server said
 * the backend is the gate, which it never does outside `next dev`.
 */
import { useEffect, useState } from "react";

interface Persona {
  key: string;
  label: string;
}

const COOKIE = "eu_dev_user";

function readCookie(): string | null {
  const found = document.cookie.split("; ").find((part) => part.startsWith(`${COOKIE}=`));
  return found ? decodeURIComponent(found.slice(COOKIE.length + 1)) : null;
}

export function DevPersonaBar() {
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [current, setCurrent] = useState<string>("");

  useEffect(() => {
    let alive = true;
    fetch("/api/eu-dev/personas", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { personas: Persona[]; current: string } | null) => {
        if (!alive || !body) return;
        setPersonas(body.personas);
        setCurrent(readCookie() ?? body.current);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  if (personas.length === 0) return null;

  function choose(key: string) {
    document.cookie = `${COOKIE}=${encodeURIComponent(key)}; path=/; max-age=31536000; SameSite=Lax`;
    window.location.reload();
  }

  async function reset() {
    await fetch("/api/eu-dev/reset", { method: "POST" }).catch(() => {});
    window.location.reload();
  }

  return (
    <div
      dir="ltr"
      lang="en"
      data-eu-dev-bar=""
      style={{
        position: "fixed",
        insetInlineStart: 8,
        bottom: 8,
        zIndex: 2147483000,
        display: "flex",
        gap: 6,
        alignItems: "center",
        padding: "4px 8px",
        borderRadius: 8,
        background: "#1c3447",
        color: "#fff",
        font: "500 12px/1.4 system-ui, sans-serif",
        opacity: 0.92,
      }}
    >
      {/* Not on paper: a printed page shows the page alone. */}
      <style>{"@media print { [data-eu-dev-bar] { display: none !important; } }"}</style>
      <label htmlFor="eu-dev-persona">dev gate</label>
      <select id="eu-dev-persona" value={current} onChange={(event) => choose(event.target.value)} style={{ font: "inherit", color: "#203b50", borderRadius: 4, padding: "1px 4px" }}>
        {personas.map((persona) => (
          <option key={persona.key} value={persona.key}>
            {persona.label}
          </option>
        ))}
      </select>
      <button type="button" onClick={reset} style={{ font: "inherit", color: "inherit", background: "transparent", border: "1px solid rgba(255,255,255,.5)", borderRadius: 4, padding: "0 6px", cursor: "pointer" }}>
        reset
      </button>
    </div>
  );
}
