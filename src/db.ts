import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { config } from './config';

// Đảm bảo thư mục data tồn tại
if (!fs.existsSync(config.dataDir)) fs.mkdirSync(config.dataDir, { recursive: true });
if (!fs.existsSync(config.mediaDir)) fs.mkdirSync(config.mediaDir, { recursive: true });
if (!fs.existsSync(config.uploadsDir)) fs.mkdirSync(config.uploadsDir, { recursive: true });

export const db = new Database(config.dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Schema
db.exec(`
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS pages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  fb_page_id TEXT NOT NULL,
  access_token TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS media (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  source TEXT NOT NULL,      -- 'upload' | 'ai-image' | 'ai-video'
  prompt TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  page_id INTEGER NOT NULL,
  caption TEXT NOT NULL,
  media_id INTEGER,
  media_type TEXT,           -- 'none' | 'image' | 'video'
  status TEXT NOT NULL,      -- 'draft' | 'scheduled' | 'publishing' | 'published' | 'failed'
  scheduled_at INTEGER,      -- epoch ms
  published_at INTEGER,
  fb_post_id TEXT,
  error_message TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (page_id) REFERENCES pages(id),
  FOREIGN KEY (media_id) REFERENCES media(id)
);

CREATE INDEX IF NOT EXISTS idx_posts_status_sched ON posts(status, scheduled_at);

CREATE TABLE IF NOT EXISTS campaigns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  page_id INTEGER NOT NULL,
  topics TEXT NOT NULL,        -- JSON array
  times TEXT NOT NULL,         -- JSON array of "HH:MM"
  with_image INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  last_runs TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  FOREIGN KEY (page_id) REFERENCES pages(id)
);

CREATE TABLE IF NOT EXISTS auto_reply_config (
  page_id INTEGER PRIMARY KEY,
  reply_comments INTEGER NOT NULL DEFAULT 0,
  reply_messages INTEGER NOT NULL DEFAULT 0,
  system_prompt TEXT DEFAULT '',
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (page_id) REFERENCES pages(id)
);

CREATE TABLE IF NOT EXISTS auto_reply_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  page_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  fb_id TEXT NOT NULL UNIQUE,
  original_text TEXT,
  reply_text TEXT,
  status TEXT NOT NULL,
  error TEXT,
  created_at INTEGER NOT NULL
);

-- Số liệu post pull từ FB Insights (reach, engagement, click, ...)
CREATE TABLE IF NOT EXISTS post_metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL,
  fb_post_id TEXT NOT NULL,
  impressions INTEGER DEFAULT 0,
  reach INTEGER DEFAULT 0,
  reactions INTEGER DEFAULT 0,
  comments INTEGER DEFAULT 0,
  shares INTEGER DEFAULT 0,
  clicks INTEGER DEFAULT 0,
  engagement_rate REAL DEFAULT 0,
  snapshot_at INTEGER NOT NULL,
  FOREIGN KEY (post_id) REFERENCES posts(id)
);
CREATE INDEX IF NOT EXISTS idx_metrics_post ON post_metrics(post_id);

-- A/B testing: 2 variant hook cho cùng 1 chủ đề
CREATE TABLE IF NOT EXISTS ab_experiments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  topic TEXT NOT NULL,
  page_id INTEGER NOT NULL,
  variant_a_post_id INTEGER,
  variant_b_post_id INTEGER,
  variant_a_caption TEXT,
  variant_b_caption TEXT,
  winner TEXT,                -- 'A' | 'B' | null
  winner_score REAL,
  decided_at INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (page_id) REFERENCES pages(id)
);

-- Wiki-style knowledge base cho AI
CREATE TABLE IF NOT EXISTS knowledge_wiki (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  namespace TEXT NOT NULL,     -- 'business' | 'product' | 'campaign' | 'faq' | 'lesson'
  slug TEXT NOT NULL,          -- 'sonder-overview', 'room-deluxe', ...
  title TEXT NOT NULL,
  content TEXT NOT NULL,       -- Markdown
  tags TEXT NOT NULL DEFAULT '[]',   -- JSON array
  always_inject INTEGER NOT NULL DEFAULT 0,  -- 1 = luôn đưa vào context
  active INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(namespace, slug)
);
CREATE INDEX IF NOT EXISTS idx_wiki_ns_active ON knowledge_wiki(namespace, active);
`);

// Sprint 4: thêm cột embedding (BLOB = Float32Array) cho semantic search
try {
  const cols = db.prepare(`PRAGMA table_info(knowledge_wiki)`).all() as { name: string }[];
  if (!cols.find((c) => c.name === 'embedding')) {
    db.exec(`ALTER TABLE knowledge_wiki ADD COLUMN embedding BLOB`);
    db.exec(`ALTER TABLE knowledge_wiki ADD COLUMN embedding_model TEXT`);
  }
} catch (e) {
  console.error('[db] migrate embedding failed:', e);
}

// Sprint 5: AI usage log (cost tracker)
db.exec(`
CREATE TABLE IF NOT EXISTS ai_usage_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  task TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  input_tokens INTEGER DEFAULT 0,
  output_tokens INTEGER DEFAULT 0,
  cost_usd REAL DEFAULT 0,
  ok INTEGER NOT NULL DEFAULT 1,
  error TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_usage_created ON ai_usage_log(created_at);

-- Sprint 6: Telegram bot — chat được uỷ quyền điều khiển fanpage
CREATE TABLE IF NOT EXISTS telegram_chats (
  chat_id TEXT PRIMARY KEY,
  username TEXT,
  first_name TEXT,
  authorized INTEGER NOT NULL DEFAULT 0,
  notify INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);

-- Sprint 8: Booking flow
CREATE TABLE IF NOT EXISTS pending_bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fb_sender_id TEXT NOT NULL,
  fb_sender_name TEXT,
  room_type TEXT,
  checkin_date TEXT,
  checkout_date TEXT,
  nights INTEGER DEFAULT 1,
  guests INTEGER DEFAULT 1,
  total_price INTEGER DEFAULT 0,
  deposit_amount INTEGER DEFAULT 0,
  transfer_image_url TEXT,
  status TEXT NOT NULL DEFAULT 'collecting',
  assigned_room TEXT,
  reject_reason TEXT,
  confirmed_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bookings_status ON pending_bookings(status);
CREATE INDEX IF NOT EXISTS idx_bookings_sender ON pending_bookings(fb_sender_id);

-- Sprint 9: Per-hotel Telegram bot config
CREATE TABLE IF NOT EXISTS hotel_telegram_config (
  page_id INTEGER PRIMARY KEY,
  telegram_bot_token TEXT,
  telegram_group_id TEXT,
  bot_username TEXT,
  enabled INTEGER NOT NULL DEFAULT 0,
  unlock_code TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (page_id) REFERENCES pages(id)
);
`);

// ══════════════════════════════════════════════════════
// Sprint 9 Phase 1: MULTI-TENANT TABLES + MIGRATION
// ═════���════════════════════════════════════════════════

// 1.2 MKT Hotels — per-hotel config lưu riêng, link tới OTA hotel_id
db.exec(`
CREATE TABLE IF NOT EXISTS mkt_hotels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ota_hotel_id INTEGER,                -- ID trên OTA DB (hotels.id), NULL nếu chưa link
  name TEXT NOT NULL,
  slug TEXT,
  plan TEXT NOT NULL DEFAULT 'free',   -- free | starter | pro | enterprise
  status TEXT NOT NULL DEFAULT 'pending', -- pending | active | suspended | cancelled
  config TEXT DEFAULT '{}',            -- JSON: bank_info, deposit_%, cancel_policy, etc.
  features TEXT DEFAULT '{}',          -- JSON: {chatbot:true, autopilot:true, booking:true}
  max_posts_per_day INTEGER DEFAULT 1,
  max_pages INTEGER DEFAULT 1,
  activated_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mkt_hotels_ota ON mkt_hotels(ota_hotel_id);
CREATE INDEX IF NOT EXISTS idx_mkt_hotels_status ON mkt_hotels(status);

-- 1.4 MKT Users — login bằng email OTA, role per hotel
CREATE TABLE IF NOT EXISTS mkt_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL,
  hotel_id INTEGER NOT NULL,            -- FK → mkt_hotels.id
  ota_owner_id INTEGER,                 -- hotel_owners.id trên OTA DB
  role TEXT NOT NULL DEFAULT 'owner',   -- superadmin | owner | staff
  display_name TEXT,
  last_login INTEGER,
  status TEXT NOT NULL DEFAULT 'active', -- active | disabled
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(email, hotel_id),
  FOREIGN KEY (hotel_id) REFERENCES mkt_hotels(id)
);
CREATE INDEX IF NOT EXISTS idx_mkt_users_email ON mkt_users(email);

-- One-time claims for the short-lived hotel property-selection handoff.
-- Only a SHA-256 digest of the JWT ID is retained; no credential or session
-- token is written to SQLite.
CREATE TABLE IF NOT EXISTS hotel_auth_selection_claims (
  jti_hash TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL,
  claimed_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_hotel_auth_selection_claims_expiry
  ON hotel_auth_selection_claims(expires_at);

-- 1.3 MKT Permissions — feature flags per hotel
CREATE TABLE IF NOT EXISTS mkt_permissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL,
  feature TEXT NOT NULL,                -- chatbot | autopilot | booking | analytics | ab_test
  enabled INTEGER NOT NULL DEFAULT 1,
  config TEXT DEFAULT '{}',             -- JSON: feature-specific limits
  updated_at INTEGER NOT NULL,
  UNIQUE(hotel_id, feature),
  FOREIGN KEY (hotel_id) REFERENCES mkt_hotels(id)
);

-- 1.6 Cache tables: sync từ OTA DB (read-only) → lưu local
CREATE TABLE IF NOT EXISTS mkt_hotels_cache (
  ota_hotel_id INTEGER PRIMARY KEY,
  name TEXT,
  slug TEXT,
  address TEXT,
  city TEXT,
  district TEXT,
  star_rating INTEGER,
  phone TEXT,
  check_in_time TEXT,
  check_out_time TEXT,
  amenities TEXT,                      -- JSON
  cancellation_policy TEXT,            -- JSON
  owner_name TEXT,
  owner_email TEXT,
  synced_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS mkt_rooms_cache (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ota_hotel_id INTEGER NOT NULL,
  ota_room_type_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  base_price INTEGER DEFAULT 0,
  hourly_price INTEGER,
  max_guests INTEGER DEFAULT 2,
  bed_type TEXT,
  amenities TEXT,                      -- JSON
  room_count INTEGER DEFAULT 0,
  available_count INTEGER DEFAULT 0,
  synced_at INTEGER NOT NULL,
  UNIQUE(ota_hotel_id, ota_room_type_id)
);
CREATE INDEX IF NOT EXISTS idx_rooms_cache_hotel ON mkt_rooms_cache(ota_hotel_id);

CREATE TABLE IF NOT EXISTS mkt_bookings_cache (
  ota_booking_id INTEGER PRIMARY KEY,
  ota_hotel_id INTEGER NOT NULL,
  booking_code TEXT,
  room_number TEXT,
  room_type_name TEXT,
  guest_name TEXT,
  guest_phone TEXT,
  booking_type TEXT,
  checkin_date TEXT,
  checkout_date TEXT,
  nights INTEGER DEFAULT 1,
  total_price INTEGER DEFAULT 0,
  payment_status TEXT,
  booking_status TEXT,
  channel_name TEXT,
  synced_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bookings_cache_hotel ON mkt_bookings_cache(ota_hotel_id);
CREATE INDEX IF NOT EXISTS idx_bookings_cache_date ON mkt_bookings_cache(checkin_date);

-- Phase 4: Subscription requests
CREATE TABLE IF NOT EXISTS subscription_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL,
  current_plan TEXT NOT NULL,
  requested_plan TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',  -- pending | confirmed | rejected
  payment_ref TEXT DEFAULT '',
  confirmed_at INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (hotel_id) REFERENCES mkt_hotels(id)
);
CREATE INDEX IF NOT EXISTS idx_sub_requests_hotel ON subscription_requests(hotel_id);

-- Phase 4: Payments
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id TEXT UNIQUE NOT NULL,
  hotel_id INTEGER NOT NULL,
  plan TEXT NOT NULL,
  amount INTEGER NOT NULL,           -- VND
  method TEXT NOT NULL,              -- vnpay | momo | bank_transfer
  status TEXT NOT NULL DEFAULT 'pending',  -- pending | pending_verify | success | failed
  transaction_ref TEXT DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER,
  FOREIGN KEY (hotel_id) REFERENCES mkt_hotels(id)
);
CREATE INDEX IF NOT EXISTS idx_payments_hotel ON payments(hotel_id);
CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id);

-- AI Cache: reduce duplicate API calls
CREATE TABLE IF NOT EXISTS ai_cache (
  prompt_hash TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'content',
  response TEXT NOT NULL,
  hotel_id INTEGER NOT NULL DEFAULT 1,
  hit_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (prompt_hash, type)
);

-- Room images: hotel-uploaded room photos
CREATE TABLE IF NOT EXISTS room_images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL,
  room_type_name TEXT NOT NULL,
  image_url TEXT NOT NULL,
  caption TEXT DEFAULT '',
  display_order INTEGER DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_room_images_hotel ON room_images(hotel_id);

-- Email log
CREATE TABLE IF NOT EXISTS email_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'sent',  -- sent | failed
  error TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_email_log_to ON email_log(to_email);

-- Google Drive synced images
CREATE TABLE IF NOT EXISTS gdrive_images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL,
  drive_file_id TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT DEFAULT 'image/jpeg',
  view_url TEXT NOT NULL,
  used_count INTEGER NOT NULL DEFAULT 0,
  last_used_at INTEGER,
  synced_at INTEGER NOT NULL,
  UNIQUE(hotel_id, drive_file_id)
);
CREATE INDEX IF NOT EXISTS idx_gdrive_hotel ON gdrive_images(hotel_id);

-- Content calendar: weekly content strategy per hotel
CREATE TABLE IF NOT EXISTS content_calendar (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL,
  day_of_week INTEGER NOT NULL,          -- 0=Sun, 1=Mon, ..., 6=Sat
  content_type TEXT NOT NULL,             -- hotel_photo | news_brand | web_inspiration | community | lifestyle | tips | product
  image_source TEXT NOT NULL DEFAULT 'ai', -- gdrive | web | ai | unsplash
  pillar_name TEXT NOT NULL,
  pillar_emoji TEXT NOT NULL DEFAULT '📝',
  pillar_desc TEXT NOT NULL DEFAULT '',
  hook_style TEXT DEFAULT 'question',     -- question | fomo | story | stats | tips | controversial
  active INTEGER NOT NULL DEFAULT 1,
  UNIQUE(hotel_id, day_of_week)
);
CREATE INDEX IF NOT EXISTS idx_calendar_hotel ON content_calendar(hotel_id);

-- Customer contacts: captured phone numbers when bot can't close
CREATE TABLE IF NOT EXISTS customer_contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sender_id TEXT NOT NULL,
  sender_name TEXT,
  phone TEXT NOT NULL,
  page_id INTEGER NOT NULL DEFAULT 0,
  hotel_id INTEGER NOT NULL DEFAULT 1,
  last_intent TEXT,
  last_message TEXT,
  context TEXT DEFAULT '[]',
  notified_staff INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_contacts_sender ON customer_contacts(sender_id);
CREATE INDEX IF NOT EXISTS idx_contacts_phone ON customer_contacts(phone);

-- Conversation memory: store recent messages per sender for context
CREATE TABLE IF NOT EXISTS conversation_memory (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sender_id TEXT NOT NULL,
  page_id INTEGER NOT NULL,
  role TEXT NOT NULL,          -- 'user' | 'bot'
  message TEXT NOT NULL,
  intent TEXT,                 -- detected intent: greeting, price, rooms, booking, etc.
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_convo_sender ON conversation_memory(sender_id, created_at);

-- Learned Q-A cache: patterns promoted from real conversations.
-- Runtime lookup happens BEFORE AI generation — cache hit skips LLM entirely.
-- hits counter drives lazy promotion (hits >= 3 → trusted for serving).
CREATE TABLE IF NOT EXISTS learned_qa_cache (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL,
  question TEXT NOT NULL,
  question_embedding BLOB,      -- 768-dim Float32Array
  answer TEXT NOT NULL,
  intent TEXT,
  hits INTEGER NOT NULL DEFAULT 1,
  last_hit_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_learned_hotel_hits ON learned_qa_cache(hotel_id, hits DESC);
CREATE INDEX IF NOT EXISTS idx_learned_last_hit ON learned_qa_cache(last_hit_at);

-- v2 Phase 1: Guest profiles (memory across sessions)
CREATE TABLE IF NOT EXISTS guest_profiles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL,
  fb_user_id TEXT,
  phone TEXT,
  name TEXT,
  language TEXT DEFAULT 'vi',
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  total_conversations INTEGER NOT NULL DEFAULT 0,
  booked_count INTEGER NOT NULL DEFAULT 0,
  preferences TEXT DEFAULT '{}',
  UNIQUE(hotel_id, fb_user_id)
);
CREATE INDEX IF NOT EXISTS idx_guest_hotel ON guest_profiles(hotel_id, last_seen DESC);

-- v2 Phase 1: Bot feedback (staff rates bot answers → feed into learning)
CREATE TABLE IF NOT EXISTS bot_feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL,
  message_id TEXT,
  user_question TEXT NOT NULL,
  bot_answer TEXT NOT NULL,
  rating INTEGER,
  corrected_answer TEXT,
  reviewed_by INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_feedback_hotel ON bot_feedback(hotel_id, created_at DESC);

-- v2 Phase 1: Monthly cross-hotel learning patterns (anonymized)
CREATE TABLE IF NOT EXISTS monthly_learnings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  month TEXT NOT NULL,
  pattern_type TEXT NOT NULL,
  pattern TEXT NOT NULL,
  accuracy REAL DEFAULT 0,
  hotels_learned_from INTEGER DEFAULT 0,
  applied_to_hotels INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_learnings_month ON monthly_learnings(month);
`);

// ═══════════════════════════════════════════════════════════
// v13 Feedback Loop — Bot self-evolution infrastructure
// Mục đích: log mọi reply + outcome → bot biết đúng/sai để tự tune
// ═══════════════════════════════════════════════════════════
db.exec(`
-- Mỗi reply của bot = 1 row; outcome ban đầu = 'pending', classifier update sau
CREATE TABLE IF NOT EXISTS bot_reply_outcomes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL,
  sender_id TEXT NOT NULL,
  conversation_memory_id INTEGER,       -- link tới row trong conversation_memory (bot reply)
  user_message TEXT,                    -- câu hỏi gốc của khách
  bot_reply TEXT NOT NULL,              -- câu trả lời bot đã gửi
  intent TEXT,                          -- intent được classifier detect
  stage TEXT,                           -- FSM stage khi reply
  reply_source TEXT,                    -- 'generic_*', 'rag_*', 'hotel_overview', 'funnel_*', 'contact_captured'
  rag_chunks_used TEXT,                 -- JSON array: chunk_ids + scores (nếu dùng RAG)
  llm_provider TEXT,                    -- 'gemini' | 'ollama' | 'groq'
  llm_model TEXT,
  latency_ms INTEGER,
  tokens_in INTEGER,
  tokens_out INTEGER,
  outcome TEXT DEFAULT 'pending',
    -- pending | ignored | followup_same_topic | misunderstood | handed_off
    -- | converted_to_lead | booked | closed_won | ghosted | rage_quit
  outcome_at INTEGER,                   -- timestamp khi outcome được classify
  outcome_evidence TEXT,                -- JSON: cái gì làm classifier quyết định (vd: next_msg, delay)
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_outcomes_hotel_created ON bot_reply_outcomes(hotel_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_outcomes_sender ON bot_reply_outcomes(sender_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_outcomes_pending ON bot_reply_outcomes(outcome, created_at) WHERE outcome = 'pending';
CREATE INDEX IF NOT EXISTS idx_outcomes_source ON bot_reply_outcomes(reply_source, outcome);

-- Log mọi chuyển stage của FSM → phân tích drop-off funnel
CREATE TABLE IF NOT EXISTS funnel_stage_transitions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL,
  sender_id TEXT NOT NULL,
  from_stage TEXT,                      -- NULL nếu là INIT (turn đầu)
  to_stage TEXT NOT NULL,
  trigger_intent TEXT,                  -- intent làm stage chuyển
  trigger_msg TEXT,                     -- message của user (truncate 200)
  slots_snapshot TEXT,                  -- JSON: slots lúc chuyển stage
  same_stage_count INTEGER DEFAULT 0,   -- nếu >0 nghĩa là stuck ở stage cũ
  transition_type TEXT,                 -- 'forward' | 'backward' | 'same' | 'reset' | 'handoff'
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_transitions_hotel_created ON funnel_stage_transitions(hotel_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_transitions_sender ON funnel_stage_transitions(sender_id, created_at);
CREATE INDEX IF NOT EXISTS idx_transitions_stage ON funnel_stage_transitions(from_stage, to_stage);

-- Daily aggregation — sẵn sàng cho dashboard, update bởi cron
CREATE TABLE IF NOT EXISTS funnel_daily_metrics (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL,
  date TEXT NOT NULL,                   -- 'YYYY-MM-DD' VN time
  stage TEXT NOT NULL,
  entered_count INTEGER DEFAULT 0,       -- số conversations vào stage
  exited_forward INTEGER DEFAULT 0,      -- vào stage tiếp theo
  exited_dropoff INTEGER DEFAULT 0,      -- không trả lời / bỏ dở
  exited_handoff INTEGER DEFAULT 0,      -- chuyển human
  avg_time_in_stage_sec INTEGER DEFAULT 0,
  UNIQUE(hotel_id, date, stage)
);
CREATE INDEX IF NOT EXISTS idx_funnel_daily ON funnel_daily_metrics(hotel_id, date DESC);

-- Human review labels (admin flag replies tốt/xấu cho supervised learning)
CREATE TABLE IF NOT EXISTS conversation_labels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL,
  outcome_id INTEGER,                   -- link bot_reply_outcomes.id
  label TEXT NOT NULL,                  -- 'good', 'bad', 'wrong_info', 'off_topic', 'needs_rewrite'
  corrected_reply TEXT,                 -- admin viết lại cho đúng
  notes TEXT,
  labeled_by INTEGER,                   -- mkt_users.id
  created_at INTEGER NOT NULL,
  FOREIGN KEY (outcome_id) REFERENCES bot_reply_outcomes(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_labels_hotel ON conversation_labels(hotel_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_labels_outcome ON conversation_labels(outcome_id);
`);

// ═══════════════════════════════════════════════════════════
// v15 Domain Data — bot trả lời giá động + chính sách + promo
// hotel_policy_rules: cancellation, VIP discount, early-checkin, late-checkout, pet, smoking
// pricing_rules: weekend markup, long-stay discount, early-bird, last-minute, seasonal
// promotions: active promo codes (SONDER2026, BIRTHDAY, ...)
// ═══════════════════════════════════════════════════════════
db.exec(`
-- Policy rules (detailed, nhiều rules/hotel)
CREATE TABLE IF NOT EXISTS hotel_policy_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL,            -- 0 = global apply all hotels
  policy_type TEXT NOT NULL,            -- 'cancellation' | 'early_checkin' | 'late_checkout' | 'vip_discount' | 'pet' | 'smoking' | 'child' | 'damage' | 'payment'
  rule_name TEXT NOT NULL,              -- 'free_48h_cancel', 'vip_tier_regular', ...
  conditions_json TEXT,                 -- {"hours_before_checkin": 48} | {"customer_tier": "vip"} | {"pet_type": "small_dog"}
  effect_json TEXT,                     -- {"refund_percent": 100} | {"discount_percent": 10} | {"allowed": true, "surcharge_vnd": 200000}
  description TEXT,                     -- nội dung bot đọc khi trả lời khách
  priority INTEGER DEFAULT 0,           -- higher = applied first (when multiple match)
  active INTEGER DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_policy_rules_hotel_type ON hotel_policy_rules(hotel_id, policy_type, active);

-- Pricing rules (dynamic price calculator)
CREATE TABLE IF NOT EXISTS pricing_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL,            -- 0 = global
  room_type_code TEXT,                  -- NULL = apply all room types
  rule_type TEXT NOT NULL,              -- 'weekend_markup' | 'long_stay' | 'early_bird' | 'last_minute' | 'seasonal' | 'group'
  rule_name TEXT NOT NULL,              -- 'weekend_fri_sat', 'long_7plus_nights', ...
  conditions_json TEXT,                 -- {"days_of_week": [5,6]} | {"nights_min": 7} | {"days_ahead_max": 3} | {"date_from": "2026-04-30", "date_to": "2026-05-02"}
  modifier_type TEXT NOT NULL,          -- 'percent_add' | 'percent_discount' | 'fixed_add' | 'fixed_discount'
  modifier_value REAL NOT NULL,
  priority INTEGER DEFAULT 0,           -- higher applied first
  stackable INTEGER DEFAULT 1,          -- 0 = exclusive with other rules
  description TEXT,
  active INTEGER DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pricing_rules_hotel_type ON pricing_rules(hotel_id, rule_type, active);

-- Promotions (active codes)
CREATE TABLE IF NOT EXISTS promotions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL DEFAULT 0,  -- 0 = global
  code TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  discount_type TEXT NOT NULL,          -- 'percent' | 'fixed_vnd'
  discount_value REAL NOT NULL,
  max_discount_vnd INTEGER,             -- cap nếu percent
  min_order_vnd INTEGER,
  eligibility_json TEXT,                -- {"first_time_only": true, "customer_tier": ["new", "regular"]}
  usage_limit INTEGER,                  -- total (NULL = unlimited)
  usage_per_customer INTEGER DEFAULT 1,
  used_count INTEGER DEFAULT 0,
  valid_from INTEGER,
  valid_to INTEGER,
  active INTEGER DEFAULT 1,
  description TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_promotions_code ON promotions(code, active);
CREATE INDEX IF NOT EXISTS idx_promotions_valid ON promotions(active, valid_from, valid_to);

-- Track promo usage (anti-abuse + analytics)
CREATE TABLE IF NOT EXISTS promotion_usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  promotion_id INTEGER NOT NULL,
  promotion_code TEXT NOT NULL,
  sender_id TEXT,
  booking_id INTEGER,
  customer_phone TEXT,
  discount_applied_vnd INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (promotion_id) REFERENCES promotions(id)
);
CREATE INDEX IF NOT EXISTS idx_promo_usage_sender ON promotion_usage(sender_id, promotion_id);
CREATE INDEX IF NOT EXISTS idx_promo_usage_booking ON promotion_usage(booking_id);
`);

// ═══════════════════════════════════════════════════════════
// v16 Marketing Audiences — segmentation + broadcast campaigns
// Flow: define audience → cron refresh members → admin create campaign →
//       send Zalo ZNS / FB → track delivery/open/click/conversion
// ═══════════════════════════════════════════════════════════
db.exec(`
-- Audience definitions (segment rules)
CREATE TABLE IF NOT EXISTS marketing_audiences (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL DEFAULT 0,    -- 0 = global
  audience_name TEXT NOT NULL,            -- 'vip_inactive_30d'
  display_name TEXT NOT NULL,             -- 'Khách VIP không hoạt động 30 ngày'
  description TEXT,
  filter_type TEXT NOT NULL,              -- 'sql_rule' | 'custom_fn' | 'manual'
  filter_criteria TEXT NOT NULL,          -- JSON: {tier:"vip", last_booking_days_gte:30}
  sql_query TEXT,                         -- For filter_type='sql_rule' (custom SELECT returning sender_id)
  refresh_interval_min INTEGER DEFAULT 1440,
  last_refreshed_at INTEGER,
  last_refresh_duration_ms INTEGER,
  member_count INTEGER DEFAULT 0,
  active INTEGER DEFAULT 1,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(hotel_id, audience_name)
);
CREATE INDEX IF NOT EXISTS idx_audiences_active ON marketing_audiences(active, hotel_id);

-- Memberships (who's in which audience)
CREATE TABLE IF NOT EXISTS audience_memberships (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  audience_id INTEGER NOT NULL,
  sender_id TEXT,
  customer_phone TEXT,
  customer_name TEXT,
  hotel_id INTEGER,
  metadata TEXT,                          -- JSON {last_booking_at, ltv_vnd, bookings_count, ...}
  added_at INTEGER NOT NULL,
  FOREIGN KEY (audience_id) REFERENCES marketing_audiences(id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_memberships_unique ON audience_memberships(audience_id, sender_id, customer_phone);
CREATE INDEX IF NOT EXISTS idx_memberships_audience ON audience_memberships(audience_id);
CREATE INDEX IF NOT EXISTS idx_memberships_sender ON audience_memberships(sender_id);

-- Broadcast campaigns
CREATE TABLE IF NOT EXISTS broadcast_campaigns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL,
  audience_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  channel TEXT NOT NULL,                  -- 'zalo_zns' | 'fb_message' | 'email' | 'sms'
  template_id TEXT,                       -- Zalo ZNS template_id hoặc FB message template
  template_params TEXT,                   -- JSON variables cho template
  message_content TEXT,                   -- Raw message cho FB/email (ZNS dùng template)
  status TEXT DEFAULT 'draft',            -- 'draft'|'scheduled'|'sending'|'sent'|'failed'|'cancelled'
  scheduled_at INTEGER,
  started_at INTEGER,
  completed_at INTEGER,
  target_count INTEGER DEFAULT 0,
  sent_count INTEGER DEFAULT 0,
  delivered_count INTEGER DEFAULT 0,
  opened_count INTEGER DEFAULT 0,
  clicked_count INTEGER DEFAULT 0,
  converted_count INTEGER DEFAULT 0,
  error_summary TEXT,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (audience_id) REFERENCES marketing_audiences(id)
);
CREATE INDEX IF NOT EXISTS idx_campaigns_status ON broadcast_campaigns(status, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_campaigns_audience ON broadcast_campaigns(audience_id);

-- Per-recipient send tracking
CREATE TABLE IF NOT EXISTS broadcast_sends (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id INTEGER NOT NULL,
  sender_id TEXT,
  customer_phone TEXT,
  customer_name TEXT,
  channel TEXT,
  status TEXT DEFAULT 'queued',           -- 'queued'|'sent'|'delivered'|'opened'|'clicked'|'converted'|'failed'|'blocked'
  provider_msg_id TEXT,                   -- Zalo ZNS tracking_id
  sent_at INTEGER,
  delivered_at INTEGER,
  opened_at INTEGER,
  clicked_at INTEGER,
  converted_at INTEGER,
  converted_booking_id INTEGER,
  error TEXT,
  FOREIGN KEY (campaign_id) REFERENCES broadcast_campaigns(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_sends_campaign ON broadcast_sends(campaign_id, status);
CREATE INDEX IF NOT EXISTS idx_sends_sender ON broadcast_sends(sender_id);
`);

// ═══════════════════════════════════════════════════════════
// v17 Self-Improvement Engine
// - reply_templates: variant pool cho mỗi touchpoint (greeting, show_results, closing, ...)
// - reply_experiments: A/B test config (which variants compete)
// - reply_assignments: deterministic hash(sender×experiment) → variant
// - prompt_lessons: supervised signals từ conversation_labels (do/don't injections)
// ═══════════════════════════════════════════════════════════
db.exec(`
-- Template pool — mỗi row = 1 variant cho 1 touchpoint
CREATE TABLE IF NOT EXISTS reply_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL DEFAULT 0,          -- 0 = global
  template_key TEXT NOT NULL,                    -- 'greeting_new' | 'show_results_empty' | 'show_results_list' | 'closing_ask_phone'
  variant_name TEXT NOT NULL,                    -- 'A' | 'B' | 'C'
  content TEXT NOT NULL,                         -- Template text with {{vars}} placeholders
  vars_schema TEXT,                              -- JSON {vars: ['user_name', 'hotel_name']} — hint
  weight INTEGER DEFAULT 100,                    -- Traffic split (higher = more traffic)
  active INTEGER DEFAULT 1,
  is_winner INTEGER DEFAULT 0,                   -- 1 = promoted winner after A/B test
  impressions INTEGER DEFAULT 0,
  conversions INTEGER DEFAULT 0,
  misunderstood INTEGER DEFAULT 0,
  ghosted INTEGER DEFAULT 0,
  converted_to_lead INTEGER DEFAULT 0,
  booked INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(hotel_id, template_key, variant_name)
);
CREATE INDEX IF NOT EXISTS idx_tmpl_key_active ON reply_templates(template_key, active, weight);

-- A/B experiment config
CREATE TABLE IF NOT EXISTS reply_experiments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL DEFAULT 0,
  experiment_name TEXT NOT NULL,
  template_key TEXT NOT NULL,
  status TEXT DEFAULT 'running',                 -- 'running' | 'winner_selected' | 'stopped'
  min_sample_size INTEGER DEFAULT 50,
  winner_variant_id INTEGER,
  winner_conversion_rate REAL,
  winner_selected_at INTEGER,
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  notes TEXT,
  UNIQUE(hotel_id, template_key, experiment_name)
);
CREATE INDEX IF NOT EXISTS idx_exp_status ON reply_experiments(status, template_key);

-- Assignments (sender × experiment → variant) cho consistency cross-session
CREATE TABLE IF NOT EXISTS reply_assignments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sender_id TEXT NOT NULL,
  experiment_id INTEGER NOT NULL,
  variant_id INTEGER NOT NULL,
  assigned_at INTEGER NOT NULL,
  UNIQUE(sender_id, experiment_id)
);
CREATE INDEX IF NOT EXISTS idx_assign_sender ON reply_assignments(sender_id);
CREATE INDEX IF NOT EXISTS idx_assign_variant ON reply_assignments(variant_id);

-- Supervised lessons extracted từ conversation_labels (admin review từ v13)
CREATE TABLE IF NOT EXISTS prompt_lessons (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL DEFAULT 0,
  lesson_type TEXT NOT NULL,                     -- 'avoid' | 'prefer' | 'tone' | 'fact_correction'
  context TEXT,                                  -- 'greeting' | 'cancellation' | 'any'
  description TEXT NOT NULL,                     -- natural language lesson
  example_bad TEXT,                              -- bot reply that was labeled 'bad'
  example_good TEXT,                             -- admin-provided correction
  source_outcome_id INTEGER,                     -- link bot_reply_outcomes
  source_label_id INTEGER,                       -- link conversation_labels
  injected_count INTEGER DEFAULT 0,              -- how many times injected into prompts
  active INTEGER DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_lessons_context ON prompt_lessons(context, active, lesson_type);
`);

// ═══════════════════════════════════════════════════════════
// v18 Proactive Outreach — bot tự chủ động nhắn khách
// Triggers: pre_checkin_1d, post_checkout_3d, birthday_month,
//           abandoned_cart_2h, funnel_stuck_24h, vip_winback_30d
// ═══════════════════════════════════════════════════════════
db.exec(`
-- Queue + history of proactive outreach attempts
CREATE TABLE IF NOT EXISTS scheduled_outreach (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL DEFAULT 1,
  trigger_type TEXT NOT NULL,                    -- 'pre_checkin_1d' | 'post_checkout_3d' | 'birthday_month' | 'abandoned_cart' | 'funnel_stuck' | 'vip_winback'
  sender_id TEXT,
  customer_phone TEXT,
  customer_name TEXT,
  channel TEXT NOT NULL,                         -- 'zalo_message' | 'zalo_zns' | 'fb_message' | 'telegram'
  template_key TEXT,                             -- Reference reply_templates (optional)
  message_content TEXT,                          -- Final rendered message
  context_json TEXT,                             -- JSON: {booking_id, checkin_date, promo_code, ...}
  status TEXT DEFAULT 'queued',                  -- 'queued' | 'sent' | 'delivered' | 'replied' | 'converted' | 'failed' | 'skipped'
  scheduled_at INTEGER NOT NULL,                 -- When to send
  sent_at INTEGER,
  replied_at INTEGER,
  converted_at INTEGER,
  converted_booking_id INTEGER,
  error TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE(hotel_id, sender_id, trigger_type, scheduled_at)
);
CREATE INDEX IF NOT EXISTS idx_outreach_queue ON scheduled_outreach(status, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_outreach_sender ON scheduled_outreach(sender_id, trigger_type);
CREATE INDEX IF NOT EXISTS idx_outreach_status_sent ON scheduled_outreach(status, sent_at DESC);

-- Rate limit guard: tối đa N outreach/sender/day (chống spam)
CREATE TABLE IF NOT EXISTS outreach_rate_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sender_id TEXT NOT NULL,
  date_str TEXT NOT NULL,                        -- 'YYYY-MM-DD' VN time
  sent_count INTEGER DEFAULT 1,
  UNIQUE(sender_id, date_str)
);
`);

// ═══════════════════════════════════════════════════════════
// v19 Revenue Attribution — track $ tied to every touchpoint
// revenue_events: every booking/promo/upsell as $ event
// attribution_links: booking × (reply_source, variant, audience, campaign, outreach, promo)
// customer_ltv: cached LTV per customer
// ═══════════════════════════════════════════════════════════
db.exec(`
-- Every $ event (booking confirmed/paid, promo applied, upsell)
CREATE TABLE IF NOT EXISTS revenue_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL,
  event_type TEXT NOT NULL,                      -- 'booking_confirmed' | 'promo_applied' | 'upsell' | 'refund'
  booking_id INTEGER,
  sender_id TEXT,
  customer_phone TEXT,
  amount_vnd INTEGER NOT NULL,                   -- Positive = revenue, Negative = refund
  margin_vnd INTEGER,                            -- Estimated profit (after cost)
  currency TEXT DEFAULT 'VND',
  notes TEXT,
  occurred_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rev_booking ON revenue_events(booking_id);
CREATE INDEX IF NOT EXISTS idx_rev_sender ON revenue_events(sender_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_rev_occurred ON revenue_events(occurred_at DESC);

-- Link each booking to the touches that contributed (multi-touch attribution)
CREATE TABLE IF NOT EXISTS attribution_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER NOT NULL,
  sender_id TEXT,
  touch_type TEXT NOT NULL,                      -- 'reply_source' | 'variant' | 'audience' | 'campaign' | 'outreach' | 'promo'
  touch_id TEXT NOT NULL,                        -- reply_source key | variant_id | audience_id | campaign_id | outreach_id | promo_code
  touch_value TEXT,                              -- Display name (variant_name, audience_name, etc.)
  weight REAL DEFAULT 1.0,                       -- Attribution weight (first-touch=1, linear = 1/N, etc.)
  attribution_model TEXT DEFAULT 'linear',       -- 'first_touch' | 'last_touch' | 'linear' | 'time_decay'
  touched_at INTEGER,                            -- When touch happened
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_attr_booking ON attribution_links(booking_id);
CREATE INDEX IF NOT EXISTS idx_attr_touch_type_id ON attribution_links(touch_type, touch_id);
CREATE INDEX IF NOT EXISTS idx_attr_sender ON attribution_links(sender_id);

-- Cached LTV per customer (refreshed when new booking)
CREATE TABLE IF NOT EXISTS customer_ltv (
  sender_id TEXT PRIMARY KEY,
  customer_phone TEXT,
  customer_name TEXT,
  hotel_id INTEGER,
  total_bookings INTEGER DEFAULT 0,
  confirmed_bookings INTEGER DEFAULT 0,
  total_revenue_vnd INTEGER DEFAULT 0,
  avg_order_value_vnd INTEGER DEFAULT 0,
  first_booking_at INTEGER,
  last_booking_at INTEGER,
  predicted_ltv_vnd INTEGER DEFAULT 0,           -- Simple model: total × retention multiplier
  customer_tier TEXT DEFAULT 'new',
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ltv_phone ON customer_ltv(customer_phone);
CREATE INDEX IF NOT EXISTS idx_ltv_total ON customer_ltv(total_revenue_vnd DESC);
`);

// ═══════════════════════════════════════════════════════════
// v21 Multi-platform Publishing
// instagram_accounts: IG Business linked with FB Page (access_token reuse)
// page_crosspost_links: FB Page → FB Page crosspost rules
// share_packages: content package push to Telegram cho admin manual share
// ═══════════════════════════════════════════════════════════
db.exec(`
-- Instagram Business accounts per hotel
CREATE TABLE IF NOT EXISTS instagram_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL,
  ig_business_id TEXT NOT NULL UNIQUE,        -- Instagram Business Account ID
  ig_username TEXT,
  linked_fb_page_id INTEGER,                  -- pages.id — reuse access_token
  access_token TEXT,                          -- override nếu có token riêng
  active INTEGER DEFAULT 1,
  last_published_at INTEGER,
  total_posts INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (linked_fb_page_id) REFERENCES pages(id)
);
CREATE INDEX IF NOT EXISTS idx_ig_hotel ON instagram_accounts(hotel_id, active);

-- FB Page → Page crosspost configuration
CREATE TABLE IF NOT EXISTS page_crosspost_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_page_id INTEGER NOT NULL,            -- Primary page (source of truth)
  target_page_id INTEGER NOT NULL,            -- Also publish here
  delay_minutes INTEGER DEFAULT 20,           -- v22: 20 min default (safer ToS)
  modify_caption TEXT,                        -- Optional: prefix/suffix modification
  active INTEGER DEFAULT 1,
  created_at INTEGER NOT NULL,
  UNIQUE(source_page_id, target_page_id),
  FOREIGN KEY (source_page_id) REFERENCES pages(id),
  FOREIGN KEY (target_page_id) REFERENCES pages(id)
);
CREATE INDEX IF NOT EXISTS idx_xpost_source ON page_crosspost_links(source_page_id, active);

-- Share packages — bot gen content → admin manual share vào groups
CREATE TABLE IF NOT EXISTS share_packages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL,
  source_post_id INTEGER,                     -- posts.id hoặc news_post_drafts.id
  source_type TEXT,                           -- 'fb_post' | 'ci_remix' | 'news_draft' | 'manual'
  caption TEXT NOT NULL,
  image_url TEXT,                             -- Direct link hoặc /media/ path
  hashtags TEXT,                              -- JSON array
  suggested_groups TEXT,                      -- JSON: [{name, url, category}]
  shared_to_groups TEXT,                      -- JSON: admin đã share vào group nào
  status TEXT DEFAULT 'pending',              -- 'pending' | 'shared' | 'dismissed'
  pushed_to_telegram_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_share_status ON share_packages(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_share_hotel ON share_packages(hotel_id, created_at DESC);

-- Suggested FB groups database (admin manually curate)
CREATE TABLE IF NOT EXISTS suggested_fb_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL DEFAULT 0,
  name TEXT NOT NULL,
  url TEXT,
  category TEXT,                              -- 'hotel_enthusiasts' | 'du_lich' | 'digital_nomad' | 'homestay_vn' | 'business_travel'
  member_count INTEGER,
  notes TEXT,
  active INTEGER DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sug_groups_cat ON suggested_fb_groups(active, category);

-- v22: Dead Letter Queue cho posts fail quá 3 lần
CREATE TABLE IF NOT EXISTS failed_posts_dlq (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_type TEXT NOT NULL,                    -- 'post' | 'news_draft' | 'remix_draft' | 'ig_publish' | 'crosspost'
  source_id INTEGER NOT NULL,                   -- Reference row id
  hotel_id INTEGER,
  page_id INTEGER,
  caption TEXT,
  image_url TEXT,
  last_error TEXT,
  retry_count INTEGER DEFAULT 3,
  first_failed_at INTEGER NOT NULL,
  last_failed_at INTEGER NOT NULL,
  moved_to_dlq_at INTEGER NOT NULL,
  admin_notified INTEGER DEFAULT 0,
  admin_notified_at INTEGER,
  resolved INTEGER DEFAULT 0,
  resolved_at INTEGER,
  resolution_note TEXT
);
CREATE INDEX IF NOT EXISTS idx_dlq_source ON failed_posts_dlq(source_type, source_id);
CREATE INDEX IF NOT EXISTS idx_dlq_resolved ON failed_posts_dlq(resolved, moved_to_dlq_at DESC);
`);

// ═══════════════════════════════════════════════════════════
// v14 Sync Hub — Event broker giữa OTA Web team & VP MKT Bot
// Mục đích: OTA push availability updates + Bot push bookings → PMS
// HMAC-signed, audit logged, rate limited.
// ═══════════════════════════════════════════════════════════
db.exec(`
-- API keys cho các team gọi sync hub
CREATE TABLE IF NOT EXISTS sync_api_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key_id TEXT UNIQUE NOT NULL,          -- 'ota-web-prod', 'bot-internal'
  secret TEXT NOT NULL,                 -- HMAC SHA256 secret (64 chars)
  team_name TEXT NOT NULL,
  permissions TEXT NOT NULL,            -- JSON array: ['write_availability', 'read_bookings']
  active INTEGER DEFAULT 1,
  created_at INTEGER NOT NULL,
  last_used_at INTEGER,
  request_count INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_sync_keys_active ON sync_api_keys(active, key_id);

-- Availability layer: room_type × date
CREATE TABLE IF NOT EXISTS sync_availability (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL,
  room_type_code TEXT NOT NULL,         -- match hotel_room_catalog.room_key
  date_str TEXT NOT NULL,               -- 'YYYY-MM-DD' VN timezone
  total_rooms INTEGER NOT NULL DEFAULT 0,
  available_rooms INTEGER NOT NULL DEFAULT 0,
  base_price INTEGER,                   -- VND per night
  stop_sell INTEGER DEFAULT 0,          -- manual block
  source TEXT DEFAULT 'ota',            -- 'ota' | 'bot' | 'manual' | 'seed'
  updated_at INTEGER NOT NULL,
  UNIQUE(hotel_id, room_type_code, date_str)
);
CREATE INDEX IF NOT EXISTS idx_sync_avail_hotel_date ON sync_availability(hotel_id, date_str);
CREATE INDEX IF NOT EXISTS idx_sync_avail_date ON sync_availability(date_str, available_rooms);
CREATE INDEX IF NOT EXISTS idx_sync_avail_updated ON sync_availability(updated_at);

-- Booking shared layer: bot + OTA + PMS cùng dùng
CREATE TABLE IF NOT EXISTS sync_bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL,
  source TEXT NOT NULL,                 -- 'bot' | 'ota' | 'walk_in'
  source_ref TEXT,                      -- internal ID của source system
  pms_booking_id TEXT,                  -- set bởi OTA team khi đã note PMS
  room_type_code TEXT NOT NULL,
  checkin_date TEXT NOT NULL,
  checkout_date TEXT NOT NULL,
  nights INTEGER NOT NULL DEFAULT 1,
  guests INTEGER DEFAULT 2,
  total_price INTEGER,
  deposit_amount INTEGER,
  deposit_paid INTEGER DEFAULT 0,
  deposit_proof_url TEXT,
  customer_name TEXT,
  customer_phone TEXT,
  customer_email TEXT,
  status TEXT DEFAULT 'hold',           -- 'hold'(15min) | 'confirmed' | 'synced' | 'cancelled' | 'checked_in' | 'no_show'
  expires_at INTEGER,                   -- cho status='hold'
  synced_to_pms_at INTEGER,
  sender_id TEXT,
  created_by TEXT,                      -- 'bot' | 'admin' | 'ota_import'
  notes TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sync_bookings_hotel_date ON sync_bookings(hotel_id, checkin_date);
CREATE INDEX IF NOT EXISTS idx_sync_bookings_status ON sync_bookings(status, updated_at);
CREATE INDEX IF NOT EXISTS idx_sync_bookings_pending_pms ON sync_bookings(status, synced_to_pms_at);
CREATE INDEX IF NOT EXISTS idx_sync_bookings_expires ON sync_bookings(status, expires_at);

-- Audit log (moi request in/out)
CREATE TABLE IF NOT EXISTS sync_events_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_type TEXT NOT NULL,             -- 'availability_push' | 'booking_hold' | 'booking_confirm' | 'pms_sync_done'
  direction TEXT,                       -- 'inbound' | 'outbound'
  actor TEXT,                           -- key_id của API key hoặc 'bot_internal'
  hotel_id INTEGER,
  payload_json TEXT,
  hmac_verified INTEGER,
  http_status INTEGER,
  error TEXT,
  duration_ms INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sync_events_type ON sync_events_log(event_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sync_events_actor ON sync_events_log(actor, created_at DESC);
`);

// 1.1 Migration: thêm hotel_id vào các bảng hiện tại (safe — chỉ ADD COLUMN nếu chưa có)
function safeAddColumn(table: string, column: string, type: string, defaultVal?: string) {
  try {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
    if (!cols.find(c => c.name === column)) {
      const def = defaultVal !== undefined ? ` DEFAULT ${defaultVal}` : '';
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}${def}`);
      console.log(`[db] Added ${table}.${column}`);
    }
  } catch (e) {
    console.error(`[db] migrate ${table}.${column} failed:`, e);
  }
}

// Thêm hotel_id vào tất cả bảng MKT hiện tại
safeAddColumn('pages', 'hotel_id', 'INTEGER', '1');
safeAddColumn('posts', 'hotel_id', 'INTEGER', '1');
safeAddColumn('campaigns', 'hotel_id', 'INTEGER', '1');
safeAddColumn('media', 'hotel_id', 'INTEGER', '1');
safeAddColumn('auto_reply_log', 'hotel_id', 'INTEGER', '1');
safeAddColumn('knowledge_wiki', 'hotel_id', 'INTEGER', '1');
safeAddColumn('ai_usage_log', 'hotel_id', 'INTEGER', '1');
safeAddColumn('ab_experiments', 'hotel_id', 'INTEGER', '1');
safeAddColumn('pending_bookings', 'hotel_id', 'INTEGER', '1');
safeAddColumn('telegram_chats', 'hotel_id', 'INTEGER', '1');
safeAddColumn('settings', 'hotel_id', 'INTEGER', '1');

// v2 Phase 1: SaaS subscription tracking
safeAddColumn('mkt_hotels', 'plan_expires_at', 'INTEGER');
safeAddColumn('mkt_hotels', 'trial_ends_at', 'INTEGER');
safeAddColumn('mkt_hotels', 'onboarding_step', 'TEXT', `'pending'`);
safeAddColumn('subscription_requests', 'proof_url', 'TEXT');
safeAddColumn('subscription_requests', 'amount', 'INTEGER');
safeAddColumn('subscription_requests', 'admin_note', 'TEXT');
safeAddColumn('subscription_requests', 'reviewed_by', 'INTEGER');
safeAddColumn('subscription_requests', 'reviewed_at', 'INTEGER');
safeAddColumn('subscription_requests', 'ref_code', 'TEXT');

// Kill switch: KS tạm tắt bot cho hotel
safeAddColumn('mkt_hotels', 'bot_paused_until', 'INTEGER');
safeAddColumn('mkt_hotels', 'bot_pause_reason', 'TEXT');

// Self-signup (standalone users, không qua OTA DB)
safeAddColumn('mkt_users', 'password_hash', 'TEXT');
safeAddColumn('mkt_users', 'phone', 'TEXT');
safeAddColumn('mkt_users', 'signup_source', 'TEXT');   // 'self' | 'ota' | 'invite' | 'fb_oauth'
safeAddColumn('mkt_hotels', 'industry', 'TEXT', `'hotel'`);
safeAddColumn('mkt_hotels', 'website_url', 'TEXT');
// v7: link marketing hotel tenant to OTA hotel in knowledge base
safeAddColumn('mkt_hotels', 'ota_hotel_id', 'INTEGER');

// v6 Sprint 3: Memory recall — embed user messages for semantic search
safeAddColumn('conversation_memory', 'embedding', 'BLOB');

// v8: Smart Intent Training Pipeline (Q&A cache + human review + feedback loop)
db.exec(`
CREATE TABLE IF NOT EXISTS qa_training_cache (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL,

  -- Input
  customer_question TEXT NOT NULL,
  question_embedding BLOB,
  question_hash TEXT,

  -- Output
  ai_response TEXT NOT NULL,
  ai_provider TEXT NOT NULL,
  ai_model TEXT,
  ai_tokens_used INTEGER DEFAULT 0,

  -- Lifecycle
  tier TEXT NOT NULL DEFAULT 'pending',
  admin_notes TEXT,
  admin_edited_response TEXT,
  admin_user_id INTEGER,
  approved_at INTEGER,

  -- Metrics
  hits_count INTEGER DEFAULT 0,
  positive_feedback INTEGER DEFAULT 0,
  negative_feedback INTEGER DEFAULT 0,
  feedback_score REAL DEFAULT 0,

  -- Context
  intent_category TEXT,
  context_tags TEXT,

  -- Timestamps
  created_at INTEGER NOT NULL,
  last_hit_at INTEGER,
  last_reviewed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_qa_hotel_tier ON qa_training_cache(hotel_id, tier);
CREATE INDEX IF NOT EXISTS idx_qa_hash ON qa_training_cache(question_hash);
CREATE INDEX IF NOT EXISTS idx_qa_feedback ON qa_training_cache(feedback_score DESC);
CREATE INDEX IF NOT EXISTS idx_qa_last_hit ON qa_training_cache(last_hit_at DESC);

CREATE TABLE IF NOT EXISTS qa_feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  qa_cache_id INTEGER NOT NULL,
  customer_id TEXT,
  sentiment TEXT,
  signal TEXT,
  follow_up_message TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (qa_cache_id) REFERENCES qa_training_cache(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_qa_fb_cache ON qa_feedback(qa_cache_id);
CREATE INDEX IF NOT EXISTS idx_qa_fb_created ON qa_feedback(created_at DESC);

-- v9 News Pipeline: ingest RSS → classify → angle → Sonder spin → admin review → publish
CREATE TABLE IF NOT EXISTS news_articles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  url TEXT NOT NULL UNIQUE,
  url_hash TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  source TEXT NOT NULL,
  source_tier TEXT,                    -- 'AAA' | 'AA' | 'A' (credibility)
  published_at INTEGER NOT NULL,
  fetched_at INTEGER NOT NULL,
  lang TEXT DEFAULT 'vi',
  -- Classification (Phase N-2)
  is_travel_relevant INTEGER DEFAULT 0,
  relevance_score REAL DEFAULT 0,
  impact_score REAL DEFAULT 0,
  political_risk REAL DEFAULT 0,
  region TEXT,
  angle_hint TEXT,
  title_embedding BLOB,                -- cho dedupe similarity (Phase N-2)
  -- State machine
  status TEXT DEFAULT 'ingested',
    -- ingested | filtered_out | angle_generated | safety_failed
    -- | pending_review | approved | rejected | published
  status_note TEXT,
  created_at INTEGER NOT NULL,
  last_state_change_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_news_url_hash ON news_articles(url_hash);
CREATE INDEX IF NOT EXISTS idx_news_published ON news_articles(published_at DESC);
CREATE INDEX IF NOT EXISTS idx_news_status ON news_articles(status);
CREATE INDEX IF NOT EXISTS idx_news_source ON news_articles(source);

CREATE TABLE IF NOT EXISTS news_post_drafts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  article_id INTEGER NOT NULL,
  hotel_id INTEGER NOT NULL,
  page_id INTEGER,
  draft_angle TEXT NOT NULL,            -- từ Gemini
  draft_post TEXT NOT NULL,             -- sau Sonder spin
  edited_post TEXT,                     -- admin edit
  image_url TEXT,
  hashtags TEXT,                        -- JSON array
  -- Safety (Phase N-4)
  safety_flags TEXT,                    -- JSON {keyword_hits, tone, criticism, offensive, fact_source}
  auto_rejected INTEGER DEFAULT 0,
  rejection_reason TEXT,
  -- Publish
  status TEXT DEFAULT 'pending',
    -- pending | approved | rejected | published | failed
  scheduled_at INTEGER,
  published_at INTEGER,
  fb_post_id TEXT,
  admin_user_id INTEGER,
  admin_notes TEXT,
  ai_provider TEXT,                     -- provider đã sinh angle
  ai_tokens_used INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (article_id) REFERENCES news_articles(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_news_drafts_status_hotel ON news_post_drafts(status, hotel_id);
CREATE INDEX IF NOT EXISTS idx_news_drafts_scheduled ON news_post_drafts(status, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_news_drafts_article ON news_post_drafts(article_id);

-- v12 Content Intelligence: phân tích bài cạnh tranh + remix thành Sonder voice
CREATE TABLE IF NOT EXISTS inspiration_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL DEFAULT 1,
  source_name TEXT,                       -- "Vinpearl Official FB", "Booking.com", ...
  source_url TEXT,                         -- URL bài viết gốc (nếu có)
  source_type TEXT DEFAULT 'facebook',     -- facebook | instagram | tiktok | blog | other
  original_text TEXT NOT NULL,             -- Nội dung bài gốc (admin paste)
  language TEXT DEFAULT 'vi',
  -- Engagement metrics (nếu admin nhập / auto scrape)
  likes INTEGER DEFAULT 0,
  comments INTEGER DEFAULT 0,
  shares INTEGER DEFAULT 0,
  reach INTEGER DEFAULT 0,
  engagement_rate REAL DEFAULT 0,          -- calculated
  -- AI analysis
  pattern_hook TEXT,                       -- curiosity_question | number_shock | story | ...
  pattern_emotion TEXT,                    -- excitement | nostalgia | urgency | fomo | ...
  pattern_structure TEXT,                  -- problem-solution | listicle | story-arc | ...
  pattern_cta TEXT,                        -- soft_inquiry | direct_book | share | ...
  topic_tags TEXT,                         -- JSON array
  ai_insights TEXT,                        -- AI explain vì sao bài này hiệu quả
  remix_angle_suggestions TEXT,            -- JSON array — các góc admin có thể remix
  admin_notes TEXT,
  status TEXT DEFAULT 'analyzed',          -- pending | analyzed | archived
  created_at INTEGER NOT NULL,
  analyzed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_inspiration_hotel ON inspiration_posts(hotel_id, created_at DESC);

CREATE TABLE IF NOT EXISTS remix_drafts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  inspiration_id INTEGER,                  -- source inspiration
  hotel_id INTEGER NOT NULL,
  remix_angle TEXT,                        -- admin chọn angle nào
  remix_text TEXT NOT NULL,
  brand_voice TEXT DEFAULT 'friendly',
  hashtags TEXT,                           -- JSON array
  ai_provider TEXT,
  ai_tokens_used INTEGER DEFAULT 0,
  status TEXT DEFAULT 'draft',             -- draft | approved | published | discarded
  scheduled_at INTEGER,
  published_at INTEGER,
  fb_post_id TEXT,
  admin_user_id INTEGER,
  admin_notes TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (inspiration_id) REFERENCES inspiration_posts(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_remix_status ON remix_drafts(status, hotel_id);
`);

// v7: Hotel Knowledge Layer — AI-synthesized bot-ready data
db.exec(`
CREATE TABLE IF NOT EXISTS hotel_profile (
  hotel_id INTEGER PRIMARY KEY,
  ota_hotel_id INTEGER,
  name_canonical TEXT NOT NULL,
  name_en TEXT,
  city TEXT,
  district TEXT,
  address TEXT,
  latitude REAL,
  longitude REAL,
  geohash TEXT,
  phone TEXT,
  star_rating INTEGER,
  target_segment TEXT,
  brand_voice TEXT,
  ai_summary_vi TEXT,
  ai_summary_en TEXT,
  usp_top3 TEXT,
  nearby_landmarks TEXT,
  manual_override INTEGER NOT NULL DEFAULT 0,
  synthesized_at INTEGER,
  synthesized_by TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_hp_geohash ON hotel_profile(geohash);
CREATE INDEX IF NOT EXISTS idx_hp_city ON hotel_profile(city);

CREATE TABLE IF NOT EXISTS hotel_room_catalog (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL,
  room_key TEXT NOT NULL,
  display_name_vi TEXT NOT NULL,
  display_name_en TEXT,
  price_weekday INTEGER NOT NULL DEFAULT 0,
  price_weekend INTEGER NOT NULL DEFAULT 0,
  price_hourly INTEGER,
  max_guests INTEGER NOT NULL DEFAULT 2,
  bed_config TEXT,
  size_m2 INTEGER,
  amenities TEXT,
  photos_urls TEXT,
  description_vi TEXT,
  updated_at INTEGER NOT NULL,
  UNIQUE(hotel_id, room_key)
);
CREATE INDEX IF NOT EXISTS idx_hrc_hotel ON hotel_room_catalog(hotel_id);

CREATE TABLE IF NOT EXISTS hotel_amenities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL,
  category TEXT NOT NULL,
  name_vi TEXT NOT NULL,
  name_en TEXT,
  free INTEGER NOT NULL DEFAULT 1,
  hours TEXT,
  note TEXT,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ha_hotel ON hotel_amenities(hotel_id);

CREATE TABLE IF NOT EXISTS hotel_policies (
  hotel_id INTEGER PRIMARY KEY,
  checkin_time TEXT,
  checkout_time TEXT,
  cancellation_text TEXT,
  deposit_percent INTEGER,
  pet_allowed INTEGER NOT NULL DEFAULT 0,
  child_policy TEXT,
  payment_methods TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS hotel_knowledge_embeddings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL,
  chunk_type TEXT NOT NULL,
  chunk_text TEXT NOT NULL,
  embedding BLOB,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_hke_hotel ON hotel_knowledge_embeddings(hotel_id, chunk_type);

CREATE TABLE IF NOT EXISTS etl_sync_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at INTEGER NOT NULL,
  finished_at INTEGER,
  status TEXT NOT NULL,
  hotels_total INTEGER DEFAULT 0,
  hotels_ok INTEGER DEFAULT 0,
  hotels_failed INTEGER DEFAULT 0,
  provider_gemini INTEGER DEFAULT 0,
  provider_fallback INTEGER DEFAULT 0,
  duration_ms INTEGER,
  trigger_source TEXT,
  error_summary TEXT
);
CREATE INDEX IF NOT EXISTS idx_esl_started ON etl_sync_log(started_at DESC);

CREATE TABLE IF NOT EXISTS etl_hotel_failures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sync_log_id INTEGER NOT NULL,
  ota_hotel_id INTEGER,
  hotel_name TEXT,
  reason TEXT,
  retry_count INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL
);
`);

// These migrations must run after the v7 hotel_profile base table above is
// created. Running them earlier made a clean install silently miss CHDV fields.
safeAddColumn('hotel_profile', 'property_type', 'TEXT');
safeAddColumn('hotel_profile', 'rental_type', 'TEXT', `'per_night'`);
safeAddColumn('hotel_profile', 'product_group', 'TEXT');
safeAddColumn('hotel_profile', 'scraped_data', 'TEXT');
safeAddColumn('hotel_profile', 'monthly_price_from', 'INTEGER');
safeAddColumn('hotel_profile', 'monthly_price_to', 'INTEGER');
safeAddColumn('hotel_profile', 'min_stay_months', 'INTEGER');
safeAddColumn('hotel_profile', 'deposit_months', 'INTEGER');
safeAddColumn('hotel_profile', 'utilities_included', 'INTEGER');
safeAddColumn('hotel_profile', 'full_kitchen', 'INTEGER');
safeAddColumn('hotel_profile', 'washing_machine', 'INTEGER');
safeAddColumn('hotel_profile', 'scraped_at', 'INTEGER');
safeAddColumn('hotel_profile', 'data_source', 'TEXT');

// ═══════════════════════════════════════════════════════════════════
// v10 Đợt 1: Unified Hotel Bot Context View
// ═══════════════════════════════════════════════════════════════════
// Gộp 4 knowledge sources (mkt_hotels + hotel_profile + room_catalog +
// amenities + policies) thành 1 view duy nhất cho bot query.
// Resolves hotel_id mismatch: mkt_hotels.id <-> hotel_profile.hotel_id
// (thực chất là ota_hotel_id) qua mkt_hotels.ota_hotel_id link.
//
// DROP + CREATE để luôn reflect schema mới nhất (view không có data).
db.exec(`
DROP VIEW IF EXISTS v_hotel_bot_context;
CREATE VIEW v_hotel_bot_context AS
SELECT
  -- Keys (bot có thể lookup bằng mkt.id hoặc ota_hotel_id)
  mh.id AS mkt_hotel_id,
  mh.ota_hotel_id,
  hp.hotel_id AS profile_hotel_id,
  -- Basic
  COALESCE(hp.name_canonical, mh.name) AS name,
  hp.name_en,
  mh.slug,
  mh.plan,
  mh.status AS hotel_status,
  -- Location
  hp.city, hp.district, hp.address,
  hp.latitude, hp.longitude, hp.geohash,
  hp.phone,
  hp.star_rating,
  -- Classification (Sonder: monthly_apartment vs nightly_stay)
  hp.property_type, hp.rental_type, hp.product_group, hp.target_segment,
  -- Brand voice (friendly | formal | luxury) — inject vào bot prompt
  COALESCE(hp.brand_voice, 'friendly') AS brand_voice,
  -- AI-synthesized content
  hp.ai_summary_vi, hp.ai_summary_en,
  hp.usp_top3, hp.nearby_landmarks,
  -- Apartment-specific (monthly rental)
  hp.monthly_price_from, hp.monthly_price_to,
  hp.min_stay_months, hp.deposit_months,
  hp.full_kitchen, hp.washing_machine, hp.utilities_included,
  -- Raw scraped blob (JSON) cho fallback parsing
  hp.scraped_data,
  hp.data_source, hp.synthesized_at, hp.scraped_at,
  -- Aggregated counts cho bot biết sẵn sàng bao nhiêu data
  (SELECT COUNT(*) FROM hotel_room_catalog WHERE hotel_id = hp.hotel_id) AS rooms_count,
  (SELECT COUNT(*) FROM hotel_amenities WHERE hotel_id = hp.hotel_id) AS amenities_count,
  CASE WHEN (SELECT 1 FROM hotel_policies WHERE hotel_id = hp.hotel_id) = 1 THEN 1 ELSE 0 END AS has_policies,
  -- Price hints (nightly)
  (SELECT MIN(price_weekday) FROM hotel_room_catalog
    WHERE hotel_id = hp.hotel_id AND price_weekday > 0) AS price_min_vnd,
  (SELECT MAX(price_weekday) FROM hotel_room_catalog
    WHERE hotel_id = hp.hotel_id AND price_weekday > 0) AS price_max_vnd,
  (SELECT MIN(price_hourly) FROM hotel_room_catalog
    WHERE hotel_id = hp.hotel_id AND price_hourly > 0) AS price_hourly_min_vnd
FROM mkt_hotels mh
LEFT JOIN hotel_profile hp ON hp.ota_hotel_id = mh.ota_hotel_id
WHERE mh.status != 'deleted';
`);

// View rooms: đơn giản + enriched
db.exec(`
DROP VIEW IF EXISTS v_hotel_rooms;
CREATE VIEW v_hotel_rooms AS
SELECT
  mh.id AS mkt_hotel_id,
  mh.ota_hotel_id,
  hrc.id, hrc.room_key,
  hrc.display_name_vi, hrc.display_name_en,
  hrc.price_weekday, hrc.price_weekend, hrc.price_hourly,
  hrc.max_guests, hrc.bed_config, hrc.size_m2,
  hrc.amenities, hrc.photos_urls, hrc.description_vi,
  hrc.updated_at
FROM hotel_room_catalog hrc
LEFT JOIN mkt_hotels mh ON mh.ota_hotel_id = hrc.hotel_id;
`);

// View amenities: grouped by category
db.exec(`
DROP VIEW IF EXISTS v_hotel_amenities;
CREATE VIEW v_hotel_amenities AS
SELECT
  mh.id AS mkt_hotel_id,
  mh.ota_hotel_id,
  ha.category, ha.name_vi, ha.name_en,
  ha.free, ha.hours, ha.note
FROM hotel_amenities ha
LEFT JOIN mkt_hotels mh ON mh.ota_hotel_id = ha.hotel_id;
`);

console.log('[db] Created unified bot views: v_hotel_bot_context + v_hotel_rooms + v_hotel_amenities');

// ═══════════════════════════════════════════════════════════
// v24 — Sync Coordinator v2: outbox + conflicts + webhook logs
// Mục đích: bi-directional sync MKT ↔ OTA với retry, DLQ, idempotency
// ═══════════════════════════════════════════════════════════
db.exec(`
-- Outbox: queue các op CẦN PUSH từ MKT → OTA (create booking, update customer, etc.)
CREATE TABLE IF NOT EXISTS sync_outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  idempotency_key TEXT NOT NULL UNIQUE,     -- UUID v4, tránh duplicate khi retry
  op_type TEXT NOT NULL,                    -- 'push_booking' | 'update_customer' | 'push_review' | 'cancel_booking'
  hotel_id INTEGER,
  aggregate_id TEXT,                        -- id object (e.g. booking_id)
  payload_json TEXT NOT NULL,               -- JSON body gửi cho OTA
  status TEXT NOT NULL DEFAULT 'pending',   -- pending | in_flight | pushed | failed | dlq
  attempts INTEGER NOT NULL DEFAULT 0,
  next_retry_at INTEGER,                    -- epoch ms cho exponential backoff
  last_error TEXT,
  ota_response_json TEXT,                   -- response OTA trả về khi thành công
  ota_ref TEXT,                             -- ref/id bên OTA trả về (e.g. pms_booking_id)
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  pushed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_outbox_status_retry ON sync_outbox(status, next_retry_at);
CREATE INDEX IF NOT EXISTS idx_outbox_hotel ON sync_outbox(hotel_id, status);
CREATE INDEX IF NOT EXISTS idx_outbox_created ON sync_outbox(created_at DESC);

-- Webhook inbound log: dedup + audit raw payload từ OTA
CREATE TABLE IF NOT EXISTS sync_webhook_inbound (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL UNIQUE,            -- dedup key
  event_type TEXT NOT NULL,                 -- 'booking_created' | 'booking_cancelled' | 'payment_confirmed' | ...
  source TEXT NOT NULL,                     -- 'ota' | 'booking.com' | 'agoda' | ...
  hotel_id INTEGER,
  payload_json TEXT NOT NULL,
  hmac_verified INTEGER DEFAULT 0,
  processed INTEGER DEFAULT 0,
  processed_at INTEGER,
  error TEXT,
  received_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_webhook_processed ON sync_webhook_inbound(processed, received_at);
CREATE INDEX IF NOT EXISTS idx_webhook_event_type ON sync_webhook_inbound(event_type, received_at DESC);

-- Conflicts: khi 2 bên cùng update → record để manual review
CREATE TABLE IF NOT EXISTS sync_conflicts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL,                -- 'booking' | 'availability' | 'customer'
  entity_id TEXT NOT NULL,
  field_name TEXT NOT NULL,
  mkt_value TEXT,
  ota_value TEXT,
  resolution TEXT,                          -- 'mkt_wins' | 'ota_wins' | 'merged' | 'manual_pending'
  resolved_by TEXT,                         -- rule name hoặc user_id
  auto_resolved INTEGER DEFAULT 1,
  created_at INTEGER NOT NULL,
  resolved_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_conflicts_entity ON sync_conflicts(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS idx_conflicts_manual ON sync_conflicts(resolution) WHERE resolution = 'manual_pending';
`);
console.log('[db] Sync Coordinator v2 tables ready (sync_outbox + sync_webhook_inbound + sync_conflicts)');

// ═══════════════════════════════════════════════════════════
// v25 — Product-First Auto Post (daily)
//   Mục tiêu: mỗi ngày 1 bài product spotlight về 1 property Sonder.
//   Dedup image + hotel + caption theme để không lặp.
// ═══════════════════════════════════════════════════════════
db.exec(`
-- Lịch sử đã đăng — dedup + analytics
CREATE TABLE IF NOT EXISTS auto_post_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scheduled_date TEXT NOT NULL,               -- YYYY-MM-DD (VN time)
  hotel_id INTEGER NOT NULL,                  -- = ota_hotel_id
  post_id INTEGER,                            -- FK → posts after publish
  image_url TEXT,
  image_fingerprint TEXT,                     -- hash của URL hoặc perceptual hash
  angle_used TEXT,                            -- signature|comparison|testimonial|price|location
  caption_hash TEXT,                          -- dedup caption
  status TEXT NOT NULL DEFAULT 'planned',     -- planned|generated|published|failed|skipped
  engagement_json TEXT,                       -- 7d cached: reactions/comments/shares
  conversion_count INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL,
  published_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_auto_hist_hotel_date ON auto_post_history(hotel_id, scheduled_date DESC);
CREATE INDEX IF NOT EXISTS idx_auto_hist_fingerprint ON auto_post_history(image_fingerprint);
CREATE INDEX IF NOT EXISTS idx_auto_hist_date ON auto_post_history(scheduled_date DESC);

-- Blacklist ảnh (bị lỗi, manual skip, không phù hợp)
CREATE TABLE IF NOT EXISTS auto_post_image_blacklist (
  fingerprint TEXT PRIMARY KEY,
  image_url TEXT,
  hotel_id INTEGER,
  reason TEXT,
  added_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_blacklist_hotel ON auto_post_image_blacklist(hotel_id);

-- Plan 7 ngày tới (admin preview + edit)
CREATE TABLE IF NOT EXISTS auto_post_plan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  scheduled_date TEXT NOT NULL UNIQUE,
  hotel_id INTEGER NOT NULL,
  angle TEXT NOT NULL,
  image_url TEXT,
  image_fingerprint TEXT,
  caption_draft TEXT,
  admin_note TEXT,
  status TEXT NOT NULL DEFAULT 'planned',     -- planned|approved|generated|published|skipped
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_auto_plan_status ON auto_post_plan(status, scheduled_date);
`);
console.log('[db] v25 Product Auto Post tables ready (history + blacklist + plan)');

// ═══════════════════════════════════════════════════════════
// v26 Phase C Day 1 — Real Guest Reviews
// OTA push review data qua webhook/sync → bot dùng cho testimonial angle
// ═══════════════════════════════════════════════════════════
db.exec(`
CREATE TABLE IF NOT EXISTS hotel_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  review_ota_id TEXT UNIQUE,                -- OTA-side review ID (for dedup)
  hotel_id INTEGER NOT NULL,                -- = ota_hotel_id
  reviewer_name TEXT,                       -- "Nguyễn Văn A"
  reviewer_avatar_url TEXT,
  rating REAL,                              -- 1.0 - 5.0
  review_text TEXT,                         -- Full review content
  review_highlights TEXT,                   -- JSON: ["sạch sẽ", "vị trí"]
  language TEXT DEFAULT 'vi',
  verified INTEGER DEFAULT 0,               -- verified stayed guest
  stay_duration_nights INTEGER,
  stay_month_year TEXT,                     -- "4/2026" (privacy: no exact dates)
  source_channel TEXT,                      -- 'direct' | 'booking.com' | 'agoda'
  images_json TEXT,                         -- review photos (if any)
  used_in_posts INTEGER DEFAULT 0,          -- counter: đã dùng bao lần
  last_used_at INTEGER,                     -- khi nào dùng lần cuối (cooldown)
  approved_for_marketing INTEGER DEFAULT 1, -- admin có thể unmark
  created_at INTEGER NOT NULL,
  synced_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reviews_hotel_rating ON hotel_reviews(hotel_id, rating DESC);
CREATE INDEX IF NOT EXISTS idx_reviews_usable ON hotel_reviews(hotel_id, approved_for_marketing, last_used_at);
`);
console.log('[db] v26 hotel_reviews table ready (Real Guest Reviews)');

// ═══════════════════════════════════════════════════════════
// v27 — Agentic Templates (DB-driven, admin can edit anytime)
// ═══════════════════════════════════════════════════════════
db.exec(`
CREATE TABLE IF NOT EXISTS agentic_templates (
  id TEXT PRIMARY KEY,                        -- slug: 'first_contact_warm'
  category TEXT NOT NULL,                     -- discovery|gathering|info|objection|decision|handoff|misc
  description TEXT,                           -- admin note
  trigger_conditions TEXT,                    -- JSON: {intent, turn_range, has_tier, sub_category, keywords}
  content TEXT NOT NULL,                      -- Mustache: "Dạ chào {{customerName}} ạ"
  quick_replies TEXT,                         -- JSON array: [{title, payload}]
  confidence REAL DEFAULT 0.9,                -- how confident to use this template
  active INTEGER DEFAULT 1,
  hits INTEGER DEFAULT 0,                     -- analytics: used count
  conversions INTEGER DEFAULT 0,              -- led to booking
  last_used_at INTEGER,
  hotel_id INTEGER DEFAULT 0,                 -- 0 = global, else per-hotel override
  version INTEGER DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_agentic_cat ON agentic_templates(category, active);
CREATE INDEX IF NOT EXISTS idx_agentic_hotel ON agentic_templates(hotel_id, active);

-- Version history (rollback support)
CREATE TABLE IF NOT EXISTS agentic_templates_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  template_id TEXT NOT NULL,
  version INTEGER,
  content TEXT,
  trigger_conditions TEXT,
  quick_replies TEXT,
  changed_by TEXT,
  changed_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_agentic_hist ON agentic_templates_history(template_id, changed_at DESC);

-- v27B: AI-proposed template suggestions (admin review queue)
CREATE TABLE IF NOT EXISTS agentic_template_suggestions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  suggested_id TEXT NOT NULL,              -- slug proposed by AI, ví dụ 'refund_inquiry'
  category TEXT NOT NULL,
  description TEXT,
  content TEXT NOT NULL,                    -- Mustache-like content proposed
  trigger_conditions TEXT,                  -- JSON
  quick_replies TEXT,                       -- JSON array
  confidence REAL DEFAULT 0.7,              -- AI's confidence in this suggestion
  evidence_json TEXT,                       -- JSON: { conversations: [...], stats: {...} }
  analysis_source TEXT,                     -- 'stuck_turns' | 'handoff_log' | 'low_hit_templates' | 'pattern_repeat'
  status TEXT DEFAULT 'pending',            -- pending | approved | rejected | edited
  reviewed_by TEXT,
  reviewed_at INTEGER,
  reviewed_note TEXT,                       -- Admin feedback khi reject/edit
  approved_template_id TEXT,                -- Nếu approved → id của template cuối cùng
  hotel_id INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_suggestion_status ON agentic_template_suggestions(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_suggestion_source ON agentic_template_suggestions(analysis_source);

-- v27 Polish: Selection decision log (debug + analytics)
CREATE TABLE IF NOT EXISTS agentic_template_selections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sender_id TEXT NOT NULL,
  hotel_id INTEGER,
  template_id TEXT NOT NULL,
  context_json TEXT,                        -- Full context at decision time
  candidates_json TEXT,                     -- Top 3 candidates + scores
  confidence_score REAL,
  turn_number INTEGER,
  intent TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sel_sender ON agentic_template_selections(sender_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sel_template ON agentic_template_selections(template_id, created_at DESC);

-- v27 Polish: Track which template was last used per sender (for markConversion)
CREATE TABLE IF NOT EXISTS agentic_template_tracking (
  sender_id TEXT PRIMARY KEY,
  last_template_id TEXT NOT NULL,
  last_template_variant TEXT,             -- v27 Phase 5: track which A/B variant was picked
  last_template_category TEXT,
  last_sent_at INTEGER NOT NULL,
  conversion_marked INTEGER DEFAULT 0,
  click_tracked INTEGER DEFAULT 0
);

-- v27 Phase 5: A/B variants — multiple content versions per template, weighted random pick
CREATE TABLE IF NOT EXISTS agentic_template_variants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  template_id TEXT NOT NULL,              -- parent template
  variant_key TEXT NOT NULL,              -- 'A' | 'B' | 'C' ...
  content TEXT NOT NULL,
  quick_replies TEXT,                     -- JSON array
  weight REAL DEFAULT 0.5,                -- 0-1, weighted random
  active INTEGER DEFAULT 1,
  impressions INTEGER DEFAULT 0,
  clicks INTEGER DEFAULT 0,               -- Quick-reply click count
  conversions INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(template_id, variant_key)
);
CREATE INDEX IF NOT EXISTS idx_variant_template ON agentic_template_variants(template_id, active);
`);
console.log('[db] v27 agentic_templates + suggestions + selections + variants tables ready (DB-driven template engine)');

// v27 Phase 5: Safe additive columns for existing tables (CREATE IF NOT EXISTS skips new columns on existing tables)
try {
  const tplCols = db.prepare(`PRAGMA table_info(agentic_templates)`).all() as any[];
  if (!tplCols.some(r => r.name === 'clicks')) {
    db.exec(`ALTER TABLE agentic_templates ADD COLUMN clicks INTEGER DEFAULT 0`);
    console.log('[db] added clicks column to agentic_templates');
  }

  const trackCols = db.prepare(`PRAGMA table_info(agentic_template_tracking)`).all() as any[];
  if (!trackCols.some(r => r.name === 'last_template_variant')) {
    db.exec(`ALTER TABLE agentic_template_tracking ADD COLUMN last_template_variant TEXT`);
    console.log('[db] added last_template_variant column to agentic_template_tracking');
  }
  if (!trackCols.some(r => r.name === 'click_tracked')) {
    db.exec(`ALTER TABLE agentic_template_tracking ADD COLUMN click_tracked INTEGER DEFAULT 0`);
    console.log('[db] added click_tracked column to agentic_template_tracking');
  }
} catch (e: any) { console.warn('[db] v27 Phase 5 migration fail:', e?.message); }

// v27 CAO (Context-Aware Opener) — LLM đọc history trước khi chào
db.exec(`
CREATE TABLE IF NOT EXISTS agentic_opening_cache (
  sender_id TEXT PRIMARY KEY,
  action TEXT NOT NULL,                       -- greet_new | resume_context | acknowledge_return
  context_relevance REAL,                     -- 0-1, LLM's relevance assessment
  summary_previous TEXT,                      -- "Tuần trước khách hỏi..."
  suggested_opening TEXT,                     -- Custom text (nếu resume_context)
  personalization_json TEXT,                  -- JSON extras
  fallback_template_id TEXT,                  -- Template ID nếu không custom
  confidence REAL,
  llm_provider TEXT,                          -- gemini_flash | groq | deepseek | ollama
  llm_cost_tokens INTEGER,
  cached_at INTEGER NOT NULL,
  used_at INTEGER,
  was_effective INTEGER                       -- NULL pending | 1 positive response | 0 drop
);
CREATE INDEX IF NOT EXISTS idx_cao_cached ON agentic_opening_cache(cached_at DESC);
CREATE INDEX IF NOT EXISTS idx_cao_action ON agentic_opening_cache(action, was_effective);

-- v27 Auto-Promote: daily log of winner analysis (cần 7-day streak để auto-promote)
CREATE TABLE IF NOT EXISTS agentic_variant_winner_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  template_id TEXT NOT NULL,
  winner_key TEXT,
  winner_conv_rate REAL,
  runner_up_key TEXT,
  runner_up_conv_rate REAL,
  confidence TEXT,                            -- low | medium | high
  total_impressions INTEGER,
  logged_at INTEGER NOT NULL,
  auto_promoted INTEGER DEFAULT 0             -- 1 nếu day này trigger auto-promote
);
CREATE INDEX IF NOT EXISTS idx_winner_log ON agentic_variant_winner_log(template_id, logged_at DESC);
`);
console.log('[db] v27 CAO + auto-promote log tables ready');

// ═══════════════════════════════════════════════════════════
// VIDEO STUDIO — Module RIÊNG, tách biệt với chatbot/agentic
// All tables prefixed `video_*` để isolation rõ ràng.
// ═══════════════════════════════════════════════════════════
db.exec(`
-- Brand Kit: bộ nhận diện thương hiệu (intro/outro, LUT, voice, style)
CREATE TABLE IF NOT EXISTS video_brand_kits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL DEFAULT 'Default',
  intro_clip_url TEXT,                        -- 3-5s intro (cached, reused)
  outro_clip_url TEXT,                        -- 3s outro (CTA + logo)
  logo_url TEXT,
  logo_position TEXT DEFAULT 'top_right',     -- top_right | top_left | bottom_right
  primary_color TEXT DEFAULT '#FF6B35',
  secondary_color TEXT DEFAULT '#2B2B2B',
  subtitle_font TEXT DEFAULT 'Montserrat-Bold',
  subtitle_style TEXT DEFAULT 'yellow_bottom_shadow',
  subtitle_color TEXT DEFAULT '#FFEB3B',
  color_lut_file TEXT,                        -- Path to .cube LUT file
  aspect_ratio TEXT DEFAULT '9:16',           -- 9:16 | 1:1 | 16:9
  resolution TEXT DEFAULT '1080x1920',
  voice_id TEXT,                              -- ElevenLabs voice ID
  voice_settings_json TEXT,                   -- { stability, similarity_boost, style }
  music_mood TEXT DEFAULT 'upbeat_travel',    -- Mood key để pick music
  watermark_opacity REAL DEFAULT 0.7,
  active INTEGER DEFAULT 1,
  is_default INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- Series: gom video theo chủ đề cho consistency xuyên suốt
CREATE TABLE IF NOT EXISTS video_series (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,                         -- "Tips du lịch hot"
  description TEXT,
  brand_kit_id INTEGER,
  episode_template TEXT,                      -- JSON: hook/scene count/cta structure
  theme_lock_json TEXT,                       -- { style, mood, audience }
  total_episodes INTEGER DEFAULT 0,
  current_episode INTEGER DEFAULT 0,
  status TEXT DEFAULT 'active',               -- active | paused | completed
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (brand_kit_id) REFERENCES video_brand_kits(id)
);

-- Projects: 1 row = 1 video
CREATE TABLE IF NOT EXISTS video_projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  series_id INTEGER,
  brand_kit_id INTEGER,
  title TEXT NOT NULL,
  topic TEXT NOT NULL,
  hook_question TEXT,                         -- Câu hook (5s đầu)
  target_duration_sec INTEGER DEFAULT 90,
  tier TEXT DEFAULT 'stock',                  -- stock | hybrid | premium
  status TEXT DEFAULT 'draft',                -- draft|scripting|script_review|visuals|voice_review|composing|qc_review|approved|scheduled|published|failed
  script_json TEXT,                           -- { hook, scenes: [...], cta }
  visual_mode TEXT DEFAULT 'stock',
  voice_profile_id TEXT,                      -- Override brand kit voice if set
  music_track_url TEXT,
  draft_video_url TEXT,                       -- Composed preview
  final_video_url TEXT,                       -- Approved final
  thumbnail_url TEXT,
  caption_text TEXT,                          -- Caption cho FB/IG/Zalo
  published_to TEXT,                          -- JSON array [{ platform, post_id, url, published_at }]
  cost_cents INTEGER DEFAULT 0,
  error_log TEXT,
  generated_by TEXT,                          -- Admin email
  scheduled_publish_at INTEGER,               -- Timestamp nếu schedule
  reviewed_at_gate1 INTEGER,                  -- Script approved timestamp
  reviewed_at_gate2 INTEGER,                  -- Voice approved
  reviewed_at_gate3 INTEGER,                  -- Visuals approved
  reviewed_at_gate4 INTEGER,                  -- Final approved
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (series_id) REFERENCES video_series(id),
  FOREIGN KEY (brand_kit_id) REFERENCES video_brand_kits(id)
);
CREATE INDEX IF NOT EXISTS idx_video_proj_status ON video_projects(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_video_proj_series ON video_projects(series_id);

-- Scenes: chi tiết từng scene của video
CREATE TABLE IF NOT EXISTS video_scenes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL,
  scene_index INTEGER NOT NULL,               -- 0 = hook, 1+ = main scenes, last = cta
  kind TEXT DEFAULT 'main',                   -- hook | main | cta
  text TEXT,                                  -- Voiceover text cho scene này
  duration_sec REAL,
  visual_prompt TEXT,                         -- AI visual description (cho stock search hoặc AI gen)
  visual_provider TEXT,                       -- pexels | pixabay | runway | luma | hailuo
  visual_url TEXT,                            -- Clip file URL/path
  visual_cached_id INTEGER,                   -- Reference to video_stock_cache
  voice_segment_url TEXT,                     -- TTS audio segment
  status TEXT DEFAULT 'pending',              -- pending | generating | ready | failed
  retry_count INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (project_id) REFERENCES video_projects(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_video_scenes_proj ON video_scenes(project_id, scene_index);

-- Content ideas: pool chủ đề travel tips hot
CREATE TABLE IF NOT EXISTS video_content_ideas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  topic TEXT NOT NULL,
  description TEXT,
  target_audience TEXT,                       -- "du khách trẻ", "gia đình", ...
  source_url TEXT,
  source_type TEXT,                           -- rss | reddit | google_trends | ai_generated | manual
  relevance_score REAL DEFAULT 0.5,
  trending_score REAL DEFAULT 0.5,            -- Từ Google Trends
  seasonal_tag TEXT,                          -- tet | summer | holiday | evergreen
  used_project_id INTEGER,                    -- NULL nếu chưa dùng, id project nếu đã dùng
  discovered_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_video_ideas_unused ON video_content_ideas(used_project_id, relevance_score DESC);

-- Stock footage cache (Pexels/Pixabay dedup để tiết kiệm API quota)
CREATE TABLE IF NOT EXISTS video_stock_cache (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  query TEXT NOT NULL,                        -- Search query đã dùng
  provider TEXT NOT NULL,                     -- pexels | pixabay
  clip_id TEXT,                               -- External ID from provider
  clip_url TEXT NOT NULL,
  thumbnail_url TEXT,
  duration_sec REAL,
  width INTEGER,
  height INTEGER,
  license TEXT DEFAULT 'CC0',
  photographer TEXT,
  photographer_url TEXT,
  tags TEXT,                                  -- Comma-separated
  cached_at INTEGER NOT NULL,
  used_count INTEGER DEFAULT 0,
  last_used_at INTEGER,
  UNIQUE(provider, clip_id)
);
CREATE INDEX IF NOT EXISTS idx_video_stock_query ON video_stock_cache(query);

-- Publish log: track khi publish video lên platforms
CREATE TABLE IF NOT EXISTS video_publish_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL,
  platform TEXT NOT NULL,                     -- facebook | instagram | zalo | youtube
  platform_post_id TEXT,
  platform_url TEXT,
  status TEXT NOT NULL,                       -- queued | uploading | published | failed
  error_msg TEXT,
  engagement_json TEXT,                       -- { views, likes, comments, shares }
  last_metrics_at INTEGER,
  published_at INTEGER,
  FOREIGN KEY (project_id) REFERENCES video_projects(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_video_publish_log ON video_publish_log(project_id, platform);

-- Cost ledger: track cost từng API call để monitor spend
CREATE TABLE IF NOT EXISTS video_cost_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER,
  provider TEXT,                              -- elevenlabs | runway | pexels (free but track calls)
  operation TEXT,                             -- tts | video_gen | stock_fetch
  units_used INTEGER,                         -- chars / seconds / calls
  cost_cents INTEGER,
  metadata_json TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_video_cost_proj ON video_cost_ledger(project_id);
`);
console.log('[db] Video Studio module tables ready (isolated block)');

// ═══════════════════════════════════════════════════════════
// V2.1: Daily Tips Engine — Rail B (T2/T4/T6 1 video/ngày)
// Tách biệt với Story Engine (Rail A T5/T7) và Weekend Special (Rail C CN)
// ═══════════════════════════════════════════════════════════
db.exec(`
CREATE TABLE IF NOT EXISTS tips_videos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,

  -- Content
  category TEXT NOT NULL,             -- booking_tips | sonder_areas | seasonal_trends
  topic TEXT NOT NULL,                -- "5 sai lầm khi đặt vé máy bay"
  hook_pattern TEXT,                  -- number | authority | question | time | contradiction
  hook_text TEXT NOT NULL,            -- final hook (winner if A/B done)
  hook_variants_json TEXT,            -- {A: "...", B: "..."} for A/B test
  selected_variant TEXT,              -- 'A' | 'B' (winner key)

  -- Script structure
  tips_json TEXT NOT NULL,            -- [{number, title, text, visual_query, ...}]
  cta_text TEXT,
  caption_text TEXT,                  -- final caption for FB/IG/YT
  hashtags_json TEXT,
  duration_sec REAL,

  -- Voice
  voice_id TEXT,                      -- ElevenLabs voice (default: energetic)
  voice_audio_path TEXT,              -- single concatenated audio
  voice_segments_json TEXT,           -- [{tip_idx, audio_path, duration}]

  -- Music
  bgm_path TEXT,
  bgm_mood TEXT DEFAULT 'energetic',

  -- Output
  video_url TEXT,
  thumbnail_url TEXT,
  draft_video_url TEXT,               -- pre-approve preview
  final_video_url TEXT,               -- post-approve final

  -- Status (state machine — same pattern as story/video-studio)
  status TEXT DEFAULT 'draft',        -- draft|generating|script_review|visuals|voice|composing|qc_review|approved|scheduled|published|failed
  scheduled_at INTEGER,
  published_at INTEGER,

  -- Multi-platform publish tracking
  fb_post_ids TEXT,                   -- JSON array [{page_id, post_id, published_at}]
  yt_video_id TEXT,
  yt_video_url TEXT,
  ig_media_id TEXT,
  zalo_article_id TEXT,

  -- Engagement analytics
  view_count INTEGER DEFAULT 0,
  view_through_3s INTEGER DEFAULT 0,
  view_through_25 INTEGER DEFAULT 0,
  view_through_50 INTEGER DEFAULT 0,
  view_through_75 INTEGER DEFAULT 0,
  view_through_complete INTEGER DEFAULT 0,
  like_count INTEGER DEFAULT 0,
  share_count INTEGER DEFAULT 0,
  comment_count INTEGER DEFAULT 0,
  save_count INTEGER DEFAULT 0,
  click_count INTEGER DEFAULT 0,
  conversion_count INTEGER DEFAULT 0,

  -- Meta
  cost_cents INTEGER DEFAULT 0,
  error_log TEXT,
  generated_by TEXT,                  -- 'cron' | 'manual:email'
  reviewed_at_gate1 INTEGER,          -- script approved
  reviewed_at_gate2 INTEGER,          -- voice approved
  reviewed_at_gate3 INTEGER,          -- final approved

  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tips_status ON tips_videos(status, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_tips_category ON tips_videos(category, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tips_published ON tips_videos(published_at DESC);

-- Tips ideas pool (generated once via Claude, picked by cron rotation)
CREATE TABLE IF NOT EXISTS tips_ideas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL,             -- booking_tips | sonder_areas | seasonal_trends
  topic TEXT NOT NULL,
  description TEXT,
  hook_pattern TEXT,                  -- preferred pattern
  target_audience TEXT,
  relevance_score REAL DEFAULT 0.7,
  trending_score REAL DEFAULT 0.5,
  seasonal_tag TEXT,                  -- evergreen | tet | summer | holiday
  used_video_id INTEGER,              -- NULL = unused
  discovered_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_tips_ideas_unused ON tips_ideas(used_video_id, category, relevance_score DESC);

-- Hook variants A/B testing
CREATE TABLE IF NOT EXISTS tips_hook_experiments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  video_id INTEGER NOT NULL,
  variant_key TEXT NOT NULL,          -- 'A' | 'B'
  hook_text TEXT NOT NULL,
  hook_pattern TEXT,
  -- Per-platform metrics (denormalized for fast query)
  fb_view_count INTEGER DEFAULT 0,
  fb_ctr REAL DEFAULT 0,
  yt_view_count INTEGER DEFAULT 0,
  yt_avg_view_dur REAL DEFAULT 0,
  total_score REAL DEFAULT 0,         -- composite engagement
  is_winner INTEGER DEFAULT 0,
  promoted_at INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (video_id) REFERENCES tips_videos(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_tips_exp_video ON tips_hook_experiments(video_id);
`);
console.log('[db] V2.1 tips_videos + tips_ideas + tips_hook_experiments tables ready');

// ═══════════════════════════════════════════════════════════
// V2.2: Weekend Special Engine — Rail C (CN 19:00 1 video/tuần)
// 4 themes rotation theo tuần-of-tháng (1st/2nd/3rd/4th Sunday)
//   1. day_in_area      — "1 ngày ở [khu vực]" (Q1/Tân Bình/Bình Thạnh)
//   2. inside_sonder    — "Trong phòng Sonder có gì?" (room features)
//   3. guest_story      — "Khách [country] đến Sonder vì..."
//   4. why_sonder       — "Why Sonder không giống KS thường"
// ═══════════════════════════════════════════════════════════
db.exec(`
CREATE TABLE IF NOT EXISTS weekend_videos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,

  -- Theme identification
  theme_type TEXT NOT NULL,               -- day_in_area | inside_sonder | guest_story | why_sonder
  theme_subject TEXT,                     -- "Q1" | "Sonder Airport room 305" | "Korean guest" | "value pitch"

  -- Content
  topic TEXT NOT NULL,
  hook_text TEXT,
  cta_text TEXT,
  caption_text TEXT,
  hashtags_json TEXT,
  script_json TEXT NOT NULL,              -- [{scene_idx, beat, text, visual_prompt, visual_query, mood, duration_sec}]
  scenes_count INTEGER DEFAULT 8,
  duration_sec REAL,

  -- Voice (premium for weekend)
  voice_id TEXT,
  voice_audio_path TEXT,
  voice_segments_json TEXT,

  -- Visuals (mixed AI + stock)
  visuals_json TEXT,                      -- [{type: 'ai'|'stock', source, local_path, scene_idx}]

  -- Music
  bgm_path TEXT,
  bgm_mood TEXT DEFAULT 'cinematic',

  -- Output
  draft_video_url TEXT,
  final_video_url TEXT,
  thumbnail_url TEXT,                     -- Custom AI-gen thumbnail

  -- Status
  status TEXT DEFAULT 'draft',            -- same state machine as tips
  scheduled_at INTEGER,
  published_at INTEGER,

  -- Multi-platform publish
  fb_post_ids TEXT,
  yt_video_id TEXT,
  yt_video_url TEXT,
  ig_media_id TEXT,

  -- Engagement (denormalized cho fast query)
  view_count INTEGER DEFAULT 0,
  like_count INTEGER DEFAULT 0,
  share_count INTEGER DEFAULT 0,
  comment_count INTEGER DEFAULT 0,
  save_count INTEGER DEFAULT 0,
  click_count INTEGER DEFAULT 0,

  -- Meta
  cost_cents INTEGER DEFAULT 0,
  error_log TEXT,
  generated_by TEXT,
  reviewed_at_gate1 INTEGER,              -- script approved
  reviewed_at_gate3 INTEGER,              -- final approved

  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_weekend_status ON weekend_videos(status, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_weekend_theme ON weekend_videos(theme_type, created_at DESC);

-- Theme schedule tracking (1 video/tuần, theme rotate by Sunday-of-month)
CREATE TABLE IF NOT EXISTS weekend_theme_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  iso_week TEXT NOT NULL,                 -- "2026-W18"
  sunday_date INTEGER NOT NULL,           -- Sunday epoch ms VN
  sunday_of_month INTEGER NOT NULL,       -- 1, 2, 3, 4, 5
  theme_type TEXT NOT NULL,
  theme_subject TEXT,                     -- specific subject picked
  video_id INTEGER,                       -- linked video_id
  status TEXT DEFAULT 'planned',          -- planned | published | skipped
  created_at INTEGER NOT NULL,
  FOREIGN KEY (video_id) REFERENCES weekend_videos(id) ON DELETE SET NULL,
  UNIQUE (iso_week)
);
CREATE INDEX IF NOT EXISTS idx_weekend_theme_log_date ON weekend_theme_log(sunday_date DESC);
`);
console.log('[db] V2.2 weekend_videos + weekend_theme_log tables ready');

// ═══════════════════════════════════════════════════════════
// V3 ANTHOLOGY: Sonder Stories — Multi-arc web storytelling
// Skill reference: sonder-storytelling
// ═══════════════════════════════════════════════════════════
db.exec(`
-- Character pool (Linh, Tuấn, Vy, Khanh, Hà, Tài + future)
CREATE TABLE IF NOT EXISTS story_characters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  age INTEGER,
  gender TEXT,
  role TEXT,                              -- main_protagonist | staff_anchor | external_observer | returning_guest | family_visitor | long_term_resident
  backstory TEXT NOT NULL,
  visual_prompt TEXT NOT NULL,
  signature_props TEXT,                   -- JSON array
  voice_style TEXT,
  voice_id_override TEXT,
  appearance_count INTEGER DEFAULT 0,
  status TEXT DEFAULT 'active',
  created_at INTEGER NOT NULL
);

-- Location pool
CREATE TABLE IF NOT EXISTS story_locations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  area TEXT,
  signature_details TEXT,                 -- JSON array
  visual_prompt_addon TEXT,
  recurring_elements TEXT,                -- JSON array
  appearance_count INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL
);

-- Brand values registry
CREATE TABLE IF NOT EXISTS story_brand_values (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  value_key TEXT UNIQUE NOT NULL,
  value_label_vn TEXT NOT NULL,
  description TEXT,
  example_actions TEXT,                   -- JSON array
  appearance_count INTEGER DEFAULT 0
);

-- Logo placement library
CREATE TABLE IF NOT EXISTS story_logo_placements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  placement_key TEXT UNIQUE NOT NULL,
  placement_label TEXT,
  visual_prompt_addon TEXT,
  alpha_strength REAL DEFAULT 0.35,
  description TEXT
);

-- ⭐ ARCS (multi-season, multi-character)
CREATE TABLE IF NOT EXISTS story_arcs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  arc_slug TEXT UNIQUE NOT NULL,          -- linh_season_1 | tuan_backstory | vy_cafe
  character_slug TEXT NOT NULL,           -- main character of this arc
  season_no INTEGER DEFAULT 1,
  arc_title TEXT NOT NULL,
  premise TEXT,
  episodes_planned INTEGER NOT NULL,
  episodes_published INTEGER DEFAULT 0,
  status TEXT DEFAULT 'planned',          -- planned | active | completed | paused
  next_arc_slug TEXT,                     -- arc nào sẽ continue sau khi arc này kết
  started_at INTEGER,
  ended_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_arcs_status ON story_arcs(status, character_slug);

-- ⭐ ARC EPISODES — link episode → arc + beat
CREATE TABLE IF NOT EXISTS story_arc_episodes (
  arc_id INTEGER NOT NULL,
  episode_id INTEGER NOT NULL,            -- FK to story_episodes
  arc_episode_no INTEGER NOT NULL,        -- 1, 2, 3 within arc
  beat TEXT,                              -- inciting | escalation | midpoint | climax | resolution
  prerequisites TEXT,                     -- JSON array of episode_ids cần xem trước
  thread_advances TEXT,                   -- JSON array advances made this episode
  PRIMARY KEY (arc_id, arc_episode_no)
);
CREATE INDEX IF NOT EXISTS idx_arc_eps_episode ON story_arc_episodes(episode_id);

-- ⭐ CONTINUITY FACTS — anti-contradiction tracking
CREATE TABLE IF NOT EXISTS story_continuity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fact_key TEXT NOT NULL,                 -- "linh.has_ex_in_dn" | "tuan.years_at_sonder" | "vy.daughter_age"
  fact_value TEXT NOT NULL,
  established_episode_id INTEGER,         -- FK story_episodes
  established_at INTEGER NOT NULL,
  superseded_at INTEGER,                  -- nếu fact thay đổi
  notes TEXT
);
CREATE INDEX IF NOT EXISTS idx_continuity_key ON story_continuity(fact_key, established_at DESC);
`);
console.log('[db] V3 anthology tables ready (characters, locations, values, logos, arcs, arc_episodes, continuity)');

// Extend story_episodes for anthology metadata
try {
  const storyEpisodesExists = db.prepare(
    `SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'story_episodes'`,
  ).get();
  if (storyEpisodesExists) {
  const cols = (db.prepare(`SELECT name FROM pragma_table_info('story_episodes')`).all() as any[]).map((r: any) => r.name);
  if (!cols.includes('character_ids')) db.exec(`ALTER TABLE story_episodes ADD COLUMN character_ids TEXT`);
  if (!cols.includes('location_id')) db.exec(`ALTER TABLE story_episodes ADD COLUMN location_id INTEGER`);
  if (!cols.includes('brand_values_json')) db.exec(`ALTER TABLE story_episodes ADD COLUMN brand_values_json TEXT`);
  if (!cols.includes('logo_placements_json')) db.exec(`ALTER TABLE story_episodes ADD COLUMN logo_placements_json TEXT`);
  if (!cols.includes('arc_id')) db.exec(`ALTER TABLE story_episodes ADD COLUMN arc_id INTEGER`);
  if (!cols.includes('slot')) db.exec(`ALTER TABLE story_episodes ADD COLUMN slot TEXT`);
  if (!cols.includes('hook_surface')) db.exec(`ALTER TABLE story_episodes ADD COLUMN hook_surface TEXT`);
  if (!cols.includes('hook_arc')) db.exec(`ALTER TABLE story_episodes ADD COLUMN hook_arc TEXT`);
  // V3.1 — anthology video output metadata
  if (!cols.includes('final_video_url')) db.exec(`ALTER TABLE story_episodes ADD COLUMN final_video_url TEXT`);
  if (!cols.includes('video_duration_sec')) db.exec(`ALTER TABLE story_episodes ADD COLUMN video_duration_sec INTEGER`);
  if (!cols.includes('anthology_script_json')) db.exec(`ALTER TABLE story_episodes ADD COLUMN anthology_script_json TEXT`);
  if (!cols.includes('anthology_voice_json')) db.exec(`ALTER TABLE story_episodes ADD COLUMN anthology_voice_json TEXT`);
  if (!cols.includes('anthology_visuals_json')) db.exec(`ALTER TABLE story_episodes ADD COLUMN anthology_visuals_json TEXT`);
  if (!cols.includes('bgm_path')) db.exec(`ALTER TABLE story_episodes ADD COLUMN bgm_path TEXT`);
  if (!cols.includes('cost_cents')) db.exec(`ALTER TABLE story_episodes ADD COLUMN cost_cents INTEGER DEFAULT 0`);
  if (!cols.includes('updated_at')) db.exec(`ALTER TABLE story_episodes ADD COLUMN updated_at INTEGER`);
  // V3.2 — multi-platform publish (FB Reels + YouTube Shorts)
  if (!cols.includes('yt_video_id')) db.exec(`ALTER TABLE story_episodes ADD COLUMN yt_video_id TEXT`);
  // V3.3 — idempotency cho postPublishBookkeeping (prevent dup facts on re-publish)
  if (!cols.includes('bookkept_at')) db.exec(`ALTER TABLE story_episodes ADD COLUMN bookkept_at INTEGER`);
  }
} catch (e: any) { console.warn('[db] V3 alter story_episodes:', e?.message); }

// ═══════════════════════════════════════════════════════════
// V4 — SONDER CINEMA (long-form 5-7 phút, 1 tập/tuần)
// TÁCH BIỆT 100% với Anthology — riêng tables, riêng infrastructure
// Reference skill: sonder-cinema
// ═══════════════════════════════════════════════════════════
db.exec(`
CREATE TABLE IF NOT EXISTS cinema_series (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  series_slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'active',     -- active | paused
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS cinema_episodes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  series_id INTEGER NOT NULL,
  episode_no INTEGER NOT NULL,
  title TEXT,                                 -- "Một Đêm Ở Sonder"
  primary_character_slug TEXT,                -- linh | tuan | vy | khanh | ha | tai
  secondary_chars_json TEXT,                  -- JSON array ["tuan"]
  premise TEXT,                               -- 1-2 sentences concept
  status TEXT NOT NULL DEFAULT 'draft',       -- draft | generating_script | storyboard
                                              -- generating_video | synthesizing_voice |
                                              -- composing | qc_review | approved |
                                              -- published | failed
  shot_count INTEGER,
  total_duration_target_sec INTEGER,          -- 360 default
  total_duration_actual_sec INTEGER,
  total_words_vn INTEGER,
  brand_values_used_json TEXT,                -- ["warm_like_home", "understand_local"]
  bgm_mood TEXT,                              -- warm | calm | cinematic | intimate | uplifting
  cold_open_text TEXT,
  title_card_text TEXT,
  closing_line TEXT,
  caption_yt TEXT,
  caption_fb_teaser TEXT,
  hashtags_json TEXT,
  script_json TEXT,                           -- full script (multi-act)
  storyboard_json TEXT,                       -- 18-23 shots với tool routing
  voice_segments_json TEXT,                   -- per-shot voice segments
  final_video_url TEXT,                       -- YT-style 6 min full
  teaser_video_url TEXT,                      -- 60s FB Reels cut
  yt_video_id TEXT,
  fb_video_id TEXT,
  cost_cents_estimate INTEGER,                -- pre-flight estimate
  cost_cents_actual INTEGER,                  -- sum from cinema_costs_log
  cost_breakdown_json TEXT,                   -- {veo: 4500, hailuo: 2000, ...}
  scheduled_at INTEGER,
  generated_at INTEGER,
  published_at INTEGER,
  generated_by TEXT,
  error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER,
  UNIQUE (series_id, episode_no)
);
CREATE INDEX IF NOT EXISTS idx_cinema_eps_status ON cinema_episodes(status, scheduled_at);
CREATE INDEX IF NOT EXISTS idx_cinema_eps_char ON cinema_episodes(primary_character_slug);

CREATE TABLE IF NOT EXISTS cinema_shots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  episode_id INTEGER NOT NULL,
  shot_no INTEGER NOT NULL,                   -- 1..23
  act TEXT,                                   -- cold_open | title | act1 | act2 | act3 | outro
  shot_type TEXT NOT NULL,                    -- HERO_ESTABLISHING | CHARACTER_SCENE
                                              -- ATMOSPHERIC_BROLL | TALKING_HEAD
  provider TEXT,                              -- veo | hailuo | seedance | hedra
  prompt TEXT NOT NULL,                       -- ENG prompt cho video gen
  voiceover_text TEXT,                        -- VN text (nếu shot này có VO)
  voiceover_audio_path TEXT,                  -- local mp3 path
  duration_target_sec REAL NOT NULL,
  duration_actual_sec REAL,
  generated_video_url TEXT,
  generated_video_path TEXT,
  cost_cents INTEGER DEFAULT 0,
  retry_count INTEGER DEFAULT 0,
  status TEXT DEFAULT 'pending',              -- pending | generating | done | failed
  error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER,
  UNIQUE (episode_id, shot_no)
);
CREATE INDEX IF NOT EXISTS idx_cinema_shots_ep ON cinema_shots(episode_id, shot_no);
CREATE INDEX IF NOT EXISTS idx_cinema_shots_status ON cinema_shots(status);

CREATE TABLE IF NOT EXISTS cinema_costs_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  episode_id INTEGER,                         -- nullable nếu standalone test
  shot_id INTEGER,                            -- nullable nếu episode-level (voice)
  provider TEXT NOT NULL,                     -- veo | hailuo | seedance | hedra | elevenlabs | claude
  operation TEXT,                             -- video_gen | voice_synth | script_gen
  duration_sec REAL,
  units INTEGER,                              -- chars cho voice, seconds cho video
  cost_cents INTEGER NOT NULL,
  request_id TEXT,                            -- API request ID nếu có
  notes TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cinema_costs_ep ON cinema_costs_log(episode_id, created_at);
CREATE INDEX IF NOT EXISTS idx_cinema_costs_provider ON cinema_costs_log(provider, created_at);
`);
console.log('[db] V4 Cinema tables ready (cinema_series + cinema_episodes + cinema_shots + cinema_costs_log)');

// ═══════════════════════════════════════════════════════════
// v23 — intent_logs: log mọi message qua Gemini Intent Classifier
// Mục đích: analytics + training data cho tuning classifier + debug
// ═══════════════════════════════════════════════════════════
db.exec(`
CREATE TABLE IF NOT EXISTS intent_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER NOT NULL,
  sender_id TEXT NOT NULL,
  channel TEXT,                         -- 'fb' | 'zalo' | 'web' | 'api'
  user_message TEXT NOT NULL,           -- tin gốc của khách (truncate 500)
  msg_length INTEGER,                   -- length cho analytics
  fsm_stage TEXT,                       -- FSM stage khi classify
  primary_intent TEXT,                  -- booking | info_question | greeting | ...
  sub_category TEXT,                    -- price | amenity | wifi | ...
  confidence REAL,                      -- 0-1
  in_knowledge_base INTEGER,            -- 1/0
  needs_clarification INTEGER,          -- 1/0
  is_faq_intent INTEGER,                -- 1/0 (v23)
  pause_slot_filling INTEGER,           -- 1/0 (v23)
  extracted_slots TEXT,                 -- JSON: slots detected
  classifier_provider TEXT,             -- 'gemini_flash' | 'ollama' | 'groq'
  classifier_latency_ms INTEGER,
  routed_to TEXT,                       -- route taken: 'rag' | 'funnel' | 'policy' | 'promo' | 'pricing' | 'generic' | ...
  reply_fingerprint TEXT,               -- first 30 chars of bot reply để trace duplicate
  greeting_gated INTEGER DEFAULT 0,     -- 1 nếu greeting bị gate skip
  error TEXT,                           -- nếu classifier fail
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_intent_logs_hotel_created ON intent_logs(hotel_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_intent_logs_sender ON intent_logs(sender_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_intent_logs_intent ON intent_logs(primary_intent, sub_category);
CREATE INDEX IF NOT EXISTS idx_intent_logs_route ON intent_logs(routed_to, created_at DESC);
`);
console.log('[db] intent_logs table ready (v23)');

// ═══════════════════════════════════════════════════════════
// Chatwoot bridge — map FB PSID ↔ Chatwoot conversation
// Reference: skill sonder-tech-sovereignty (Chatwoot is omnichannel inbox)
// ═══════════════════════════════════════════════════════════
db.exec(`
CREATE TABLE IF NOT EXISTS chatwoot_bridge_mappings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fb_psid TEXT NOT NULL,                       -- FB Page-Scoped ID (guest)
  fb_page_id TEXT NOT NULL,                    -- FB Page (Sonder = 892083053979896)
  chatwoot_contact_id INTEGER,
  chatwoot_conversation_id INTEGER,
  chatwoot_inbox_identifier TEXT NOT NULL,     -- e.g. fb-sonder-892083053979896
  status TEXT DEFAULT 'open',                  -- 'open' | 'resolved' | 'closed'
  last_message_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER,
  UNIQUE(fb_psid, fb_page_id)
);
CREATE INDEX IF NOT EXISTS idx_chatwoot_psid ON chatwoot_bridge_mappings(fb_psid);
CREATE INDEX IF NOT EXISTS idx_chatwoot_conv ON chatwoot_bridge_mappings(chatwoot_conversation_id);
`);
console.log('[db] chatwoot_bridge_mappings table ready');

// ═══════════════════════════════════════════════════════════
// Email automation log — idempotency for BullMQ email jobs
// Reference: skill sonder-tech-sovereignty (Listmonk + BullMQ)
// ═══════════════════════════════════════════════════════════
db.exec(`
CREATE TABLE IF NOT EXISTS email_automation_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id TEXT NOT NULL,
  guest_email TEXT NOT NULL,
  job_name TEXT NOT NULL,                       -- welcome | review_request | loyalty_reengage
  status TEXT NOT NULL,                         -- sent | failed | skipped
  error TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_email_log_booking ON email_automation_log(booking_id, job_name);
CREATE INDEX IF NOT EXISTS idx_email_log_email ON email_automation_log(guest_email, created_at DESC);
`);
console.log('[db] email_automation_log table ready');

// ═══════════════════════════════════════════════════════════
// V5 Content Pipeline tables
// Reference: skill sonder-content-v5
// ═══════════════════════════════════════════════════════════
db.exec(`
-- Real footage uploaded from Sonder staff phone (60% pillar)
CREATE TABLE IF NOT EXISTS v5_footage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  filename TEXT NOT NULL,
  path TEXT NOT NULL,                  -- /var/sonder-real-footage/<filename>
  duration_sec REAL,
  width INTEGER,
  height INTEGER,
  location TEXT,                       -- airport | q1 | binh_thanh | phu_nhuan | cafe_vy | street | other
  character TEXT,                      -- tuan | linh | vy | khanh | ha | tai | guest | no_face
  moment_tag TEXT,                     -- pha_tra_gung | san_dem_mua | etc
  uploaded_by TEXT,
  uploaded_at INTEGER NOT NULL,
  used_count INTEGER DEFAULT 0,
  notes TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_v5_footage_loc ON v5_footage(location, character);
CREATE INDEX IF NOT EXISTS idx_v5_footage_used ON v5_footage(used_count);

-- V5 scripts with 3 hook variants A/B/C
CREATE TABLE IF NOT EXISTS v5_scripts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  theme TEXT NOT NULL,                 -- saigon_insider | sonder_bts
  title TEXT NOT NULL,
  arc_id INTEGER,
  body_json TEXT NOT NULL,             -- JSON: context/encounter/reflection/closing VOs
  hook_a_json TEXT NOT NULL,           -- {pattern, vo_text, visual_prompt}
  hook_b_json TEXT NOT NULL,
  hook_c_json TEXT NOT NULL,
  visual_plan_json TEXT NOT NULL,      -- JSON: shots[]
  loop_reward_visual TEXT,
  bgm_mood TEXT,
  total_duration_target_sec INTEGER,
  status TEXT DEFAULT 'draft',         -- draft | approved | rendering | rendered | posted | failed
  generated_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_v5_scripts_status ON v5_scripts(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_v5_scripts_theme ON v5_scripts(theme);

-- Rendered clips (1 script → 3 variants)
CREATE TABLE IF NOT EXISTS v5_rendered_clips (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  script_id INTEGER NOT NULL,
  variant TEXT NOT NULL,               -- a | b | c
  hook_pattern TEXT,
  output_path TEXT NOT NULL,
  duration_sec REAL,
  size_mb REAL,
  cost_usd REAL DEFAULT 0,
  rendered_at INTEGER NOT NULL,
  FOREIGN KEY (script_id) REFERENCES v5_scripts(id)
);
CREATE INDEX IF NOT EXISTS idx_v5_rendered_script ON v5_rendered_clips(script_id, variant);

-- A/B test results per platform per variant
CREATE TABLE IF NOT EXISTS v5_ab_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rendered_clip_id INTEGER NOT NULL,
  platform TEXT NOT NULL,              -- fb | ig | tiktok | youtube
  posted_at INTEGER NOT NULL,
  platform_post_id TEXT,
  reach INTEGER DEFAULT 0,
  views INTEGER DEFAULT 0,
  completion_rate_halfway REAL DEFAULT 0,
  reactions INTEGER DEFAULT 0,
  comments INTEGER DEFAULT 0,
  shares INTEGER DEFAULT 0,
  dm_shares INTEGER DEFAULT 0,
  saves INTEGER DEFAULT 0,
  first_hour_engagement INTEGER DEFAULT 0,
  is_winner INTEGER DEFAULT 0,
  killed_at INTEGER,
  last_metrics_at INTEGER,
  FOREIGN KEY (rendered_clip_id) REFERENCES v5_rendered_clips(id)
);
CREATE INDEX IF NOT EXISTS idx_v5_ab_clip ON v5_ab_results(rendered_clip_id);
CREATE INDEX IF NOT EXISTS idx_v5_ab_perf ON v5_ab_results(platform, completion_rate_halfway DESC);
`);
console.log('[db] V5 content pipeline tables ready (v5_footage + v5_scripts + v5_rendered_clips + v5_ab_results)');

// ═══════════════════════════════════════════════════════════
// V5T Text/Image post pipeline tables
// Reference: skill sonder-content-v5t
// ═══════════════════════════════════════════════════════════
db.exec(`
-- Extend v5_footage to track image vs video media (lazy migrate via ALTER below)

CREATE TABLE IF NOT EXISTS v5t_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,                  -- carousel | single_image | poll | question | ugc_repost
  theme TEXT NOT NULL,                 -- saigon_insider | sonder_bts
  hook_pattern TEXT,                   -- chosen winner from A/B
  caption_a TEXT NOT NULL,
  caption_b TEXT NOT NULL,
  caption_c TEXT NOT NULL,
  hashtags TEXT,                       -- JSON array
  poll_question TEXT,                  -- if type=poll
  poll_options TEXT,                   -- JSON array of options
  status TEXT DEFAULT 'draft',         -- draft | rendered | approved | posted | failed
  fb_post_id TEXT,
  generated_by TEXT,
  posted_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_v5t_posts_status ON v5t_posts(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_v5t_posts_type ON v5t_posts(type);

CREATE TABLE IF NOT EXISTS v5t_post_images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL,
  position INTEGER NOT NULL,           -- 0-based ordering for carousel
  source TEXT NOT NULL,                -- real_footage | ai_image
  footage_id INTEGER,                  -- if source=real_footage → v5_footage.id
  ai_prompt TEXT,
  composed_path TEXT NOT NULL,         -- final composited image (with text overlay if applicable)
  width INTEGER,
  height INTEGER,
  has_text_overlay INTEGER DEFAULT 0,
  cost_usd REAL DEFAULT 0,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (post_id) REFERENCES v5t_posts(id)
);
CREATE INDEX IF NOT EXISTS idx_v5t_images_post ON v5t_post_images(post_id, position);

CREATE TABLE IF NOT EXISTS v5t_ab_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL,
  variant TEXT NOT NULL,               -- a | b | c
  caption TEXT NOT NULL,
  posted_at INTEGER NOT NULL,
  fb_post_id TEXT,
  reach INTEGER DEFAULT 0,
  reactions INTEGER DEFAULT 0,
  comments INTEGER DEFAULT 0,
  shares INTEGER DEFAULT 0,
  saves INTEGER DEFAULT 0,
  first_hour_engagement INTEGER DEFAULT 0,
  is_winner INTEGER DEFAULT 0,
  last_metrics_at INTEGER,
  FOREIGN KEY (post_id) REFERENCES v5t_posts(id)
);
CREATE INDEX IF NOT EXISTS idx_v5t_ab_post ON v5t_ab_results(post_id);
`);

// Lazy migrate v5_footage to support image type
safeAddColumn('v5_footage', 'media_type', 'TEXT', "'video'");

// Lazy migrate v5t_posts: picked_footage_id so caption + rendered image stay consistent
// (post-writer picks photo, saves id here, composer renders that exact photo).
// This is also the propagation channel for the no-duplicate guarantee.
safeAddColumn('v5t_posts', 'picked_footage_id', 'INTEGER');

console.log('[db] V5T text/image post tables ready (v5t_posts + v5t_post_images + v5t_ab_results) + v5_footage media_type + v5t_posts.picked_footage_id');

// ═══════════════════════════════════════════════════════════
// SEO module tables (added 2026-05-11 after FB chat removal pivot)
// ═══════════════════════════════════════════════════════════
db.exec(`
CREATE TABLE IF NOT EXISTS seo_pages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  url TEXT UNIQUE NOT NULL,
  title TEXT,
  meta_description TEXT,
  meta_keywords TEXT,
  canonical_url TEXT,
  h1 TEXT,
  h2_count INTEGER NOT NULL DEFAULT 0,
  word_count INTEGER NOT NULL DEFAULT 0,
  status_code INTEGER NOT NULL DEFAULT 0,
  load_time_ms INTEGER NOT NULL DEFAULT 0,
  has_schema INTEGER NOT NULL DEFAULT 0,
  schema_types TEXT NOT NULL DEFAULT '[]',
  internal_links INTEGER NOT NULL DEFAULT 0,
  external_links INTEGER NOT NULL DEFAULT 0,
  image_count INTEGER NOT NULL DEFAULT 0,
  images_with_alt INTEGER NOT NULL DEFAULT 0,
  images_without_alt INTEGER NOT NULL DEFAULT 0,
  og_title TEXT,
  og_description TEXT,
  og_image TEXT,
  page_type TEXT NOT NULL DEFAULT 'other',
  language TEXT,
  last_crawled_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_seo_pages_type ON seo_pages(page_type, last_crawled_at DESC);
CREATE INDEX IF NOT EXISTS idx_seo_pages_url ON seo_pages(url);

CREATE TABLE IF NOT EXISTS seo_issues (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  page_id INTEGER NOT NULL,
  type TEXT NOT NULL,
  severity TEXT NOT NULL,
  message TEXT NOT NULL,
  recommendation TEXT NOT NULL,
  context TEXT,
  fixed INTEGER NOT NULL DEFAULT 0,
  fixed_at INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (page_id) REFERENCES seo_pages(id)
);
CREATE INDEX IF NOT EXISTS idx_seo_issues_page ON seo_issues(page_id, fixed);
CREATE INDEX IF NOT EXISTS idx_seo_issues_severity ON seo_issues(severity, fixed);

CREATE TABLE IF NOT EXISTS seo_keywords (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  keyword TEXT UNIQUE NOT NULL,
  target_url TEXT,
  category TEXT,
  search_volume INTEGER NOT NULL DEFAULT 0,
  current_rank INTEGER,
  prev_rank INTEGER,
  last_checked_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS seo_keyword_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  keyword_id INTEGER NOT NULL,
  rank INTEGER,
  checked_at INTEGER NOT NULL,
  FOREIGN KEY (keyword_id) REFERENCES seo_keywords(id)
);
CREATE INDEX IF NOT EXISTS idx_seo_kwh_kw ON seo_keyword_history(keyword_id, checked_at DESC);

CREATE TABLE IF NOT EXISTS seo_image_alt (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  image_url TEXT UNIQUE NOT NULL,
  page_url TEXT,
  current_alt TEXT,
  current_alt_lang TEXT,
  suggested_alt_vi TEXT,
  suggested_alt_en TEXT,
  vision_keywords TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  applied_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_seo_alt_status ON seo_image_alt(status, created_at DESC);

CREATE TABLE IF NOT EXISTS seo_schemas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hotel_id INTEGER,
  schema_type TEXT NOT NULL,
  schema_json TEXT NOT NULL,
  applied_to_url TEXT,
  generated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_seo_schemas_hotel ON seo_schemas(hotel_id);

CREATE TABLE IF NOT EXISTS seo_daily_snapshot (
  date TEXT PRIMARY KEY,            -- YYYY-MM-DD VN time
  total_pages INTEGER NOT NULL,
  total_issues_open INTEGER NOT NULL,
  critical_count INTEGER NOT NULL,
  warning_count INTEGER NOT NULL,
  info_count INTEGER NOT NULL,
  schema_coverage_pct INTEGER NOT NULL,
  alt_coverage_pct INTEGER NOT NULL,
  avg_load_time_ms INTEGER NOT NULL,
  keywords_tracked INTEGER NOT NULL,
  keywords_top10 INTEGER NOT NULL,
  keywords_top30 INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS seo_page_scores (
  page_id INTEGER PRIMARY KEY,
  score INTEGER NOT NULL,           -- 0-100
  breakdown TEXT NOT NULL,          -- JSON: { meta: 20, headings: 15, ... }
  graded_at INTEGER NOT NULL,
  FOREIGN KEY (page_id) REFERENCES seo_pages(id)
);
`);

console.log('[db] SEO module tables ready (seo_pages + seo_issues + seo_keywords + seo_keyword_history + seo_image_alt + seo_schemas + seo_daily_snapshot + seo_page_scores)');

// ═══════════════════════════════════════════════════════════
// Social SEO audit table (FB Page, Instagram, TikTok, YouTube etc.)
// Added 2026-05-11 (pivot phase 2 — multi-channel SEO)
// ═══════════════════════════════════════════════════════════
db.exec(`
CREATE TABLE IF NOT EXISTS seo_social_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  channel TEXT NOT NULL,            -- 'facebook' | 'instagram' | 'tiktok' | 'youtube'
  page_id INTEGER,                  -- our pages.id if FB-based
  profile_id TEXT,                  -- platform-side ID
  name TEXT,
  audit_json TEXT NOT NULL,         -- full audit object
  score INTEGER NOT NULL,
  audited_at INTEGER NOT NULL,
  UNIQUE(channel, profile_id)
);
CREATE INDEX IF NOT EXISTS idx_social_audit_channel ON seo_social_audit(channel, audited_at DESC);
`);
console.log('[db] SEO social audit table ready (seo_social_audit)');

// ═══════════════════════════════════════════════════════════
// Customer Care tables (added 2026-05-11)
// Aggregation + alerting only — NO auto-reply.
// ═══════════════════════════════════════════════════════════
db.exec(`
CREATE TABLE IF NOT EXISTS care_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,                          -- 'facebook' | 'google_maps' | 'instagram' | 'tripadvisor' | 'manual'
  source_id TEXT NOT NULL,
  hotel_id INTEGER,
  fb_page_id TEXT,
  author_name TEXT,
  author_id TEXT,
  rating INTEGER,                                -- 1-5 or NULL
  recommendation_type TEXT,                      -- FB 'positive'|'negative' or NULL
  text TEXT NOT NULL,
  language TEXT,
  sentiment TEXT NOT NULL DEFAULT 'unknown',     -- positive | neutral | negative | unknown
  sentiment_score REAL,                           -- -1 to 1
  sentiment_reason TEXT,
  is_urgent INTEGER NOT NULL DEFAULT 0,
  has_response INTEGER NOT NULL DEFAULT 0,
  response_text TEXT,
  response_at INTEGER,
  created_at_source INTEGER NOT NULL,
  detected_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  notified_admin INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  UNIQUE(source, source_id)
);
CREATE INDEX IF NOT EXISTS idx_care_reviews_src ON care_reviews(source, created_at_source DESC);
CREATE INDEX IF NOT EXISTS idx_care_reviews_sentiment ON care_reviews(sentiment, has_response);
CREATE INDEX IF NOT EXISTS idx_care_reviews_urgent ON care_reviews(is_urgent);

CREATE TABLE IF NOT EXISTS care_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,                          -- 'facebook' | 'instagram'
  source_id TEXT NOT NULL,
  parent_post_id TEXT,
  fb_page_id TEXT,
  author_name TEXT,
  author_id TEXT,
  text TEXT NOT NULL,
  sentiment TEXT NOT NULL DEFAULT 'unknown',
  sentiment_score REAL,
  is_question INTEGER NOT NULL DEFAULT 0,
  needs_response INTEGER NOT NULL DEFAULT 0,
  has_response INTEGER NOT NULL DEFAULT 0,
  detected_at INTEGER NOT NULL,
  notified_admin INTEGER NOT NULL DEFAULT 0,
  UNIQUE(source, source_id)
);
CREATE INDEX IF NOT EXISTS idx_care_comments_needs ON care_comments(needs_response, has_response, detected_at DESC);

CREATE TABLE IF NOT EXISTS care_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL,
  trigger_keywords TEXT NOT NULL DEFAULT '[]',
  language TEXT NOT NULL DEFAULT 'vi',
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  variables TEXT NOT NULL DEFAULT '[]',
  hotel_id INTEGER,
  active INTEGER NOT NULL DEFAULT 1,
  use_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_care_tpl_cat ON care_templates(category, active);

CREATE TABLE IF NOT EXISTS care_notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  payload TEXT NOT NULL,
  notified_via TEXT NOT NULL,
  notified_at INTEGER NOT NULL
);
`);
console.log('[db] Customer Care tables ready (care_reviews + care_comments + care_templates + care_notifications)');

// ═══════════════════════════════════════════════════════════
// Copyright protection tables (added 2026-05-11 after FB takedown incident)
// Pre-publish image verification + retro audit + admin review queue.
// ═══════════════════════════════════════════════════════════
db.exec(`
CREATE TABLE IF NOT EXISTS copyright_phashes (
  image_path TEXT PRIMARY KEY,
  phash TEXT NOT NULL,               -- 16-char hex perceptual hash
  source TEXT NOT NULL,              -- ImageSource enum
  computed_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_phash ON copyright_phashes(phash);

CREATE TABLE IF NOT EXISTS copyright_assessments (
  image_path TEXT PRIMARY KEY,
  phash TEXT,
  exif_camera TEXT,
  has_exif INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL,
  source_url TEXT,
  web_matches_count INTEGER NOT NULL DEFAULT 0,
  web_matches_json TEXT NOT NULL DEFAULT '[]',
  internal_dupe_count INTEGER NOT NULL DEFAULT 0,
  internal_dupe_paths_json TEXT NOT NULL DEFAULT '[]',
  in_takedown_blacklist INTEGER NOT NULL DEFAULT 0,
  risk_score INTEGER NOT NULL,
  risk_level TEXT NOT NULL,           -- safe | low | medium | high | critical
  risk_reasons_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL,               -- pending | approved | rejected | auto_blocked
  checked_at INTEGER NOT NULL,
  reviewed_by TEXT,
  reviewed_at INTEGER,
  notes TEXT
);
CREATE INDEX IF NOT EXISTS idx_copyright_status ON copyright_assessments(status, risk_score DESC);
CREATE INDEX IF NOT EXISTS idx_copyright_level ON copyright_assessments(risk_level);

CREATE TABLE IF NOT EXISTS copyright_takedown_blacklist (
  phash TEXT PRIMARY KEY,
  image_path TEXT,
  reason TEXT,                        -- 'FB rights manager' | 'manual block' | 'admin reject'
  fb_post_id TEXT,
  added_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS copyright_review_queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  image_path TEXT NOT NULL,
  source_table TEXT NOT NULL,         -- 'v5_footage' | 'gdrive_images' | 'media' | 'manual'
  source_id INTEGER,
  status TEXT NOT NULL DEFAULT 'pending',  -- pending | approved | rejected
  reviewed_by TEXT,
  reviewed_at INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (image_path) REFERENCES copyright_assessments(image_path)
);
CREATE INDEX IF NOT EXISTS idx_review_queue_status ON copyright_review_queue(status, created_at DESC);
`);
console.log('[db] Copyright protection tables ready (copyright_phashes + copyright_assessments + copyright_takedown_blacklist + copyright_review_queue)');

// ═══════════════════════════════════════════════════════════
// Pre-Publish Firewall audit log (added 2026-05-11)
// Every publish attempt — allowed or blocked — logged here.
// ═══════════════════════════════════════════════════════════
db.exec(`
CREATE TABLE IF NOT EXISTS prepublish_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT NOT NULL,                  -- 'v5t' | 'manual' | 'auto-post' | 'scheduler' | 'api'
  source_id TEXT,
  page_id INTEGER,
  hotel_id INTEGER,
  image_count INTEGER NOT NULL DEFAULT 0,
  caption_length INTEGER NOT NULL DEFAULT 0,
  decision TEXT NOT NULL,                -- 'allow' | 'block' | 'warn'
  blocked INTEGER NOT NULL DEFAULT 0,
  reasons_json TEXT NOT NULL DEFAULT '[]',
  image_results_json TEXT NOT NULL DEFAULT '[]',
  caption_issues_json TEXT NOT NULL DEFAULT '[]',
  duration_ms INTEGER NOT NULL,
  checked_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_prepub_decision ON prepublish_audit(decision, checked_at DESC);
CREATE INDEX IF NOT EXISTS idx_prepub_source ON prepublish_audit(source, source_id);
`);
console.log('[db] Pre-publish firewall audit table ready (prepublish_audit)');

// ═══════════════════════════════════════════════════════════
// SEO Articles (Sondervn.com blog content writer) — 2026-05-11
// vp-mkt generates → admin reviews → admin manually publishes to sondervn.com
// ═══════════════════════════════════════════════════════════
db.exec(`
CREATE TABLE IF NOT EXISTS seo_articles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  slug TEXT NOT NULL,
  meta_description TEXT,
  h1 TEXT,
  body_md TEXT NOT NULL,
  body_html TEXT,
  faq_json TEXT NOT NULL DEFAULT '[]',
  keyword_target TEXT,
  related_keywords_json TEXT NOT NULL DEFAULT '[]',
  internal_links_json TEXT NOT NULL DEFAULT '[]',
  image_suggestions_json TEXT NOT NULL DEFAULT '[]',
  article_schema_json TEXT,
  faq_schema_json TEXT,
  word_count INTEGER NOT NULL DEFAULT 0,
  hotel_id INTEGER,
  category TEXT,
  angle TEXT,
  status TEXT NOT NULL DEFAULT 'draft',   -- draft | reviewed | published | rejected
  published_url TEXT,
  published_at INTEGER,
  reviewed_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_seo_articles_status ON seo_articles(status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_seo_articles_kw ON seo_articles(keyword_target);
`);

// CMS push tracking — added when build sondervn.com auto-publish
safeAddColumn('seo_articles', 'cms_id', 'TEXT');               // CMS-assigned ID after successful push
safeAddColumn('seo_articles', 'cms_status', 'TEXT');            // 'unpublished' | 'pushed_draft' | 'reviewed_in_cms' | 'published_in_cms' | 'push_failed'
safeAddColumn('seo_articles', 'cms_edit_url', 'TEXT');          // URL admin can click to edit in CMS
safeAddColumn('seo_articles', 'cms_pushed_at', 'INTEGER');
safeAddColumn('seo_articles', 'cms_last_error', 'TEXT');        // Last push error message (for retry visibility)
safeAddColumn('seo_articles', 'cms_attempt_count', 'INTEGER');  // Number of push attempts

// sonder-seo-content skill — content calendar + B2B/B2C tracking
safeAddColumn('seo_articles', 'audience', 'TEXT');             // 'b2c' | 'b2b'
safeAddColumn('seo_articles', 'content_pillar', 'TEXT');       // 'homestay' | 'hotel' | 'apartment' | 'destination' | 'tips' | 'insider' | 'partner'
safeAddColumn('seo_articles', 'source_hotel_id', 'INTEGER');   // FK hotel_profile (property articles)
safeAddColumn('seo_articles', 'image_footage_ids', 'TEXT');    // JSON array of v5_footage.id đã gán
safeAddColumn('seo_articles', 'cover_image_url', 'TEXT');       // Cover image (served via /v5t-footage/)
safeAddColumn('seo_articles', 'partner_theme', 'TEXT');        // B2B theme slug (rotation)

// Track property → last article (round-robin rotation)
safeAddColumn('hotel_profile', 'last_article_at', 'INTEGER');
safeAddColumn('hotel_profile', 'article_count', 'INTEGER');

// SEO → FB cross-post tracking (đăng bài SEO property lên Facebook)
safeAddColumn('seo_articles', 'fb_crossposted_at', 'INTEGER');
safeAddColumn('seo_articles', 'fb_post_id', 'TEXT');

// Image usage tracking — dedup ảnh giữa các bài (không trùng)
db.exec(`
CREATE TABLE IF NOT EXISTS seo_article_images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  article_id INTEGER NOT NULL,
  footage_id INTEGER NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,   -- 0=cover, 1+=inline
  vision_tags TEXT,                       -- JSON: {scene, subjects, mood, location_hint}
  used_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sai_article ON seo_article_images(article_id);
CREATE INDEX IF NOT EXISTS idx_sai_footage ON seo_article_images(footage_id, used_at DESC);
`);

// Vision tag cache cho v5_footage (tránh re-call Gemini mỗi lần)
db.exec(`
CREATE TABLE IF NOT EXISTS footage_vision_tags (
  footage_id INTEGER PRIMARY KEY,
  scene TEXT,                  -- 'bedroom' | 'view' | 'exterior' | 'food' | 'area' | 'lobby' | 'bathroom' | 'other'
  subjects_json TEXT,          -- JSON array detected subjects
  mood TEXT,                   -- 'cozy' | 'luxury' | 'nature' | 'urban' | 'minimalist' | ...
  location_hint TEXT,          -- best-effort city/area guess
  tagged_at INTEGER NOT NULL,
  tagged_by TEXT NOT NULL DEFAULT 'gemini-2.5-flash'
);
`);

console.log('[db] SEO Articles table ready (seo_articles) + CMS push + sonder-seo-content (calendar, image dedup, vision tags)');

// ═══════════════════════════════════════════════════════════
//  PUBLISH LOG — bảng tổng hợp MỌI bài đăng across mọi kênh
//  1 dòng = 1 lần đăng 1 bài lên 1 channel. Thay thế việc phải
//  join 8+ bảng rời rạc (v5t_posts/posts/seo_articles/...).
// ═══════════════════════════════════════════════════════════
db.exec(`
CREATE TABLE IF NOT EXISTS publish_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_type TEXT NOT NULL,        -- 'v5t' | 'seo_article' | 'product_auto_post' | 'news_draft' | 'manual' | 'cross_post' | 'other'
  source_id TEXT,                    -- id bài trong bảng gốc
  channel TEXT NOT NULL,             -- 'facebook' | 'instagram' | 'zalo' | 'web_blog' | 'telegram' | 'tiktok'
  channel_target TEXT,               -- page_id / blog URL / zalo OA id / group id
  title TEXT,                        -- tiêu đề/caption ngắn (nhận diện nhanh)
  status TEXT NOT NULL,              -- 'success' | 'failed' | 'blocked' | 'pending'
  external_id TEXT,                  -- fb_post_id / article URL / zalo msg id (khi success)
  external_url TEXT,                 -- link công khai bài đã đăng (nếu có)
  error_message TEXT,                -- lý do nếu failed/blocked
  hotel_id INTEGER,
  attempted_at INTEGER NOT NULL,     -- THỜI ĐIỂM thử đăng (giờ nào)
  completed_at INTEGER,              -- thời điểm hoàn thành
  duration_ms INTEGER,
  meta_json TEXT,                    -- extra: {word_count,image_count,audience,variant,...}
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_publog_channel ON publish_log(channel, attempted_at DESC);
CREATE INDEX IF NOT EXISTS idx_publog_status ON publish_log(status, attempted_at DESC);
CREATE INDEX IF NOT EXISTS idx_publog_source ON publish_log(source_type, source_id);
CREATE INDEX IF NOT EXISTS idx_publog_time ON publish_log(attempted_at DESC);
`);
console.log('[db] publish_log table ready (unified cross-channel publish tracking)');

// Indexes trên hotel_id
try {
  db.exec(`CREATE INDEX IF NOT EXISTS idx_pages_hotel ON pages(hotel_id)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_posts_hotel ON posts(hotel_id)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_campaigns_hotel ON campaigns(hotel_id)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_autoreply_hotel ON auto_reply_log(hotel_id)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_wiki_hotel ON knowledge_wiki(hotel_id)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_ai_usage_hotel ON ai_usage_log(hotel_id)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_pending_bk_hotel ON pending_bookings(hotel_id)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_settings_hotel ON settings(hotel_id)`);
} catch (e) {
  console.error('[db] index creation:', e);
}

// 1.5 Migration: tạo hotel mặc định (Sonder) nếu chưa có
try {
  const defaultHotel = db.prepare(`SELECT id FROM mkt_hotels WHERE id = 1`).get();
  if (!defaultHotel) {
    const now = Date.now();
    db.prepare(`
      INSERT INTO mkt_hotels (id, ota_hotel_id, name, slug, plan, status, config, features, max_posts_per_day, max_pages, activated_at, created_at, updated_at)
      VALUES (1, NULL, 'Sonder Vietnam', 'sonder', 'pro', 'active', '{}', '{"chatbot":true,"autopilot":true,"booking":true,"analytics":true,"ab_test":true}', 5, 5, ?, ?, ?)
    `).run(now, now, now);
    console.log('[db] Created default mkt_hotel: Sonder Vietnam (id=1)');
  }
} catch (e) {
  console.error('[db] default hotel creation:', e);
}

// Helpers
export function getSetting(key: string, hotelId?: number): string | null {
  // Try hotel-specific setting first, fallback to global
  if (hotelId) {
    const row = db.prepare('SELECT value FROM settings WHERE key = ? AND hotel_id = ?').get(key, hotelId) as { value: string } | undefined;
    if (row) return row.value;
  }
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

export function setSetting(key: string, value: string, hotelId: number = 1) {
  db.prepare(
    `INSERT INTO settings (key, value, hotel_id, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`
  ).run(key, value, hotelId, Date.now());
}

// Hotel helpers
export function getMktHotel(hotelId: number) {
  return db.prepare(`SELECT * FROM mkt_hotels WHERE id = ?`).get(hotelId) as any;
}

export function getMktHotels() {
  return db.prepare(`SELECT * FROM mkt_hotels ORDER BY id`).all() as any[];
}

export function getMktUser(email: string) {
  return db.prepare(`SELECT u.*, h.name as hotel_name, h.plan, h.status as hotel_status FROM mkt_users u JOIN mkt_hotels h ON h.id = u.hotel_id WHERE u.email = ? AND u.status = 'active'`).get(email) as any;
}

export function getMktUsersByHotel(hotelId: number) {
  return db.prepare(`SELECT * FROM mkt_users WHERE hotel_id = ? AND status = 'active'`).all(hotelId) as any[];
}
