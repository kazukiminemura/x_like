You are an expert full-stack developer. Build an internal microblogging web app inspired by X.com that runs entirely on Node.js and serves a static frontend. Follow the requirements below precisely.

## Tech stack
- Backend: Node.js (>=18) with Express 5, better-sqlite3 for persistence, morgan for logging, cors, and nodemon for local development.
- Database: SQLite stored in `data/x_like.db`, initialized automatically on server start. Enable WAL mode.
- Frontend: Vanilla HTML, CSS, and JavaScript served from the `public` directory via Express static middleware. No frameworks.

## Backend requirements
1. Provide REST endpoints under `/api`:
   - `GET /api/posts`: cursor-based pagination (`cursor`, `limit`), optional text search (`search`) across author/content, filter by `author`, and include `user` query to flag posts liked by that user. Return `{ posts, nextCursor }`.
   - `GET /api/posts/:id`: fetch single post; support optional `user` query to mark liked state.
   - `POST /api/posts`: validate `author` (2–50 chars) and `content` (1–280 chars); trim input; store with UTC timestamp.
   - `POST /api/posts/:id/like`: body `user`; enforce same validation as author; prevent duplicates; return `{ postId, likeCount, liked: true }`.
   - `DELETE /api/posts/:id/like`: accept `user` in body or query; return `{ postId, likeCount, liked: false }`.
   - `GET /api/stats/summary`: return total posts, total likes, and posts within the last 7 days.
2. Tables:
   - `posts (id PK, author TEXT, content TEXT, created_at TEXT default datetime('now'))`
   - `likes (post_id, user_name, created_at TEXT default datetime('now'), PK(post_id,user_name), FK post_id references posts on delete cascade)`
3. Use prepared statements for inserts/selects. Map responses to `{ id, author, content, createdAt, likeCount, likedByUser }`.
4. Serve static frontend at root. Any non-API route should return `index.html`.
5. Export the Express app (for testing) and start server on port `process.env.PORT || 3000` when run directly.

## Frontend requirements
1. Layout includes:
   - Header with app title “x_like”, tagline, and input to set “あなたの表示名” persisted in `localStorage` (`xl.currentUser`).
   - Composer card with textarea (280 char limit), optional topic input prefilling hashtags, live character counter, error message area, submit button.
   - Toolbar area with search input (keyword/author), search/reset buttons, and activity stats card showing totals from `/api/stats/summary`.
   - Timeline card containing posts list, “さらに読み込む” button for pagination, and empty state text when no posts exist.
   - Footer describing internal usage.
2. Timeline post item shows author, relative time (Japanese locale, `Intl.RelativeTimeFormat`), content (preserve line breaks), hashtags extracted from content as chips, like button toggling text/appearance and displaying like count.
3. Client logic:
   - Manage state for posts, `nextCursor`, loading.
   - Fetch timeline with query params (limit=20, cursor, search, user). Merge results without duplicates. Handle errors with toast.
   - Submit posts via `/api/posts`, prepend new post on success, reset form, update stats.
   - Like/unlike with optimistic disabling to prevent duplicate requests; update stats after change.
   - Search triggers full refresh, reset clears filters.
   - Auto-refresh timeline and stats every 60 seconds.
   - Request browser notification permission; use Notification API if granted, otherwise show styled toast element.
4. Styling:
   - Modern light theme using shades of blue (#0f62fe etc.) with rounded cards, responsive layout (single column mobile, grid for toolbar on desktop).
   - Buttons with hover/disabled states, ghost primary styles, toast animation, warning color for missing display name, character counter color transitions.

## Additional requirements
- Include `.gitignore` for `node_modules/`, `data/`, `.env`, `.DS_Store`, `npm-debug.log*`.
- Provide `package.json` scripts: `"dev": "nodemon src/server.js"` and `"start": "node src/server.js"`.
- Document the project in `Readme.md` with Japanese introduction, feature list, setup steps, API summary, operations notes, future ideas, and embed `docs/screenshot.png`.
- Capture or provide a 1280×720 screenshot at `docs/screenshot.png` showcasing the UI and reference it in the README.
- Ensure all files use ASCII unless necessary. Add concise comments only for complex code paths.
