import {
  UIPicker,
  UISelect,
  UIToggle,
  type IncludeExclude,
  type PopulatedForm,
  type UIForm,
} from "@suwatte/toolchain/types";
import { HOME_TYPE_OPTIONS, LANGUAGE_OPTIONS } from "./constants.js";

export type ReleaseMode = "both" | "chapters" | "volumes";
export type TitleLanguage = "en" | "romanized" | "native";
export type HomeRange = "daily" | "weekly" | "monthly";
export type DefaultVolumesFilter = "any" | "with" | "without";

export interface SourceSettings {
  releaseMode: ReleaseMode;
  volumeFallback: boolean;
  chapterLanguages: string[];
  showPageCount: boolean;
  titleLanguage: TitleLanguage;
  homeRange: HomeRange;
  homeTypes: string[];
  defaultVolumesFilter: DefaultVolumesFilter;
}

export const SETTING_KEYS = {
  releaseMode: "release_mode",
  volumeFallback: "volume_fallback",
  chapterLanguages: "chapter_languages",
  showPageCount: "show_page_count",
  titleLanguage: "title_language",
  homeRange: "home_range",
  homeTypes: "home_types",
  defaultVolumesFilter: "default_volumes_filter",
} as const;

const ALL_HOME_TYPES = HOME_TYPE_OPTIONS.map((option) => option.id);

export const DEFAULT_SETTINGS: SourceSettings = {
  releaseMode: "both",
  volumeFallback: true,
  chapterLanguages: ["en"],
  showPageCount: true,
  titleLanguage: "en",
  homeRange: "weekly",
  homeTypes: ALL_HOME_TYPES,
  defaultVolumesFilter: "any",
};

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

export async function readSettings(): Promise<SourceSettings> {
  if (typeof ObjectStore === "undefined") {
    return { ...DEFAULT_SETTINGS };
  }

  const [
    releaseMode,
    volumeFallback,
    chapterLanguages,
    showPageCount,
    titleLanguage,
    homeRange,
    homeTypes,
    defaultVolumesFilter,
  ] = await Promise.all([
    ObjectStore.string(SETTING_KEYS.releaseMode).catch(() => null),
    ObjectStore.boolean(SETTING_KEYS.volumeFallback).catch(() => null),
    ObjectStore.get(SETTING_KEYS.chapterLanguages).catch(() => null),
    ObjectStore.boolean(SETTING_KEYS.showPageCount).catch(() => null),
    ObjectStore.string(SETTING_KEYS.titleLanguage).catch(() => null),
    ObjectStore.string(SETTING_KEYS.homeRange).catch(() => null),
    ObjectStore.get(SETTING_KEYS.homeTypes).catch(() => null),
    ObjectStore.string(SETTING_KEYS.defaultVolumesFilter).catch(() => null),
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
    titleLanguage:
      titleLanguage === "romanized" ||
      titleLanguage === "native" ||
      titleLanguage === "en"
        ? titleLanguage
        : DEFAULT_SETTINGS.titleLanguage,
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
  };
}

export async function saveSettings(data: PopulatedForm): Promise<void> {
  if (typeof ObjectStore === "undefined") {
    return;
  }

  const entries = Object.entries(data);
  await Promise.all(
    entries.map(async ([key, value]) => {
      if (value === undefined || value === null) return;

      if (
        key === SETTING_KEYS.chapterLanguages ||
        key === SETTING_KEYS.homeTypes
      ) {
        const list = asStringArray(value, []);
        await ObjectStore.set(key, list);
        return;
      }

      await ObjectStore.set(key, value);
    }),
  );
}

export function buildSettingsForm(current: SourceSettings): UIForm {
  return {
    sections: [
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
