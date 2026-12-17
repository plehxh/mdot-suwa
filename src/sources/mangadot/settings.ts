import {
  appSupports,
  UIButton,
  UIPicker,
  UISelect,
  UIText,
  UITextField,
  UIToggle,
  UIWebViewButton,
  type IncludeExclude,
  type PopulatedForm,
  type UIForm,
  type UIView,
} from "@suwatte/toolchain/types";
import type { SessionUser } from "./account.js";
import {
  BASE_URL,
  DEFAULT_PREFERRED_SCANLATORS,
  GENRE_NAMES,
  HOME_TYPE_OPTIONS,
  LANGUAGE_OPTIONS,
  POPULAR_TAGS,
} from "./constants.js";

export type ReleaseMode = "both" | "chapters" | "volumes";
export type TitleLanguage = "en" | "romanized" | "native";
export type HomeRange = "daily" | "weekly" | "monthly";
export type DefaultVolumesFilter = "any" | "with" | "without";
export type AdultMode = "follow" | "all" | "safe";

export interface SourceSettings {
  releaseMode: ReleaseMode;
  volumeFallback: boolean;
  chapterLanguages: string[];
  showPageCount: boolean;
  deduplicateChapters: boolean;
  preferredScanlators: string;
  titleLanguage: TitleLanguage;
  adultMode: AdultMode;
  hiddenGenres: string[];
  hiddenTags: string[];
  customHiddenTags: string;
  homeRange: HomeRange;
  homeTypes: string[];
  defaultVolumesFilter: DefaultVolumesFilter;
  bypassAccountFilters: boolean;
  syncReadingProgress: boolean;
}

export const SETTING_KEYS = {
  releaseMode: "release_mode",
  volumeFallback: "volume_fallback",
  chapterLanguages: "chapter_languages",
  showPageCount: "show_page_count",
  deduplicateChapters: "deduplicate_chapters",
  preferredScanlators: "preferred_scanlators",
  titleLanguage: "title_language",
  adultMode: "adult_mode",
  hiddenGenres: "hidden_genres",
  hiddenTags: "hidden_tags",
  customHiddenTags: "custom_hidden_tags",
  homeRange: "home_range",
  homeTypes: "home_types",
  defaultVolumesFilter: "default_volumes_filter",
  bypassAccountFilters: "bypass_account_filters",
  syncReadingProgress: "sync_reading_progress",
} as const;

const ALL_HOME_TYPES = HOME_TYPE_OPTIONS.map((option) => option.id);

export const DEFAULT_SETTINGS: SourceSettings = {
  releaseMode: "both",
  volumeFallback: true,
  chapterLanguages: ["en"],
  showPageCount: true,
  deduplicateChapters: false,
  preferredScanlators: DEFAULT_PREFERRED_SCANLATORS,
  titleLanguage: "en",
  adultMode: "follow",
  hiddenGenres: [],
  hiddenTags: [],
  customHiddenTags: "",
  homeRange: "weekly",
  homeTypes: ALL_HOME_TYPES,
  defaultVolumesFilter: "any",
  bypassAccountFilters: false,
  syncReadingProgress: true,
};

const MULTI_SELECT_KEYS = new Set<string>([
  SETTING_KEYS.chapterLanguages,
  SETTING_KEYS.homeTypes,
  SETTING_KEYS.hiddenGenres,
  SETTING_KEYS.hiddenTags,
]);

function isIncludeExclude(value: unknown): value is IncludeExclude {
  return (
    typeof value === "object" &&
    value !== null &&
    Array.isArray((value as IncludeExclude).include)
  );
}

function asStringArray(value: unknown, fallback: string[]): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string");
  }
  if (isIncludeExclude(value)) {
    return value.include.filter(
      (item): item is string => typeof item === "string",
    );
  }
  return fallback;
}

