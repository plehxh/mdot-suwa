"use httpclient";

import {
  ContentDestination,
  ContentRating,
  ItemListDestination,
  PageSectionStyle,
  PickerFilter,
  SearchFilter,
  SelectFilter,
  TextFilter,
  ToggleFilter,
  type Chapter,
  type ChapterPage,
  type Content,
  type Delegate,
  type Destination,
  type HomePage,
  type HttpResponse,
  type Item,
  type ItemListRequest,
  type ItemPageResponse,
  type PagedItemList,
  type PopulatedForm,
  type Primitive,
  type SearchRequest,
  type SortOptions,
  type SourceConfiguration,
  type SourceFeed,
  type SourceInfo,
  type UIForm,
} from "@suwatte/toolchain/types";
import {
  ADULT_GENRES,
  BASE_URL,
  CONTENT_RATING_OPTIONS,
  GENRE_NAMES,
  HOME_RANGE_LABELS,
  HOME_TYPE_OPTIONS,
  HOME_TYPE_ORIGINS,
  LANGUAGE_OPTIONS,
  MIN_CHAPTERS_OPTIONS,
  MIN_RATING_OPTIONS,
  ORIGIN_OPTIONS,
  PAGE_LIMIT,
  POPULAR_TAGS,
  SCANLATOR_OPTIONS,
  SECTION_LIMIT,
  SORT_OPTIONS,
  STATUS_OPTIONS,
  SUPPORTED_LANGUAGES,
  VOLUME_FILTER_OPTIONS,
} from "./constants.js";
import {
  buildChapterList,
  parseChapterPages,
  parseMangaContent,
  parseMangaItem,
} from "./parsers.js";
import {
  buildSettingsForm,
  getAllHiddenTags,
  parseCommaList,
  readSettings,
  saveSettings,
  type SourceSettings,
} from "./settings.js";
import { decodeTurboStream } from "./turbo.js";
import type {
  ChapterRow,
  MangaDetailLoaderData,
  SearchResponse,
  SectionResponse,
  UploadImagesResponse,
  VolumeRow,
} from "./types.js";

interface IncludeExcludeValue {
  include?: string[];
  exclude?: string[];
}

const MAX_CURSOR_CACHE_SIZE = 100;

export default class MangaDotSource implements Delegate {
  static info: SourceInfo = {
    id: "all.mangadot.net",
    name: "MangaDot",
    version: 1.01,
    website: BASE_URL,
    thumbnail: "mangadot.png",
    rating: ContentRating.SUGGESTIVE,
    minSupportedAppVersion: "7.2.1",
    languages: SUPPORTED_LANGUAGES,
  };

  client = new HttpClient({
    baseUrl: BASE_URL,
    headers: {
      Referer: `${BASE_URL}/`,
    },
    rateLimit: { permits: 4, period: 1 },
    cloudflareResolutionURL: `${BASE_URL}/`,
  });

  private searchCursors = new Map<string, string>();

  getConfiguration(): SourceConfiguration {
    return {
      imageReferer: `${BASE_URL}/`,
      endpoint: ["anilist", "mal", "kitsu", "mangaupdates", "mangadex"],
      useClientForImageRequests: true,
      urlHosts: ["mangadot.net"],
    };
  }

  private async isSafeModeEnabled(): Promise<boolean> {
    if (typeof Application === "undefined") {
      return true;
    }
    try {
      const intent = await Application.getContentIntent();
      return intent.isSafeModeEnabled;
    } catch {
      return true;
    }
  }

  private async shouldHideAdult(settings: SourceSettings): Promise<boolean> {
    if (settings.adultMode === "all") return false;
    if (settings.adultMode === "safe") return true;
    return this.isSafeModeEnabled();
  }

  private async assertOk(response: HttpResponse): Promise<void> {
    if (response.ok) return;

    const cfMitigated = response.headers.get("cf-mitigated");
    if (
      cfMitigated === "challenge" ||
      response.status === 403 ||
      response.status === 503
    ) {
      const body = await response.text().catch(() => "");
      if (
        cfMitigated === "challenge" ||
        body.includes("Just a moment") ||
        body.includes("cf-browser-verification") ||
        body.includes("challenge-platform")
      ) {
        throw new CloudflareError(`${BASE_URL}/`);
      }
    }

    throw new Error(`MangaDot request failed with status ${response.status}.`);
  }

