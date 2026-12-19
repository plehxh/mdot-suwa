"use httpclient";

import {
  ContentDestination,
  ContentRating,
  ItemListDestination,
  PageSectionStyle,
  PickerFilter,
  SearchDestination,
  SearchFilter,
  SelectFilter,
  TextFilter,
  ToggleFilter,
  type Chapter,
  type ChapterPage,
  type Content,
  type ContentProgressData,
  type Delegate,
  type Destination,
  type HomePage,
  type HttpRequest,
  type HttpResponse,
  type Item,
  type ItemListRequest,
  type ItemPageResponse,
  type PagedItemList,
  type PopulatedForm,
  type Primitive,
  type SearchOptions,
  type SearchRequest,
  type SearchScopes,
  type SortOptions,
  type SourceConfiguration,
  type SourceFeed,
  type SourceInfo,
  type TrackStatus,
  type UIForm,
  type UIFormActionResult,
} from "@suwatte/toolchain/types";
import {
  buildStatusMap,
  extractAccountHomeRows,
  extractSessionUser,
  parseBookmarkUpdateItem,
  parseCompletedChapters,
  parseHistoryItem,
  parseTrackStatus,
  type SessionUser,
} from "./account.js";
import {
  ADULT_GENRES,
  BASE_URL,
  MIRROR_HOSTS,
  setMirror,
  toMirrorUrl,
  BOOKMARK_STATUS_OPTIONS,
  CONTENT_RATING_OPTIONS,
  DEMOGRAPHIC_OPTIONS,
  DEMOGRAPHIC_SET,
  GENRE_NAMES,
  HOME_RANGE_LABELS,
  HOME_TYPE_OPTIONS,
  HOME_TYPE_ORIGINS,
  LANGUAGE_OPTIONS,
  LIBRARY_FILTER_OPTIONS,
  MIN_CHAPTERS_OPTIONS,
  MIN_RATING_OPTIONS,
  ORIGIN_OPTIONS,
  PAGE_LIMIT,
  POPULAR_GENRES,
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
  parseChapterId,
  parseChapterPages,
  parseMangaContent,
  parseMangaItem,
  parseTimestamp,
} from "./parsers.js";
import {
  buildSettingsForm,
  getAllHiddenTags,
  parseCommaList,
  readSettings,
  saveSettings,
  type SourceSettings,
} from "./settings.js";
import { decodeTurboStreamText } from "./turbo.js";
import type {
  AuthSessionResponse,
  ChapterRow,
  HomePageLoaderData,
  MangaDetailLoaderData,
  MangaItemsResponse,
  MangaSummary,
  SearchResponse,
  SectionResponse,
  StatusMapResponse,
  UploadImagesResponse,
  VolumeRow,
} from "./types.js";

interface IncludeExcludeValue {
  include?: string[];
  exclude?: string[];
}

const MAX_CURSOR_CACHE_SIZE = 100;
const MAX_PAGE_COUNT_CACHE_SIZE = 500;
const MAX_DETAIL_CACHE_SIZE = 20;
const ACCOUNT_CACHE_TTL_MS = 5 * 60_000;
// Series details barely change, and Suwatte calls getContent on every page
// turn while reading, so getContent reuses cached details for a while.
const CONTENT_CACHE_TTL_MS = 5 * 60_000;
// getContentProgress needs fresher data (read chapters, list status).
const PROGRESS_CACHE_TTL_MS = 15_000;
// Suwatte sometimes requests the same list 2–3 times at once; identical
// /api/search requests share one response for a few seconds.
const SEARCH_SHARE_TTL_MS = 10_000;
const MAX_SEARCH_SHARE_SIZE = 30;
// Signed-in Home rows (/_root.data, following reads): reused while fresh,
// shown from cache and refreshed in the background while merely stale.
const ACCOUNT_ROWS_FRESH_MS = 30_000;
const ACCOUNT_ROWS_STALE_MS = 10 * 60_000;
const LAST_SIGNED_IN_KEY = "last_signed_in";
// Account Home rows that had titles last time; shown as loading rows next
// launch so Home appears without waiting for the account data.
const HOME_ACCOUNT_ROWS_KEY = "home_account_rows";
const ACCOUNT_ROW_IDS = [
  "continue_reading",
  "bookmark_updates",
  "for_you",
  "following_reads",
] as const;
type AccountRowId = (typeof ACCOUNT_ROW_IDS)[number];
// Mid-chapter progress updates are sent at most this often, like the site's
// reader; opening and finishing a chapter are always sent.
const PROGRESS_UPDATE_INTERVAL_MS = 30_000;

/**
 * One shared async value: in-flight requests are shared, fresh values reused,
 * and `get` serves a stale value immediately while refreshing it.
 */
class SharedValue<T> {
  private key: string | null = null;
  private value: { data: T; at: number } | null = null;
  private inFlight: Promise<T> | null = null;

  constructor(
    private readonly freshMs: number,
    private readonly staleMs: number,
  ) {}

  clear(): void {
    this.key = null;
    this.value = null;
    this.inFlight = null;
  }

  /** Fetches unless the value is fresh or a fetch is already running. */
  refresh(key: string, fetcher: () => Promise<T>): Promise<T> {
    if (this.key !== key) {
      this.clear();
      this.key = key;
    }
    if (this.value && Date.now() - this.value.at < this.freshMs) {
      return Promise.resolve(this.value.data);
    }
    if (this.inFlight) return this.inFlight;

    const request: Promise<T> = fetcher().then(
      (data) => {
        if (this.inFlight === request) {
          this.value = { data, at: Date.now() };
          this.inFlight = null;
        }
        return data;
      },
      (error: unknown) => {
        if (this.inFlight === request) this.inFlight = null;
        throw error;
      },
    );
    this.inFlight = request;
    return request;
  }

  /** Whether `get` can answer right away for this key. */
  has(key: string): boolean {
    return (
      this.key === key &&
      this.value !== null &&
      Date.now() - this.value.at < this.staleMs
    );
  }

  /** Like refresh, but answers with a stale value right away when it has one. */
  get(key: string, fetcher: () => Promise<T>): Promise<T> {
    const request = this.refresh(key, fetcher);
    const cached = this.value;
    if (this.key === key && cached && Date.now() - cached.at < this.staleMs) {
      request.catch(() => undefined);
      return Promise.resolve(cached.data);
    }
    return request;
  }
}

