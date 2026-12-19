import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import emulate, {
  CloudflareError,
  EmulatorApplication,
  HttpHeaders,
  resetEmulatorStores,
} from "@suwatte/toolchain/emulator";
import { wrapDelegateWithValidation } from "@suwatte/toolchain/validate";
import { ContentRating, ContentStatus, ContentType, ReadingMode, TrackStatus } from "@suwatte/toolchain/types";
import { parseBookmarkUpdateItem, parseCompletedChapters } from "../src/sources/mangadot/account.js";
import MangaDotSource from "../src/sources/mangadot/index.js";
import { parseMangaContent } from "../src/sources/mangadot/parsers.js";
import { DEFAULT_SETTINGS } from "../src/sources/mangadot/settings.js";
import { decodeTurboStreamText } from "../src/sources/mangadot/turbo.js";
import { setMirror } from "../src/sources/mangadot/constants.js";

function makeResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
) {
  const textBody = typeof body === "string" ? body : JSON.stringify(body);
  return {
    status,
    url: "https://mangadot.net/",
    headers: new HttpHeaders(headers),
    ok: status >= 200 && status < 300,
    text: async () => textBody,
    json: async () => (typeof body === "string" ? JSON.parse(body) : body),
    bytes: async () => new TextEncoder().encode(textBody),
    arrayBuffer: async () => new TextEncoder().encode(textBody).buffer,
  };
}

const SAMPLE_SEARCH_RESPONSE = {
  manga_list: [
    {
      id: 2688,
      title: "On the Balcony Again Today",
      title_romanized: "Kyou mo Veranda de",
      title_native: "今日もベランダで",
      photo: "/uploads/9e507660230cb591b9c0889e.webp",
      genres: ["Romance", "Seinen", "Slice of Life"],
      status: "Completed",
      country_of_origin: "JP",
      chapter_count: 101,
      year: 2022,
      content_rating: "safe",
      is_adult: false,
      is_longstrip: false,
      avg_rating: 7.9,
      rating_count: 22,
      has_volumes: true,
      has_scanlator_group: true,
      is_blurworthy: false,
      latest_chapter_number: 101,
    },
    {
      id: 10789,
      title: "Winter Field",
      title_romanized: "Gyeoul Bat",
      title_native: "겨울 밭",
      photo: "/uploads/winter-field.webp",
      genres: ["Adult", "Drama"],
      status: "Ongoing",
      country_of_origin: "KR",
      chapter_count: 38,
      year: 2024,
      content_rating: "pornographic",
      is_adult: true,
      is_longstrip: true,
      avg_rating: 8.1,
      has_volumes: false,
      is_blurworthy: true,
      latest_chapter_number: 38,
    },
  ],
  pagination: {
    current_page: 1,
    total_pages: 5,
    total_results: 120,
    per_page: 28,
    next_cursor: "cursor-page-2",
  },
};

const SAMPLE_CHAPTERS = [
  {
    id: 3578186,
    chapter_number: 22,
    volume_number: 2,
    chapter_title: "Make Sure to Clean the Dead Leaves",
    language: "en",
    group_id: 6236,
    group_name: "forty-four minute scans",
    group_slug: "forty-four-minute-scans",
    groups: [
      { id: 6236, name: "forty-four minute scans", slug: "forty-four-minute-scans" },
    ],
    uploader_username: "plehh",
    date_added: "2026-12-17 11:35:04.09141+00",
    page_count: 17,
    source: "user",
  },
  {
    id: 3578177,
    chapter_number: 23,
    volume_number: 2,
    chapter_title: "Chapter 23",
    language: "en",
    group_id: 6236,
    group_name: "forty-four minute scans",
    group_slug: "forty-four-minute-scans",
    groups: [
      { id: 6236, name: "forty-four minute scans", slug: "forty-four-minute-scans" },
    ],
    uploader_username: "plehh",
    date_added: "2026-12-17 11:36:00+00",
    page_count: 15,
    source: "user",
  },
  {
    id: 3579000,
    chapter_number: 23,
    volume_number: 2,
    chapter_title: "Chapitre 23",
    language: "fr",
    group_id: 9999,
    group_name: "French Team",
    group_slug: "french-team",
    groups: [{ id: 9999, name: "French Team", slug: "french-team" }],
    date_added: "2026-12-17 12:00:00+00",
    page_count: 15,
    source: "user",
  },
];

const SAMPLE_VOLUMES = [
  {
    id: 3578102,
    volume_number: 7,
    page_count: 217,
    cover_url: "/uploads/cover_58fdf521f62822c6.jpg",
    date_added: "2026-12-17 11:22:06.864477+00",
    uploader_username: "plehh",
    group_name: "Keiretsu",
    groups: [
      { id: 6236, name: "forty-four minute scans", slug: "forty-four-minute-scans" },
      { id: 9214, name: "Keiretsu", slug: "keiretsu" },
    ],
    language: "en",
  },
  {
    id: 3578108,
    volume_number: 6,
    page_count: 219,
    cover_url: "/uploads/cover_fe89796c64b72ff3.jpg",
    date_added: "2026-12-17 11:22:18.470809+00",
    uploader_username: "plehh",
    group_name: "Keiretsu",
    groups: [{ id: 9214, name: "Keiretsu", slug: "keiretsu" }],
    language: "en",
  },
];

const SAMPLE_IMAGES = {
  images: [
    { url: "/chapters/manga_2688/user_80807_ch22_en_hash/001.webp", w: 1121, h: 1600 },
    { url: "/chapters/manga_2688/user_80807_ch22_en_hash/002.webp", w: 1121, h: 1600 },
  ],
};

// Minimal turbo-stream array matching /manga/47.data structure
const SAMPLE_DETAIL_TURBO = [
  { _1: 2 },
  "pages/MangaDetailPage",
  { _3: 4 },
  "data",
  { _5: 6, _7: 8, _9: 10 },
  "mangaData",
  { _11: 12, _13: 14, _15: 16 },
  "relationsData",
  { _17: 18 },
  "suggestions",
  [19],
  "manga",
  {
    _20: 21,
    _22: 23,
    _24: 25,
    _26: 27,
    _28: 29,
    _30: 31,
    _32: 33,
    _34: 35,
    _36: 37,
    _38: 39,
    _40: 41,
    _42: 43,
    _44: 45,
    _46: 47,
    _48: 49,
    _50: 51,
    _52: 53,
    _54: 55,
    _56: 57,
    _58: 59,
    _60: 61,
  },
  "total_chapters",
  250,
  "total_volumes",
  7,
  "relations",
  { _62: [63] },
  { _20: 64, _22: 65, _28: 66, _34: 67, _36: 68 },
  "id",
  47,
  "title",
  "Overgeared",
  "title_romanized",
  "Temppal",
  "title_native",
  "템빨",
  "photo",
  "/uploads/overgeared.webp",
  "description",
  "Shin Youngwoo obtains a legendary class.",
  "status",
  "Ongoing",
  "country_of_origin",
  "KR",
  "content_rating",
  "safe",
  "is_longstrip",
  true,
  "year",
  2020,
  "authors",
  '["Park Saenal"]',
  "artists",
  '["REDICE Studio"]',
  "genres",
  [69, 70],
  "tags",
  [71],
  "anilist_id",
  117460,
  "mal_id",
  147727,
  "avg_rating",
  8.4,
  "view_count",
  28464,
  "tracked_count",
  1950,
  "alt_titles",
  [72],
  "alternative",
  { _20: 73, _22: 74, _28: 75, _36: 37 },
  6666,
  "Solo Leveling",
  "/uploads/sl.webp",
  "KR",
  "safe",
  "Action",
  "Fantasy",
  { _76: 77, _78: 79, _80: 81 },
  "Overgeared (2020)",
  60213,
  "Temppal (Novel)",
  "/uploads/temppal.png",
  "name",
  "Virtual Reality",
  "category",
  "Themes",
  "is_adult",
  false,
];