  private async fetchJson<T>(
    path: string,
    params?: Record<string, Primitive>,
  ): Promise<T> {
    const response = await this.client.get(path, params ? { params } : undefined);
    await this.assertOk(response);
    return (await response.json()) as T;
  }

  private storeCursor(key: string, cursor: string): void {
    if (this.searchCursors.size >= MAX_CURSOR_CACHE_SIZE) {
      const oldest = this.searchCursors.keys().next().value;
      if (oldest) this.searchCursors.delete(oldest);
    }
    this.searchCursors.set(key, cursor);
  }

  private buildOriginParam(homeTypes: string[]): string | undefined {
    if (
      homeTypes.length === 0 ||
      homeTypes.length >= HOME_TYPE_OPTIONS.length
    ) {
      return undefined;
    }
    const origins = homeTypes.flatMap((type) => HOME_TYPE_ORIGINS[type] ?? []);
    return origins.length > 0 ? origins.join(",") : undefined;
  }

  private mergeIncludeExclude(
    value: unknown,
    globalExcludes: string[],
    extraText?: string,
  ): string | undefined {
    const includes = new Set<string>();
    const excludes = new Set<string>();

    if (value && typeof value === "object") {
      const { include = [], exclude = [] } = value as IncludeExcludeValue;
      for (const item of include) {
        if (item.trim()) includes.add(item.trim());
      }
      for (const item of exclude) {
        if (item.trim()) excludes.add(item.trim());
      }
    }

    if (extraText) {
      for (const token of parseCommaList(extraText)) {
        if (token.startsWith("-")) {
          const name = token.slice(1).trim();
          if (name) excludes.add(name);
        } else {
          includes.add(token);
        }
      }
    }

    // Apply global hidden terms unless explicitly included by the current query.
    const includedLower = new Set(
      Array.from(includes).map((item) => item.toLowerCase()),
    );
    for (const hidden of globalExcludes) {
      if (!includedLower.has(hidden.toLowerCase())) {
        excludes.add(hidden);
      }
    }

    const terms = [
      ...Array.from(includes),
      ...Array.from(excludes).map((item) => `-${item}`),
    ];
    return terms.length > 0 ? terms.join(",") : undefined;
  }

  async getHomePage(): Promise<HomePage> {
    return {
      feeds: [
        {
          id: "home",
          title: "Home",
          content: { page: "home" },
        },
      ],
    };
  }

  async getItemPage(key: string, _page: number): Promise<ItemPageResponse> {
    if (key !== "home") {
      return { sections: [], isLastPage: true };
    }

    const settings = await readSettings();
    const rangeSubtitle = HOME_RANGE_LABELS[settings.homeRange] ?? "This week";

    return {
      sections: [
        {
          id: "latest_updates",
          title: "Latest Updates",
          style: PageSectionStyle.DEFAULT,
          destination: ItemListDestination(
            { key: "latest_updates" },
            "Latest Updates",
          ),
        },
        {
          id: "most_tracked",
          title: "Most Tracked",
          subtitle: rangeSubtitle,
          style: PageSectionStyle.RANKED,
          destination: ItemListDestination(
            { key: "most_tracked" },
            "Most Tracked",
          ),
        },
        {
          id: "recently_added",
          title: "Recently Added",
          subtitle: rangeSubtitle,
          style: PageSectionStyle.DEFAULT,
          destination: ItemListDestination(
            { key: "recently_added" },
            "Recently Added",
          ),
        },
        {
          id: "top_rated",
          title: "Top Rated",
          subtitle: rangeSubtitle,
          style: PageSectionStyle.DEFAULT,
          destination: ItemListDestination({ key: "top_rated" }, "Top Rated"),
        },
      ],
      isLastPage: true,
    };
  }

