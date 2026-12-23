const escapeXml = value => String(value || "").replace(/[<>&"']/g, char => ({ "<":"&lt;", ">":"&gt;", "&":"&amp;", '"':"&quot;", "'":"&apos;" }[char]));

export async function onRequestGet({ params, request }) {
  const assetId = String(params?.assetId || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80);
  if (!assetId) return new Response("Invalid game identifier", { status: 400 });
  const url = new URL(request.url);
  const title = String(url.searchParams.get("title") || "NYX Game").replace(/[<>]/g, "").trim().slice(0, 80) || "NYX Game";
  const initials = String(url.searchParams.get("initials") || "G").replace(/[^a-zA-Z0-9]/g, "").slice(0, 3) || "G";
  const accent = /^#[0-9a-fA-F]{6}$/.test(url.searchParams.get("accent") || "") ? url.searchParams.get("accent") : "#a78bfa";
  const background = /^#[0-9a-fA-F]{6}$/.test(url.searchParams.get("background") || "") ? url.searchParams.get("background") : "#211638";
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="' + background + '"/><rect x="28" y="28" width="456" height="456" rx="92" fill="none" stroke="' + accent + '" stroke-width="18"/><text x="256" y="300" text-anchor="middle" font-family="Arial,sans-serif" font-size="170" font-weight="900" fill="#fff">' + escapeXml(initials) + '</text></svg>';
  const icon = "data:image/svg+xml," + encodeURIComponent(svg);
  const manifest = {
    id: "/?game=" + encodeURIComponent(assetId),
    name: title,
    short_name: title.slice(0, 24),
    description: "A standalone game in your NYX library.",
    start_url: "/?game=" + encodeURIComponent(assetId),
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: background,
    theme_color: background,
    icons: [
      { src: icon, sizes: "192x192", type: "image/svg+xml", purpose: "any maskable" },
      { src: icon, sizes: "512x512", type: "image/svg+xml", purpose: "any maskable" }
    ]
  };
  return new Response(JSON.stringify(manifest), {
    headers: {
      "content-type": "application/manifest+json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff"
    }
  });
}
