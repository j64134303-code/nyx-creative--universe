const escapeXml = value => String(value || "").replace(/[<>&"']/g, char => ({ "<":"&lt;", ">":"&gt;", "&":"&amp;", '"':"&quot;", "'":"&apos;" }[char]));

export async function onRequestGet({ params, request }) {
  const assetId = String(params?.assetId || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80);
  if (!assetId) return new Response("Invalid game identifier", { status: 400 });
  const url = new URL(request.url);
  const initials = String(url.searchParams.get("initials") || "G").replace(/[^a-zA-Z0-9]/g, "").slice(0, 3) || "G";
  const accent = /^#[0-9a-fA-F]{6}$/.test(url.searchParams.get("accent") || "") ? url.searchParams.get("accent") : "#a78bfa";
  const background = /^#[0-9a-fA-F]{6}$/.test(url.searchParams.get("background") || "") ? url.searchParams.get("background") : "#211638";
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="' + background + '"/><rect x="28" y="28" width="456" height="456" rx="92" fill="none" stroke="' + accent + '" stroke-width="18"/><text x="256" y="300" text-anchor="middle" font-family="Arial,sans-serif" font-size="170" font-weight="900" fill="#fff">' + escapeXml(initials) + '</text></svg>';
  return new Response(svg, {
    headers: { "content-type": "image/svg+xml; charset=utf-8", "cache-control": "public, max-age=300", "x-content-type-options": "nosniff" }
  });
}
