import { accessToken, corsHeaders, fail, getAccount, getUser, json, requireServerConfig } from "../_shared/tiktok.ts";

const API = "https://open.tiktokapis.com/v2";

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return fail("Method not allowed.", 405);
  try {
    requireServerConfig();
    const user = await getUser(request);
    const body = await request.json();
    const account = await getAccount(user.id);
    if (!account) throw new Error("Connect your TikTok account first.");
    const token = await accessToken(account);

    if (body.action === "status") {
      const response = await fetch(API + "/post/publish/status/fetch/", {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json; charset=UTF-8" },
        body: JSON.stringify({ publish_id: String(body.publish_id || "") })
      });
      const result = await response.json();
      if (!response.ok || result.error?.code !== "ok") throw new Error(result.error?.message || "Could not check TikTok publishing status.");
      return json({ success: true, status: result.data });
    }

    if (body.action !== "init") throw new Error("Unknown TikTok publishing action.");
    const size = Number(body.video_size);
    const title = String(body.title || "").trim();
    const privacy = String(body.privacy_level || "");
    const duration = Number(body.duration_seconds || 0);
    if (!Number.isSafeInteger(size) || size < 1 || size > 4_000_000_000) throw new Error("Choose a valid video file.");
    if (!title || title.length > 2200) throw new Error("Enter a caption of up to 2,200 characters.");
    if (!["PUBLIC_TO_EVERYONE","MUTUAL_FOLLOW_FRIENDS","FOLLOWER_OF_CREATOR","SELF_ONLY"].includes(privacy)) throw new Error("Choose a TikTok privacy option.");
    if (!body.creator_options || !Array.isArray(body.creator_options.privacy_level_options) || !body.creator_options.privacy_level_options.includes(privacy)) {
      throw new Error("Refresh creator settings and select one of the privacy options TikTok currently allows.");
    }
    if (!Number.isFinite(duration) || duration < 1) throw new Error("NYX could not read this video duration. Choose a playable MP4 or MOV video.");
    if (duration > Number(body.creator_options.max_video_post_duration_sec || 0)) throw new Error("This video is longer than TikTok allows for the connected account.");

    const chunkSize = size <= 5 * 1024 * 1024 ? size : Math.min(64 * 1024 * 1024, Math.max(5 * 1024 * 1024, Math.ceil(size / Math.ceil(size / (10 * 1024 * 1024)))));
    const totalChunkCount = Math.ceil(size / chunkSize);
    const initResponse = await fetch(API + "/post/publish/video/init/", {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json; charset=UTF-8" },
      body: JSON.stringify({
        post_info: {
          title,
          privacy_level: privacy,
          disable_comment: !Boolean(body.allow_comment),
          disable_duet: !Boolean(body.allow_duet),
          disable_stitch: !Boolean(body.allow_stitch)
        },
        source_info: {
          source: "FILE_UPLOAD",
          video_size: size,
          chunk_size: chunkSize,
          total_chunk_count: totalChunkCount
        }
      })
    });
    const result = await initResponse.json();
    if (!initResponse.ok || result.error?.code !== "ok" || !result.data?.upload_url) {
      throw new Error(result.error?.message || "TikTok could not start the video upload.");
    }
    return json({ success: true, publish_id: result.data.publish_id, upload_url: result.data.upload_url, chunk_size: chunkSize, total_chunk_count: totalChunkCount });
  } catch (error) {
    return fail(error instanceof Error ? error.message : "TikTok publishing failed.", 400);
  }
});