export default class MangaDotSource implements Delegate {
  static info: SourceInfo = {
    id: "all.mangadot.net",
    name: "MangaDot",
    version: 2.0,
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
    cloudflareResolutionURL: `${BASE_URL}/`,
  });

  private mirrorInstalled = this.client.interceptors.request.use((request) =>
    this.applyMirror(request),
  );

  private searchCursors = new Map<string, string>();
  private chapterPageCounts = new Map<number, number>();
  private completedUploads = new Set<number>();
  /** Chapters whose first page turn has sent the view + opened pings. */
  private openedUploads = new Set<number>();
  /** Series ID reported by the images endpoint, per chapter/volume upload. */
  private uploadMangaIds = new Map<number, number>();
  /** When the last mid-chapter progress update was sent, per chapter. */
  private lastProgressSentAt = new Map<number, number>();
  private settingsCache: SourceSettings | null = null;
  private settingsInFlight: Promise<SourceSettings> | null = null;
  private sessionCache: { user: SessionUser | null; at: number } | null = null;
  private sessionInFlight: Promise<SessionUser | null> | null = null;
  private statusMapCache: {
    map: Map<string, TrackStatus>;
    at: number;
  } | null = null;
  private statusMapInFlight: Promise<Map<string, TrackStatus>> | null = null;
  private detailCache = new Map<
    string,
    { data: MangaDetailLoaderData; at: number }
  >();
  private detailInFlight = new Map<string, Promise<MangaDetailLoaderData>>();
  /** Series whose cached progress is outdated by a progress write. */
  private progressStale = new Set<string>();
  private accountRows = new SharedValue<
    ReturnType<typeof extractAccountHomeRows>
  >(ACCOUNT_ROWS_FRESH_MS, ACCOUNT_ROWS_STALE_MS);
  private followingReads = new SharedValue<MangaSummary[]>(
    ACCOUNT_ROWS_FRESH_MS,
    ACCOUNT_ROWS_STALE_MS,
  );
  /** Whether the last session check found a signed-in user (persisted). */
  private lastSignedIn: boolean | null = null;
  /** Set when the account may have changed, until a session check finishes. */
  private signedInUnknown = false;
  /** Account Home rows that had titles last time (persisted). */
  private knownAccountRows: AccountRowId[] | null | undefined = undefined;
  private searchShared = new Map<
    string,
    { at: number; promise: Promise<SearchResponse> }
  >();

  getConfiguration(): SourceConfiguration {
    return {
      // No imageReferer: MangaDot blocks .jpg/.png covers whose Referer is the
      // other mirror, and Suwatte may keep the Referer from load time after a
      // mirror switch. Covers and pages load fine without one on both mirrors.
      endpoint: ["anilist", "mal", "kitsu", "mangaupdates", "mangadex"],
      urlHosts: MIRROR_HOSTS,
    };
  }

  /**
   * Sends every request to the selected mirror. The app keeps cookies per
   * domain, so each mirror uses its own login.
   */
  private async applyMirror(request: HttpRequest): Promise<HttpRequest> {
    await this.getSettings();
    request.url = toMirrorUrl(request.url);
    const referer = request.headers.get("Referer");
    if (referer) request.headers.set("Referer", toMirrorUrl(referer));
    return request;
  }

  private invalidateAccountCaches(): void {
    this.sessionCache = null;
    this.sessionInFlight = null;
    this.statusMapCache = null;
    this.statusMapInFlight = null;
    this.detailCache.clear();
    this.detailInFlight.clear();
    this.progressStale.clear();
    this.searchCursors.clear();
    this.searchShared.clear();
    this.accountRows.clear();
    this.followingReads.clear();
    this.signedInUnknown = true;
  }

  /** GET /api/search, sharing identical in-flight or very recent requests. */
  private fetchSearchShared(
    params: Record<string, Primitive>,
  ): Promise<SearchResponse> {
    const key = JSON.stringify(params);
    const now = Date.now();
    const existing = this.searchShared.get(key);
    if (existing && now - existing.at < SEARCH_SHARE_TTL_MS) {
      return existing.promise;
    }

    const promise = this.fetchJson<SearchResponse>("/api/search", params);
    // Failed requests aren't reused.
    promise.catch(() => {
      if (this.searchShared.get(key)?.promise === promise) {
        this.searchShared.delete(key);
      }
    });

    this.searchShared.delete(key);
    if (this.searchShared.size >= MAX_SEARCH_SHARE_SIZE) {
      const oldest = this.searchShared.keys().next().value;
      if (oldest !== undefined) this.searchShared.delete(oldest);
    }
    this.searchShared.set(key, { at: now, promise });
    return promise;
  }

  private async getSettings(forceRefresh = false): Promise<SourceSettings> {
    if (!forceRefresh && this.settingsCache) {
      return this.settingsCache;
    }
    if (!forceRefresh && this.settingsInFlight) {
      return this.settingsInFlight;
    }

    const request = readSettings()
      .then((settings) => {
        setMirror(settings.mirror);
        this.settingsCache = settings;
        return settings;
      })
      .finally(() => {
        if (this.settingsInFlight === request) {
          this.settingsInFlight = null;
        }
      });

    this.settingsInFlight = request;
    return request;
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

  private async fetchTurboRoute<T>(
    path: string,
    params?: Record<string, Primitive>,
  ): Promise<T> {
    const response = await this.client.get(path, params ? { params } : undefined);
    await this.assertOk(response);
    return decodeTurboStreamText<T>(await response.text());
  }

  private async getSessionUser(forceRefresh = false): Promise<SessionUser | null> {
    const now = Date.now();
    if (
      !forceRefresh &&
      this.sessionCache &&
      now - this.sessionCache.at < ACCOUNT_CACHE_TTL_MS
    ) {
      return this.sessionCache.user;
    }
    if (!forceRefresh && this.sessionInFlight) {
      return this.sessionInFlight;
    }

    const request = (async (): Promise<SessionUser | null> => {
      try {
        const response = await this.client.get("/api/auth/get-session");
        if (!response.ok) {
          this.sessionCache = { user: null, at: Date.now() };
          return null;
        }
        const payload = (await response.json()) as AuthSessionResponse;
        const user = extractSessionUser(payload);
        this.sessionCache = { user, at: Date.now() };
        return user;
      } catch {
        this.sessionCache = { user: null, at: Date.now() };
        return null;
      }
    })().finally(() => {
      if (this.sessionInFlight === request) {
        this.sessionInFlight = null;
      }
    });

    this.sessionInFlight = request;
    return request;
  }

  private async getStatusMap(): Promise<Map<string, TrackStatus>> {
    const user = await this.getSessionUser();
    if (!user) return new Map();

    const now = Date.now();
    if (
      this.statusMapCache &&
      now - this.statusMapCache.at < ACCOUNT_CACHE_TTL_MS
    ) {
      return this.statusMapCache.map;
    }
    if (this.statusMapInFlight) {
      return this.statusMapInFlight;
    }

    const request = (async (): Promise<Map<string, TrackStatus>> => {
      try {
        const response = await this.client.get("/api/lists/status-map");
        if (!response.ok) return new Map();
        const payload = (await response.json()) as StatusMapResponse;
        const map = buildStatusMap(payload);
        this.statusMapCache = { map, at: Date.now() };
        return map;
      } catch {
        return new Map();
      }
    })().finally(() => {
      if (this.statusMapInFlight === request) {
        this.statusMapInFlight = null;
      }
    });

    this.statusMapInFlight = request;
    return request;
  }

  private applyStatusBadges(
    items: Item[],
    statusMap: Map<string, TrackStatus>,
  ): Item[] {
    if (statusMap.size === 0) return items;
    return items.map((item) => {
      if (item.trackStatus !== undefined) return item;
      const status = statusMap.get(item.id);
      return status !== undefined ? { ...item, trackStatus: status } : item;
    });
  }

  private fetchFollowingReadsRaw(): Promise<MangaSummary[]> {
    return this.followingReads.get("following", async () => {
      const data = await this.fetchJson<MangaItemsResponse>(
        "/api/discovery/following-reads",
        { limit: 30 },
      );
      return data.items ?? [];
    });
  }

  private fetchAccountRows(
    hideAdult: boolean,
  ): Promise<ReturnType<typeof extractAccountHomeRows>> {
    const adult = hideAdult ? "0" : "both";
    return this.accountRows.get(adult, async () => {
      const decoded = await this.fetchTurboRoute<{
        "pages/HomePage"?: { data?: HomePageLoaderData };
      }>("/_root.data", { adult, _routes: "pages/HomePage" });
      return extractAccountHomeRows(decoded["pages/HomePage"]?.data);
    });
  }

  /**
   * Signed-in state without a network request: the current session if known,
   * otherwise the last session check (persisted). null when unknown.
   */
  private async knownSignedIn(): Promise<boolean | null> {
    if (this.sessionCache) return Boolean(this.sessionCache.user);
    if (this.signedInUnknown) return null;
    if (this.lastSignedIn !== null) return this.lastSignedIn;
    if (typeof ObjectStore === "undefined") return null;
    const stored = await ObjectStore.boolean(LAST_SIGNED_IN_KEY).catch(
      () => null,
    );
    if (typeof stored !== "boolean") return null;
    this.lastSignedIn = stored;
    return stored;
  }

  private async rememberSignedIn(signedIn: boolean): Promise<void> {
    this.signedInUnknown = false;
    if (this.lastSignedIn === signedIn) return;
    this.lastSignedIn = signedIn;
    if (typeof ObjectStore === "undefined") return;
    await ObjectStore.set(LAST_SIGNED_IN_KEY, signedIn).catch(() => undefined);
  }

  /** Session check that also updates the remembered signed-in state. */
  private async checkSignedIn(): Promise<boolean> {
    const user = await this.getSessionUser();
    void this.rememberSignedIn(Boolean(user));
    return Boolean(user);
  }

  private async getKnownAccountRows(): Promise<AccountRowId[] | null> {
    if (this.knownAccountRows !== undefined) return this.knownAccountRows;
    let rows: AccountRowId[] | null = null;
    if (typeof ObjectStore !== "undefined") {
      const stored = await ObjectStore.get(HOME_ACCOUNT_ROWS_KEY).catch(
        () => null,
      );
      if (typeof stored === "string") {
        try {
          const parsed: unknown = JSON.parse(stored);
          if (Array.isArray(parsed)) {
            rows = ACCOUNT_ROW_IDS.filter((id) => parsed.includes(id));
          }
        } catch {
          rows = null;
        }
      }
    }
    this.knownAccountRows = rows;
    return rows;
  }

  private rememberAccountRows(rows: AccountRowId[]): void {
    const current = this.knownAccountRows;
    if (current && current.join(",") === rows.join(",")) return;
    this.knownAccountRows = rows;
    if (typeof ObjectStore === "undefined") return;
    void ObjectStore.set(HOME_ACCOUNT_ROWS_KEY, JSON.stringify(rows)).catch(
      () => undefined,
    );
  }

  /**
   * Starts loading signed-in Home rows while Home is being set up, so the
   * rows are often ready by the time getItemPage runs. Skipped for guests.
   */
  private prefetchAccountRows(): void {
    void (async () => {
      if ((await this.knownSignedIn()) !== true) return;
      const settings = await this.getSettings();
      const hideAdult = await this.shouldHideAdult(settings);
      await Promise.all([
        this.fetchAccountRows(hideAdult),
        this.fetchFollowingReadsRaw(),
        this.getStatusMap(),
      ]);
    })().catch(() => undefined);
  }

  private accountRowSection(
    id: AccountRowId,
  ): ItemPageResponse["sections"][number] {
    switch (id) {
      case "continue_reading":
        return {
          id,
          title: "Continue Reading",
          style: PageSectionStyle.READABLE,
        };
      case "bookmark_updates":
        return {
          id,
          title: "Bookmark Updates",
          style: PageSectionStyle.DEFAULT,
          destination: ItemListDestination({ key: "bookmarks" }, "Bookmarks"),
        };
      case "for_you":
        return {
          id,
          title: "For You",
          subtitle: "Recommended based on your account",
          style: PageSectionStyle.DEFAULT,
          destination: ItemListDestination({ key: "for_you" }, "For You"),
        };
      case "following_reads":
        return {
          id,
          title: "Following Reads",
          subtitle: "What people you follow are reading",
          style: PageSectionStyle.DEFAULT,
        };
    }
  }

  /** Items for every account Home row; also remembers which rows had any. */
  private async fetchAccountRowItems(
    settings: SourceSettings,
    hideAdult: boolean,
  ): Promise<Record<AccountRowId, Item[]>> {
    const [accountRows, followingEntries, statusMap] = await Promise.all([
      this.fetchAccountRows(hideAdult),
      this.fetchFollowingReadsRaw().catch(() => [] as MangaSummary[]),
      this.getStatusMap(),
    ]);
    const empty: Record<AccountRowId, Item[]> = {
      continue_reading: [],
      bookmark_updates: [],
      for_you: [],
      following_reads: [],
    };
    if (!accountRows.authenticated) return empty;

    const keepItem = (item: Item) =>
      !hideAdult || item.rating !== ContentRating.MATURE;
    const items: Record<AccountRowId, Item[]> = {
      continue_reading: this.applyStatusBadges(
        accountRows.history
          .map((entry) => parseHistoryItem(entry, settings.titleLanguage))
          .filter(keepItem),
        statusMap,
      ),
      bookmark_updates: accountRows.bookmarkUpdates
        .map((entry) => parseBookmarkUpdateItem(entry, settings.titleLanguage))
        .filter(keepItem),
      for_you: this.applyStatusBadges(
        accountRows.forYou
          .map((entry) => parseMangaItem(entry, settings.titleLanguage))
          .filter(keepItem),
        statusMap,
      ),
      following_reads: this.applyStatusBadges(
        followingEntries
          .filter((entry) => entry.id != null || entry.manga_id != null)
          .map((entry) => parseMangaItem(entry, settings.titleLanguage))
          .filter(keepItem),
        statusMap,
      ),
    };
    this.rememberAccountRows(
      ACCOUNT_ROW_IDS.filter((id) => items[id].length > 0),
    );
    return items;
  }

  /** Account rows with their items; rows without titles are left out. */
  private async fetchAccountHomeSections(
    settings: SourceSettings,
    hideAdult: boolean,
  ): Promise<ItemPageResponse["sections"]> {
    try {
      const items = await this.fetchAccountRowItems(settings, hideAdult);
      return ACCOUNT_ROW_IDS.filter((id) => items[id].length > 0).map(
        (id) => ({ ...this.accountRowSection(id), items: items[id] }),
      );
    } catch {
      return [];
    }
  }

  /**
   * Account rows for Home page 1. Uses loaded data when it's ready; otherwise
   * returns the rows that had titles last time without items, so Suwatte
   * shows them loading (getPageSectionItems fills them in).
   */
  private async homeAccountSections(
    settings: SourceSettings,
    hideAdult: boolean,
  ): Promise<ItemPageResponse["sections"]> {
    const signedIn =
      (await this.knownSignedIn()) ?? (await this.checkSignedIn());
    if (!signedIn) return [];

    // Ready means nothing left to wait for, including library badges (which
    // wait on the session check).
    const ready =
      this.accountRows.has(hideAdult ? "0" : "both") &&
      this.followingReads.has("following") &&
      this.statusMapCache !== null &&
      Date.now() - this.statusMapCache.at < ACCOUNT_CACHE_TTL_MS;
    const known = ready ? null : await this.getKnownAccountRows();
    if (!known) return this.fetchAccountHomeSections(settings, hideAdult);
    // Refresh which rows have titles (shares the requests the rows make), so
    // a row that gained or lost titles is right on the next Home visit.
    void this.fetchAccountRowItems(settings, hideAdult).catch(() => undefined);
    return known.map((id) => this.accountRowSection(id));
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

  private buildBrowseOriginFilter(
    homeTypes: string[],
  ): { include: string[]; exclude: string[] } | undefined {
    const originParam = this.buildOriginParam(homeTypes);
    if (!originParam) return undefined;
    return { include: originParam.split(","), exclude: [] };
  }

  private combineIncludeExclude(
    ...values: unknown[]
  ): IncludeExcludeValue {
    const include: string[] = [];
    const exclude: string[] = [];
    for (const value of values) {
      if (!value || typeof value !== "object") continue;
      const entry = value as IncludeExcludeValue;
      if (Array.isArray(entry.include)) include.push(...entry.include);
      if (Array.isArray(entry.exclude)) exclude.push(...entry.exclude);
    }
    return { include, exclude };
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
    this.prefetchAccountRows();
    // Use the last known sign-in state so Home appears right away; the
    // session check still runs and corrects the tabs on the next visit.
    const known = await this.knownSignedIn();
    const sessionCheck = this.checkSignedIn();
    const user = known ?? (await sessionCheck.catch(() => false));
    if (known !== null) sessionCheck.catch(() => undefined);
    const feeds: HomePage["feeds"] = [
      {
        id: "home",
        title: "Home",
        content: { page: "home" },
      },
    ];

    if (user) {
      feeds.push({
        id: "bookmarks",
        title: "Bookmarks",
        content: { list: { key: "bookmarks" } },
      });
    }

    feeds.push(
      {
        id: "latest",
        title: "Latest",
        content: { list: { key: "latest_updates" } },
      },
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
    );

    return { feeds };
  }

  async getItemPage(key: string, page: number): Promise<ItemPageResponse> {
    if (key !== "home") {
      return { sections: [], isLastPage: true };
    }

    const settings = await this.getSettings();
    const originFilter = this.buildBrowseOriginFilter(settings.homeTypes);
    const browseRequest: SearchRequest = {
      sort: { key: "latest", ascending: false },
      filters: originFilter ? { origin: originFilter } : {},
    };

    if (page > 1) {
      const next = await this.getSearchResults(browseRequest, page);
      if (next.items.length === 0) {
        return { sections: [], isLastPage: true };
      }
      return {
        sections: [
          {
            id: `browse_all_${page}`,
            title: `More Titles · Page ${page}`,
            style: PageSectionStyle.GRID,
            items: next.items,
          },
        ],
        isLastPage: Boolean(next.isLastPage),
      };
    }

    const hideAdult = await this.shouldHideAdult(settings);
    const accountSections = await this.homeAccountSections(settings, hideAdult);

    const rangeSubtitle = HOME_RANGE_LABELS[settings.homeRange] ?? "This week";
    const hiddenGenresLower = new Set(
      settings.hiddenGenres.map((genre) => genre.toLowerCase()),
    );
    const genreItems: Item[] = POPULAR_GENRES.filter(
      (genre) => !hiddenGenresLower.has(genre.toLowerCase()),
    ).map((genre) => ({
      id: `genre:${genre}`,
      title: genre,
      rating: ContentRating.EVERYONE,
      destination: SearchDestination(
        { filters: { genres: { include: [genre], exclude: [] } } },
        genre,
      ),
    }));

    const sections: ItemPageResponse["sections"] = [
      ...accountSections,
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
      {
        id: "has_volumes",
        title: "Has Volumes",
        subtitle: "Series with volume uploads",
        style: PageSectionStyle.DEFAULT,
        destination: ItemListDestination(
          { key: "has_volumes" },
          "Has Volumes",
        ),
      },
    ];

    if (genreItems.length > 0) {
      sections.push({
        id: "popular_genres",
        title: "Popular Genres",
        style: PageSectionStyle.TAG_GRID,
        items: genreItems,
      });
    }

    sections.push({
      id: "browse_all_1",
      title: "Browse Latest",
      style: PageSectionStyle.GRID,
      destination: ItemListDestination(
        { key: "latest_updates" },
        "Latest Updates",
      ),
    });

    return {
      sections,
      isLastPage: false,
    };
  }

  async getPageSectionItems(
    sectionKey: string,
    _pageKey: string,
  ): Promise<Item[]> {
    const settings = await this.getSettings();

    if ((ACCOUNT_ROW_IDS as readonly string[]).includes(sectionKey)) {
      const hideAdult = await this.shouldHideAdult(settings);
      const items = await this.fetchAccountRowItems(settings, hideAdult);
      // Empty only if the row lost its titles since last time; it's left
      // out from the next launch on.
      return items[sectionKey as AccountRowId];
    }

    if (sectionKey === "browse_all_1") {
      const originFilter = this.buildBrowseOriginFilter(settings.homeTypes);
      const result = await this.getSearchResults(
        {
          sort: { key: "latest", ascending: false },
          filters: originFilter ? { origin: originFilter } : {},
        },
        1,
      );
      return result.items;
    }

    // Fetch library badges alongside the request instead of before it.
    const statusMapPromise = this.getStatusMap();
    const hideAdult = await this.shouldHideAdult(settings);
    const hiddenTags = getAllHiddenTags(settings);
    const hasGlobalTermFilters =
      settings.hiddenGenres.length > 0 || hiddenTags.length > 0;

    if (sectionKey === "has_volumes") {
      const params: Record<string, Primitive> = {
        sortBy: "latest",
        sortOrder: "desc",
        has_volumes: "1",
        lang: "all",
        limit: SECTION_LIMIT,
      };
      const origin = this.buildOriginParam(settings.homeTypes);
      if (origin) params.origin = origin;
      const genres = this.mergeIncludeExclude(undefined, settings.hiddenGenres);
      if (genres) params.genres = genres;
      const tags = this.mergeIncludeExclude(undefined, hiddenTags);
      if (tags) params.tags = tags;
      if (settings.bypassAccountFilters) params.filters = "off";
      if (hideAdult) params.hide_adult = "1";

      const data = await this.fetchSearchShared(params);
      const items = (data.manga_list ?? [])
        .map((entry) => parseMangaItem(entry, settings.titleLanguage))
        .filter((item) => !hideAdult || item.rating !== ContentRating.MATURE);
      return this.applyStatusBadges(items, await statusMapPromise);
    }

    // When global hidden genres/tags or account filter bypass are active,
    // query /api/search so MangaDot applies those rules on Home sections too.
    if (hasGlobalTermFilters || settings.bypassAccountFilters) {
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

      if (settings.bypassAccountFilters) params.filters = "off";
      if (hideAdult) params.hide_adult = "1";

      const data = await this.fetchSearchShared(params);
      const items = (data.manga_list ?? [])
        .map((entry) => parseMangaItem(entry, settings.titleLanguage))
        .filter((item) => !hideAdult || item.rating !== ContentRating.MATURE);
      return this.applyStatusBadges(items, await statusMapPromise);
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

    const items = (data.items ?? [])
      .map((entry) => parseMangaItem(entry, settings.titleLanguage))
      .filter((item) => !hideAdult || item.rating !== ContentRating.MATURE);
    return this.applyStatusBadges(items, await statusMapPromise);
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
    if (request.key === "for_you") {
      const settings = await this.getSettings();
      // Fetch library badges alongside the request instead of before it.
      const statusMapPromise = this.getStatusMap();
      const hideAdult = await this.shouldHideAdult(settings);
      const data = await this.fetchJson<MangaItemsResponse>(
        "/api/manga/for-you",
        {
          limit: 100,
          adult: hideAdult ? "0" : "both",
        },
      );
      const items = this.applyStatusBadges(
        (data.items ?? [])
          .filter((entry) => entry.id != null || entry.manga_id != null)
          .map((entry) => parseMangaItem(entry, settings.titleLanguage))
          .filter((item) => !hideAdult || item.rating !== ContentRating.MATURE),
        await statusMapPromise,
      );
      return { items, isLastPage: true };
    }

    const searchRequest: SearchRequest = {
      sort: request.sort,
      filters: {},
    };

    switch (request.key) {
      case "bookmarks":
        searchRequest.sort ??= { key: "latest", ascending: false };
        searchRequest.filters = { library: "in" };
        break;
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

  async getSearchScopes(): Promise<SearchScopes> {
    const user = await this.getSessionUser();
    return {
      defaultScopeId: "series",
      scopes: [
        { id: "series", title: "Series" },
        {
          id: "bookmarks",
          title: "Bookmarks",
          setupState: user
            ? { ready: true }
            : {
                ready: false,
                message:
                  "Sign in to MangaDot in Settings to browse your bookmarks.",
              },
        },
      ],
    };
  }

  async getSearchOptions(scopeId: string): Promise<SearchOptions> {
    const [filters, sortOptions] = await Promise.all([
      this.getSearchFilters(),
      this.getSortOptions(),
    ]);

    if (scopeId === "bookmarks") {
      const bookmarkStatusFilter = filters.find(
        (filter) => filter.id === "bookmark_status",
      );
      const rest = filters.filter(
        (filter) =>
          filter.id !== "library" && filter.id !== "bookmark_status",
      );
      return {
        filters: bookmarkStatusFilter ? [bookmarkStatusFilter, ...rest] : rest,
        sortOptions,
      };
    }

    return { filters, sortOptions };
  }

  async getSearchFilters(): Promise<SearchFilter[]> {
    const settings = await this.getSettings();
    const hideAdult = await this.shouldHideAdult(settings);

    const genreOptions = GENRE_NAMES.filter(
      (name) =>
        !DEMOGRAPHIC_SET.has(name) && (!hideAdult || !ADULT_GENRES.has(name)),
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
      SearchFilter(
        "demographics",
        "Demographics",
        SelectFilter(DEMOGRAPHIC_OPTIONS, true),
      ),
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
        "library",
        "MangaDot Library",
        PickerFilter(LIBRARY_FILTER_OPTIONS),
        "Requires signing in to MangaDot",
      ),
      SearchFilter(
        "bookmark_status",
        "Bookmark Status",
        PickerFilter(BOOKMARK_STATUS_OPTIONS),
        "Filter your MangaDot bookmarks by reading status",
      ),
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
      SearchFilter("year_min", "Min Year", TextFilter(), "e.g. 2015"),
      SearchFilter("year_max", "Max Year", TextFilter(), "e.g. 2026"),
      SearchFilter("longstrip", "Long Strip Only", ToggleFilter()),
      SearchFilter("author", "Author", TextFilter()),
      SearchFilter("artist", "Artist", TextFilter()),
    ];
  }

  private pickerValue(value: unknown): string | undefined {
    if (typeof value !== "string") return undefined;
    const trimmed = value.trim();
    if (!trimmed || trimmed === "any") return undefined;
    return trimmed;
  }

  private buildSearchParams(
    request: SearchRequest,
    settings: SourceSettings,
    hideAdult: boolean,
  ): Record<string, Primitive> {
    const query = request.query?.trim();
    const requestedSort = request.sort?.key;
    const sortBy =
      requestedSort && !(requestedSort === "relevance" && !query)
        ? requestedSort
        : query
          ? "relevance"
          : "latest";

    const params: Record<string, Primitive> = {
      sortBy,
      sortOrder: request.sort?.ascending ? "asc" : "desc",
      limit: PAGE_LIMIT,
    };

    if (query) {
      params.search = query;
    }

    const filters = (request.filters ?? {}) as Record<string, unknown>;

    const genres = this.mergeIncludeExclude(
      this.combineIncludeExclude(filters.demographics, filters.genres),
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

    const status = this.pickerValue(filters.status);
    if (status) {
      params.status = status;
    }

    const originValue = filters.origin as IncludeExcludeValue | undefined;
    if (originValue?.include?.length) {
      params.origin = originValue.include.join(",");
    }

    const explicitVolumes = this.pickerValue(filters.volumes);
    const volumesChoice =
      explicitVolumes ??
      (!query && settings.defaultVolumesFilter !== "any"
        ? settings.defaultVolumesFilter
        : undefined);
    if (volumesChoice === "with") {
      params.has_volumes = "1";
    } else if (volumesChoice === "without") {
      params.has_volumes = "0";
    }

    const scanlator = this.pickerValue(filters.scanlator);
    if (scanlator === "with") {
      params.has_scanlator = "1";
    } else if (scanlator === "without") {
      params.has_scanlator = "0";
    }

    const bookmarkStatus = this.pickerValue(filters.bookmark_status);
    const libraryFilter = this.pickerValue(filters.library);
    const wantsBookmarks =
      request.scopeId === "bookmarks" || Boolean(bookmarkStatus);
    if (wantsBookmarks) {
      params.library = "in";
    } else if (libraryFilter === "in" || libraryFilter === "out") {
      params.library = libraryFilter;
    }

    const langValue = filters.lang as IncludeExcludeValue | undefined;
    if (langValue?.include?.length) {
      params.lang = langValue.include.join(",");
    } else {
      params.lang = "all";
    }

    const minRating = this.pickerValue(filters.min_rating);
    if (minRating) {
      params.min_rating = minRating;
    }

    const minChapters = this.pickerValue(filters.min_chapters);
    if (minChapters) {
      params.min_chapters = minChapters;
    }

    if (typeof filters.year_min === "string") {
      const yearMin = filters.year_min.trim();
      if (/^\d{4}$/.test(yearMin)) params.year_min = yearMin;
    }

    if (typeof filters.year_max === "string") {
      const yearMax = filters.year_max.trim();
      if (/^\d{4}$/.test(yearMax)) params.year_max = yearMax;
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

    if (settings.bypassAccountFilters) {
      params.filters = "off";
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
    if (request.scopeId === "bookmarks") {
      const user = await this.getSessionUser();
      if (!user) {
        throw new Error(
          "Sign in to MangaDot in Settings to browse your bookmarks.",
        );
      }
    }

    const settings = await this.getSettings();
    // Fetch library badges alongside the request instead of before it.
    const statusMapPromise = this.getStatusMap();
    const hideAdult = await this.shouldHideAdult(settings);

    const filters = (request.filters ?? {}) as Record<string, unknown>;
    const bookmarkStatusValue = this.pickerValue(filters.bookmark_status);
    const targetBookmarkStatus = bookmarkStatusValue
      ? parseTrackStatus(bookmarkStatusValue)
      : undefined;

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

    const data = await this.fetchSearchShared(params);
    const nextCursor = data.pagination?.next_cursor;
    if (nextCursor) {
      this.storeCursor(`${fingerprint}::${page + 1}`, nextCursor);
    }

    let items = this.applyStatusBadges(
      (data.manga_list ?? [])
        .map((entry) => parseMangaItem(entry, settings.titleLanguage))
        .filter((item) => !hideAdult || item.rating !== ContentRating.MATURE),
      await statusMapPromise,
    );

    if (targetBookmarkStatus !== undefined) {
      items = items.filter((item) => item.trackStatus === targetBookmarkStatus);
    }

    const totalPages = data.pagination?.total_pages ?? page;
    const isLastPage =
      (data.manga_list ?? []).length === 0 ||
      (!nextCursor && page >= totalPages);

    return {
      items,
      isLastPage,
      total:
        targetBookmarkStatus === undefined
          ? data.pagination?.total_results
          : undefined,
    };
  }

  /**
   * `purpose: "progress"` uses a short TTL and refetches after progress writes;
   * `purpose: "content"` keeps using cached details across progress writes.
   */
  private async fetchMangaLoaderData(
    contentId: string,
    purpose: "content" | "progress" = "content",
  ): Promise<MangaDetailLoaderData> {
    const cached = this.detailCache.get(contentId);
    if (cached) {
      const age = Date.now() - cached.at;
      const fresh =
        purpose === "content"
          ? age < CONTENT_CACHE_TTL_MS
          : age < PROGRESS_CACHE_TTL_MS && !this.progressStale.has(contentId);
      if (fresh) return cached.data;
    }

    // A request started before the latest progress write can't satisfy a
    // progress read; content reads can share it.
    const inFlight = this.detailInFlight.get(contentId);
    if (
      inFlight &&
      !(purpose === "progress" && this.progressStale.has(contentId))
    ) {
      return inFlight;
    }

    // Anything that completes after this point reflects writes made so far.
    this.progressStale.delete(contentId);
    const request = (async (): Promise<MangaDetailLoaderData> => {
      const decoded = await this.fetchTurboRoute<{
        "pages/MangaDetailPage"?: { data?: MangaDetailLoaderData };
      }>(`/manga/${contentId}.data`, {
        _routes: "pages/MangaDetailPage",
      });

      const loaderData = decoded["pages/MangaDetailPage"]?.data;
      if (!loaderData) {
        throw new Error(
          `Unable to read MangaDot details for series ${contentId}.`,
        );
      }

      if (this.detailCache.size >= MAX_DETAIL_CACHE_SIZE) {
        const oldest = this.detailCache.keys().next().value;
        if (oldest !== undefined) this.detailCache.delete(oldest);
      }
      this.detailCache.set(contentId, { data: loaderData, at: Date.now() });
      return loaderData;
    })().finally(() => {
      if (this.detailInFlight.get(contentId) === request) {
        this.detailInFlight.delete(contentId);
      }
    });

    this.detailInFlight.set(contentId, request);
    return request;
  }

  async getContent(contentId: string): Promise<Content> {
    const settings = await this.getSettings();
    const [hideAdult, loaderData] = await Promise.all([
      this.shouldHideAdult(settings),
      this.fetchMangaLoaderData(contentId),
    ]);

    return parseMangaContent(loaderData, settings, hideAdult);
  }

  private storePageCount(uploadId: number, count: number | null | undefined): void {
    if (typeof count !== "number" || !Number.isFinite(count) || count <= 0) {
      return;
    }
    if (this.chapterPageCounts.size >= MAX_PAGE_COUNT_CACHE_SIZE) {
      const oldest = this.chapterPageCounts.keys().next().value;
      if (oldest !== undefined) this.chapterPageCounts.delete(oldest);
    }
    this.chapterPageCounts.set(uploadId, Math.floor(count));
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
    const list = Array.isArray(rows) ? rows : [];
    for (const row of list) {
      this.storePageCount(row.id, row.page_count);
    }
    return list;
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
    const list = Array.isArray(rows) ? rows : [];
    for (const row of list) {
      this.storePageCount(row.id, row.page_count);
    }
    return list;
  }

  async getChapters(contentId: string): Promise<Chapter[]> {
    const settings = await this.getSettings();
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

  private async markChapterOpened(
    mangaId: number,
    uploadId: number,
    source: string,
  ): Promise<void> {
    try {
      const [settings, user] = await Promise.all([
        this.getSettings(),
        this.getSessionUser(),
      ]);
      if (!user || !settings.syncReadingProgress) return;

      await this.client.put("/api/progress", {
        chapter_id: uploadId,
        manga_id: mangaId,
        source,
        current_page: 0,
        opened: 1,
        mode: "long-strip",
      });
      this.progressStale.add(String(mangaId));
    } catch {
      // Never interrupt reading on sync failure.
    }
  }

  async getChapterPages(
    contentId: string,
    chapterId: string,
  ): Promise<ChapterPage[]> {
    const { uploadId, segment } = parseChapterId(chapterId);
    const data = await this.fetchJson<UploadImagesResponse>(
      `/api/${segment}/${uploadId}/images`,
    );
    const pages = parseChapterPages(data.images ?? []);
    const numericId = Number(uploadId);
    const mangaId = data.manga?.id ?? Number(contentId);
    if (Number.isFinite(numericId) && numericId > 0) {
      this.storePageCount(numericId, pages.length);
      // Suwatte also calls this to preload the next chapter, so the view and
      // "opened" pings wait for the first page turn (see onPageRead).
      this.completedUploads.delete(numericId);
      this.openedUploads.delete(numericId);
      this.lastProgressSentAt.delete(numericId);
      if (Number.isFinite(mangaId) && mangaId > 0) {
        this.uploadMangaIds.set(numericId, mangaId);
      }
    }

    return pages;
  }

  async getContentProgress(id: string): Promise<ContentProgressData | null> {
    const user = await this.getSessionUser();
    if (!user) return null;

    try {
      const loader = await this.fetchMangaLoaderData(id, "progress");
      const status = parseTrackStatus(loader.listEntry?.status);
      const readChapters = parseCompletedChapters(
        loader.progressCompact?.chapter?.done,
      );
      const lastReadDate = parseTimestamp(loader.listEntry?.updated_at);

      if (status === undefined && readChapters.length === 0) {
        return null;
      }

      const data: ContentProgressData = {};
      if (status !== undefined) data.status = status;
      if (readChapters.length > 0) data.readChapters = readChapters;
      if (lastReadDate) data.lastReadDate = lastReadDate;
      return data;
    } catch {
      return null;
    }
  }

  async onChaptersMarked(
    id: string,
    chapters: number[],
    isRead: boolean,
  ): Promise<void> {
    const [settings, user] = await Promise.all([
      this.getSettings(),
      this.getSessionUser(),
    ]);
    if (!user || !settings.syncReadingProgress) return;
    // In Volumes Only mode, chapter numbers correspond to volume numbers rather
    // than MangaDot's chapter numbers; skip bulk chapter writes to avoid mismatches.
    if (settings.releaseMode === "volumes") return;

    const mangaId = Number(id);
    const numbers = chapters.filter((n) => Number.isFinite(n) && n >= 0);
    if (!Number.isFinite(mangaId) || numbers.length === 0) return;

    try {
      await this.client.post("/api/lists/progress/chapters", {
        manga_id: mangaId,
        numbers,
        read: isRead,
      });
      this.progressStale.add(id);
    } catch {
      // Never interrupt reading on sync failure.
    }
  }

  async onPageRead(
    contentId: string,
    chapterId: string,
    page: number,
  ): Promise<void> {
    const parsed = parseChapterId(chapterId);
    const uploadId = Number(parsed.uploadId);
    if (!Number.isFinite(uploadId) || uploadId <= 0) return;
    const mangaId = this.uploadMangaIds.get(uploadId) ?? Number(contentId);
    if (!Number.isFinite(mangaId)) return;

    // The first page turn is when the chapter is actually being read.
    const firstTurn = !this.openedUploads.has(uploadId);
    if (firstTurn) {
      this.openedUploads.add(uploadId);
      void this.client
        .post(`/api/manga/${uploadId}/view`, { type: "upload" })
        .catch(() => {});
    }

    const [settings, user] = await Promise.all([
      this.getSettings(),
      this.getSessionUser(),
    ]);
    if (!user || !settings.syncReadingProgress) return;

    if (firstTurn) {
      await this.markChapterOpened(mangaId, uploadId, parsed.source);
      this.lastProgressSentAt.set(uploadId, Date.now());
    }

    const currentPage = Math.max(0, Math.floor(page));
    const totalPages = this.chapterPageCounts.get(uploadId);
    const isCompleted =
      totalPages !== undefined && totalPages > 0 && currentPage >= totalPages
        ? 1
        : 0;

    if (isCompleted) {
      // Always sent, once per reading of the chapter.
      if (this.completedUploads.has(uploadId)) return;
      this.completedUploads.add(uploadId);
    } else {
      const lastSent = this.lastProgressSentAt.get(uploadId);
      if (
        lastSent !== undefined &&
        Date.now() - lastSent < PROGRESS_UPDATE_INTERVAL_MS
      ) {
        return;
      }
    }

    const payload: Record<string, number | string> = {
      chapter_id: uploadId,
      manga_id: mangaId,
      source: parsed.source,
      current_page: currentPage,
      is_completed: isCompleted,
      mode: "long-strip",
    };
    if (totalPages !== undefined) {
      payload.total_pages = totalPages;
    }

    try {
      await this.client.put("/api/progress", payload);
      this.lastProgressSentAt.set(uploadId, Date.now());
      this.progressStale.add(contentId);
    } catch {
      // Never interrupt reading on sync failure.
    }
  }

  async onChapterProgress(
    contentId: string,
    chapterId: string,
    progression: number,
  ): Promise<void> {
    if (progression < 0.95) return;

    const [settings, user] = await Promise.all([
      this.getSettings(),
      this.getSessionUser(),
    ]);
    if (!user || !settings.syncReadingProgress) return;

    const mangaId = Number(contentId);
    const parsed = parseChapterId(chapterId);
    const uploadId = Number(parsed.uploadId);
    if (!Number.isFinite(mangaId) || !Number.isFinite(uploadId)) return;
    if (this.completedUploads.has(uploadId)) return;
    this.completedUploads.add(uploadId);

    const totalPages = this.chapterPageCounts.get(uploadId);
    const payload: Record<string, number | string> = {
      chapter_id: uploadId,
      manga_id: mangaId,
      source: parsed.source,
      current_page: totalPages ?? 0,
      is_completed: 1,
      mode: "long-strip",
    };
    if (totalPages !== undefined) {
      payload.total_pages = totalPages;
    }

    try {
      await this.client.put("/api/progress", payload);
      this.progressStale.add(contentId);
    } catch {
      // Never interrupt reading on sync failure.
    }
  }

  async getSettingsPage(): Promise<UIForm> {
    const [settings, user] = await Promise.all([
      this.getSettings(true),
      this.getSessionUser(true),
    ]);
    return buildSettingsForm(settings, user);
  }

  async onFormSubmitted(_id: string, data: PopulatedForm): Promise<void> {
    await saveSettings(data);
    this.settingsCache = null;
    this.settingsInFlight = null;
    this.invalidateAccountCaches();
  }

  async onFormAction(
    _formId: string,
    actionId: string,
    _data: PopulatedForm,
  ): Promise<UIFormActionResult | void> {
    if (actionId === "refresh_account") {
      this.invalidateAccountCaches();
      const user = await this.getSessionUser(true);
      return {
        reload: true,
        message: user
          ? `Signed in as ${user.username}.`
          : "Not signed in (Guest).",
      };
    }
    if (actionId === "sign_out") {
      await this.clearAuthentication();
      return {
        reload: true,
        message: "Signed out of MangaDot.",
      };
    }
  }

  async clearAuthentication(): Promise<void> {
    try {
      await this.client.post("/api/auth/sign-out", {});
    } catch {
      // Clear local caches even if the session was already expired.
    }
    this.invalidateAccountCaches();
  }

  async handleURL(url: string): Promise<Destination | null> {
    const mangaMatch = url.match(/mangadot\.(?:net|to)\/manga\/(\d+)/i);
    if (mangaMatch) {
      return ContentDestination(mangaMatch[1]);
    }

    const releaseMatch = url.match(
      /mangadot\.(?:net|to)\/(chapter|volume)\/(\d+)/i,
    );
    if (!releaseMatch) return null;

    const kind = releaseMatch[1].toLowerCase();
    const uploadId = releaseMatch[2];
    let source = "user";
    if (kind === "chapter") {
      const sourceMatch = url.match(/[?&]source=([^&#]+)/i);
      if (sourceMatch) {
        source = decodeURIComponent(sourceMatch[1]);
      }
    }

    const segment = source === "user" ? "uploads" : "chapters";
    try {
      const data = await this.fetchJson<UploadImagesResponse>(
        `/api/${segment}/${uploadId}/images`,
      );
      const mangaId = data.manga?.id;
      return mangaId ? ContentDestination(String(mangaId)) : null;
    } catch {
      return null;
    }
  }
}
