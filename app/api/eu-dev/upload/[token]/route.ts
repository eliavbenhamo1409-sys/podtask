/**
 * Development only: part of the local gate of the English Unit
 * (lib/english-unit/server/dev-world.ts). Outside `next dev` this route
 * answers 404 and the code behind it is not part of the build.
 */
export const dynamic = "force-dynamic";

export async function PUT(request: Request, context: { params: Promise<{ token: string }> }): Promise<Response> {
  if (process.env.NODE_ENV === "development") {
    const dev = await import("@/lib/english-unit/server/dev-world");
    return dev.handleUpload(request, (await context.params).token);
  }
  return new Response(null, { status: 404 });
}
