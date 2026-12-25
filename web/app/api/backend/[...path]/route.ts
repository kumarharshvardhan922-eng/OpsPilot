import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const apiBase = (
  process.env.INTERNAL_API_URL ?? "http://127.0.0.1:8000"
).replace(/\/+$/, "");

async function proxyRequest(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
  method: "GET" | "POST"
) {
  const { path } = await context.params;
  if (
    !path ||
    path.length === 0 ||
    path.some(
      (seg) =>
        !seg ||
        seg === "." ||
        seg === ".." ||
        seg.includes("/") ||
        seg.includes("\\")
    )
  ) {
    return NextResponse.json({ detail: "Invalid backend path." }, { status: 400 });
  }

  const targetUrl = `${apiBase}/${path.map(encodeURIComponent).join("/")}${
    request.nextUrl.search
  }`;

  const headers: Record<string, string> = {};
  const contentType = request.headers.get("content-type");
  if (contentType) {
    headers["content-type"] = contentType;
  }
  const cookie = request.headers.get("cookie");
  if (cookie) {
    headers["cookie"] = cookie;
  }
  const idempotencyKey = request.headers.get("idempotency-key");
  if (idempotencyKey) {
    headers["idempotency-key"] = idempotencyKey;
  }
  if (method === "POST") {
    const origin = request.headers.get("origin");
    if (origin) headers["origin"] = origin;
    const referer = request.headers.get("referer");
    if (referer) headers["referer"] = referer;
  }

  try {
    const body = method === "POST" ? await request.text() : undefined;
    const upstream = await fetch(targetUrl, {
      method,
      headers,
      body,
      cache: "no-store",
    });

    const responseText = await upstream.text();
    const upstreamContentType =
      upstream.headers.get("content-type") ?? "application/json";

    const res = new NextResponse(responseText, {
      status: upstream.status,
      headers: {
        "content-type": upstreamContentType,
      },
    });

    for (const h of [
      "x-total-count",
      "x-limit",
      "x-offset",
      "x-has-more",
      "x-idempotent-replay",
    ]) {
      const val = upstream.headers.get(h);
      if (val !== null) {
        res.headers.set(h, val);
      }
    }

    const setCookies =
      typeof upstream.headers.getSetCookie === "function"
        ? upstream.headers.getSetCookie()
        : [];
    for (const sc of setCookies) {
      res.headers.append("set-cookie", sc);
    }

    return res;
  } catch {
    return NextResponse.json(
      { detail: "OpsPilot API is currently unreachable." },
      { status: 502 }
    );
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  return proxyRequest(request, context, "GET");
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  return proxyRequest(request, context, "POST");
}
