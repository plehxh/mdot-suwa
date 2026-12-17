import {
  ContentRating,
  ContentStatus,
  ContentType,
  ReadingMode,
  SearchDestination,
  type Chapter,
  type ChapterPage,
  type ChapterProvider,
  type Content,
  type ContentScore,
  type Credit,
  type Item,
  type ItemCollection,
  type Statistics,
  type Tag,
  type TagSection,
  type WebLink,
} from "@suwatte/toolchain/types";
import {
  ADULT_GENRES,
  BASE_URL,
  DEFAULT_PREFERRED_SCANLATORS,
  LANGUAGE_BCP47_MAP,
} from "./constants.js";
import { parseTrackStatus } from "./account.js";
import {
  parseCommaList,
  type SourceSettings,
  type TitleLanguage,
} from "./settings.js";
import type {
  ChapterRow,
  MangaDetailLoaderData,
  MangaDetailRecord,
  MangaSummary,
  MangaTag,
  MangaTagCategory,
  RelatedManga,
  UploadGroup,
  UploadImage,
  VolumeRow,
} from "./types.js";

const FALLBACK_COVER_URL = `${BASE_URL}/icon-192.png`;

export function resolveUrl(path?: string | null): string | undefined {
  if (!path) return undefined;
  const trimmed = path.trim();
  if (!trimmed) return undefined;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `${BASE_URL}${trimmed.startsWith("/") ? "" : "/"}${trimmed}`;
}

export function normalizeLanguage(lang?: string | null): string | undefined {
  if (!lang) return undefined;
  const key = lang.trim().toLowerCase();
  if (!key) return undefined;
  return LANGUAGE_BCP47_MAP[key] ?? key;
}

export function parseTimestamp(value?: string | null): Date | undefined {
  if (!value) return undefined;
  const normalized = value
    .trim()
    .replace(" ", "T")
    .replace(/([+-]\d{2})$/, "$1:00");
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

export function pickTitle(
  record: {
    title?: string | null;
    title_romanized?: string | null;
    title_native?: string | null;
  },
  language: TitleLanguage,
): string {
  const english = record.title?.trim();
  const romanized = record.title_romanized?.trim();
  const nativeTitle = record.title_native?.trim();

  if (language === "romanized" && romanized) return romanized;
  if (language === "native" && nativeTitle) return nativeTitle;
  return english || romanized || nativeTitle || "Untitled";
}

export function parseRating(record: {
  content_rating?: string | null;
  is_adult?: boolean | null;
  is_blurworthy?: boolean | null;
  genres?: string[] | null;
}): ContentRating {
  const cr = record.content_rating?.toLowerCase();
  if (
    cr === "pornographic" ||
    cr === "erotica" ||
    record.is_adult === true ||
    record.is_blurworthy === true
  ) {
    return ContentRating.MATURE;
  }
  if (cr === "suggestive") {
    return ContentRating.SUGGESTIVE;
  }
  if (cr === "safe") {
    return ContentRating.EVERYONE;
  }

  const genres = record.genres ?? [];
  if (genres.some((genre) => ADULT_GENRES.has(genre))) {
    return ContentRating.MATURE;
  }
  if (genres.includes("Ecchi")) {
    return ContentRating.SUGGESTIVE;
  }
  return ContentRating.EVERYONE;
}

export function parseStatus(status?: string | null): ContentStatus {
  switch (status?.trim().toLowerCase()) {
    case "ongoing":
      return ContentStatus.ONGOING;
    case "completed":
      return ContentStatus.COMPLETED;
    case "cancelled":
    case "canceled":
      return ContentStatus.CANCELLED;
    case "hiatus":
      return ContentStatus.HIATUS;
    default:
      return ContentStatus.UNKNOWN;
  }
}

export function parseContentType(origin?: string | null): ContentType {
  switch (origin?.trim().toUpperCase()) {
    case "KR":
      return ContentType.MANHWA;
    case "CN":
    case "TW":
      return ContentType.MANHUA;
    case "EN":
      return ContentType.COMIC;
    default:
      return ContentType.MANGA;
  }
}

export function parseNameList(raw?: string | string[] | null): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.map((name) => name.trim()).filter(Boolean);
  }
  const trimmed = raw.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed
          .filter((item): item is string => typeof item === "string")
          .map((item) => item.trim())
          .filter(Boolean);
      }
    } catch {
      // Fall through to plain string handling.
    }
  }

  return trimmed
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function buildStatistics(record: {
  avg_rating?: number | null;
  view_count?: number | null;
  tracked_count?: number | null;
}): Statistics | undefined {
  const stats: Statistics = {};
  if (typeof record.avg_rating === "number" && record.avg_rating > 0) {
    stats.rating = Number(record.avg_rating.toFixed(2));
  }
  if (typeof record.view_count === "number" && record.view_count > 0) {
    stats.views = record.view_count;
  }
  if (typeof record.tracked_count === "number" && record.tracked_count > 0) {
    stats.bookmarks = record.tracked_count;
  }
  return Object.keys(stats).length > 0 ? stats : undefined;
}

