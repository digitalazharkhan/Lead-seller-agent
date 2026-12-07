import { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";

const BACKEND_ORIGIN = "http://127.0.0.1:8000";

function isAllowed(path: string[], method: string): boolean {
  if (path.length === 0) return method === "GET" || method === "POST";
  if (path.length === 1 && /^\d+$/.test(path[0])) {
    return method === "GET";
  }
  if (path.length === 2 && /^\d+$/.test(path[0]) && path[1] === "activity") {
    return method === "GET";
  }
  if (path.length === 2 && /^\d+$/.test(path[0]) && path[1] === "status") {
    return method === "PATCH";
  }
  return false;
}

async function proxyProspectRequest(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
): Promise<Response> {
  const { path } = await context.params;
  if (!isAllowed(path, request.method)) {
    return Response.json({ error: "Not found." }, { status: 404 });
  }

  let targetPath = "/api/prospects";
  if (path.length) targetPath += `/${path.join("/")}`;
  const target = new URL(targetPath, BACKEND_ORIGIN);
  target.search = new URL(request.url).search;

  let body: ArrayBuffer | undefined;
  if (request.method !== "GET") {
    body = await request.arrayBuffer();
  }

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

export const GET = proxyProspectRequest;
export const POST = proxyProspectRequest;
export const PATCH = proxyProspectRequest;
