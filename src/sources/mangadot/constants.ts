import type { LabeledOption } from "@suwatte/toolchain/types";

export const MIRRORS = {
  net: "https://mangadot.net",
  to: "https://mangadot.to",
} as const;
export type Mirror = keyof typeof MIRRORS;
export const MIRROR_HOSTS = ["mangadot.net", "mangadot.to"];

/**
 * Origin of the selected mirror. Reassigned by setMirror when settings load;
 * imports see the current value.
 */
export let BASE_URL: string = MIRRORS.net;

export function setMirror(mirror: Mirror): void {
  BASE_URL = MIRRORS[mirror] ?? MIRRORS.net;
}

/** "https://mangadot.to/x" → "mangadot.to" (Suwatte has no URL class). */
export function hostOf(url: string): string {
  return url.replace(/^[a-z]+:\/\//i, "").split(/[/?#]/)[0];
}

/** Points a mangadot.net/.to URL at the selected mirror; other URLs unchanged. */
export function toMirrorUrl(url: string): string {
  return url.replace(
    /^https:\/\/(?:www\.)?mangadot\.(?:net|to)(?=[/?#]|$)/i,
    BASE_URL,
  );
}
export const PAGE_LIMIT = 56;
export const SECTION_LIMIT = 20;

export const SUPPORTED_LANGUAGES = [
  "en",
  "id",
  "pt-BR",
  "es-419",
  "pl",
  "fr",
  "es",
  "vi",
  "ru",
  "it",
  "ko",
  "tr",
  "th",
  "de",
  "zh",
];

export const LANGUAGE_OPTIONS: LabeledOption[] = [
  { id: "en", title: "English" },
  { id: "id", title: "Indonesian" },
  { id: "pt-br", title: "Portuguese (BR)" },
  { id: "es-la", title: "Spanish (LatAm)" },
  { id: "pl", title: "Polish" },
  { id: "fr", title: "French" },
  { id: "es", title: "Spanish" },
  { id: "vi", title: "Vietnamese" },
  { id: "ru", title: "Russian" },
  { id: "it", title: "Italian" },
  { id: "ko", title: "Korean" },
  { id: "tr", title: "Turkish" },
  { id: "th", title: "Thai" },
  { id: "de", title: "German" },
  { id: "zh", title: "Chinese" },
  { id: "zh-hk", title: "Chinese (HK)" },
  { id: "ja", title: "Japanese" },
  { id: "ar", title: "Arabic" },
  { id: "tl", title: "Filipino" },
  { id: "uk", title: "Ukrainian" },
];

export const LANGUAGE_BCP47_MAP: Record<string, string> = {
  "pt-br": "pt-BR",
  "es-la": "es-419",
  "zh-hk": "zh-HK",
};

export const SORT_OPTIONS: LabeledOption[] = [
  { id: "relevance", title: "Relevance" },
  { id: "latest", title: "Latest" },
  { id: "tracked", title: "Most Tracked" },
  { id: "views", title: "Most Viewed" },
  { id: "rating", title: "Top Rated" },
  { id: "chapters", title: "Chapters" },
  { id: "alphabetical", title: "A - Z" },
];

export const ORIGIN_OPTIONS: LabeledOption[] = [
  { id: "JP", title: "Manga (JP)" },
  { id: "KR", title: "Manhwa (KR)" },
  { id: "CN", title: "Manhua (CN)" },
  { id: "EN", title: "OEL (EN)" },
  { id: "ONESHOT", title: "One Shot" },
];

export const HOME_TYPE_OPTIONS: LabeledOption[] = [
  { id: "manga", title: "Manga" },
  { id: "manhwa", title: "Manhwa" },
  { id: "manhua", title: "Manhua" },
  { id: "oel", title: "OEL" },
];

export const HOME_TYPE_ORIGINS: Record<string, string[]> = {
  manga: ["JP"],
  manhwa: ["KR"],
  manhua: ["CN", "TW"],
  oel: ["EN"],
};

export const HOME_RANGE_LABELS: Record<string, string> = {
  daily: "Today",
  weekly: "This week",
  monthly: "This month",
};

export const POPULAR_GENRES: string[] = [
  "Action",
  "Adventure",
  "Comedy",
  "Drama",
  "Fantasy",
  "Horror",
  "Mystery",
  "Romance",
  "Sci-Fi",
  "Slice of Life",
  "Sports",
  "Supernatural",
];

export const STATUS_OPTIONS: LabeledOption[] = [
  { id: "any", title: "Any" },
  { id: "Ongoing", title: "Ongoing" },
  { id: "Completed", title: "Completed" },
  { id: "Hiatus", title: "Hiatus" },
  { id: "Cancelled", title: "Cancelled" },
];

export const CONTENT_RATING_OPTIONS: LabeledOption[] = [
  { id: "safe", title: "Safe" },
  { id: "suggestive", title: "Suggestive" },
  { id: "erotica", title: "Erotica" },
  { id: "pornographic", title: "Pornographic" },
];

export const VOLUME_FILTER_OPTIONS: LabeledOption[] = [
  { id: "any", title: "Any" },
  { id: "with", title: "Has Volumes" },
  { id: "without", title: "No Volumes" },
];

export const SCANLATOR_OPTIONS: LabeledOption[] = [
  { id: "any", title: "Any" },
  { id: "with", title: "Has Scanlator Group" },
  { id: "without", title: "No Scanlator Group" },
];

export const LIBRARY_FILTER_OPTIONS: LabeledOption[] = [
  { id: "any", title: "Any" },
  { id: "in", title: "In Library" },
  { id: "out", title: "Not in Library" },
];

export const BOOKMARK_STATUS_OPTIONS: LabeledOption[] = [
  { id: "any", title: "Any" },
  { id: "reading", title: "Reading" },
  { id: "planning", title: "Planning" },
  { id: "completed", title: "Completed" },
  { id: "paused", title: "Paused" },
  { id: "dropped", title: "Dropped" },
];

export const MIN_RATING_OPTIONS: LabeledOption[] = [
  { id: "any", title: "Any" },
  { id: "1", title: "1+" },
  { id: "2", title: "2+" },
  { id: "3", title: "3+" },
  { id: "4", title: "4+" },
  { id: "5", title: "5+" },
  { id: "6", title: "6+" },
  { id: "7", title: "7+" },
  { id: "8", title: "8+" },
  { id: "9", title: "9+" },
];

export const DEMOGRAPHIC_NAMES: string[] = [
  "Shounen",
  "Seinen",
  "Shoujo",
  "Josei",
];

export const DEMOGRAPHIC_SET = new Set(DEMOGRAPHIC_NAMES);

export const DEMOGRAPHIC_OPTIONS: LabeledOption[] = DEMOGRAPHIC_NAMES.map(
  (name) => ({ id: name, title: name }),
);

export const MIN_CHAPTERS_OPTIONS: LabeledOption[] = [
  { id: "any", title: "Any" },
  { id: "10", title: "10+" },
  { id: "25", title: "25+" },
  { id: "50", title: "50+" },
  { id: "100", title: "100+" },
];

export const ADULT_GENRES = new Set([
  "Adult",
  "Hentai",
  "Smut",
  "Erotica",
  "Mature",
  "Lolicon",
  "Shotacon",
  "Loli",
  "Shota",
  "Uncensored",
  "Incest",
  "Femdom",
  "MILF",
  "BDSM",
  "Futanari",
  "Yaoi",
]);

export const GENRE_NAMES: string[] = [
  "Romance",
  "Drama",
  "Comedy",
  "Fantasy",
  "Slice of Life",
  "Action",
  "Adult",
  "School Life",
  "Supernatural",
  "Shounen",
  "Seinen",
  "Shoujo",
  "Hentai",
  "Adventure",
  "Yaoi",
  "Doujinshi",
  "Smut",
  "Boys Love",
  "Mature",
  "Erotica",
  "Josei",
  "Ecchi",
  "Mystery",
  "Psychological",
  "Sci-Fi",
  "Historical",
  "Harem",
  "Girls Love",
  "Horror",
  "Tragedy",
  "Shounen Ai",
  "One Shot",
  "Yuri",
  "Martial Arts",
  "Gender Bender",
  "Shoujo Ai",
  "Sports",
  "Thriller",
  "Lolicon",
  "Shotacon",
  "Loli",
  "Magic",
  "Mecha",
  "Music",
  "Monsters",
  "Cooking",
  "Crossdressing",
  "Demons",
  "Gyaru",
  "Monster Girls",
  "Uncensored",
  "Shota",
  "Award Winning",
  "Isekai",
  "Manga",
  "Incest",
  "Femdom",
  "Mahou Shoujo",
  "Female Protagonist",
  "Video Games",
  "Delinquents",
  "Animals",
  "Office Worker",
  "Genderswap",
  "Reincarnation",
  "Military",
  "Survival",
  "Ghosts",
  "Crime",
  "Philosophical",
  "Aliens",
  "Post-Apocalyptic",
  "Vampires",
  "Playboy",
  "Superhero",
  "MILF",
  "Gore",
  "Police",
  "Time Travel",
  "Anthology",
  "Mafia",
  "Villainess",
  "Zombies",
  "Ninja",
  "BDSM",
  "Avant Garde",
  "Office Romance",
  "Samurai",
  "Reverse Harem",
  "Royalty",
  "Virtual Reality",
  "Revenge",
  "Medical",
  "Bully",
  "Webtoon",
  "Futanari",
  "Manhwa",
  "Wuxia",
  "Traditional Games",
  "Comic",
  "Difficult Childhood",
  "Acting",
  "Business",
  "Regression",
  "Nobility",
  "Idol",
  "Academy",
  "Hunters",
  "System",
  "Medieval Era",
  "Politics",
  "War",
  "Overpowered",
  "Child Abuse",
  "Child Neglect",
  "Cultivation",
  "Murim",
  "Manhua",
  "Myth",
  "Necromancer",
  "Otome",
];

export const POPULAR_TAGS: Array<{ name: string; adult: boolean }> = [
  { name: "School", adult: false },
  { name: "Full Color", adult: false },
  { name: "Web Comic", adult: false },
  { name: "Longstrip", adult: false },
  { name: "Female Lead", adult: false },
  { name: "School Life", adult: false },
  { name: "Male Lead", adult: false },
  { name: "Male Protagonist", adult: false },
  { name: "Shounen", adult: false },
  { name: "Seinen", adult: false },
  { name: "Female Protagonist", adult: false },
  { name: "Shoujo", adult: false },
  { name: "Manhwa", adult: false },
  { name: "Heterosexual", adult: false },
  { name: "Yaoi", adult: true },
  { name: "Josei", adult: false },
  { name: "Nudity", adult: true },
  { name: "Erotica", adult: true },
  { name: "Ecchi", adult: false },
  { name: "Doujinshi", adult: false },
  { name: "Based on a Web Novel", adult: false },
  { name: "Big Breasts", adult: false },
  { name: "Magic", adult: false },
  { name: "Primarily Adult Cast", adult: false },
  { name: "Mature", adult: false },
  { name: "High School", adult: false },
  { name: "Manhua", adult: false },
  { name: "Isekai", adult: false },
  { name: "Age Gap", adult: false },
  { name: "One Shot", adult: false },
  { name: "Based on a Novel", adult: false },
  { name: "Harem", adult: false },
  { name: "Japan", adult: false },
  { name: "Yuri", adult: false },
  { name: "Childhood Friends", adult: false },
  { name: "Collection of Stories", adult: false },
  { name: "Shounen Ai", adult: false },
  { name: "21st century", adult: false },
  { name: "Oral Intercourse", adult: true },
  { name: "Based on a Light Novel", adult: false },
  { name: "Royalty", adult: false },
  { name: "Flashbacks", adult: false },
  { name: "Love Triangle", adult: false },
  { name: "Anthology", adult: false },
  { name: "Reincarnation", adult: false },
  { name: "Demons", adult: false },
  { name: "Nobility", adult: false },
  { name: "Adapted to Anime", adult: false },
  { name: "Murder", adult: false },
  { name: "Rape", adult: true },
  { name: "Mature Romance", adult: false },
  { name: "Female Empowerment", adult: false },
  { name: "Unrequited Love", adult: false },
  { name: "Non-human", adult: false },
  { name: "Working", adult: false },
  { name: "College", adult: false },
  { name: "Strong Male Lead", adult: false },
  { name: "Misunderstandings", adult: false },
  { name: "LGBTQ+", adult: false },
  { name: "Shoujo Ai", adult: false },
  { name: "Primarily Female Cast", adult: false },
  { name: "Handsome Male Lead", adult: false },
  { name: "Strong Female Lead", adult: false },
  { name: "Virginity", adult: true },
  { name: "Primarily Teen Cast", adult: false },
  { name: "Europe", adult: false },
  { name: "Crimes", adult: false },
  { name: "Friendship", adult: false },
  { name: "Betrayal", adult: false },
  { name: "Military", adult: false },
  { name: "Love-Hate Relationship", adult: false },
  { name: "Violence", adult: false },
  { name: "Revenge", adult: false },
  { name: "Gore", adult: true },
  { name: "Non-Human Protagonist", adult: false },
  { name: "Masturbation", adult: true },
  { name: "Coming of Age", adult: false },
  { name: "Primarily Male Cast", adult: false },
  { name: "Female Harem", adult: false },
  { name: "Gender Bender", adult: false },
  { name: "Beautiful Female Lead", adult: false },
  { name: "Anal Intercourse", adult: true },
  { name: "Super Powers", adult: false },
  { name: "Exhibitionism", adult: true },
  { name: "European Ambience", adult: false },
  { name: "Nakadashi", adult: true },
  { name: "Family Drama", adult: false },
  { name: "Glasses-Wearing Male Lead", adult: false },
  { name: "Dead Family Member", adult: false },
  { name: "Cohabitation", adult: false },
  { name: "Cancelled", adult: false },
  { name: "Master-Servant Relationship", adult: false },
  { name: "Family Life", adult: false },
  { name: "Past Plays a Big Role", adult: false },
  { name: "Obsessive Love", adult: false },
  { name: "Bullying", adult: false },
  { name: "Forbidden Love", adult: false },
  { name: "Student-Student Relationship", adult: false },
  { name: "Urban Fantasy", adult: false },
  { name: "Time Skip", adult: false },
];
