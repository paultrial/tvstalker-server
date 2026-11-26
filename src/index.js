require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const morgan = require('morgan');
const helmet = require('helmet');
const session = require('express-session');
const MongoStore = require('connect-mongo');

const authRoutes = require('./routes/auth');
const seriesRoutes = require('./routes/series');
const subtitlesRoutes = require('./routes/subtitles');
const { startRssJobs } = require('./jobs/rssJobs');
const { startTvMazeJob } = require('./jobs/tvmazeJob');

const app = express();

const IS_PROD = process.env.NODE_ENV === 'production';
const PORT = process.env.PORT || 3000;
const MONGO_URI =
  IS_PROD
    ? process.env.MONGO_URI
    : process.env.MONGO_URI_LOCAL || process.env.MONGO_URI;
const EFFECTIVE_MONGO_URI = MONGO_URI || 'mongodb://192.168.10.170:27018/Series';
const RAW_CORS_ORIGIN =
  process.env.CORS_ORIGIN ||
  'http://localhost:4200,http://127.0.0.1:4200,http://192.168.10.150:4200,http://192.168.10.150:8084,http://localhost:8084,http://127.0.0.1:8084';
const CORS_ORIGINS = RAW_CORS_ORIGIN.split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);
const SESSION_SECRET = process.env.SESSION_SECRET || 'change_me';
const SESSION_COOKIE_NAME = process.env.SESSION_COOKIE_NAME || 'session';
const COOKIE_SAMESITE = process.env.COOKIE_SAMESITE || 'lax';
const COOKIE_SECURE = process.env.COOKIE_SECURE === 'true';

if (!process.env.SESSION_SECRET) {
  console.warn('[warn] SESSION_SECRET is not set. Set it in server/.env for auth to work.');
}

if (IS_PROD) {
  app.set('trust proxy', 1);
}

const corsOptions = {
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    const normalized = origin.trim().replace(/\/+$/, '');
    if (CORS_ORIGINS.includes(normalized) || CORS_ORIGINS.includes('*')) {
      return callback(null, true);
    }
    console.warn(`[cors] Blocked origin: ${origin}. Allowed: ${CORS_ORIGINS.join(', ')}`);
    return callback(null, false);
  },
  credentials: true,
  methods: ['GET', 'HEAD', 'PUT', 'PATCH', 'POST', 'DELETE', 'OPTIONS'],
  maxAge: 86400,
  optionsSuccessStatus: 204
};

app.use(cors(corsOptions));
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: false
  })
);
app.use(morgan('dev'));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

app.use(
  session({
    name: SESSION_COOKIE_NAME,
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    store: MongoStore.create({ mongoUrl: EFFECTIVE_MONGO_URI, collectionName: 'sessions' }),
    proxy: IS_PROD,
    cookie: {
      httpOnly: true,
      sameSite: COOKIE_SAMESITE,
      secure: COOKIE_SECURE,
      maxAge: 14 * 24 * 60 * 60 * 1000
    }
  })
);

app.get('/health', (req, res) => res.json({ ok: true }));

app.use('/api/auth', authRoutes);
app.use('/api/series', seriesRoutes);
app.use('/api/subtitles', subtitlesRoutes);

app.use((req, res) => res.status(404).json({ error: 'Not found' }));

async function start() {
  try {
    await mongoose.connect(EFFECTIVE_MONGO_URI);
    console.log('[db] connected');

    startRssJobs();
    startTvMazeJob();

    app.listen(PORT, () => {
      console.log(`[server] listening on http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('[server] failed to start', err);
    process.exit(1);
  }
}

start();
