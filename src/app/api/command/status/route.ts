import { checkService } from "@/server/ai/claude";
import { isSameOrigin } from "@/server/ai/limits";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Whether commands are set up, for the Settings window. Reveals nothing about the credentials. */
export async function GET(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return new Response(null, { status: 403 });
  return Response.json(await checkService(), { headers: { "cache-control": "no-store" } });
}
