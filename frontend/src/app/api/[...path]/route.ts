import type { NextRequest } from "next/server";

function resolveBackendBaseUrl(): string {
  // Vercel Services injects BACKEND_URL via runtime service binding; fall back cleanly for local dev.
  const bound =
    process.env.BACKEND_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    "http://127.0.0.1:8000";
  return bound.endsWith("/") ? bound : `${bound}/`;
}

async function proxyToBackend(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
): Promise<Response> {
  const { path } = await context.params;
  const subPath = path.join("/");
  const targetPath = subPath === "health" ? "health" : `api/${subPath}`;
  const targetUrl = new URL(`${targetPath}${request.nextUrl.search}`, resolveBackendBaseUrl());

  const forwardHeaders = new Headers();
  for (const key of ["content-type", "accept", "x-session-id", "x-llm-api-key"]) {
    const val = request.headers.get(key);
    if (val) {
      forwardHeaders.set(key, val);
    }
  }

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const body = hasBody ? await request.arrayBuffer() : undefined;

  let upstream: Response;
  try {
    upstream = await fetch(targetUrl, {
      method: request.method,
      headers: forwardHeaders,
      body,
      cache: "no-store",
    });
  } catch {
    return Response.json(
      { detail: `Cannot reach backend service at ${targetUrl.origin}.` },
      { status: 502 }
    );
  }

  const responseHeaders = new Headers();
  for (const key of ["content-type", "x-session-id", "cache-control", "x-accel-buffering"]) {
    const val = upstream.headers.get(key);
    if (val) {
      responseHeaders.set(key, val);
    }
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers: responseHeaders,
  });
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
): Promise<Response> {
  return proxyToBackend(request, context);
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
): Promise<Response> {
  return proxyToBackend(request, context);
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
): Promise<Response> {
  return proxyToBackend(request, context);
}
