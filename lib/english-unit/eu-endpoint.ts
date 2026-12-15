/**
 * The address of the unit's edge function, for the browser and the server
 * render alike.
 *
 * `forceFunctionRegion` runs the function next to the database
 * (ap-northeast-1, Tokyo). Every action makes many short queries one after
 * another; run in the region nearest the caller, each of them crossed to
 * Tokyo: on 2026-12-15, from Israel (the function ran in eu-central-2), a
 * student's onboarding took about 20 seconds and a view about 3. A query
 * parameter rather than the `x-region` header, so the browser's CORS
 * preflight asks for nothing new. When the region is named, Supabase does
 * not reroute during an outage there, but the database is in it too.
 */
export const EU_FUNCTION_REGION = "ap-northeast-1";

export function euFunctionUrl(supabaseUrl: string): string {
  return `${supabaseUrl}/functions/v1/eu?forceFunctionRegion=${EU_FUNCTION_REGION}`;
}
