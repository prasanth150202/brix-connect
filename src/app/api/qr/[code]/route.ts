import type { NextRequest } from "next/server";
import QRCode from "qrcode";

/** QR code (SVG) for an entry point's short link. `?download=1` saves it as a file. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  if (!/^[A-Za-z0-9]{6,16}$/.test(code)) return new Response("Not found", { status: 404 });
  const svg = await QRCode.toString(`${request.nextUrl.origin}/r/${code}`, { type: "svg", margin: 2, errorCorrectionLevel: "M" });
  return new Response(svg, {
    headers: {
      "content-type": "image/svg+xml",
      "cache-control": "public, max-age=86400",
      ...(request.nextUrl.searchParams.get("download") ? { "content-disposition": `attachment; filename="qr-${code}.svg"` } : {}),
    },
  });
}