  async getPageSectionItems(
    sectionKey: string,
    _pageKey: string,
  ): Promise<Item[]> {
    const settings = await readSettings();
    const hideAdult = await this.shouldHideAdult(settings);
    const hiddenTags = getAllHiddenTags(settings);
    const hasGlobalTermFilters =
      settings.hiddenGenres.length > 0 || hiddenTags.length > 0;

    // When global hidden genres/tags are set, query /api/search so MangaDot
    // excludes them server-side on Home sections too.
    if (hasGlobalTermFilters) {
      const sortBy =
        sectionKey === "most_tracked"
          ? "tracked"
          : sectionKey === "top_rated"
            ? "rating"
            : "latest";

      const params: Record<string, Primitive> = {
        sortBy,
        sortOrder: "desc",
        lang: "all",
        limit: SECTION_LIMIT,
      };

      const origin = this.buildOriginParam(settings.homeTypes);
      if (origin) params.origin = origin;

      const genres = this.mergeIncludeExclude(undefined, settings.hiddenGenres);
      if (genres) params.genres = genres;

      const tags = this.mergeIncludeExclude(undefined, hiddenTags);
      if (tags) params.tags = tags;

      if (hideAdult) params.hide_adult = "1";

      const data = await this.fetchJson<SearchResponse>("/api/search", params);
      return (data.manga_list ?? [])
        .map((entry) => parseMangaItem(entry, settings.titleLanguage))
        .filter((item) => !hideAdult || item.rating !== ContentRating.MATURE);
    }

    const params: Record<string, Primitive> = {
      id: sectionKey,
      adult: hideAdult ? "0" : "both",
      limit: SECTION_LIMIT,
    };

    const origin = this.buildOriginParam(settings.homeTypes);
    if (origin) params.origin = origin;

    if (
      sectionKey === "most_tracked" ||
      sectionKey === "recently_added" ||
      sectionKey === "top_rated"
    ) {
      params.range = settings.homeRange;
    }

    const data = await this.fetchJson<SectionResponse>(
      "/api/manga/section",
      params,
    );

    return (data.items ?? [])
      .map((entry) => parseMangaItem(entry, settings.titleLanguage))
      .filter((item) => !hideAdult || item.rating !== ContentRating.MATURE);
  }

  async getCustomFeeds(): Promise<SourceFeed[]> {
    return [
      {
        id: "has_volumes",
        title: "Has Volumes",
        content: { list: { key: "has_volumes" } },
      },
      {
        id: "completed",
        title: "Completed",
        content: { list: { key: "completed" } },
      },
      {
        id: "longstrip",
        title: "Long Strip",
        content: { list: { key: "longstrip" } },
      },
      {
        id: "oneshots",
        title: "One Shots",
        content: { list: { key: "oneshots" } },
      },
    ];
  }

  async getItemList(
    request: ItemListRequest,
    page: number,
  ): Promise<PagedItemList> {
    const searchRequest: SearchRequest = {
      sort: request.sort,
      filters: {},
    };

    switch (request.key) {
      case "most_tracked":
        searchRequest.sort ??= { key: "tracked", ascending: false };
        break;
      case "top_rated":
        searchRequest.sort ??= { key: "rating", ascending: false };
        break;
      case "has_volumes":
        searchRequest.filters = { volumes: "with" };
        break;
      case "completed":
        searchRequest.filters = { status: "Completed" };
        break;
      case "longstrip":
        searchRequest.filters = { longstrip: true };
        break;
      case "oneshots":
        searchRequest.filters = { origin: { include: ["ONESHOT"], exclude: [] } };
        break;
      case "latest_updates":
      case "recently_added":
      default:
        searchRequest.sort ??= { key: "latest", ascending: false };
        break;
    }

    return this.getSearchResults(searchRequest, page);
  }

  async getSortOptions(): Promise<SortOptions> {
    return {
      options: SORT_OPTIONS,
    };
  }

