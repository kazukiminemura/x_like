const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const path = require('path');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const MAX_POST_LENGTH = 280;

app.use(morgan('dev'));
app.use(express.json());

if (process.env.CORS_ORIGIN) {
  app.use(cors({ origin: process.env.CORS_ORIGIN }));
} else {
  app.use(cors());
}

const publicDir = path.join(__dirname, '..', 'public');
app.use(express.static(publicDir));

const insertPostStmt = db.prepare(
  'INSERT INTO posts (author, content) VALUES (@author, @content)'
);
const getPostStmt = db.prepare(
  `SELECT p.id, p.author, p.content, p.created_at,
          IFNULL(l.like_count, 0) AS like_count
   FROM posts p
   LEFT JOIN (
     SELECT post_id, COUNT(*) AS like_count
     FROM likes
     GROUP BY post_id
   ) l ON l.post_id = p.id
   WHERE p.id = ?`
);
const likePostStmt = db.prepare(
  'INSERT OR IGNORE INTO likes (post_id, user_name) VALUES (?, ?)'
);
const unlikePostStmt = db.prepare(
  'DELETE FROM likes WHERE post_id = ? AND user_name = ?'
);
const likedByUserStmt = db.prepare(
  'SELECT 1 FROM likes WHERE post_id = ? AND user_name = ?'
);
const likeCountStmt = db.prepare(
  'SELECT COUNT(*) AS count FROM likes WHERE post_id = ?'
);

const mapPost = (row, currentUser) => {
  const likedByUser =
    currentUser && currentUser.trim()
      ? Boolean(likedByUserStmt.get(row.id, currentUser.trim()))
      : false;
  return {
    id: row.id,
    author: row.author,
    content: row.content,
    createdAt: row.created_at,
    likeCount: Number(row.like_count || 0),
    likedByUser,
  };
};

app.get('/api/posts', (req, res) => {
  const { search, author, cursor, limit, user } = req.query;
  const perPage = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 50);

  let sql = `
    SELECT p.id, p.author, p.content, p.created_at,
           IFNULL(l.like_count, 0) AS like_count
    FROM posts p
    LEFT JOIN (
      SELECT post_id, COUNT(*) AS like_count
      FROM likes
      GROUP BY post_id
    ) l ON l.post_id = p.id
    WHERE 1 = 1
  `;
  const params = {};

  if (search) {
    params.search = `%${search.trim()}%`;
    sql += ' AND (p.content LIKE @search OR p.author LIKE @search)';
  }

  if (author) {
    params.author = author.trim();
    sql += ' AND p.author = @author';
  }

  if (cursor) {
    const cursorId = Number(cursor);
    if (!Number.isInteger(cursorId) || cursorId < 1) {
      return res.status(400).json({ error: 'Invalid cursor value.' });
    }
    params.cursor = cursorId;
    sql += ' AND p.id < @cursor';
  }

  sql += ' ORDER BY p.id DESC LIMIT @limit';
  params.limit = perPage;

  const rows = db.prepare(sql).all(params);
  const posts = rows.map((row) => mapPost(row, user));
  const nextCursor = posts.length === perPage ? posts[posts.length - 1].id : null;

  res.json({ posts, nextCursor });
});

app.get('/api/posts/:id', (req, res) => {
  const postId = Number(req.params.id);
  if (!Number.isInteger(postId) || postId < 1) {
    return res.status(400).json({ error: 'Invalid post id.' });
  }

  const row = getPostStmt.get(postId);
  if (!row) {
    return res.status(404).json({ error: 'Post not found.' });
  }

  res.json(mapPost(row, req.query.user));
});

app.post('/api/posts', (req, res) => {
  const author = typeof req.body.author === 'string' ? req.body.author.trim() : '';
  const content = typeof req.body.content === 'string' ? req.body.content.trim() : '';

  if (author.length < 2 || author.length > 50) {
    return res
      .status(400)
      .json({ error: 'Author name must be between 2 and 50 characters.' });
  }

  if (content.length === 0 || content.length > MAX_POST_LENGTH) {
    return res.status(400).json({
      error: `Post content must be between 1 and ${MAX_POST_LENGTH} characters.`,
    });
  }

  const info = insertPostStmt.run({ author, content });
  const row = getPostStmt.get(info.lastInsertRowid);
  res.status(201).json(mapPost(row));
});

app.post('/api/posts/:id/like', (req, res) => {
  const postId = Number(req.params.id);
  if (!Number.isInteger(postId) || postId < 1) {
    return res.status(400).json({ error: 'Invalid post id.' });
  }

  const user =
    typeof req.body.user === 'string' ? req.body.user.trim() : '';
  if (user.length < 2 || user.length > 50) {
    return res
      .status(400)
      .json({ error: 'User name must be between 2 and 50 characters.' });
  }

  const exists = getPostStmt.get(postId);
  if (!exists) {
    return res.status(404).json({ error: 'Post not found.' });
  }

  likePostStmt.run(postId, user);
  const likeCount = likeCountStmt.get(postId).count;
  res.json({ postId, likeCount, liked: true });
});

app.delete('/api/posts/:id/like', (req, res) => {
  const postId = Number(req.params.id);
  if (!Number.isInteger(postId) || postId < 1) {
    return res.status(400).json({ error: 'Invalid post id.' });
  }

  const payload =
    typeof req.body === 'object' && req.body !== null ? req.body : {};
  const userParam =
    typeof req.query.user === 'string' ? req.query.user : payload.user;
  const user = typeof userParam === 'string' ? userParam.trim() : '';

  if (user.length < 2 || user.length > 50) {
    return res
      .status(400)
      .json({ error: 'User name must be between 2 and 50 characters.' });
  }

  const exists = getPostStmt.get(postId);
  if (!exists) {
    return res.status(404).json({ error: 'Post not found.' });
  }

  unlikePostStmt.run(postId, user);
  const likeCount = likeCountStmt.get(postId).count;
  res.json({ postId, likeCount, liked: false });
});

app.get('/api/stats/summary', (_req, res) => {
  const totals = db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM posts) AS posts,
         (SELECT COUNT(*) FROM likes) AS likes,
         COALESCE((SELECT COUNT(*) FROM posts WHERE datetime(created_at) >= datetime('now', '-7 days')), 0) AS postsLast7Days
       `
    )
    .get();

  res.json({
    totalPosts: totals.posts,
    totalLikes: totals.likes,
    postsLast7Days: totals.postsLast7Days,
  });
});

app.use((req, res, next) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'Not found' });
  }
  next();
});

app.get(/^(?!\/api).*/, (_req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

if (require.main === module) {
  app.listen(PORT, () => {
    // eslint-disable-next-line no-console
    console.log(`x_like server running on http://localhost:${PORT}`);
  });
}

module.exports = app;