export function parseCommaList(input: string): string[] {
  return input
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function getAllHiddenTags(settings: SourceSettings): string[] {
  const combined = new Set<string>(settings.hiddenTags);
  for (const raw of parseCommaList(settings.customHiddenTags)) {
    const cleaned = raw.startsWith("-") ? raw.slice(1).trim() : raw;
    if (cleaned) combined.add(cleaned);
  }
  return Array.from(combined);
}

export async function readSettings(): Promise<SourceSettings> {
  if (typeof ObjectStore === "undefined") {
    return { ...DEFAULT_SETTINGS };
  }

  const [
    releaseMode,
    volumeFallback,
    chapterLanguages,
    showPageCount,
    deduplicateChapters,
    preferredScanlators,
    titleLanguage,
    adultMode,
    hiddenGenres,
    hiddenTags,
    customHiddenTags,
    homeRange,
    homeTypes,
    defaultVolumesFilter,
    bypassAccountFilters,
    syncReadingProgress,
  ] = await Promise.all([
    ObjectStore.string(SETTING_KEYS.releaseMode).catch(() => null),
    ObjectStore.boolean(SETTING_KEYS.volumeFallback).catch(() => null),
    ObjectStore.get(SETTING_KEYS.chapterLanguages).catch(() => null),
    ObjectStore.boolean(SETTING_KEYS.showPageCount).catch(() => null),
    ObjectStore.boolean(SETTING_KEYS.deduplicateChapters).catch(() => null),
    ObjectStore.string(SETTING_KEYS.preferredScanlators).catch(() => null),
    ObjectStore.string(SETTING_KEYS.titleLanguage).catch(() => null),
    ObjectStore.string(SETTING_KEYS.adultMode).catch(() => null),
    ObjectStore.get(SETTING_KEYS.hiddenGenres).catch(() => null),
    ObjectStore.get(SETTING_KEYS.hiddenTags).catch(() => null),
    ObjectStore.string(SETTING_KEYS.customHiddenTags).catch(() => null),
    ObjectStore.string(SETTING_KEYS.homeRange).catch(() => null),
    ObjectStore.get(SETTING_KEYS.homeTypes).catch(() => null),
    ObjectStore.string(SETTING_KEYS.defaultVolumesFilter).catch(() => null),
    ObjectStore.boolean(SETTING_KEYS.bypassAccountFilters).catch(() => null),
    ObjectStore.boolean(SETTING_KEYS.syncReadingProgress).catch(() => null),
  ]);

  const parsedHomeTypes = asStringArray(homeTypes, DEFAULT_SETTINGS.homeTypes);

  return {
    releaseMode:
      releaseMode === "chapters" ||
      releaseMode === "volumes" ||
      releaseMode === "both"
        ? releaseMode
        : DEFAULT_SETTINGS.releaseMode,
    volumeFallback: volumeFallback ?? DEFAULT_SETTINGS.volumeFallback,
    chapterLanguages:
      chapterLanguages === null
        ? DEFAULT_SETTINGS.chapterLanguages
        : asStringArray(chapterLanguages, DEFAULT_SETTINGS.chapterLanguages),
    showPageCount: showPageCount ?? DEFAULT_SETTINGS.showPageCount,
    deduplicateChapters:
      deduplicateChapters ?? DEFAULT_SETTINGS.deduplicateChapters,
    preferredScanlators:
      preferredScanlators ?? DEFAULT_SETTINGS.preferredScanlators,
    titleLanguage:
      titleLanguage === "romanized" ||
      titleLanguage === "native" ||
      titleLanguage === "en"
        ? titleLanguage
        : DEFAULT_SETTINGS.titleLanguage,
    adultMode:
      adultMode === "all" || adultMode === "safe" || adultMode === "follow"
        ? adultMode
        : DEFAULT_SETTINGS.adultMode,
    hiddenGenres:
      hiddenGenres === null
        ? DEFAULT_SETTINGS.hiddenGenres
        : asStringArray(hiddenGenres, []),
    hiddenTags:
      hiddenTags === null
        ? DEFAULT_SETTINGS.hiddenTags
        : asStringArray(hiddenTags, []),
    customHiddenTags: customHiddenTags ?? DEFAULT_SETTINGS.customHiddenTags,
    homeRange:
      homeRange === "daily" ||
      homeRange === "weekly" ||
      homeRange === "monthly"
        ? homeRange
        : DEFAULT_SETTINGS.homeRange,
    homeTypes:
      parsedHomeTypes.length > 0 ? parsedHomeTypes : DEFAULT_SETTINGS.homeTypes,
    defaultVolumesFilter:
      defaultVolumesFilter === "with" ||
      defaultVolumesFilter === "without" ||
      defaultVolumesFilter === "any"
        ? defaultVolumesFilter
        : DEFAULT_SETTINGS.defaultVolumesFilter,
    bypassAccountFilters:
      bypassAccountFilters ?? DEFAULT_SETTINGS.bypassAccountFilters,
    syncReadingProgress:
      syncReadingProgress ?? DEFAULT_SETTINGS.syncReadingProgress,
  };
}

export async function saveSettings(data: PopulatedForm): Promise<void> {
  if (typeof ObjectStore === "undefined") {
    return;
  }

  await Promise.all(
    Object.entries(data).map(async ([key, value]) => {
      if (value === undefined || value === null) return;

      if (MULTI_SELECT_KEYS.has(key)) {
        const list = asStringArray(value, []);
        await ObjectStore.set(key, list);
        return;
      }

      await ObjectStore.set(key, value);
    }),
  );
}

export async function buildSettingsForm(
  current: SourceSettings,
  user: SessionUser | null,
): Promise<UIForm> {
  const genreOptions = GENRE_NAMES.map((name) => ({ id: name, title: name }));
  const tagOptions = POPULAR_TAGS.map((tag) => ({
    id: tag.name,
    title: tag.name,
  }));

  const [supportsText, supportsButton] = await Promise.all([
    appSupports("formText"),
    appSupports("formButton"),
  ]);

  const accountViews: UIView[] = [];
  if (supportsText) {
    accountViews.push(
      UIText({
        id: "account_status",
        title: "Account",
        text: user ? `Signed in as ${user.username}` : "Guest (not signed in)",
      }),
    );
  }

  accountViews.push(
    UIWebViewButton({
      title: user ? "Open MangaDot Account" : "Sign in to MangaDot",
      url: { url: `${BASE_URL}/login` },
    }),
  );

  if (supportsButton) {
    accountViews.push(
      UIButton({
        id: "refresh_account",
        title: "Refresh Account Status",
      }),
    );
  }

  if (user && supportsButton) {
    accountViews.push(
      UIButton({
        id: "sign_out",
        title: "Sign Out",
        role: "destructive",
        confirmation: "Sign out of your MangaDot account?",
      }),
    );
  }

  accountViews.push(
    UIToggle({
      id: SETTING_KEYS.bypassAccountFilters,
      title: "Bypass MangaDot Account Filters",
      subtitle:
        "Ignore hidden genres and tags from your MangaDot account on Search.",
      currentValue: current.bypassAccountFilters,
      defaultValue: DEFAULT_SETTINGS.bypassAccountFilters,
    }),
    UIToggle({
      id: SETTING_KEYS.syncReadingProgress,
      title: "Sync Reading Progress",
      subtitle:
        "Send read chapters and page progress back to your MangaDot account.",
      currentValue: current.syncReadingProgress,
      defaultValue: DEFAULT_SETTINGS.syncReadingProgress,
    }),
  );

  const filteringFooter = !user
    ? "Adult Mode shows all content (SFW and 18+ together). Hidden genres and tags apply across Home, Feeds, and Search unless explicitly searched."
    : current.bypassAccountFilters
      ? "Adult Mode shows all content (SFW and 18+ together). MangaDot account filters are bypassed — only the filters above apply across Home, Feeds, and Search."
      : "Adult Mode shows all content (SFW and 18+ together). Your MangaDot account filters also apply automatically alongside these — enable Bypass MangaDot Account Filters under Account to ignore them.";

  return {
    sections: [
      {
        header: "Account",
        footer:
          "Optional. Sign in via WebView (supports 2FA) to unlock For You, Bookmark Updates, Continue Reading, library badges, and progress sync.",
        views: accountViews,
      },
      {
        header: "Chapters & Volumes",
        footer:
          "Leave Chapter Languages empty to show uploads in every language.",
        views: [
          UIPicker({
            id: SETTING_KEYS.releaseMode,
            title: "Release Display Mode",
            currentValue: current.releaseMode,
            defaultValue: DEFAULT_SETTINGS.releaseMode,
            options: [
              { id: "both", title: "Chapters & Volumes" },
              { id: "chapters", title: "Chapters Only" },
              { id: "volumes", title: "Volumes Only" },
            ],
          }),
          UIToggle({
            id: SETTING_KEYS.volumeFallback,
            title: "Fallback to Chapters",
            subtitle:
              "In Volumes Only mode, show chapters when a series has no volumes.",
            currentValue: current.volumeFallback,
            defaultValue: DEFAULT_SETTINGS.volumeFallback,
          }),
          UISelect({
            id: SETTING_KEYS.chapterLanguages,
            title: "Chapter & Volume Languages",
            currentValue: {
              include: current.chapterLanguages,
              exclude: [],
            },
            defaultValue: {
              include: DEFAULT_SETTINGS.chapterLanguages,
              exclude: [],
            },
            options: LANGUAGE_OPTIONS,
            exclude: false,
          }),
          UIToggle({
            id: SETTING_KEYS.showPageCount,
            title: "Show Page Count",
            subtitle: "Append page counts to chapter and volume titles.",
            currentValue: current.showPageCount,
            defaultValue: DEFAULT_SETTINGS.showPageCount,
          }),
          UIToggle({
            id: SETTING_KEYS.deduplicateChapters,
            title: "Deduplicate Chapters",
            subtitle:
              "Keep one version per chapter, preferring scanlators listed below.",
            currentValue: current.deduplicateChapters,
            defaultValue: DEFAULT_SETTINGS.deduplicateChapters,
          }),
          UITextField({
            id: SETTING_KEYS.preferredScanlators,
            title: "Preferred Scanlators",
            subtitle: "Comma-separated priority order (first match wins).",
            placeholder: "VIZ Media, MANGA Plus, Official...",
            currentValue: current.preferredScanlators,
            defaultValue: DEFAULT_SETTINGS.preferredScanlators,
          }),
        ],
      },
      {
        header: "Content Filtering",
        footer: filteringFooter,
        views: [
          UIPicker({
            id: SETTING_KEYS.adultMode,
            title: "Adult Mode",
            subtitle:
              "Choose whether 18+ titles are included alongside regular series.",
            currentValue: current.adultMode,
            defaultValue: DEFAULT_SETTINGS.adultMode,
            options: [
              { id: "follow", title: "Follow Safe Mode" },
              { id: "all", title: "All Content (18+)" },
              { id: "safe", title: "Safe Only" },
            ],
          }),
          UISelect({
            id: SETTING_KEYS.hiddenGenres,
            title: "Hidden Genres",
            currentValue: {
              include: current.hiddenGenres,
              exclude: [],
            },
            defaultValue: {
              include: [],
              exclude: [],
            },
            options: genreOptions,
            exclude: false,
          }),
          UISelect({
            id: SETTING_KEYS.hiddenTags,
            title: "Hidden Tags",
            currentValue: {
              include: current.hiddenTags,
              exclude: [],
            },
            defaultValue: {
              include: [],
              exclude: [],
            },
            options: tagOptions,
            exclude: false,
          }),
          UITextField({
            id: SETTING_KEYS.customHiddenTags,
            title: "Custom Hidden Tags",
            subtitle: "Comma-separated tag names to hide from MangaDot.",
            placeholder: "e.g. Netorare, Gore",
            currentValue: current.customHiddenTags,
            defaultValue: DEFAULT_SETTINGS.customHiddenTags,
          }),
        ],
      },
      {
        header: "Display",
        views: [
          UIPicker({
            id: SETTING_KEYS.titleLanguage,
            title: "Title Language",
            currentValue: current.titleLanguage,
            defaultValue: DEFAULT_SETTINGS.titleLanguage,
            options: [
              { id: "en", title: "English" },
              { id: "romanized", title: "Romanized" },
              { id: "native", title: "Native" },
            ],
          }),
        ],
      },
      {
        header: "Home & Browse",
        views: [
          UIPicker({
            id: SETTING_KEYS.homeRange,
            title: "Home Time Range",
            currentValue: current.homeRange,
            defaultValue: DEFAULT_SETTINGS.homeRange,
            options: [
              { id: "daily", title: "Day" },
              { id: "weekly", title: "Week" },
              { id: "monthly", title: "Month" },
            ],
          }),
          UISelect({
            id: SETTING_KEYS.homeTypes,
            title: "Home Content Types",
            currentValue: {
              include: current.homeTypes,
              exclude: [],
            },
            defaultValue: {
              include: DEFAULT_SETTINGS.homeTypes,
              exclude: [],
            },
            options: HOME_TYPE_OPTIONS,
            exclude: false,
          }),
          UIPicker({
            id: SETTING_KEYS.defaultVolumesFilter,
            title: "Default Browse Volume Filter",
            currentValue: current.defaultVolumesFilter,
            defaultValue: DEFAULT_SETTINGS.defaultVolumesFilter,
            options: [
              { id: "any", title: "All" },
              { id: "with", title: "Has Volumes" },
              { id: "without", title: "No Volumes" },
            ],
          }),
        ],
      },
    ],
  };
}
