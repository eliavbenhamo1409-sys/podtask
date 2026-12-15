/**
 * Development only: part of the local gate of the English Unit
 * (lib/english-unit/server/dev-world.ts). Outside `next dev` this route
 * answers 404 and the code behind it is not part of the build.
 */
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ bucket: string; path: string[] }> }): Promise<Response> {
  if (process.env.NODE_ENV === "development") {
    const dev = await import("@/lib/english-unit/server/dev-world");
    const { bucket, path } = await context.params;
    return dev.handleFile(bucket, path);
  }
  return new Response(null, { status: 404 });
}
