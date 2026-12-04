import { authenticate, catalog } from "@/lib/admin-api/handler";

export const dynamic = "force-dynamic";

/** The admin API's own description: every operation, its parameters and its rules (lib/admin-api). */
export async function GET(request: Request) {
  const auth = await authenticate(request);
  if ("response" in auth) return auth.response;
  return catalog(auth.caller);
}
