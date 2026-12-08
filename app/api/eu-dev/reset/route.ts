/**
 * Development only: part of the local gate of the English Unit
 * (lib/english-unit/server/dev-world.ts). Outside `next dev` this route
 * answers 404 and the code behind it is not part of the build.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  if (process.env.NODE_ENV === "development") {
    const dev = await import("@/lib/english-unit/server/dev-world");
    return dev.handleReset(new URL(request.url).searchParams.get("seed"));
  }
  return new Response(null, { status: 404 });
}