  async getSearchFilters(): Promise<SearchFilter[]> {
    const settings = await readSettings();
    const hideAdult = await this.shouldHideAdult(settings);

    const genreOptions = GENRE_NAMES.filter(
      (name) => !hideAdult || !ADULT_GENRES.has(name),
    ).map((name) => ({ id: name, title: name }));

    const tagOptions = POPULAR_TAGS.filter(
      (tag) => !hideAdult || !tag.adult,
    ).map((tag) => ({ id: tag.name, title: tag.name }));

    const ratingOptions = hideAdult
      ? CONTENT_RATING_OPTIONS.filter(
          (option) => option.id === "safe" || option.id === "suggestive",
        )
      : CONTENT_RATING_OPTIONS;

    return [
      SearchFilter("genres", "Genres", SelectFilter(genreOptions, true)),
      SearchFilter("tags", "Popular Tags", SelectFilter(tagOptions, true)),
      SearchFilter(
        "custom_tags",
        "Custom Tags",
        TextFilter(),
        "Comma-separated tags; prefix with - to exclude",
      ),
      SearchFilter("origin", "Type", SelectFilter(ORIGIN_OPTIONS, false)),
      SearchFilter("status", "Status", PickerFilter(STATUS_OPTIONS)),
      SearchFilter(
        "content_rating",
        "Content Rating",
        SelectFilter(ratingOptions, true),
      ),
      SearchFilter("volumes", "Volumes", PickerFilter(VOLUME_FILTER_OPTIONS)),
      SearchFilter("scanlator", "Scanlator", PickerFilter(SCANLATOR_OPTIONS)),
      SearchFilter(
        "lang",
        "Chapter Language",
        SelectFilter(LANGUAGE_OPTIONS, false),
      ),
      SearchFilter(
        "min_rating",
        "Minimum Rating",
        PickerFilter(MIN_RATING_OPTIONS),
      ),
      SearchFilter(
        "min_chapters",
        "Minimum Chapters",
        PickerFilter(MIN_CHAPTERS_OPTIONS),
      ),
      SearchFilter("longstrip", "Long Strip Only", ToggleFilter()),
      SearchFilter("author", "Author", TextFilter()),
      SearchFilter("artist", "Artist", TextFilter()),
    ];
  }

  private buildSearchParams(
    request: SearchRequest,
    settings: SourceSettings,
    hideAdult: boolean,
  ): Record<string, Primitive> {
    const params: Record<string, Primitive> = {
      sortBy: request.sort?.key || "latest",
      sortOrder: request.sort?.ascending ? "asc" : "desc",
      limit: PAGE_LIMIT,
    };

    const query = request.query?.trim();
    if (query) {
      params.search = query;
    }

    const filters = (request.filters ?? {}) as Record<string, unknown>;

    const genres = this.mergeIncludeExclude(
      filters.genres,
      settings.hiddenGenres,
    );
    if (genres) params.genres = genres;

    const customTagsText =
      typeof filters.custom_tags === "string" ? filters.custom_tags : undefined;
    const tags = this.mergeIncludeExclude(
      filters.tags,
      getAllHiddenTags(settings),
      customTagsText,
    );
    if (tags) params.tags = tags;

    const contentRating = this.mergeIncludeExclude(filters.content_rating, []);
    if (contentRating) params.content_rating = contentRating;

    if (typeof filters.status === "string" && filters.status) {
      params.status = filters.status;
    }

    const originValue = filters.origin as IncludeExcludeValue | undefined;
    if (originValue?.include?.length) {
      params.origin = originValue.include.join(",");
    }

    const volumesChoice =
      typeof filters.volumes === "string" && filters.volumes
        ? filters.volumes
        : settings.defaultVolumesFilter !== "any"
          ? settings.defaultVolumesFilter
          : undefined;
    if (volumesChoice === "with") {
      params.has_volumes = "1";
    } else if (volumesChoice === "without") {
      params.has_volumes = "0";
    }

    if (filters.scanlator === "with") {
      params.has_scanlator = "1";
    } else if (filters.scanlator === "without") {
      params.has_scanlator = "0";
    }

    const langValue = filters.lang as IncludeExcludeValue | undefined;
    if (langValue?.include?.length) {
      params.lang = langValue.include.join(",");
    } else {
      params.lang = "all";
    }

    if (typeof filters.min_rating === "string" && filters.min_rating) {
      params.min_rating = filters.min_rating;
    }

    if (typeof filters.min_chapters === "string" && filters.min_chapters) {
      params.min_chapters = filters.min_chapters;
    }

    if (filters.longstrip === true) {
      params.format = "longstrip";
    }

    if (typeof filters.author === "string" && filters.author.trim()) {
      params.author = filters.author.trim();
    }

    if (typeof filters.artist === "string" && filters.artist.trim()) {
      params.artist = filters.artist.trim();
    }

    if (hideAdult) {
      params.hide_adult = "1";
    }

    return params;
  }

