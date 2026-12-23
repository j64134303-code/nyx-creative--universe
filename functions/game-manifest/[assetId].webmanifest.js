const escapeXml = value => String(value || "").replace(/[<>&"']/g, char => ({ "<":"&lt;", ">":"&gt;", "&":"&amp;", '"':"&quot;", "'":"&apos;" }[char]));

export async function onRequestGet({ params, request }) {
  const assetId = String(params?.assetId || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80);
  if (!assetId) return new Response("Invalid game identifier", { status: 400 });
  const url = new URL(request.url);
  const title = String(url.searchParams.get("title") || "NYX Game").replace(/[<>]/g, "").trim().slice(0, 80) || "NYX Game";
  const initials = String(url.searchParams.get("initials") || "G").replace(/[^a-zA-Z0-9]/g, "").slice(0, 3) || "G";
  const accent = /^#[0-9a-fA-F]{6}$/.test(url.searchParams.get("accent") || "") ? url.searchParams.get("accent") : "#a78bfa";
  const background = /^#[0-9a-fA-F]{6}$/.test(url.searchParams.get("background") || "") ? url.searchParams.get("background") : "#211638";
  const icon = "/game-icon/" + encodeURIComponent(assetId) + ".svg?initials=" + encodeURIComponent(initials) + "&accent=" + encodeURIComponent(accent) + "&background=" + encodeURIComponent(background);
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