export function parseMangaItem(
  summary: MangaSummary,
  titleLanguage: TitleLanguage,
): Item {
  const coverImage = resolveUrl(summary.photo);
  const bannerImage = resolveUrl(summary.banner_image);
  const parts: string[] = [];

  if (typeof summary.latest_chapter_number === "number") {
    parts.push(`Ch. ${summary.latest_chapter_number}`);
  } else if (typeof summary.chapter_count === "number" && summary.chapter_count > 0) {
    parts.push(`${summary.chapter_count} ch`);
  }
  if (summary.has_volumes) {
    parts.push("Volumes");
  }
  if (typeof summary.avg_rating === "number" && summary.avg_rating > 0) {
    parts.push(`★ ${summary.avg_rating.toFixed(1)}`);
  }

  const mangaId = summary.id ?? summary.manga_id;
  const item: Item = {
    id: String(mangaId),
    title: pickTitle(summary, titleLanguage),
    rating: parseRating(summary),
    webUrl: `${BASE_URL}/manga/${mangaId}`,
  };

  if (coverImage) item.coverImage = coverImage;
  if (bannerImage) item.bannerImage = bannerImage;
  if (parts.length > 0) item.subtitle = parts.join(" · ");

  const statistics = buildStatistics(summary);
  if (statistics) item.statistics = statistics;

  return item;
}

function parseRelatedItem(
  related: RelatedManga,
  titleLanguage: TitleLanguage,
  relationLabel?: string,
): Item {
  const coverImage = resolveUrl(related.photo);
  const item: Item = {
    id: String(related.id),
    title: pickTitle(related, titleLanguage),
    rating: parseRating(related),
    webUrl: `${BASE_URL}/manga/${related.id}`,
  };
  if (coverImage) item.coverImage = coverImage;
  if (relationLabel) item.subtitle = relationLabel;
  return item;
}

