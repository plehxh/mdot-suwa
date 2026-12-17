export interface MangaSummary {
  id: number;
  manga_id?: number;
  title: string;
  title_romanized?: string | null;
  title_native?: string | null;
  photo?: string | null;
  banner_image?: string | null;
  genres?: string[] | null;
  status?: string | null;
  country_of_origin?: string | null;
  chapter_count?: number | null;
  last_chapter_date?: string | null;
  year?: number | null;
  content_rating?: string | null;
  is_adult?: boolean | null;
  is_longstrip?: boolean | null;
  is_blurworthy?: boolean | null;
  avg_rating?: number | null;
  rating_count?: number | null;
  view_count?: number | null;
  tracked_count?: number | null;
  has_volumes?: boolean | null;
  has_scanlator_group?: boolean | null;
  latest_chapter_number?: number | null;
}

export interface SearchPagination {
  current_page: number;
  total_pages: number;
  total_results: number;
  per_page: number;
  next_cursor?: string | null;
}

export interface SearchResponse {
  manga_list: MangaSummary[];
  pagination?: SearchPagination;
}

export interface SectionResponse {
  items: MangaSummary[];
  has_more?: boolean;
}

export interface MangaTag {
  name: string;
  category?: string | null;
  weight?: string | null;
  is_adult?: boolean | null;
}

export interface MangaTagCategory {
  category: string;
  is_adult?: boolean | null;
  tags: MangaTag[];
}

export interface MangaDetailRecord extends MangaSummary {
  description?: string | null;
  alt_titles?: string[] | null;
  authors?: string | string[] | null;
  artists?: string | string[] | null;
  tags?: Array<MangaTagCategory | MangaTag> | null;
  anilist_id?: number | string | null;
  mal_id?: number | string | null;
  kitsu_id?: number | string | null;
  mangaupdates_id?: string | null;
  mangabaka_id?: number | string | null;
  mangadex_id?: string | null;
  anime_planet_id?: string | null;
  shikimori_id?: number | string | null;
  ann_id?: number | string | null;
  source_url?: string | null;
}

export interface RelatedManga {
  id: number;
  title: string;
  title_romanized?: string | null;
  title_native?: string | null;
  photo?: string | null;
  status?: string | null;
  content_rating?: string | null;
  is_adult?: boolean | null;
  is_blurworthy?: boolean | null;
}

export interface ProgressCompact {
  v?: number;
  count?: number;
  chapter?: {
    done?: string | null;
    open?: Array<[number, number, number]>;
  };
  last_read?: {
    chapter_id?: number;
    chapter_number?: number;
    current_page?: number;
    total_pages?: number;
    is_completed?: boolean;
  } | null;
}

export interface ListEntry {
  id?: number;
  manga_id?: number;
  status?: string | null;
  progress?: number | null;
  updated_at?: string | null;
}

export interface MangaDetailLoaderData {
  mangaData?: {
    manga?: MangaDetailRecord;
    total_chapters?: number | null;
    total_volumes?: number | null;
    latest_chapter_number?: number | null;
  };
  relationsData?: {
    relations?: Record<string, RelatedManga[]> | RelatedManga[];
  };
  suggestions?: MangaSummary[];
  progressCompact?: ProgressCompact | null;
  listEntry?: ListEntry | null;
}

export interface AuthSessionResponse {
  session?: {
    id?: string;
    userId?: string;
    expiresAt?: string;
  } | null;
  user?: {
    id?: string;
    username?: string | null;
    name?: string | null;
  } | null;
}

export interface StatusMapResponse {
  statuses?: Record<string, string>;
}

export interface HistoryEntry {
  manga_id: number;
  title: string;
  title_romanized?: string | null;
  title_native?: string | null;
  photo?: string | null;
  chapter_id?: number | null;
  chapter_number?: number | null;
  current_page?: number | null;
  total_pages?: number | null;
  updated_at?: string | null;
  is_blurworthy?: boolean | number | null;
}

export interface BookmarkUpdateEntry {
  id: number;
  title: string;
  title_romanized?: string | null;
  title_native?: string | null;
  cover?: string | null;
  is_adult?: boolean | null;
  is_blurworthy?: boolean | number | null;
  list_status?: string | null;
  last_chapter?: {
    id?: number;
    number?: number | string | null;
    released_at?: string | null;
  } | null;
  is_new?: boolean | null;
}

export interface HomePageLoaderData {
  authenticated?: boolean;
  history?: {
    history?: HistoryEntry[];
  } | null;
  rows?: {
    bookmarkUpdates?: BookmarkUpdateEntry[];
    forYou?: {
      items?: MangaSummary[];
      total?: number;
    } | null;
  } | null;
}

export interface UploadGroup {
  id: number | string;
  name: string;
  slug?: string | null;
  is_scanlator?: boolean | null;
}

export interface ChapterRow {
  id: number;
  chapter_number: number | string;
  volume_number?: number | string | null;
  chapter_title?: string | null;
  language?: string | null;
  group_id?: number | null;
  group_name?: string | null;
  group_slug?: string | null;
  groups?: UploadGroup[] | null;
  uploader_username?: string | null;
  date_added?: string | null;
  page_count?: number | null;
  source?: string | null;
  scanlator_name?: string | null;
}

export interface VolumeRow {
  id: number;
  volume_number: number | string;
  page_count?: number | null;
  cover_url?: string | null;
  date_added?: string | null;
  uploader_username?: string | null;
  group_name?: string | null;
  scanlator_name?: string | null;
  groups?: UploadGroup[] | null;
  language?: string | null;
}

export interface UploadImage {
  url: string;
  w?: number;
  h?: number;
  filename?: string;
}

export interface UploadImagesResponse {
  manga?: {
    id?: number;
  };
  images: UploadImage[];
}

export interface MangaItemsResponse {
  items?: MangaSummary[];
}
