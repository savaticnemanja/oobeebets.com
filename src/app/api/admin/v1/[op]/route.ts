import { dispatch } from "@/lib/admin-api/handler";

export const dynamic = "force-dynamic";

/** One admin operation: reads are GET, writes are POST (lib/admin-api/operations.ts). */
export async function GET(request: Request, { params }: { params: Promise<{ op: string }> }) {
  return dispatch(request, (await params).op, "GET");
}

export async function POST(request: Request, { params }: { params: Promise<{ op: string }> }) {
  return dispatch(request, (await params).op, "POST");
}
