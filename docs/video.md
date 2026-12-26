# Hosted video

A video is a long post with a video file (`blog_posts.shelf = 'video'`). The file attaches through `iveki.post_media` like any recording, and `iveki.videos` holds what happens to it: `uploading`, `waiting`, `processing`, `ready` or `failed`.

1. **Upload.** `public/video-upload.js` sends the file to storage in 16 MB parts, straight from the browser. The server only signs the address of each part, and checks that every part arrived before accepting the file. Choosing the same file again carries on where it stopped. A file can be up to 5 GB and four hours long.
2. **Convert.** `src/video-worker.js` takes waiting videos one at a time and makes up to three sizes (1080, 720, 360), each cut into six-second parts, plus a picture. It runs as its own Fly app so it never slows the site. A worker that dies loses its claim after two minutes and another one starts that video again; after three tries it is marked failed.
3. **Play.** `/video-recordings/<id>.m3u8` checks that the reader may see the post, then lists the parts with signed addresses that stop working after about 13 hours. Safari plays the list itself. Other browsers load `src/video-player.js` when someone presses play.

The original file is kept. When a recording's row is deleted, a trigger adds it to `iveki.video_removals` and the worker removes its files.

Development needs no setup beyond `ffmpeg`: files go to `.data/videos` and the server converts them itself. In production, video stays off until all four R2 values are set.

## Setting it up

1. In Cloudflare, create a private R2 bucket and an API token with Object Read & Write on that bucket only.
2. Add this CORS policy to the bucket (Settings, CORS policy), so browsers on the site can upload and play:

```json
[{ "AllowedOrigins": ["https://iveki.com"], "AllowedMethods": ["GET", "PUT"], "AllowedHeaders": ["range", "content-type"], "MaxAgeSeconds": 86400 }]
```

3. Create the converter with `fly apps create iveki-video`. Set `DATABASE_URL`, `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` as its secrets, then run `fly deploy --config fly.video.toml --remote-only --ha=false`.
4. Set the same four R2 values on the `iveki` app, and `VIDEO_WORKER_URL=https://iveki-video.fly.dev/`. The Video option appears once they are set.

`R2_ENDPOINT` is `https://<account id>.r2.cloudflarestorage.com`, without the bucket name.
