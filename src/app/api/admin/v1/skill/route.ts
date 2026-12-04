import { readFile } from "node:fs/promises";
import path from "node:path";
import { getAuth } from "@/lib/auth";
import { authenticate } from "@/lib/admin-api/handler";

export const dynamic = "force-dynamic";

/**
 * The oobee-admin skill for Claude, as a file to install: the same SKILL.md
 * that lives in the repo at .claude/skills/oobee-admin (traced into the build
 * by next.config.ts), so there is one copy to keep up to date.
 *
 * Downloadable from /admin/api-keys while signed in, or with the API key
 * itself — which is how the install command on that page fetches it.
 * Anyone else gets the same 404 as every admin route.
 */
const SKILL = path.join(process.cwd(), ".claude/skills/oobee-admin/SKILL.md");

export async function GET(request: Request) {
  if (request.headers.has("authorization")) {
    const auth = await authenticate(request);
    if ("response" in auth) return auth.response;
  } else if (!(await getAuth())?.isAdmin) {
    return new Response(null, { status: 404 });
  }

  const body = await readFile(SKILL, "utf8");
  return new Response(body, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": 'attachment; filename="SKILL.md"',
      "Cache-Control": "no-store",
    },
  });
}
