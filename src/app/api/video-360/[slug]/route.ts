// Short-lived MP4 address for a 360° video on the video portal, for components/Video360.tsx.
// The portal's download endpoint checks access and redirects to a signed Bunny link (valid 1 hour).
// The link is returned as JSON so the browser loads it straight from the CDN, which WebGL needs.
// "Allow download" has to stay on in the portal for the videos listed here.
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const SLUGS = new Set(["2ab3799606", "21a0d68fa1"]);

export async function GET(_req: Request, { params }: { params: { slug: string } }) {
  if (!SLUGS.has(params.slug)) return NextResponse.json({ error: "not found" }, { status: 404 });
  const res = await fetch(`https://video.move-ment.co/api/video/download?v=${params.slug}`, {
    redirect: "manual",
    cache: "no-store",
  }).catch(() => null);
  const url = res?.headers.get("location");
  if (!url) return NextResponse.json({ error: "unavailable" }, { status: 502 });
  return NextResponse.json({ url }, { headers: { "Cache-Control": "no-store" } });
}
