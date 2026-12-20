// Where the free link relay lives (see worker/). Empty = pasting links is only available
// when this site is served together with the Python server.
export const PROXY_URL = 'https://clean-video.tk2jwv7v5t.workers.dev/relay';

// Detection settings (high sensitivity: cut on any doubt).
export const FRAME_STEP = 0.5;       // seconds of video between scanned frames
export const NSFW_THRESHOLD = 0.25;
export const CUT_PAD = 2.0;
export const CUT_GAP = 3.0;
export const MUSIC_THRESHOLD = 0.30;
export const MUTE_PAD = 0.5;
export const MUTE_GAP = 2.0;
