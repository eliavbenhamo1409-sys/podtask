/**
 * The official YouTube embed, for a Part C clip.
 *
 * The room renders its own iframe on youtube-nocookie.com (YouTube's
 * privacy-enhanced mode) and drives it with YouTube's IFrame Player API,
 * loaded once from YouTube when a clip is first shown. Nothing of a video
 * passes through this app: it is never downloaded, copied or uploaded again
 * (docs/english-unit/VIDEO-LIBRARY.md, section 7).
 *
 * The page sends a referrer with the embed request (the browser default,
 * `strict-origin-when-cross-origin`, also set on the iframe): YouTube refuses
 * an embed that comes with none (error 153).
 */

/** The player's states, as the IFrame API numbers them. */
export const YT_STATE = { unstarted: -1, ended: 0, playing: 1, paused: 2, buffering: 3, cued: 5 } as const;

/** The part of the IFrame API's player the room uses. */
export interface YtPlayer {
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  getDuration(): number;
  /** Not in the IFrame API reference: see `hideCaptions`. */
  unloadModule(name: string): void;
}

interface YtEvent {
  target: YtPlayer;
  data: number;
}

export interface YtEvents {
  onReady?(event: YtEvent): void;
  onStateChange?(event: YtEvent): void;
  onError?(event: YtEvent): void;
}

export interface YtApi {
  Player: new (frame: HTMLIFrameElement, options: { events: YtEvents }) => YtPlayer;
}

type YtWindow = Window & { YT?: Partial<YtApi>; onYouTubeIframeAPIReady?: () => void };

const API_URL = "https://www.youtube.com/iframe_api";
const API_TIMEOUT_MS = 15_000;

let loading: Promise<YtApi> | null = null;

/**
 * YouTube's IFrame API, loaded once. Rejects with `youtube_api_unreachable`
 * when the script cannot be fetched (a network that blocks YouTube) and with
 * `youtube_api_timeout` when it never says it is ready; a later call tries again.
 */
export function loadYouTubeApi(): Promise<YtApi> {
  const w = window as YtWindow;
  if (w.YT?.Player) return Promise.resolve(w.YT as YtApi);
  if (loading) return loading;
  loading = new Promise<YtApi>((resolve, reject) => {
    const script = document.createElement("script");
    const fail = (reason: string) => {
      clearTimeout(timer);
      loading = null;
      script.remove();
      reject(new Error(reason));
    };
    const timer = setTimeout(() => fail("youtube_api_timeout"), API_TIMEOUT_MS);
    const previous = w.onYouTubeIframeAPIReady;
    w.onYouTubeIframeAPIReady = () => {
      previous?.();
      clearTimeout(timer);
      if (w.YT?.Player) resolve(w.YT as YtApi);
      else fail("youtube_api_timeout");
    };
    script.src = API_URL;
    script.async = true;
    script.onerror = () => fail("youtube_api_unreachable");
    document.head.appendChild(script);
  });
  return loading;
}

/**
 * The embed address of a clip, from the start of its range to its end, with
 * documented player parameters only.
 *
 * - `controls: false` (exam mode): YouTube's controls and keyboard are off,
 *   so nothing offers captions or another language; the room gives its own
 *   buttons.
 * - `captions: true` shows captions from the start (`cc_load_policy`), for an
 *   exam where a teacher set them as an accommodation.
 * - The player's language is English (`hl`), and so are captions when they
 *   are turned on (`cc_lang_pref`): a player in the student's own language
 *   may open a translated track by itself.
 */
export function clipEmbedUrl(ref: string, range: { start: number; end: number | null }, origin: string, options: { controls: boolean; captions: boolean }): string {
  const params = new URLSearchParams({
    enablejsapi: "1",
    origin,
    rel: "0",
    iv_load_policy: "3",
    playsinline: "1",
    hl: "en",
    cc_lang_pref: "en",
    start: String(Math.max(0, Math.floor(range.start))),
  });
  if (range.end !== null) params.set("end", String(Math.ceil(range.end)));
  if (!options.controls) {
    params.set("controls", "0");
    params.set("disablekb", "1");
  }
  if (options.captions) params.set("cc_load_policy", "1");
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(ref)}?${params.toString()}`;
}

/**
 * Turns YouTube's captions off in a player, for an exam without the captions
 * accommodation. YouTube keeps a viewer's choice to see captions in its own
 * storage, for every embed: a student who turned them on in practice sees
 * them in an exam too, with YouTube's controls off, and no documented
 * parameter turns them off. This calls the player's module methods, which the
 * IFrame API reference does not list: checked in a browser on 2026-12-08
 * (docs/english-unit/VIDEO-LIBRARY.md, section 7), to be checked again
 * whenever YouTube changes its player.
 */
export function hideCaptions(player: YtPlayer): void {
  try {
    player.unloadModule("captions");
    player.unloadModule("cc");
  } catch {
    // A player without these methods shows no captions of its own accord either.
  }
}

/** Why a clip cannot be played, in the words the student sees. */
export type ClipProblem = "blocked" | "missing" | "unreachable" | "failed";

/**
 * An IFrame API error code, or the room's own reason, as a problem the screen
 * can explain. 101 and 150: the owner does not allow the video to be embedded.
 * 100: removed or private. The API's script or the player never ready: YouTube
 * cannot be reached from here. 2, 5, 153 and anything else: it did not play.
 */
export function clipProblem(reason: number | string): ClipProblem {
  if (reason === 101 || reason === 150) return "blocked";
  if (reason === 100) return "missing";
  if (reason === "youtube_api_unreachable" || reason === "youtube_api_timeout" || reason === "youtube_player_timeout") return "unreachable";
  return "failed";
}

/** What the server is told when the student goes on without a clip: a code, never text from the page. */
export function clipFailureDetail(reason: number | string): string {
  return typeof reason === "number" ? `yt_error_${reason}` : reason;
}
