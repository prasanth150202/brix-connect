import { NextResponse } from "next/server";
import { apiAuth } from "@/lib/api";

/** Check an API key and see which bot account it belongs to. */
export async function GET(request: Request) {
  const auth = await apiAuth(request);
  if ("response" in auth) return auth.response;
  const w = auth.workspace;
  return NextResponse.json({ id: w.id, name: w.name, timezone: w.timezone });
}
