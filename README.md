# MangaDot for Suwatte

A [Suwatte](https://suwatte.app/) source plugin for [MangaDot](https://mangadot.net) that works as a guest or signed into a MangaDot account via WebView.

## Install in Suwatte

Add the catalog URL in **Suwatte → Settings → Sources → Manage Sources**:

```
https://plehxh.github.io/mdot-suwa/
```

## Features

- **Home feeds & tabs:** Top tabs (`Home`, `Latest`, `Has Volumes`, `Completed`, `Long Strip`, `One Shots`), curated carousels (`Latest Updates`, `Most Tracked`, `Recently Added`, `Top Rated`, `Has Volumes`), `Popular Genres`, and an infinite-scroll `Browse Latest` grid.
- **Mirrors:** Switch between `mangadot.net` and `mangadot.to` at the top of the source settings. Requests, covers, pages, and links all use the selected mirror; each mirror keeps its own login, and links from either domain open in the source.
- **Optional WebView Login:** Sign in to MangaDot via Suwatte's built-in WebView (supports 2FA) to unlock a **Bookmarks** Home tab and Search scope (with Reading/Planning/Completed/Paused/Dropped filtering), personalized **Continue Reading**, **Bookmark Updates**, **For You** (with full list), and **Following Reads** Home sections, MangaDot library status badges, a **Bypass MangaDot Account Filters** toggle (`filters=off`), and two-way reading progress sync (reported like MangaDot's own reader: when a chapter is opened, at most every 30 seconds while reading, and on finish).
- **Search & filters:** Sort (Relevance, Latest, Most Tracked, Most Viewed, Top Rated, Chapters, A–Z), Demographics, Genres, Popular Tags, and Custom Tags (include/exclude), Type, Status, Content Rating (include/exclude), Volumes, Scanlator, MangaDot Library, Chapter Language, Minimum Rating (1+–9+), Minimum Chapters, Year Range (`Min Year` / `Max Year`), Long Strip toggle, Author, and Artist.
- **Content filtering & Adult Mode:** Choose between **Follow Safe Mode**, **All Content (18+)** (shows both SFW and 18+ titles together), or **Safe Only**, plus global **Hidden Genres**, **Hidden Tags**, and **Custom Hidden Tags** that apply across Home, Feeds, and Search.
- **Volumes & chapters:** Switch between **Chapters & Volumes**, **Chapters Only**, or **Volumes Only** (with optional fallback to chapters when a series has no volume uploads), filter by language, and toggle page counts in titles.
- **Title metadata & deep links:** Alt titles, preferred title language (English / Romanized / Native), authors/artists, categorized tags, tracker IDs and external links (AniList, MAL, MangaBaka, MangaUpdates, Kitsu, Anime-Planet, Shikimori, ANN, MangaDex, Source), Related Series, More Like This, auto vertical reading mode for long strips, `/manga/`, `/chapter/`, and `/volume/` deep links, and Safe Mode support.

## Development

Requires Node.js 22+ and `pnpm`.

```sh
pnpm install
pnpm run typecheck
pnpm run test
pnpm run build
```

To test directly on your local network:

```sh
pnpm run serve
```

## Project Layout

```text
assets/
  mangadot.png              # Source thumbnail
src/sources/mangadot/
  index.ts                  # Suwatte Delegate entry point
  account.ts                # Session, status badges, progress decoding, account Home mappers
  constants.ts              # Filter options, genres, tags, languages
  settings.ts               # Source settings form and ObjectStore helpers
  parsers.ts                # Response mappers for items, content, chapters, pages
  turbo.ts                  # React Router single-fetch (.data) decoder
  types.ts                  # MangaDot API payload types
tests/
  mangadot.test.ts          # Unit and Zod schema validation tests
```