function createSource(safeMode = true) {
  const raw = emulate<MangaDotSource>(MangaDotSource, {
    globals: {
      Application: new EmulatorApplication({ isSafeModeEnabled: safeMode }),
    },
  });
  const validated = wrapDelegateWithValidation(raw, "MangaDot");
  return { raw, validated };
}

describe("MangaDotSource", () => {
  beforeEach(() => {
    resetEmulatorStores();
  });

  it("exposes valid configuration and handles MangaDot URLs", async () => {
    const { validated } = createSource(true);
    const config = validated.getConfiguration!();
    // A cross-mirror Referer gets .jpg/.png covers blocked, so none is sent.
    expect(config.imageReferer).toBeUndefined();
    expect(config.useClientForImageRequests).toBeUndefined();
    expect(config.endpoint).toContain("anilist");
    expect(config.urlHosts).toContain("mangadot.net");

    const dest = await validated.handleURL!("https://mangadot.net/manga/2688");
    expect(dest).toEqual({ content: { props: "2688", title: null } });
    expect(await validated.handleURL!("https://example.org/manga/1")).toBeNull();
  });

  it("validates home page, sections, custom feeds, and respects home settings", async () => {
    const { raw, validated } = createSource(true);
    const getSpy = vi.spyOn(raw.client, "get").mockImplementation(async (url) => {
      if (url.includes("/api/manga/section")) {
        return makeResponse({ items: [SAMPLE_SEARCH_RESPONSE.manga_list[0]] }) as any;
      }
      return makeResponse(SAMPLE_SEARCH_RESPONSE) as any;
    });

    await validated.onFormSubmitted!("settings", {
      home_range: "monthly",
      home_types: { include: ["manga", "manhwa"], exclude: [] },
      title_language: "romanized",
    });

    const home = await validated.getHomePage!();
    expect(home.feeds.map((f) => f.id)).toEqual([
      "home",
      "latest",
      "has_volumes",
      "completed",
      "longstrip",
      "oneshots",
    ]);

    const page = await validated.getItemPage!("home", 1);
    expect(page.sections.map((s) => s.id)).toEqual([
      "latest_updates",
      "most_tracked",
      "recently_added",
      "top_rated",
      "has_volumes",
      "popular_genres",
      "browse_all_1",
    ]);
    expect(page.sections[1].subtitle).toBe("This month");
    expect(page.isLastPage).toBe(false);
    // Home page 1 returns its section layout without blocking on /api/search
    expect(getSpy.mock.calls.some(([u]) => u === "/api/search")).toBe(false);

    const browse1 = await validated.getPageSectionItems!("browse_all_1", "home");
    expect(browse1).toHaveLength(1);

    const page2 = await validated.getItemPage!("home", 2);
    expect(page2.sections[0].id).toBe("browse_all_2");

    const items = await validated.getPageSectionItems!("most_tracked", "home");
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe("Kyou mo Veranda de");

    const sectionCall = getSpy.mock.calls.find(([u]) => u.includes("/api/manga/section"));
    expect(sectionCall?.[1]?.params).toMatchObject({
      id: "most_tracked",
      adult: "0",
      origin: "JP,KR",
      range: "monthly",
    });

    const volSection = await validated.getPageSectionItems!("has_volumes", "home");
    expect(volSection).toHaveLength(1);

    const feeds = await validated.getCustomFeeds!();
    expect(feeds.map((f) => f.id)).toEqual([
      "has_volumes",
      "completed",
      "longstrip",
      "oneshots",
    ]);
  });

  it("maps search filters, Safe Mode, and cursor pagination accurately", async () => {
    const { raw, validated } = createSource(true);
    const getSpy = vi.spyOn(raw.client, "get").mockResolvedValue(
      makeResponse(SAMPLE_SEARCH_RESPONSE) as any,
    );

    const sorts = await validated.getSortOptions!();
    expect(sorts.options.length).toBe(7);
    expect(sorts.options[0].id).toBe("relevance");

    const filters = await validated.getSearchFilters!();
    expect(filters.map((f) => f.id)).toContain("volumes");
    expect(filters.map((f) => f.id)).toContain("tags");

    const page1 = await validated.getSearchResults(
      {
        query: "balcony",
        sort: { key: "rating", ascending: true },
        filters: {
          genres: { include: ["Romance"], exclude: ["Horror"] },
          tags: { include: ["Full Color"], exclude: [] },
          origin: { include: ["JP"], exclude: [] },
          status: "Completed",
          volumes: "with",
          scanlator: "with",
          min_rating: "7",
          min_chapters: "10",
          longstrip: true,
          author: "Issei",
        },
      },
      1,
    );

    // Adult entry is filtered out in Safe Mode
    expect(page1.items).toHaveLength(1);
    expect(page1.items[0].id).toBe("2688");
    expect(page1.isLastPage).toBe(false);

    const searchCalls = getSpy.mock.calls.filter(([u]) => u === "/api/search");
    expect(searchCalls[0][1]?.params).toMatchObject({
      search: "balcony",
      sortBy: "rating",
      sortOrder: "asc",
      genres: "Romance,-Horror",
      tags: "Full Color",
      origin: "JP",
      status: "Completed",
      has_volumes: "1",
      has_scanlator: "1",
      min_rating: "7",
      min_chapters: "10",
      format: "longstrip",
      author: "Issei",
      hide_adult: "1",
    });

    // Page 2 should reuse next_cursor cached from page 1
    await validated.getSearchResults(
      {
        query: "balcony",
        sort: { key: "rating", ascending: true },
        filters: {
          genres: { include: ["Romance"], exclude: ["Horror"] },
          tags: { include: ["Full Color"], exclude: [] },
          origin: { include: ["JP"], exclude: [] },
          status: "Completed",
          volumes: "with",
          scanlator: "with",
          min_rating: "7",
          min_chapters: "10",
          longstrip: true,
          author: "Issei",
        },
      },
      2,
    );
    const searchCallsAfter = getSpy.mock.calls.filter(([u]) => u === "/api/search");
    expect(searchCallsAfter[1][1]?.params?.cursor).toBe("cursor-page-2");
  });

  it("defaults text queries to relevance sort and skips default volume filter on text searches", async () => {
    const { raw, validated } = createSource(true);
    const getSpy = vi.spyOn(raw.client, "get").mockResolvedValue(
      makeResponse(SAMPLE_SEARCH_RESPONSE) as any,
    );

    await validated.onFormSubmitted!("settings", {
      default_volumes_filter: "with",
    });

    // Text query (e.g. migration): sortBy=relevance, no has_volumes=1
    await validated.getSearchResults({ query: "HUNTER×HUNTER" }, 1);
    const textCall = getSpy.mock.calls.find(([u]) => u === "/api/search");
    expect(textCall?.[1]?.params?.sortBy).toBe("relevance");
    expect(textCall?.[1]?.params?.search).toBe("HUNTER×HUNTER");
    expect(textCall?.[1]?.params?.has_volumes).toBeUndefined();

    // Empty query with relevance selected: falls back to latest, applies default volume filter
    await validated.getSearchResults({ sort: { key: "relevance" } }, 1);
    const browseCalls = getSpy.mock.calls.filter(([u]) => u === "/api/search");
    expect(browseCalls[1]?.[1]?.params?.sortBy).toBe("latest");
    expect(browseCalls[1]?.[1]?.params?.has_volumes).toBe("1");
  });

  it("includes mature titles when Safe Mode is off", async () => {
    const { raw, validated } = createSource(false);
    const getSpy = vi.spyOn(raw.client, "get").mockResolvedValue(
      makeResponse(SAMPLE_SEARCH_RESPONSE) as any,
    );

    const result = await validated.getSearchResults({}, 1);
    expect(result.items).toHaveLength(2);
    expect(result.items[1].rating).toBe(ContentRating.MATURE);
    expect(getSpy.mock.calls[0][1]?.params?.hide_adult).toBeUndefined();
  });

  it("decodes MangaDetailPage turbo-stream and populates Content fields", async () => {
    const { raw, validated } = createSource(true);
    vi.spyOn(raw.client, "get").mockResolvedValue(
      makeResponse(SAMPLE_DETAIL_TURBO) as any,
    );

    const content = await validated.getContent("47");
    expect(content.title).toBe("Overgeared");
    expect(content.status).toBe(ContentStatus.ONGOING);
    expect(content.contentType).toBe(ContentType.MANHWA);
    expect(content.readingMode).toBe(ReadingMode.VERTICAL);
    expect(content.endpoints).toEqual({ anilist: "117460", mal: "147727" });
    expect(content.links).toEqual([
      { title: "AniList", url: "https://anilist.co/manga/117460" },
      { title: "MyAnimeList", url: "https://myanimelist.net/manga/147727" },
    ]);
    expect(content.credits).toHaveLength(2);
    expect(content.genres?.map((g) => g.title)).toEqual(["Action", "Fantasy"]);
    expect(content.properties?.[0].title).toBe("Themes");
    expect(content.collections?.map((c) => c.id)).toEqual([
      "related",
      "suggestions",
    ]);
  });

  it("supports all three release modes, volume fallback, language filter, and page count toggle", async () => {
    const { raw, validated } = createSource(true);
    vi.spyOn(raw.client, "get").mockImplementation(async (url) => {
      if (url.includes("/volumes")) return makeResponse(SAMPLE_VOLUMES) as any;
      if (url.includes("/chapters/list")) return makeResponse(SAMPLE_CHAPTERS) as any;
      if (url.includes("/images")) return makeResponse(SAMPLE_IMAGES) as any;
      return makeResponse({}) as any;
    });

    // Default: both chapters and volumes, English only, page count shown
    const both = await validated.getChapters!("2688");
    expect(both.map((c) => c.id)).toEqual([
      "vol:3578102",
      "vol:3578108",
      "ch:3578177",
      "ch:3578186",
    ]);
    expect(both[0].isSpecial).toBe(true);
    expect(both[0].number).toBe(7);
    expect(both[0].volume).toBe(7);
    expect(both[0].title).toBe("Volume 7 · 217p");
    expect(both[2].number).toBe(23);
    expect(both[2].title).toBe("15p"); // redundant "Chapter 23" stripped
    expect(both[3].title).toBe("Make Sure to Clean the Dead Leaves · 17p");

    // Volumes only mode
    await validated.onFormSubmitted!("settings", {
      release_mode: "volumes",
      show_page_count: false,
    });
    const volsOnly = await validated.getChapters!("2688");
    expect(volsOnly.map((c) => c.id)).toEqual(["vol:3578102", "vol:3578108"]);
    expect(volsOnly[0].number).toBe(7);
    expect(volsOnly[0].volume).toBe(7);
    expect(volsOnly[0].isSpecial).toBe(true);
    expect(volsOnly[0].title).toBe("Volume 7");

    // Chapters only mode with all languages (empty array)
    await validated.onFormSubmitted!("settings", {
      release_mode: "chapters",
      chapter_languages: { include: [], exclude: [] },
    });
    const chAllLangs = await validated.getChapters!("2688");
    expect(chAllLangs).toHaveLength(3);

    // Chapter pages work for both vol: and ch: IDs
    const pages = await validated.getChapterPages!("2688", "vol:3578102");
    expect(pages).toHaveLength(2);
    expect(pages[0].url).toBe(
      "https://mangadot.net/chapters/manga_2688/user_80807_ch22_en_hash/001.webp",
    );
  });

  it("falls back to chapters when Volumes Only has no volumes and fallback is enabled", async () => {
    const { raw, validated } = createSource(true);
    vi.spyOn(raw.client, "get").mockImplementation(async (url) => {
      if (url.includes("/volumes")) return makeResponse([]) as any;
      if (url.includes("/chapters/list")) return makeResponse(SAMPLE_CHAPTERS) as any;
      return makeResponse({}) as any;
    });

    await validated.onFormSubmitted!("settings", {
      release_mode: "volumes",
      volume_fallback: true,
    });
    const withFallback = await validated.getChapters!("99");
    expect(withFallback.map((c) => c.id)).toEqual(["ch:3578177", "ch:3578186"]);

    await validated.onFormSubmitted!("settings", {
      release_mode: "volumes",
      volume_fallback: false,
    });
    const withoutFallback = await raw.getChapters("99");
    expect(withoutFallback).toEqual([]);
  });

  it("validates the full settings form and throws CloudflareError on challenge responses", async () => {
    const { raw, validated } = createSource(true);
    vi.spyOn(raw.client, "get").mockImplementation(async (url) => {
      if (url.includes("/api/auth/get-session")) return makeResponse(null) as any;
      return makeResponse(SAMPLE_SEARCH_RESPONSE) as any;
    });
    const form = await validated.getSettingsPage!();
    expect(form?.sections).toHaveLength(6);
    expect(form?.sections[0]?.header).toBe("Mirror");

    vi.spyOn(raw.client, "get").mockResolvedValue(
      makeResponse("<html><title>Just a moment...</title></html>", 403, {
        "cf-mitigated": "challenge",
      }) as any,
    );

    await expect(validated.getSearchResults({}, 1)).rejects.toBeInstanceOf(
      CloudflareError,
    );
  });

  it("supports WebView account session, status badges, library filter, filters=off, and progress sync", async () => {
    expect(parseCompletedChapters("1-3,5,6.5,2")).toEqual([1, 2, 3, 5, 6.5]);

    const { raw, validated } = createSource(false);
    const getSpy = vi.spyOn(raw.client, "get").mockImplementation(async (url) => {
      if (url.includes("/api/auth/get-session")) {
        return makeResponse({
          session: { id: "s1", userId: "u1" },
          user: { id: "u1", username: "plehh" },
        }) as any;
      }
      if (url.includes("/api/lists/status-map")) {
        return makeResponse({ statuses: { "2688": "reading" } }) as any;
      }
      if (url.includes("/api/search")) {
        return makeResponse(SAMPLE_SEARCH_RESPONSE) as any;
      }
      if (url.includes("/manga/47.data")) {
        return makeResponse(SAMPLE_DETAIL_TURBO) as any;
      }
      if (url.includes("/chapters/list")) {
        return makeResponse(SAMPLE_CHAPTERS) as any;
      }
      if (url.includes("/volumes")) {
        return makeResponse(SAMPLE_VOLUMES) as any;
      }
      if (url.includes("/images")) {
        return makeResponse(SAMPLE_IMAGES) as any;
      }
      return makeResponse({}) as any;
    });
    const postSpy = vi.spyOn(raw.client, "post").mockResolvedValue(
      makeResponse({}) as any,
    );
    const putSpy = vi.spyOn(raw.client, "put").mockResolvedValue(
      makeResponse({}) as any,
    );

    await validated.onFormSubmitted!("settings", {
      adult_mode: "all",
      bypass_account_filters: true,
      sync_reading_progress: true,
    });

    const form = await validated.getSettingsPage!();
    const filteringSection = form?.sections.find(
      (section) => section.header === "Content Filtering",
    );
    expect(filteringSection?.footer).toContain("bypassed");

    // Signed-in Home includes Bookmarks tab and Search Scopes marks Bookmarks ready
    const homeSignedIn = await validated.getHomePage!();
    expect(homeSignedIn.feeds[1].id).toBe("bookmarks");

    const scopes = await validated.getSearchScopes!();
    expect(scopes.defaultScopeId).toBe("series");
    expect(scopes.scopes[1]).toMatchObject({
      id: "bookmarks",
      setupState: { ready: true },
    });

    const bookmarkOptions = await validated.getSearchOptions!("bookmarks");
    expect(bookmarkOptions.filters?.[0].id).toBe("bookmark_status");
    expect(bookmarkOptions.filters?.some((f) => f.id === "library")).toBe(false);

    const readingBookmarks = await validated.getSearchResults(
      { scopeId: "bookmarks", filters: { bookmark_status: "reading" } },
      1,
    );
    expect(readingBookmarks.items).toHaveLength(1);
    expect(readingBookmarks.items[0].id).toBe("2688");
    expect(readingBookmarks.items[0].trackStatus).toBe(TrackStatus.READING);

    const bookmarksList = await validated.getItemList({ key: "bookmarks" }, 1);
    expect(bookmarksList.items.length).toBeGreaterThan(0);

    const search = await validated.getSearchResults(
      { filters: { library: "in" } },
      1,
    );
    expect(search.items[0].trackStatus).toBe(TrackStatus.READING);
    const searchCall = getSpy.mock.calls.find(([u]) => u.includes("/api/search"));
    expect(searchCall?.[1]?.params).toMatchObject({
      library: "in",
      filters: "off",
    });

    // Load chapters & volumes so page counts are cached (3578186 -> 17p, 3578102 -> 217p)
    await validated.getChapters!("2688");

    await validated.onChaptersMarked!("2688", [1, 2], true);
    expect(postSpy).toHaveBeenCalledWith("/api/lists/progress/chapters", {
      manga_id: 2688,
      numbers: [1, 2],
      read: true,
    });

    // First page turn marks the chapter opened; mid-chapter updates are
    // then sent at most every 30 seconds.
    await validated.onPageRead!("2688", "ch:3578186", 3);
    expect(putSpy).toHaveBeenLastCalledWith("/api/progress", {
      chapter_id: 3578186,
      manga_id: 2688,
      source: "user",
      current_page: 0,
      opened: 1,
      mode: "long-strip",
    });
    putSpy.mockClear();
    await validated.onPageRead!("2688", "ch:3578186", 5);
    expect(putSpy).not.toHaveBeenCalled();
    const readStart = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(readStart + 30_000);
    await validated.onPageRead!("2688", "ch:3578186", 12);
    clock.mockRestore();
    expect(putSpy).toHaveBeenCalledWith("/api/progress", {
      chapter_id: 3578186,
      manga_id: 2688,
      source: "user",
      current_page: 12,
      total_pages: 17,
      is_completed: 0,
      mode: "long-strip",
    });

    await validated.onChapterProgress!("2688", "vol:3578102", 0.98);
    expect(putSpy).toHaveBeenCalledWith("/api/progress", {
      chapter_id: 3578102,
      manga_id: 2688,
      source: "user",
      current_page: 217,
      total_pages: 217,
      is_completed: 1,
      mode: "long-strip",
    });

    // Volumes Only mode should skip onChaptersMarked so volume numbers aren't sent as chapters
    postSpy.mockClear();
    await validated.onFormSubmitted!("settings", { release_mode: "volumes" });
    await validated.onChaptersMarked!("2688", [3], true);
    expect(postSpy).not.toHaveBeenCalled();

    const refreshRes = await validated.onFormAction!(
      "settings",
      "refresh_account",
      {},
    );
    expect(refreshRes).toEqual({
      reload: true,
      message: "Signed in as plehh.",
    });

    const signOutRes = await validated.onFormAction!("settings", "sign_out", {});
    expect(signOutRes).toMatchObject({ reload: true });
    expect(postSpy).toHaveBeenCalledWith("/api/auth/sign-out", {});
  });

  it("supports Adult Mode (All Content showing SFW + 18+ together) and Safe Only overrides", async () => {
    // Even with Suwatte Safe Mode enabled, Adult Mode = all shows both SFW & 18+
    const { raw, validated } = createSource(true);
    const getSpy = vi.spyOn(raw.client, "get").mockImplementation(async (url) => {
      if (url.includes("/api/manga/section")) {
        return makeResponse({ items: SAMPLE_SEARCH_RESPONSE.manga_list }) as any;
      }
      return makeResponse(SAMPLE_SEARCH_RESPONSE) as any;
    });

    await validated.onFormSubmitted!("settings", { adult_mode: "all" });

    const homeItems = await validated.getPageSectionItems!("latest_updates", "home");
    expect(homeItems).toHaveLength(2);
    const sectionCall = getSpy.mock.calls.find(([u]) => u === "/api/manga/section");
    expect(sectionCall?.[1]?.params).toMatchObject({
      id: "latest_updates",
      adult: "both",
    });

    const searchRes = await validated.getSearchResults({}, 1);
    expect(searchRes.items).toHaveLength(2);
    const searchCall = getSpy.mock.calls.find(([u]) => u === "/api/search");
    expect(searchCall?.[1]?.params?.hide_adult).toBeUndefined();

    const filters = await validated.getSearchFilters!();
    const genreFilter = filters.find((f) => f.id === "genres");
    expect(genreFilter?.kind).toHaveProperty("select");

    // Safe Only override hides adult even when Suwatte Safe Mode is off
    const safeOverride = createSource(false);
    const safeSpy = vi.spyOn(safeOverride.raw.client, "get").mockResolvedValue(
      makeResponse(SAMPLE_SEARCH_RESPONSE) as any,
    );
    await safeOverride.validated.onFormSubmitted!("settings", {
      adult_mode: "safe",
    });
    const safeRes = await safeOverride.validated.getSearchResults({}, 1);
    expect(safeRes.items).toHaveLength(1);
    const safeSearchCall = safeSpy.mock.calls.find(([u]) => u === "/api/search");
    expect(safeSearchCall?.[1]?.params?.hide_adult).toBe("1");
  });

  it("applies global hidden genres/tags across Home and Search and supports custom search tags", async () => {
    const { raw, validated } = createSource(false);
    const getSpy = vi.spyOn(raw.client, "get").mockResolvedValue(
      makeResponse(SAMPLE_SEARCH_RESPONSE) as any,
    );

    await validated.onFormSubmitted!("settings", {
      adult_mode: "all",
      hidden_genres: { include: ["Horror", "Romance"], exclude: [] },
      hidden_tags: { include: ["Gore"], exclude: [] },
      custom_hidden_tags: "Netorare, -Nudity",
    });

    // Home section routes through /api/search with excluded genres/tags
    await validated.getPageSectionItems!("most_tracked", "home");
    const homeSearchCall = getSpy.mock.calls.find(([u]) => u === "/api/search");
    expect(homeSearchCall?.[0]).toBe("/api/search");
    expect(homeSearchCall?.[1]?.params).toMatchObject({
      sortBy: "tracked",
      genres: "-Horror,-Romance",
      tags: "-Gore,-Netorare,-Nudity",
    });

    // Explicitly including Romance in Search overrides the global hide for Romance
    await validated.getSearchResults(
      {
        filters: {
          genres: { include: ["Romance"], exclude: [] },
          custom_tags: "Isekai, -Betrayal",
        },
      },
      1,
    );
    const allSearchCalls = getSpy.mock.calls.filter(([u]) => u === "/api/search");
    expect(allSearchCalls[1]?.[1]?.params).toMatchObject({
      genres: "Romance,-Horror",
      tags: "Isekai,-Betrayal,-Gore,-Netorare,-Nudity",
    });
  });

  it("decodes multi-line turbo-stream responses with deferred P slots and Z pointers", () => {
    const raw = [
      JSON.stringify([
        { _1: 2, _3: 4 },
        "resolved",
        ["P", 1],
        "pointer",
        ["Z", 5],
        "direct-value",
      ]),
      `P1:${JSON.stringify([{ _7: 8 }, "title", "Deferred Manga"])}`,
    ].join("\n");

    const decoded = decodeTurboStreamText<{
      resolved: { title: string };
      pointer: string;
    }>(raw);
    expect(decoded.resolved).toEqual({ title: "Deferred Manga" });
    expect(decoded.pointer).toBe("direct-value");
  });

  it("parses nested tag categories, external links, and array relations safely", () => {
    const loader = {
      mangaData: {
        manga: {
          id: 500,
          title: "Nested Tag Test",
          photo: "/uploads/cover.webp",
          status: "Ongoing",
          country_of_origin: "JP",
          content_rating: "safe",
          tags: [
            {
              category: "Themes",
              is_adult: false,
              tags: [
                { name: "Time Travel", is_adult: false },
                { name: "Gore", is_adult: true },
              ],
            },
            {
              category: "Sexual Content",
              is_adult: true,
              tags: [{ name: "Nudity", is_adult: true }],
            },
          ],
          anilist_id: 123,
          mangabaka_id: 456,
          anime_planet_id: "nested-tag-test",
          source_url: "https://example.org/official",
        },
      },
      relationsData: { relations: [] },
    };

    const safeContent = parseMangaContent(loader, DEFAULT_SETTINGS, true);
    expect(safeContent.properties).toHaveLength(1);
    expect(safeContent.properties?.[0].title).toBe("Themes");
    expect(safeContent.properties?.[0].tags.map((t) => t.title)).toEqual([
      "Time Travel",
    ]);
    expect(safeContent.collections).toBeUndefined();
    expect(safeContent.links).toEqual([
      { title: "AniList", url: "https://anilist.co/manga/123" },
      { title: "MangaBaka", url: "https://mangabaka.org/456" },
      {
        title: "Anime-Planet",
        url: "https://www.anime-planet.com/manga/nested-tag-test",
      },
      { title: "Source", url: "https://example.org/official" },
    ]);

    const adultContent = parseMangaContent(loader, DEFAULT_SETTINGS, false);
    expect(adultContent.properties?.map((p) => p.title)).toEqual([
      "Themes",
      "Sexual Content",
    ]);
  });

  it("routes non-user chapters to /api/chapters, sends view pings, and preserves chapter source in progress sync", async () => {
    const { raw, validated } = createSource(true);
    const getSpy = vi.spyOn(raw.client, "get").mockImplementation(async (url) => {
      if (url.includes("/api/auth/get-session")) {
        return makeResponse({
          session: { id: "s1", userId: "u1" },
          user: { id: "u1", username: "plehh" },
        }) as any;
      }
      if (url.includes("/volumes")) return makeResponse([]) as any;
      if (url.includes("/chapters/list")) {
        return makeResponse([
          {
            id: 9001,
            chapter_number: 1,
            language: "en",
            page_count: 20,
            source: "imported",
            date_added: "2026-12-17 11:00:00+00",
          },
          {
            id: 9002,
            chapter_number: 2,
            language: "en",
            page_count: 18,
            source: "user",
            date_added: "2026-12-17 12:00:00+00",
          },
        ]) as any;
      }
      if (url.includes("/api/chapters/9001/images")) {
        return makeResponse({ manga: { id: 2688 }, images: SAMPLE_IMAGES.images }) as any;
      }
      if (url.includes("/api/uploads/9002/images")) {
        return makeResponse(SAMPLE_IMAGES) as any;
      }
      return makeResponse({}) as any;
    });
    const postSpy = vi.spyOn(raw.client, "post").mockResolvedValue(
      makeResponse({}) as any,
    );
    const putSpy = vi.spyOn(raw.client, "put").mockResolvedValue(
      makeResponse({}) as any,
    );

    const chapters = await validated.getChapters!("2688");
    expect(chapters.map((c) => c.id)).toEqual(["ch:9002", "ch:imported:9001"]);

    const pages = await validated.getChapterPages!("2688", "ch:imported:9001");
    expect(pages).toHaveLength(2);
    expect(getSpy).toHaveBeenCalledWith("/api/chapters/9001/images", undefined);
    // Suwatte also calls getChapterPages to preload the next chapter, so
    // nothing is reported until a page is actually turned.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(postSpy).not.toHaveBeenCalled();
    expect(putSpy).not.toHaveBeenCalled();

    await validated.onPageRead!("2688", "ch:imported:9001", 1);
    expect(postSpy).toHaveBeenCalledWith("/api/manga/9001/view", { type: "upload" });
    expect(putSpy).toHaveBeenCalledWith("/api/progress", {
      chapter_id: 9001,
      manga_id: 2688,
      source: "imported",
      current_page: 0,
      opened: 1,
      mode: "long-strip",
    });

    // Finishing is sent right away, once, even within the 30 second window.
    putSpy.mockClear();
    await validated.onPageRead!("2688", "ch:imported:9001", 2);
    await validated.onPageRead!("2688", "ch:imported:9001", 2);
    expect(putSpy).toHaveBeenCalledTimes(1);
    expect(putSpy).toHaveBeenCalledWith("/api/progress", {
      chapter_id: 9001,
      manga_id: 2688,
      source: "imported",
      current_page: 2,
      total_pages: 2,
      is_completed: 1,
      mode: "long-strip",
    });
    expect(postSpy).toHaveBeenCalledTimes(1);
  });

  it("supports Demographics, Year Range, and full Min Rating search filters", async () => {
    const { raw, validated } = createSource(true);
    const getSpy = vi.spyOn(raw.client, "get").mockResolvedValue(
      makeResponse(SAMPLE_SEARCH_RESPONSE) as any,
    );

    const filters = await validated.getSearchFilters!();
    const filterIds = filters.map((f) => f.id);
    expect(filterIds).toContain("demographics");
    expect(filterIds).toContain("year_min");
    expect(filterIds).toContain("year_max");

    const minRating = filters.find((f) => f.id === "min_rating");
    expect((minRating?.kind as { picker?: { props: unknown[] } })?.picker?.props).toHaveLength(10);

    const statusFilter = filters.find((f) => f.id === "status");
    expect((statusFilter?.kind as { picker?: { props: Array<{ id: string }> } })?.picker?.props?.[0]?.id).toBe("any");

    await validated.getSearchResults(
      {
        filters: {
          status: "any",
          demographics: { include: ["Seinen"], exclude: ["Josei"] },
          genres: { include: ["Romance"], exclude: [] },
          min_rating: "3",
          year_min: "2018",
          year_max: "2025",
        },
      },
      1,
    );

    const searchCall = getSpy.mock.calls.find(([u]) => u === "/api/search");
    expect(searchCall?.[1]?.params?.status).toBeUndefined();
    expect(searchCall?.[1]?.params).toMatchObject({
      genres: "Seinen,Romance,-Josei",
      min_rating: "3",
      year_min: "2018",
      year_max: "2025",
    });
  });

  it("adds Following Reads, full For You item list, and resolves chapter/volume URLs", async () => {
    const { raw, validated } = createSource(true);
    const getSpy = vi.spyOn(raw.client, "get").mockImplementation(async (url) => {
      if (url.includes("/api/auth/get-session")) {
        return makeResponse({
          session: { id: "s1", userId: "u1" },
          user: { id: "u1", username: "plehh" },
        }) as any;
      }
      if (url.includes("/api/lists/status-map")) {
        return makeResponse({ statuses: { "2688": "reading" } }) as any;
      }
      if (url.includes("/_root.data")) {
        return makeResponse([
          { _1: 2 },
          "pages/HomePage",
          { _3: 4 },
          "data",
          { _5: 6, _7: 8 },
          "authenticated",
          true,
          "rows",
          { _9: 10 },
          "forYou",
          { _11: [12] },
          "items",
          { _13: 14, _15: 16, _17: 18 },
          "id",
          2688,
          "title",
          "On the Balcony Again Today",
          "photo",
          "/uploads/balcony.webp",
        ]) as any;
      }
      if (url.includes("/api/discovery/following-reads")) {
        return makeResponse({
          items: [
            {
              manga_id: 2688,
              title: "On the Balcony Again Today",
              photo: "/uploads/balcony.webp",
              content_rating: "safe",
            },
          ],
        }) as any;
      }
      if (url.includes("/api/manga/for-you")) {
        return makeResponse({ items: SAMPLE_SEARCH_RESPONSE.manga_list }) as any;
      }
      if (url.includes("/api/chapters/9001/images")) {
        return makeResponse({ manga: { id: 2688 }, images: [] }) as any;
      }
      if (url.includes("/api/uploads/3578102/images")) {
        return makeResponse({ manga: { id: 2688 }, images: [] }) as any;
      }
      return makeResponse(SAMPLE_SEARCH_RESPONSE) as any;
    });

    const home = await validated.getItemPage!("home", 1);
    const forYouSection = home.sections.find((s) => s.id === "for_you");
    const followingSection = home.sections.find((s) => s.id === "following_reads");
    expect(forYouSection?.destination).toBeDefined();
    expect(followingSection?.items).toHaveLength(1);
    expect(followingSection?.items?.[0].id).toBe("2688");
    expect(followingSection?.items?.[0].trackStatus).toBe(TrackStatus.READING);

    const forYouList = await validated.getItemList({ key: "for_you" }, 1);
    expect(forYouList.items).toHaveLength(1); // Safe Mode filters adult entry
    expect(forYouList.isLastPage).toBe(true);
    expect(getSpy).toHaveBeenCalledWith("/api/manga/for-you", {
      params: { limit: 100, adult: "0" },
    });

    const chDest = await validated.handleURL!(
      "https://mangadot.net/chapter/9001?source=imported",
    );
    expect(chDest).toEqual({ content: { props: "2688", title: null } });

    const volDest = await validated.handleURL!(
      "https://mangadot.net/volume/3578102",
    );
    expect(volDest).toEqual({ content: { props: "2688", title: null } });
  });

  it("deduplicates in-flight session, status-map, and manga detail requests", async () => {
    const { raw, validated } = createSource(true);
    const getSpy = vi.spyOn(raw.client, "get").mockImplementation(async (url) => {
      if (url.includes("/api/auth/get-session")) {
        return makeResponse({
          session: { id: "s1", userId: "u1" },
          user: { id: "u1", username: "plehh" },
        }) as any;
      }
      if (url.includes("/api/lists/status-map")) {
        return makeResponse({ statuses: { "47": "reading" } }) as any;
      }
      if (url.includes("/manga/47.data")) {
        return makeResponse(SAMPLE_DETAIL_TURBO) as any;
      }
      return makeResponse(SAMPLE_SEARCH_RESPONSE) as any;
    });

    await Promise.all([
      validated.getSearchResults({}, 1),
      validated.getSearchResults({ query: "test" }, 1),
    ]);
    expect(
      getSpy.mock.calls.filter(([u]) => u === "/api/auth/get-session"),
    ).toHaveLength(1);
    expect(
      getSpy.mock.calls.filter(([u]) => u === "/api/lists/status-map"),
    ).toHaveLength(1);

    await Promise.all([
      validated.getContent("47"),
      validated.getContentProgress!("47"),
    ]);
    expect(
      getSpy.mock.calls.filter(([u]) => u === "/manga/47.data"),
    ).toHaveLength(1);
  });

  it("keeps series details cached across progress writes but refreshes progress", async () => {
    const { raw, validated } = createSource(true);
    const getSpy = vi.spyOn(raw.client, "get").mockImplementation(async (url) => {
      if (url.includes("/api/auth/get-session")) {
        return makeResponse({
          session: { id: "s1", userId: "u1" },
          user: { id: "u1", username: "plehh" },
        }) as any;
      }
      if (url.includes("/manga/47.data")) {
        return makeResponse(SAMPLE_DETAIL_TURBO) as any;
      }
      return makeResponse(SAMPLE_SEARCH_RESPONSE) as any;
    });
    vi.spyOn(raw.client, "put").mockResolvedValue(makeResponse({}) as any);
    const detailCalls = () =>
      getSpy.mock.calls.filter(([u]) => u === "/manga/47.data").length;

    await validated.getContent("47");
    expect(detailCalls()).toBe(1);

    // Suwatte calls getContent before every onPageRead while reading.
    for (const page of [1, 2, 3]) {
      await validated.getContent("47");
      await validated.onPageRead!("47", "ch:6100", page);
    }
    expect(detailCalls()).toBe(1);

    // Progress reads must see the writes.
    await validated.getContentProgress!("47");
    expect(detailCalls()).toBe(2);

    // No writes since: progress reads stay cached, content too.
    await validated.getContentProgress!("47");
    await validated.getContent("47");
    expect(detailCalls()).toBe(2);
  });

  it("shows Home without waiting on the session and loads remembered account rows lazily", async () => {
    const ROOT_HOME = [
      { _1: 2 },
      "pages/HomePage",
      { _3: 4 },
      "data",
      { _5: 6, _7: 8 },
      "authenticated",
      true,
      "rows",
      { _9: 10 },
      "forYou",
      { _11: 12 },
      "items",
      [13],
      { _14: 15, _16: 17 },
      "id",
      2688,
      "title",
      "On the Balcony Again Today",
    ];
    const mockClient = (raw: MangaDotSource, signedIn: boolean, gateRoot = false) => {
      let releaseSession: () => void = () => undefined;
      const sessionGate = new Promise<void>((resolve) => {
        releaseSession = resolve;
      });
      let releaseRoot: () => void = () => undefined;
      const rootGate = gateRoot
        ? new Promise<void>((resolve) => {
            releaseRoot = resolve;
          })
        : Promise.resolve();
      const getSpy = vi.spyOn(raw.client, "get").mockImplementation(async (url) => {
        if (url.includes("/api/auth/get-session")) {
          await sessionGate;
          return makeResponse(
            signedIn
              ? { session: { id: "s1", userId: "u1" }, user: { id: "u1", username: "plehh" } }
              : "null",
          ) as any;
        }
        if (url.includes("/api/lists/status-map")) {
          return makeResponse({ statuses: {} }) as any;
        }
        if (url.includes("/_root.data")) {
          await rootGate;
          return makeResponse(ROOT_HOME) as any;
        }
        if (url.includes("/api/discovery/following-reads")) {
          return makeResponse({ items: [] }) as any;
        }
        return makeResponse(SAMPLE_SEARCH_RESPONSE) as any;
      });
      const rootCalls = () =>
        getSpy.mock.calls.filter(([u]) => u === "/_root.data").length;
      return { releaseSession, releaseRoot, rootCalls };
    };
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    const feedIds = (home: { feeds: { id: string }[] }) => home.feeds.map((f) => f.id);

    // First launch: nothing remembered, so Home waits for the session check.
    const first = createSource(true);
    const firstMock = mockClient(first.raw, true);
    let firstDone = false;
    const firstHome = first.validated.getHomePage!().then((home) => {
      firstDone = true;
      return home;
    });
    await settle();
    expect(firstDone).toBe(false);
    expect(firstMock.rootCalls()).toBe(0);
    firstMock.releaseSession();
    expect(feedIds(await firstHome)).toContain("bookmarks");
    // First Home page has no remembered rows yet, so rows come with the page.
    const firstPage = await first.validated.getItemPage!("home", 1);
    expect(firstPage.sections.find((s) => s.id === "for_you")?.items?.length).toBe(1);
    await settle(); // let the remembered state save

    // Next launch: remembered as signed in, so Home returns before the session
    // check and /_root.data starts right away.
    const second = createSource(true);
    const secondMock = mockClient(second.raw, true);
    const secondHome = await second.validated.getHomePage!();
    expect(feedIds(secondHome)).toContain("bookmarks");
    await settle();
    expect(secondMock.rootCalls()).toBe(1);
    secondMock.releaseSession();
    await settle();
    // Prefetch and session check finished: rows come with the page (no
    // loading state), and empty rows are left out.
    const page = await second.validated.getItemPage!("home", 1);
    expect(page.sections.find((s) => s.id === "for_you")?.items?.length).toBe(1);
    expect(page.sections.some((s) => s.id === "following_reads")).toBe(false);
    expect(secondMock.rootCalls()).toBe(1);

    // A minute later the rows are stale: served immediately, refreshed once in the background.
    const now = Date.now();
    const dateSpy = vi.spyOn(Date, "now").mockReturnValue(now + 60_000);
    const stalePage = await second.validated.getItemPage!("home", 1);
    expect(stalePage.sections.find((s) => s.id === "for_you")?.items?.length).toBe(1);
    expect(secondMock.rootCalls()).toBe(2);
    dateSpy.mockRestore();

    // Slow account data: the remembered rows are returned without items so
    // Suwatte shows them loading, then getPageSectionItems fills them in.
    const third = createSource(true);
    const thirdMock = mockClient(third.raw, true, true);
    await third.validated.getHomePage!();
    const loadingPage = await third.validated.getItemPage!("home", 1);
    const forYou = loadingPage.sections.find((s) => s.id === "for_you");
    expect(forYou).toBeDefined();
    expect(forYou?.items).toBeUndefined();
    expect(loadingPage.sections.some((s) => s.id === "following_reads")).toBe(false);
    const filled = third.validated.getPageSectionItems!("for_you", "home");
    thirdMock.releaseRoot();
    thirdMock.releaseSession();
    expect((await filled).map((item) => item.id)).toEqual(["2688"]);
    expect(thirdMock.rootCalls()).toBe(1);
    await settle();

    // A signed-in user with no rows last time still gets them back: the
    // background refresh updates the remembered rows for the next visit.
    await ObjectStore.set("home_account_rows", "[]");
    const fourth = createSource(true);
    const fourthMock = mockClient(fourth.raw, true);
    await fourth.validated.getHomePage!();
    const noRowsPage = await fourth.validated.getItemPage!("home", 1);
    expect(noRowsPage.sections.some((s) => s.id === "for_you")).toBe(false);
    fourthMock.releaseSession();
    await settle();
    await settle();
    const fifth = createSource(true);
    const fifthMock = mockClient(fifth.raw, true, true);
    await fifth.validated.getHomePage!();
    const backPage = await fifth.validated.getItemPage!("home", 1);
    expect(backPage.sections.some((s) => s.id === "for_you")).toBe(true);
    fifthMock.releaseRoot();
    fifthMock.releaseSession();
    await settle();

    // Guests are remembered too once their session check finishes, so their
    // next launch shows guest tabs right away and skips the prefetch.
    const guest = createSource(true);
    const guestMock = mockClient(guest.raw, false);
    await guest.validated.getHomePage!();
    guestMock.releaseSession();
    await settle();
    const afterGuest = createSource(true);
    const afterGuestMock = mockClient(afterGuest.raw, false);
    const afterGuestHome = await afterGuest.validated.getHomePage!();
    expect(feedIds(afterGuestHome)).not.toContain("bookmarks");
    await settle();
    expect(afterGuestMock.rootCalls()).toBe(0);
    afterGuestMock.releaseSession();
  });

  it("shares identical concurrent search requests", async () => {
    const { raw, validated } = createSource(true);
    const getSpy = vi
      .spyOn(raw.client, "get")
      .mockImplementation(async (url) =>
        url.includes("/api/auth/get-session")
          ? (makeResponse("null") as any)
          : (makeResponse(SAMPLE_SEARCH_RESPONSE) as any),
      );
    const searchCalls = () =>
      getSpy.mock.calls.filter(([u]) => u === "/api/search").length;

    const results = await Promise.all([
      validated.getItemList({ key: "has_volumes" }, 1),
      validated.getItemList({ key: "has_volumes" }, 1),
      validated.getItemList({ key: "has_volumes" }, 1),
    ]);
    expect(searchCalls()).toBe(1);
    for (const result of results) {
      expect(result.items.map((item) => item.id)).toEqual(
        results[0].items.map((item) => item.id),
      );
    }

    // Different requests are not merged.
    await validated.getItemList({ key: "completed" }, 1);
    expect(searchCalls()).toBe(2);
  });

  it("resolves bare bookmark update cover file names under /uploads/", () => {
    const cover = (value: string) =>
      parseBookmarkUpdateItem({ id: 1, title: "T", cover: value }, "en").coverImage;
    expect(cover("1797620166_827a339fa7cf.webp")).toBe(
      "https://mangadot.net/uploads/1797620166_827a339fa7cf.webp",
    );
    expect(cover("uploads/cover_80072bba61064aeb.webp")).toBe(
      "https://mangadot.net/uploads/cover_80072bba61064aeb.webp",
    );
    expect(cover("/uploads/covers/x.jpg")).toBe("https://mangadot.net/uploads/covers/x.jpg");
  });

  it("switches every request, link, and image to the selected mirror", async () => {
    try {
      await ObjectStore.set("mirror", "to");
      const { raw, validated } = createSource(true);
      const headers = new Map<string, string>([["Referer", "https://mangadot.net/"]]);
      const request = {
        url: "https://mangadot.net/api/search?limit=2",
        headers: {
          get: (name: string) => headers.get(name) ?? null,
          set: (name: string, value: string) => void headers.set(name, value),
        },
      };
      const rewritten = await (raw as any).applyMirror(request);
      expect(rewritten.url).toBe("https://mangadot.to/api/search?limit=2");
      expect(headers.get("Referer")).toBe("https://mangadot.to/");

      // Other hosts are left alone.
      const other = { ...request, url: "https://uploads.mangadex.org/x.jpg" };
      expect((await (raw as any).applyMirror(other)).url).toBe(
        "https://uploads.mangadex.org/x.jpg",
      );

      // Covers, page images, and web links use the mirror too.
      vi.spyOn(raw.client, "get").mockImplementation(async (url) => {
        if (url.includes("/api/auth/get-session")) return makeResponse(null) as any;
        return makeResponse(SAMPLE_SEARCH_RESPONSE) as any;
      });
      const results = await validated.getSearchResults({ query: "x" }, 1);
      const first = results.items[0];
      expect(first?.webUrl).toMatch(/^https:\/\/mangadot\.to\/manga\//);
      if (first?.coverImage?.includes("mangadot.")) {
        expect(first.coverImage).toMatch(/^https:\/\/mangadot\.to\//);
      }

      // Links from either domain open in the source.
      expect(validated.getConfiguration!().urlHosts).toEqual(["mangadot.net", "mangadot.to"]);
      expect(await validated.handleURL!("https://mangadot.to/manga/2688")).toEqual({
        content: { props: "2688", title: null },
      });

      const form = await validated.getSettingsPage!();
      const account = JSON.stringify(form?.sections[1]);
      expect(account).toContain("mangadot.to/login");
      expect(account).toContain("Sign in to mangadot.to");
    } finally {
      setMirror("net");
    }
  });

  it("doesn't use browser/Node globals missing from Suwatte's runtime", () => {
    // Suwatte's JavaScriptCore has no URL or URLSearchParams; tests run in
    // Node, which does, so a mistake would only show up on device.
    const dir = path.join(__dirname, "../src/sources/mangadot");
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".ts"))) {
      const code = fs.readFileSync(path.join(dir, file), "utf8");
      expect(code, file).not.toMatch(/\bnew URL\(|\bURL\.|\bURLSearchParams\b/);
    }
  });

  it("parses real captured HAR payloads when local test HAR is present", async () => {
    const harPath = path.resolve(process.cwd(), "test/mangadot.net.har");
    if (!fs.existsSync(harPath)) return;

    const har = JSON.parse(fs.readFileSync(harPath, "utf8"));
    const entries = har.log.entries as Array<{
      request: { url: string };
      response: { status: number; content?: { text?: string } };
    }>;

    const findBody = (substr: string) => {
      const hit = entries.find(
        (e) => e.request.url.includes(substr) && e.response.status === 200 && e.response.content?.text,
      );
      return hit?.response.content?.text;
    };

    const detail2688 = findBody("/manga/2688.data");
    const rootHome = findBody("/_root.data");
    const statusMap = findBody("/api/lists/status-map");
    const sessionBody = findBody("/api/auth/get-session");
    const vols2688 = findBody("/api/manga/2688/volumes");
    const ch2688 = findBody("/api/manga/2688/chapters/list");
    const volImgs = findBody("/api/uploads/3578107/images");
    const searchBody = findBody("/api/search?content_rating=-pornographic&origin=JP&sortBy=latest&sortOrder=desc&has_volumes=1");

    const { raw, validated } = createSource(true);
    vi.spyOn(raw.client, "get").mockImplementation(async (url) => {
      if (url.includes("/api/auth/get-session")) return makeResponse(sessionBody) as any;
      if (url.includes("/api/lists/status-map")) return makeResponse(statusMap) as any;
      if (url.includes("/_root.data")) return makeResponse(rootHome) as any;
      if (url.includes("/manga/2688.data")) return makeResponse(detail2688) as any;
      if (url.includes("/api/manga/2688/volumes")) return makeResponse(vols2688) as any;
      if (url.includes("/api/manga/2688/chapters/list")) return makeResponse(ch2688) as any;
      if (url.includes("/api/uploads/3578107/images")) return makeResponse(volImgs) as any;
      if (url.includes("/api/search")) return makeResponse(searchBody) as any;
      return makeResponse({}) as any;
    });

    const homePage = await validated.getItemPage!("home", 1);
    expect(homePage.sections.some((s) => s.id === "continue_reading")).toBe(true);
    expect(homePage.sections.some((s) => s.id === "bookmark_updates")).toBe(true);
    expect(homePage.sections.some((s) => s.id === "for_you")).toBe(true);

    const progress = await validated.getContentProgress!("2688");
    expect(progress?.status).toBe(TrackStatus.READING);
    expect(progress?.readChapters).toEqual([21]);

    const content = await validated.getContent("2688");
    expect(content.title).toBe("On the Balcony Again Today");
    expect(content.endpoints?.anilist).toBe("154705");
    expect(content.properties?.length).toBeGreaterThan(0);
    expect(content.links?.some((l) => l.title === "AniList")).toBe(true);
    expect(content.trackStatus).toBe(TrackStatus.READING);

    const chapters = await validated.getChapters!("2688");
    expect(chapters.some((c) => c.id.startsWith("vol:"))).toBe(true);
    expect(chapters.some((c) => c.id.startsWith("ch:"))).toBe(true);

    const pages = await validated.getChapterPages!("2688", "vol:3578107");
    expect(pages.length).toBe(199);

    const form = await validated.getSettingsPage!();
    const filteringSection = form?.sections.find(
      (section) => section.header === "Content Filtering",
    );
    expect(filteringSection?.footer).toContain("account filters also apply");

    const search = await validated.getSearchResults({ filters: { volumes: "with" } }, 1);
    expect(search.items.length).toBeGreaterThan(0);
  });
});