function formatRelationLabel(key: string): string {
  return key
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function isTagCategory(
  entry: MangaTagCategory | MangaTag,
): entry is MangaTagCategory {
  return Array.isArray((entry as MangaTagCategory).tags);
}

function buildExternalLinks(manga: MangaDetailRecord): WebLink[] {
  const links: WebLink[] = [];
  const pushId = (
    title: string,
    id: number | string | null | undefined,
    buildUrl: (clean: string) => string,
  ) => {
    if (id === null || id === undefined) return;
    const clean = String(id).trim();
    if (clean) {
      links.push({ title, url: buildUrl(clean) });
    }
  };

  pushId("AniList", manga.anilist_id, (id) => `https://anilist.co/manga/${id}`);
  pushId(
    "MyAnimeList",
    manga.mal_id,
    (id) => `https://myanimelist.net/manga/${id}`,
  );
  pushId("MangaBaka", manga.mangabaka_id, (id) => `https://mangabaka.org/${id}`);
  pushId(
    "MangaUpdates",
    manga.mangaupdates_id,
    (id) => `https://www.mangaupdates.com/series/${id}`,
  );
  pushId("Kitsu", manga.kitsu_id, (id) => `https://kitsu.app/manga/${id}`);
  pushId(
    "Anime-Planet",
    manga.anime_planet_id,
    (id) => `https://www.anime-planet.com/manga/${id}`,
  );
  pushId(
    "Shikimori",
    manga.shikimori_id,
    (id) => `https://shikimori.io/mangas/${id}`,
  );
  pushId(
    "Anime News Network",
    manga.ann_id,
    (id) => `https://www.animenewsnetwork.com/encyclopedia/manga.php?id=${id}`,
  );
  pushId(
    "MangaDex",
    manga.mangadex_id,
    (id) => `https://mangadex.org/title/${id}`,
  );

  const sourceUrl = manga.source_url?.trim();
  if (sourceUrl && /^https?:\/\//i.test(sourceUrl)) {
    links.push({ title: "Source", url: sourceUrl });
  }

  return links;
}

export function parseMangaContent(
  loader: MangaDetailLoaderData,
  settings: SourceSettings,
  safeMode: boolean,
): Content {
  const manga = loader.mangaData?.manga;
  if (!manga) {
    throw new Error("Manga details were missing from the response.");
  }

  const title = pickTitle(manga, settings.titleLanguage);
  const coverImage = resolveUrl(manga.photo) ?? FALLBACK_COVER_URL;
  const bannerImage = resolveUrl(manga.banner_image);
  const rating = parseRating(manga);

  const altTitleSet = new Set<string>();
  for (const candidate of [
    manga.title,
    manga.title_romanized,
    manga.title_native,
    ...(manga.alt_titles ?? []),
  ]) {
    const cleaned = candidate?.trim();
    if (cleaned && cleaned !== title) {
      altTitleSet.add(cleaned);
    }
  }
  const additionalTitles = Array.from(altTitleSet);

  const credits: Credit[] = [];
  for (const author of parseNameList(manga.authors)) {
    credits.push({
      name: author,
      role: "Author",
      destination: SearchDestination({ filters: { author } }, author),
    });
  }
  for (const artist of parseNameList(manga.artists)) {
    credits.push({
      name: artist,
      role: "Artist",
      destination: SearchDestination({ filters: { artist } }, artist),
    });
  }

  const genres: Tag[] = (manga.genres ?? [])
    .filter((genre) => genre.trim().length > 0)
    .filter((genre) => !safeMode || !ADULT_GENRES.has(genre))
    .map((genre) => ({
      id: genre,
      title: genre,
      rating: ADULT_GENRES.has(genre)
        ? ContentRating.MATURE
        : ContentRating.EVERYONE,
      destination: SearchDestination(
        { filters: { genres: { include: [genre], exclude: [] } } },
        genre,
      ),
    }));

  const tagGroups = new Map<string, Tag[]>();
  const addTag = (categoryName: string, tag: MangaTag, categoryAdult = false) => {
    const name = tag.name?.trim();
    if (!name) return;
    const isAdult = Boolean(categoryAdult || tag.is_adult);
    if (safeMode && isAdult) return;

    const category = categoryName.trim() || "Tags";
    const list = tagGroups.get(category) ?? [];
    list.push({
      id: name,
      title: name,
      rating: isAdult ? ContentRating.MATURE : ContentRating.EVERYONE,
      destination: SearchDestination(
        { filters: { tags: { include: [name], exclude: [] } } },
        name,
      ),
    });
    tagGroups.set(category, list);
  };

  for (const entry of manga.tags ?? []) {
    if (isTagCategory(entry)) {
      if (safeMode && entry.is_adult) continue;
      for (const tag of entry.tags) {
        addTag(entry.category || "Tags", tag, Boolean(entry.is_adult));
      }
    } else {
      addTag(entry.category || "Tags", entry);
    }
  }

  const properties: TagSection[] = Array.from(tagGroups.entries())
    .filter(([, tags]) => tags.length > 0)
    .map(([category, tags]) => ({
      id: category.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      title: category,
      tags,
    }));

  const endpoints: Record<string, string> = {};
  if (manga.anilist_id != null && String(manga.anilist_id).trim()) {
    endpoints.anilist = String(manga.anilist_id);
  }
  if (manga.mal_id != null && String(manga.mal_id).trim()) {
    endpoints.mal = String(manga.mal_id);
  }
  if (manga.kitsu_id != null && String(manga.kitsu_id).trim()) {
    endpoints.kitsu = String(manga.kitsu_id);
  }
  if (manga.mangaupdates_id?.trim()) {
    endpoints.mangaupdates = manga.mangaupdates_id.trim();
  }
  if (manga.mangadex_id?.trim()) {
    endpoints.mangadex = manga.mangadex_id.trim();
  }

  const additionalDetails: Record<string, string> = {};
  if (manga.year) {
    additionalDetails.Year = String(manga.year);
  }
  if (manga.country_of_origin) {
    additionalDetails.Origin = manga.country_of_origin.toUpperCase();
  }
  const totalChapters = loader.mangaData?.total_chapters ?? manga.chapter_count;
  if (typeof totalChapters === "number" && totalChapters > 0) {
    additionalDetails.Chapters = String(totalChapters);
  }
  const totalVolumes = loader.mangaData?.total_volumes;
  if (typeof totalVolumes === "number" && totalVolumes > 0) {
    additionalDetails.Volumes = String(totalVolumes);
  }

  const scores: ContentScore[] = [];
  if (typeof manga.avg_rating === "number" && manga.avg_rating > 0) {
    scores.push({
      title: "MangaDot",
      value: Number(manga.avg_rating.toFixed(2)),
      maximum: 10,
      url: `${BASE_URL}/manga/${manga.id}`,
    });
  }

  const collections: ItemCollection[] = [];
  const relationsRecord = loader.relationsData?.relations;
  const relatedItems: Item[] = [];
  if (relationsRecord && !Array.isArray(relationsRecord)) {
    for (const [relationType, list] of Object.entries(relationsRecord)) {
      const label = formatRelationLabel(relationType);
      for (const entry of list ?? []) {
        const item = parseRelatedItem(entry, settings.titleLanguage, label);
        if (safeMode && item.rating === ContentRating.MATURE) continue;
        relatedItems.push(item);
      }
    }
  }
  if (relatedItems.length > 0) {
    collections.push({
      id: "related",
      title: "Related Series",
      items: relatedItems,
    });
  }

  const suggestionItems = (loader.suggestions ?? [])
    .map((entry) => parseMangaItem(entry, settings.titleLanguage))
    .filter((item) => !safeMode || item.rating !== ContentRating.MATURE);
  if (suggestionItems.length > 0) {
    collections.push({
      id: "suggestions",
      title: "More Like This",
      items: suggestionItems,
    });
  }

  const content: Content = {
    title,
    coverImage,
    rating,
    status: parseStatus(manga.status),
    contentType: parseContentType(manga.country_of_origin),
    webUrl: `${BASE_URL}/manga/${manga.id}`,
  };

  const links = buildExternalLinks(manga);

  if (bannerImage) content.bannerImage = bannerImage;
  if (manga.is_longstrip === true) content.readingMode = ReadingMode.VERTICAL;
  if (manga.description?.trim()) content.summary = manga.description.trim();
  if (additionalTitles.length > 0) content.additionalTitles = additionalTitles;
  if (credits.length > 0) content.credits = credits;
  if (genres.length > 0) content.genres = genres;
  if (properties.length > 0) content.properties = properties;
  if (Object.keys(endpoints).length > 0) content.endpoints = endpoints;
  if (links.length > 0) content.links = links;
  if (Object.keys(additionalDetails).length > 0) {
    content.additionalDetails = additionalDetails;
  }
  if (scores.length > 0) content.scores = scores;
  if (collections.length > 0) content.collections = collections;

  const statistics = buildStatistics(manga);
  if (statistics) content.statistics = statistics;

  const trackStatus = parseTrackStatus(loader.listEntry?.status);
  if (trackStatus !== undefined) content.trackStatus = trackStatus;

  return content;
}

function buildProviders(
  groups: UploadGroup[] | null | undefined,
  fallbackNames: Array<string | null | undefined>,
  volumeTag: boolean,
): ChapterProvider[] | undefined {
  const providers: ChapterProvider[] = [];
  const seen = new Set<string>();

  if (volumeTag) {
    providers.push({ id: "mangadot-volume", name: "Volume", links: [] });
    seen.add("mangadot-volume");
  }

  for (const group of groups ?? []) {
    const id = String(group.id);
    const name = group.name?.trim();
    if (!name || seen.has(id)) continue;
    seen.add(id);
    providers.push({
      id,
      name,
      links: group.slug
        ? [{ title: "MangaDot", url: `${BASE_URL}/group/${group.slug}` }]
        : [],
    });
  }

  if (providers.length === (volumeTag ? 1 : 0)) {
    for (const candidate of fallbackNames) {
      const name = candidate?.trim();
      if (!name) continue;
      const id = `provider-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
      if (seen.has(id)) continue;
      seen.add(id);
      providers.push({ id, name, links: [] });
      break;
    }
  }

  return providers.length > 0 ? providers : undefined;
}

function parseNumeric(value: number | string | null | undefined): number | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : undefined;
}

function formatChapterTitle(
  rawTitle: string | null | undefined,
  chapterNumber: number,
  pageCount: number | null | undefined,
  showPageCount: boolean,
): string | undefined {
  const cleaned = rawTitle?.trim() ?? "";
  const redundantPattern = new RegExp(`^chapter\\s*${chapterNumber}$`, "i");
  const title = cleaned && !redundantPattern.test(cleaned) ? cleaned : "";
  const pageTag =
    showPageCount && typeof pageCount === "number" && pageCount > 0
      ? `${pageCount}p`
      : "";

  if (title && pageTag) return `${title} · ${pageTag}`;
  if (title) return title;
  if (pageTag) return pageTag;
  return undefined;
}

function formatVolumeTitle(
  volumeNumber: number,
  pageCount: number | null | undefined,
  showPageCount: boolean,
): string {
  const base = `Volume ${volumeNumber}`;
  if (showPageCount && typeof pageCount === "number" && pageCount > 0) {
    return `${base} · ${pageCount}p`;
  }
  return base;
}

function matchesLanguages(
  lang: string | null | undefined,
  allowed: Set<string>,
): boolean {
  if (allowed.size === 0) return true;
  if (!lang) return false;
  return allowed.has(lang.trim().toLowerCase());
}

export interface ParsedChapterId {
  uploadId: string;
  segment: "uploads" | "chapters";
  source: string;
  isVolume: boolean;
}

export function parseChapterId(chapterId: string): ParsedChapterId {
  if (chapterId.startsWith("vol:")) {
    return {
      uploadId: chapterId.slice(4),
      segment: "uploads",
      source: "user",
      isVolume: true,
    };
  }
  if (chapterId.startsWith("ch:")) {
    const rest = chapterId.slice(3);
    const sep = rest.indexOf(":");
    if (sep > 0) {
      const source = rest.slice(0, sep);
      const uploadId = rest.slice(sep + 1);
      return {
        uploadId,
        segment: source === "user" ? "uploads" : "chapters",
        source,
        isVolume: false,
      };
    }
    return {
      uploadId: rest,
      segment: "uploads",
      source: "user",
      isVolume: false,
    };
  }
  return {
    uploadId: chapterId,
    segment: "uploads",
    source: "user",
    isVolume: false,
  };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getScanlatorLabel(ch: ChapterRow): string {
  const names: string[] = [];
  for (const group of ch.groups ?? []) {
    if (group.name?.trim()) names.push(group.name.trim());
  }
  if (ch.group_name?.trim()) names.push(ch.group_name.trim());
  if (ch.scanlator_name?.trim()) names.push(ch.scanlator_name.trim());
  if (ch.uploader_username?.trim()) names.push(ch.uploader_username.trim());
  return names.join(" ");
}

function deduplicateChapterRows(
  chapters: ChapterRow[],
  preferredList: string,
): ChapterRow[] {
  const terms = parseCommaList(preferredList || DEFAULT_PREFERRED_SCANLATORS);
  const patterns = terms.map(
    (term) => new RegExp(`\\b${escapeRegex(term)}\\b`, "i"),
  );

  const grouped = new Map<string, ChapterRow[]>();
  for (const ch of chapters) {
    const key = String(parseNumeric(ch.chapter_number) ?? ch.chapter_number);
    const bucket = grouped.get(key) ?? [];
    bucket.push(ch);
    grouped.set(key, bucket);
  }

  const picked: ChapterRow[] = [];
  for (const bucket of grouped.values()) {
    if (bucket.length === 1) {
      picked.push(bucket[0]);
      continue;
    }

    let winner = bucket[0];
    let bestRank = Number.POSITIVE_INFINITY;
    for (const candidate of bucket) {
      const label = getScanlatorLabel(candidate);
      const rank = patterns.findIndex((pattern) => pattern.test(label));
      if (rank !== -1 && rank < bestRank) {
        bestRank = rank;
        winner = candidate;
      }
    }
    picked.push(winner);
  }

  return picked;
}

export function buildChapterList(
  chapters: ChapterRow[],
  volumes: VolumeRow[],
  settings: SourceSettings,
): Chapter[] {
  const allowedLanguages = new Set(
    settings.chapterLanguages.map((lang) => lang.trim().toLowerCase()),
  );

  const filteredVolumes = volumes
    .filter((vol) => matchesLanguages(vol.language, allowedLanguages))
    .sort((a, b) => {
      const diff =
        (parseNumeric(b.volume_number) ?? 0) -
        (parseNumeric(a.volume_number) ?? 0);
      if (diff !== 0) return diff;
      return (
        (parseTimestamp(b.date_added)?.getTime() ?? 0) -
        (parseTimestamp(a.date_added)?.getTime() ?? 0)
      );
    });

  const sortedChapters = chapters
    .filter((ch) => matchesLanguages(ch.language, allowedLanguages))
    .sort((a, b) => {
      const diff =
        (parseNumeric(b.chapter_number) ?? 0) -
        (parseNumeric(a.chapter_number) ?? 0);
      if (diff !== 0) return diff;
      return (
        (parseTimestamp(b.date_added)?.getTime() ?? 0) -
        (parseTimestamp(a.date_added)?.getTime() ?? 0)
      );
    });

  const filteredChapters = settings.deduplicateChapters
    ? deduplicateChapterRows(sortedChapters, settings.preferredScanlators)
    : sortedChapters;

  const includeVolumes =
    settings.releaseMode === "volumes" || settings.releaseMode === "both";
  const includeChapters =
    settings.releaseMode === "chapters" ||
    settings.releaseMode === "both" ||
    (settings.releaseMode === "volumes" &&
      settings.volumeFallback &&
      filteredVolumes.length === 0);

  const output: Chapter[] = [];
  const markVolumeAsSpecial =
    settings.releaseMode === "both" && filteredChapters.length > 0;

  if (includeVolumes) {
    for (const vol of filteredVolumes) {
      const volNumber = parseNumeric(vol.volume_number) ?? 0;
      const entry: Chapter = {
        id: `vol:${vol.id}`,
        index: output.length,
        number: volNumber,
        volume: volNumber,
        isSpecial: true,
        title: formatVolumeTitle(
          volNumber,
          vol.page_count,
          settings.showPageCount,
        ),
        webUrl: `${BASE_URL}/volume/${vol.id}`,
      };

      const language = normalizeLanguage(vol.language);
      if (language) entry.language = language;

      const date = parseTimestamp(vol.date_added);
      if (date) entry.date = date;

      const coverImage = resolveUrl(vol.cover_url);
      if (coverImage) entry.coverImage = coverImage;

      const providers = buildProviders(
        vol.groups,
        [vol.group_name, vol.scanlator_name, vol.uploader_username],
        markVolumeAsSpecial,
      );
      if (providers) entry.providers = providers;

      output.push(entry);
    }
  }

  if (includeChapters) {
    for (const ch of filteredChapters) {
      const chapterNumber = parseNumeric(ch.chapter_number) ?? 0;
      const source = ch.source?.trim() || "user";
      const id = source === "user" ? `ch:${ch.id}` : `ch:${source}:${ch.id}`;
      const entry: Chapter = {
        id,
        index: output.length,
        number: chapterNumber,
        webUrl: `${BASE_URL}/chapter/${ch.id}?source=${source}`,
      };

      const volumeNumber = parseNumeric(ch.volume_number);
      if (volumeNumber !== undefined) entry.volume = volumeNumber;

      const title = formatChapterTitle(
        ch.chapter_title,
        chapterNumber,
        ch.page_count,
        settings.showPageCount,
      );
      if (title) entry.title = title;

      const language = normalizeLanguage(ch.language);
      if (language) entry.language = language;

      const date = parseTimestamp(ch.date_added);
      if (date) entry.date = date;

      const providers = buildProviders(
        ch.groups,
        [ch.group_name, ch.scanlator_name, ch.uploader_username],
        false,
      );
      if (providers) entry.providers = providers;

      output.push(entry);
    }
  }

  return output;
}

export function parseChapterPages(images: UploadImage[]): ChapterPage[] {
  const pages: ChapterPage[] = [];
  for (const image of images) {
    const url = resolveUrl(image.url);
    if (url) {
      pages.push({ url });
    }
  }
  return pages;
}
