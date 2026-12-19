import { TrackStatus, type Item } from "@suwatte/toolchain/types";
import { BASE_URL } from "./constants.js";
import { parseRating, pickTitle, resolveUrl } from "./parsers.js";
import type { TitleLanguage } from "./settings.js";
import type {
  AuthSessionResponse,
  BookmarkUpdateEntry,
  HistoryEntry,
  HomePageLoaderData,
  StatusMapResponse,
} from "./types.js";

export interface SessionUser {
  id: string;
  username: string;
}

export function parseTrackStatus(
  status?: string | null,
): TrackStatus | undefined {
  switch (status?.trim().toLowerCase()) {
    case "reading":
      return TrackStatus.READING;
    case "planning":
    case "plan_to_read":
      return TrackStatus.PLANNING;
    case "completed":
      return TrackStatus.COMPLETED;
    case "paused":
    case "on_hold":
      return TrackStatus.PAUSED;
    case "dropped":
      return TrackStatus.DROPPED;
    default:
      return undefined;
  }
}

export function extractSessionUser(
  payload: AuthSessionResponse | null | undefined,
): SessionUser | null {
  const user = payload?.user;
  const session = payload?.session;
  if (!user || !session) return null;

  const id = String(user.id ?? session.userId ?? "").trim();
  const username = (user.username ?? user.name ?? "").trim();
  if (!id || !username) return null;

  return { id, username };
}

export function buildStatusMap(
  payload: StatusMapResponse | null | undefined,
): Map<string, TrackStatus> {
  const map = new Map<string, TrackStatus>();
  for (const [id, rawStatus] of Object.entries(payload?.statuses ?? {})) {
    const status = parseTrackStatus(rawStatus);
    if (status !== undefined) {
      map.set(id, status);
    }
  }
  return map;
}

/**
 * Decodes MangaDot's compact completed chapter list, e.g. "1-10,12,13.5".
 */
export function parseCompletedChapters(done?: string | null): number[] {
  if (!done?.trim()) return [];

  const result = new Set<number>();
  const rangePattern = /^(\d+)-(\d+)$/;

  for (const part of done.split(",")) {
    const token = part.trim();
    if (!token) continue;

    const range = rangePattern.exec(token);
    if (range) {
      const start = Number(range[1]);
      const end = Number(range[2]);
      if (
        Number.isInteger(start) &&
        Number.isInteger(end) &&
        start >= 0 &&
        end >= start &&
        end - start <= 10_000
      ) {
        for (let n = start; n <= end; n += 1) {
          result.add(n);
        }
      }
      continue;
    }

    const num = Number(token);
    if (Number.isFinite(num) && num >= 0) {
      result.add(num);
    }
  }

  return Array.from(result).sort((a, b) => a - b);
}

export function parseHistoryItem(
  entry: HistoryEntry,
  titleLanguage: TitleLanguage,
): Item {
  const coverImage = resolveUrl(entry.photo);
  const parts: string[] = [];

  if (typeof entry.chapter_number === "number") {
    parts.push(`Ch. ${entry.chapter_number}`);
  }
  if (
    typeof entry.current_page === "number" &&
    typeof entry.total_pages === "number" &&
    entry.total_pages > 0
  ) {
    parts.push(`p. ${entry.current_page}/${entry.total_pages}`);
  }

  const item: Item = {
    id: String(entry.manga_id),
    title: pickTitle(entry, titleLanguage),
    rating: parseRating({ is_blurworthy: Boolean(entry.is_blurworthy) }),
    webUrl: `${BASE_URL}/manga/${entry.manga_id}`,
  };

  if (coverImage) item.coverImage = coverImage;
  if (parts.length > 0) item.subtitle = parts.join(" · ");
  return item;
}

export function parseBookmarkUpdateItem(
  entry: BookmarkUpdateEntry,
  titleLanguage: TitleLanguage,
): Item {
  // Bookmark updates sometimes give a bare file name ("123_abc.webp") that
  // lives under /uploads/, unlike the "uploads/..." paths elsewhere.
  const cover = entry.cover?.trim();
  const coverImage = resolveUrl(
    cover && !cover.includes("/") ? `/uploads/${cover}` : cover,
  );
  const parts: string[] = [];
  const lastChapter = entry.last_chapter?.number;
  if (lastChapter !== undefined && lastChapter !== null && lastChapter !== "") {
    const num = Number(lastChapter);
    parts.push(`Ch. ${Number.isFinite(num) ? num : lastChapter}`);
  }
  if (entry.is_new) {
    parts.push("New");
  }

  const item: Item = {
    id: String(entry.id),
    title: pickTitle(entry, titleLanguage),
    rating: parseRating({
      is_adult: entry.is_adult,
      is_blurworthy: Boolean(entry.is_blurworthy),
    }),
    webUrl: `${BASE_URL}/manga/${entry.id}`,
  };

  if (coverImage) item.coverImage = coverImage;
  if (parts.length > 0) item.subtitle = parts.join(" · ");

  const trackStatus = parseTrackStatus(entry.list_status);
  if (trackStatus !== undefined) item.trackStatus = trackStatus;

  return item;
}

export function extractAccountHomeRows(loader: HomePageLoaderData | undefined) {
  return {
    authenticated: Boolean(loader?.authenticated),
    history: loader?.history?.history ?? [],
    bookmarkUpdates: loader?.rows?.bookmarkUpdates ?? [],
    forYou: loader?.rows?.forYou?.items ?? [],
  };
}
