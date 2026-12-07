import { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

const BACKEND_ORIGIN = "http://127.0.0.1:8000";

async function proxyProspectCollection(request: NextRequest): Promise<Response> {
  if (request.method !== "GET" && request.method !== "POST") {
    return Response.json({ error: "Method not allowed." }, { status: 405 });
  }

  let body: ArrayBuffer | undefined;
  if (request.method === "POST") body = await request.arrayBuffer();
  const target = new URL("/api/prospects", BACKEND_ORIGIN);
  target.search = new URL(request.url).search;

  try {
    const upstream = await fetch(target, {
      method: request.method,
      headers: {
        accept: request.headers.get("accept") ?? "application/json",
        "content-type": request.headers.get("content-type") ?? "application/json",
      },
      body,
      cache: "no-store",
      signal: request.signal,
    });
    const headers = new Headers();
    const contentType = upstream.headers.get("content-type");
    if (contentType) headers.set("Content-Type", contentType);
    headers.set("Cache-Control", "no-store");
    return new Response(upstream.body, { status: upstream.status, headers });
  } catch {
    return Response.json(
      { error: "Prospect backend is unavailable. Check that the local desk is running." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}

export const GET = proxyProspectCollection;
export const POST = proxyProspectCollection;