  async getSearchResults(
    request: SearchRequest,
    page: number,
  ): Promise<PagedItemList> {
    const settings = await readSettings();
    const hideAdult = await this.shouldHideAdult(settings);

    const params = this.buildSearchParams(request, settings, hideAdult);
    const fingerprint = JSON.stringify(params);

    if (page > 1) {
      const cursor = this.searchCursors.get(`${fingerprint}::${page}`);
      if (cursor) {
        params.cursor = cursor;
      } else {
        params.page = page;
      }
    }

    const data = await this.fetchJson<SearchResponse>("/api/search", params);
    const nextCursor = data.pagination?.next_cursor;
    if (nextCursor) {
      this.storeCursor(`${fingerprint}::${page + 1}`, nextCursor);
    }

    const items = (data.manga_list ?? [])
      .map((entry) => parseMangaItem(entry, settings.titleLanguage))
      .filter((item) => !hideAdult || item.rating !== ContentRating.MATURE);

    const totalPages = data.pagination?.total_pages ?? page;
    const isLastPage =
      items.length === 0 || (!nextCursor && page >= totalPages);

    return {
      items,
      isLastPage,
      total: data.pagination?.total_results,
    };
  }

  async getContent(contentId: string): Promise<Content> {
    const settings = await readSettings();
    const [hideAdult, raw] = await Promise.all([
      this.shouldHideAdult(settings),
      this.fetchJson<unknown>(`/manga/${contentId}.data`, {
        _routes: "pages/MangaDetailPage",
      }),
    ]);

    const decoded = decodeTurboStream<{
      "pages/MangaDetailPage"?: { data?: MangaDetailLoaderData };
    }>(raw);

    const loaderData = decoded["pages/MangaDetailPage"]?.data;
    if (!loaderData) {
      throw new Error(`Unable to read MangaDot details for series ${contentId}.`);
    }

    return parseMangaContent(loaderData, settings, hideAdult);
  }

  private async fetchChapters(
    contentId: string,
    languages: string[],
  ): Promise<ChapterRow[]> {
    const params: Record<string, Primitive> | undefined =
      languages.length === 1 ? { lang: languages[0] } : undefined;
    const rows = await this.fetchJson<ChapterRow[]>(
      `/api/manga/${contentId}/chapters/list`,
      params,
    );
    return Array.isArray(rows) ? rows : [];
  }

  private async fetchVolumes(
    contentId: string,
    languages: string[],
  ): Promise<VolumeRow[]> {
    const params: Record<string, Primitive> | undefined =
      languages.length === 1 ? { lang: languages[0] } : undefined;
    const rows = await this.fetchJson<VolumeRow[]>(
      `/api/manga/${contentId}/volumes`,
      params,
    );
    return Array.isArray(rows) ? rows : [];
  }

  async getChapters(contentId: string): Promise<Chapter[]> {
    const settings = await readSettings();
    const { releaseMode, volumeFallback, chapterLanguages } = settings;

    if (releaseMode === "chapters") {
      const chapters = await this.fetchChapters(contentId, chapterLanguages);
      return buildChapterList(chapters, [], settings);
    }

    if (releaseMode === "volumes") {
      const volumes = await this.fetchVolumes(contentId, chapterLanguages);
      if (volumes.length === 0 && volumeFallback) {
        const chapters = await this.fetchChapters(contentId, chapterLanguages);
        return buildChapterList(chapters, [], settings);
      }
      return buildChapterList([], volumes, settings);
    }

    const [chapters, volumes] = await Promise.all([
      this.fetchChapters(contentId, chapterLanguages),
      this.fetchVolumes(contentId, chapterLanguages),
    ]);

    return buildChapterList(chapters, volumes, settings);
  }

  async getChapterPages(
    _contentId: string,
    chapterId: string,
  ): Promise<ChapterPage[]> {
    const uploadId = chapterId.replace(/^(?:ch|vol):/, "");
    const data = await this.fetchJson<UploadImagesResponse>(
      `/api/uploads/${uploadId}/images`,
    );
    return parseChapterPages(data.images ?? []);
  }

  async getSettingsPage(): Promise<UIForm> {
    const settings = await readSettings();
    return buildSettingsForm(settings);
  }

  async onFormSubmitted(_id: string, data: PopulatedForm): Promise<void> {
    await saveSettings(data);
    this.searchCursors.clear();
  }

  async handleURL(url: string): Promise<Destination | null> {
    const match = url.match(/mangadot\.net\/manga\/(\d+)/i);
    if (!match) return null;
    return ContentDestination(match[1]);
  }
}
