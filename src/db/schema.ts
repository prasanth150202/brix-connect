import { sql } from "drizzle-orm";
import {
  bigserial,
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/* ------------------------------------------------------------------ */
/* Tenancy: white-labels (resellers) and the hosts that serve them     */
/* ------------------------------------------------------------------ */

export type BrandColors = { primary: string; accent: string; link: string };

/** Feature switches a reseller can turn on/off for its customers. Keys are open-ended. */
export type FeatureFlags = Record<string, boolean>;

export const whitelabels = pgTable("whitelabels", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  logoUrl: text("logo_url"),
  faviconUrl: text("favicon_url"),
  colors: jsonb("colors").$type<BrandColors>().notNull(),
  termsUrl: text("terms_url"),
  privacyUrl: text("privacy_url"),
  /** Anyone can sign up on this white-label's login page. */
  signupEnabled: boolean("signup_enabled").notNull().default(true),
  /** Only white-label admins may create bot accounts. */
  onlyAdminsCreateWorkspaces: boolean("only_admins_create_workspaces").notNull().default(false),
  templateStoreEnabled: boolean("template_store_enabled").notNull().default(false),
  /** Channels offered in the "create account" wizard. */
  signupChannels: text("signup_channels").array().notNull().default(["webchat", "whatsapp", "messenger", "instagram", "telegram"]),
  features: jsonb("features").$type<FeatureFlags>().notNull().default({}),
  customCss: text("custom_css"),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const domains = pgTable("domains", {
  host: text("host").primaryKey(), // lowercase, no port, e.g. "app.yourbrand.com"
  whitelabelId: integer("whitelabel_id")
    .notNull()
    .references(() => whitelabels.id, { onDelete: "cascade" }),
  isPrimary: boolean("is_primary").notNull().default(false),
  /** Proof of ownership: a DNS TXT record `_brix-verify.<host>` with this value. */
  verifyToken: text("verify_token"),
  /** Unverified domains don't serve the white-label and get no TLS certificate. */
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  createdAt: createdAt(),
});

/** Fixed-window counters shared by all server instances. */
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
  count: integer("count").notNull(),
});

/* ------------------------------------------------------------------ */
/* Users, admins, sessions                                             */
/* ------------------------------------------------------------------ */

export const users = pgTable(
  "users",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    whitelabelId: integer("whitelabel_id")
      .notNull()
      .references(() => whitelabels.id, { onDelete: "cascade" }),
    email: text("email").notNull(), // stored lowercase
    name: text("name").notNull().default(""),
    avatarUrl: text("avatar_url"),
    /** scrypt hash (see lib/password.ts). Null means the account has no password and cannot log in with one. */
    passwordHash: text("password_hash"),
    blocked: boolean("blocked").notNull().default(false),
    sessionCount: integer("session_count").notNull().default(0),
    lastActiveAt: timestamp("last_active_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("users_wl_email_uq").on(t.whitelabelId, t.email)],
);

export type AdminPermissions = {
  settings: boolean;
  workspaces: boolean;
  users: boolean;
  analytics: boolean;
  billing: boolean;
};

/** Staff of a white-label (the reseller's own team). */
export const whitelabelAdmins = pgTable(
  "whitelabel_admins",
  {
    whitelabelId: integer("whitelabel_id")
      .notNull()
      .references(() => whitelabels.id, { onDelete: "cascade" }),
    userId: bigint("user_id", { mode: "number" })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    superAdmin: boolean("super_admin").notNull().default(false),
    permissions: jsonb("permissions").$type<AdminPermissions>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.whitelabelId, t.userId] })],
);

export const loginCodes = pgTable(
  "login_codes",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    whitelabelId: integer("whitelabel_id")
      .notNull()
      .references(() => whitelabels.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    codeHash: text("code_hash").notNull(),
    attempts: integer("attempts").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    consumedAt: timestamp("consumed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("login_codes_lookup_idx").on(t.whitelabelId, t.email, t.createdAt)],
);

export const sessions = pgTable("sessions", {
  /** SHA-256 of the cookie token; the raw token is never stored. */
  tokenHash: text("token_hash").primaryKey(),
  userId: bigint("user_id", { mode: "number" })
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  /** Set when a white-label admin is acting as another user ("Become admin"). */
  impersonatorUserId: bigint("impersonator_user_id", { mode: "number" }).references(() => users.id, {
    onDelete: "cascade",
  }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  userAgent: text("user_agent"),
  createdAt: createdAt(),
});

/* ------------------------------------------------------------------ */
/* Plans and client billing (per white-label)                          */
/* ------------------------------------------------------------------ */

/** null = unlimited */
export type PlanLimits = { contacts: number | null; channels: number | null; members: number | null };
export type PlanFeatures = import("../lib/billing/plan-features").PlanFeatures;

export const billingInterval = pgEnum("billing_interval", ["monthly", "yearly"]);

export const plans = pgTable("plans", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  whitelabelId: integer("whitelabel_id")
    .notNull()
    .references(() => whitelabels.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  /** Smallest currency unit (paise / cents). 0 = free plan. */
  priceAmount: integer("price_amount").notNull().default(0),
  currency: text("currency").notNull().default("INR"),
  interval: billingInterval("interval").notNull().default("monthly"),
  trialDays: integer("trial_days").notNull().default(0),
  limits: jsonb("limits").$type<PlanLimits>().notNull(),
  features: jsonb("features").$type<PlanFeatures>().notNull(),
  /** Assigned to new bot accounts. */
  isDefault: boolean("is_default").notNull().default(false),
  /** Clients can pick it themselves on their Billing page. */
  isPublic: boolean("is_public").notNull().default(true),
  active: boolean("active").notNull().default(true),
  /** The matching plan at the payment provider, created on first checkout. */
  providerPlanId: text("provider_plan_id"),
  createdAt: createdAt(),
});

/** A reseller's own payment account; clients pay the reseller directly. */
export const billingSettings = pgTable("billing_settings", {
  whitelabelId: integer("whitelabel_id")
    .primaryKey()
    .references(() => whitelabels.id, { onDelete: "cascade" }),
  provider: text("provider").notNull().default("razorpay"),
  keyId: text("key_id").notNull(),
  /** Encrypted. */
  keySecret: text("key_secret").notNull(),
  /** Encrypted. */
  webhookSecret: text("webhook_secret").notNull(),
  updatedAt: updatedAt(),
});

export const subscriptionStatus = pgEnum("subscription_status", ["none", "trialing", "active", "past_due", "cancelled"]);

/* ------------------------------------------------------------------ */
/* Workspaces ("bot accounts") and their members                       */
/* ------------------------------------------------------------------ */

export const workspaceStatus = pgEnum("workspace_status", ["active", "deactivated", "cancelled"]);
export const memberRole = pgEnum("member_role", ["owner", "admin", "agent", "viewer"]);

export const workspaces = pgTable(
  "workspaces",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    whitelabelId: integer("whitelabel_id")
      .notNull()
      .references(() => whitelabels.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    logoUrl: text("logo_url"),
    /** Toggle the reseller controls from the admin panel. */
    active: boolean("active").notNull().default(true),
    status: workspaceStatus("status").notNull().default("active"),
    plan: text("plan").notNull().default("free"),
    /** null = the white-label's default plan (or unlimited if it has no plans). */
    planId: bigint("plan_id", { mode: "number" }).references(() => plans.id, { onDelete: "set null" }),
    subscriptionStatus: subscriptionStatus("subscription_status").notNull().default("none"),
    /** "provider" = paid online; "manual" = set by a reseller admin (offline payment, comp). */
    billingMode: text("billing_mode").notNull().default("provider"),
    trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    providerSubscriptionId: text("provider_subscription_id"),
    timezone: text("timezone").notNull().default("UTC"),
    country: text("country"),
    brandColor: text("brand_color"),
    /** Store settings (used by the product catalog and orders). Prices are stored in the currency's smallest unit. */
    currency: text("currency").notNull().default("INR"),
    shippingFlatMinor: bigint("shipping_flat_minor", { mode: "number" }).notNull().default(0),
    /** Last order number handed out; incremented atomically at checkout. */
    orderCounter: integer("order_counter").notNull().default(0),
    /** When on, the bot only replies to workspace members. */
    devMode: boolean("dev_mode").notNull().default(false),
    apiKey: text("api_key").notNull(),
    /** Sent to a contact's very first message. */
    welcomeFlowId: bigint("welcome_flow_id", { mode: "number" }),
    /** Sent when nothing else matches. */
    fallbackFlowId: bigint("fallback_flow_id", { mode: "number" }),
    createdByUserId: bigint("created_by_user_id", { mode: "number" }).references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [index("workspaces_wl_idx").on(t.whitelabelId, t.createdAt)],
);

export const workspaceMembers = pgTable(
  "workspace_members",
  {
    workspaceId: bigint("workspace_id", { mode: "number" })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: bigint("user_id", { mode: "number" })
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: memberRole("role").notNull().default("agent"),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.workspaceId, t.userId] }), index("members_user_idx").on(t.userId)],
);

/* ------------------------------------------------------------------ */
/* Channels                                                            */
/* ------------------------------------------------------------------ */

export const channelType = pgEnum("channel_type", [
  "webchat",
  "whatsapp",
  "messenger",
  "instagram",
  "telegram",
  "sms",
  "viber",
  "email",
]);

export const channels = pgTable(
  "channels",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    workspaceId: bigint("workspace_id", { mode: "number" })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    type: channelType("type").notNull(),
    name: text("name").notNull(),
    /** Provider-side id: phone number id, page id, bot username, widget key... */
    externalId: text("external_id"),
    /** Non-secret settings (widget colors, greeting, etc.). Secrets go in `secrets`. */
    config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
    /** Each value encrypted with src/lib/crypto.ts. Never sent to the browser. */
    secrets: jsonb("secrets").$type<Record<string, string>>().notNull().default({}),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("channels_type_external_uq").on(t.type, t.externalId)],
);

/* ------------------------------------------------------------------ */
/* Contacts, tags, custom fields                                       */
/* ------------------------------------------------------------------ */

export const contacts = pgTable(
  "contacts",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    workspaceId: bigint("workspace_id", { mode: "number" })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    channelId: bigint("channel_id", { mode: "number" }).references(() => channels.id, { onDelete: "set null" }),
    channelType: channelType("channel_type").notNull(),
    /** The contact's id on the channel (WhatsApp phone, PSID, webchat visitor id...). */
    externalId: text("external_id").notNull(),
    name: text("name").notNull().default(""),
    email: text("email"),
    phone: text("phone"),
    avatarUrl: text("avatar_url"),
    locale: text("locale"),
    timezone: text("timezone"),
    subscribed: boolean("subscribed").notNull().default(true),
    /** custom field id -> value */
    fields: jsonb("fields").$type<Record<string, unknown>>().notNull().default({}),
    lastInteractionAt: timestamp("last_interaction_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("contacts_ws_channel_ext_uq").on(t.workspaceId, t.channelType, t.externalId),
    index("contacts_ws_recent_idx").on(t.workspaceId, t.lastInteractionAt),
  ],
);

export const tags = pgTable(
  "tags",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    workspaceId: bigint("workspace_id", { mode: "number" })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("tags_ws_name_uq").on(t.workspaceId, t.name)],
);

export const contactTags = pgTable(
  "contact_tags",
  {
    contactId: bigint("contact_id", { mode: "number" })
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    tagId: bigint("tag_id", { mode: "number" })
      .notNull()
      .references(() => tags.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.contactId, t.tagId] })],
);

export const fieldType = pgEnum("field_type", ["text", "number", "boolean", "date", "datetime", "json"]);

export const customFields = pgTable(
  "custom_fields",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    workspaceId: bigint("workspace_id", { mode: "number" })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    type: fieldType("type").notNull().default("text"),
    description: text("description"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("custom_fields_ws_name_uq").on(t.workspaceId, t.name)],
);

/* ------------------------------------------------------------------ */
/* Conversations and messages (inbox)                                  */
/* ------------------------------------------------------------------ */

export const conversationStatus = pgEnum("conversation_status", ["open", "archived"]);
export const conversationMode = pgEnum("conversation_mode", ["bot", "human"]);

export const conversations = pgTable(
  "conversations",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    workspaceId: bigint("workspace_id", { mode: "number" })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    contactId: bigint("contact_id", { mode: "number" })
      .notNull()
      .unique()
      .references(() => contacts.id, { onDelete: "cascade" }),
    status: conversationStatus("status").notNull().default("open"),
    mode: conversationMode("mode").notNull().default("bot"),
    assignedUserId: bigint("assigned_user_id", { mode: "number" }).references(() => users.id, {
      onDelete: "set null",
    }),
    unreadCount: integer("unread_count").notNull().default(0),
    lastMessagePreview: text("last_message_preview"),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("conversations_ws_recent_idx").on(t.workspaceId, t.status, t.lastMessageAt)],
);

export const messageDirection = pgEnum("message_direction", ["in", "out"]);
export const senderType = pgEnum("sender_type", ["contact", "bot", "agent", "system"]);

/** Channel-neutral message body. `type` decides which fields are used. */
export type MessageContent = {
  type: "text" | "image" | "video" | "audio" | "file" | "sticker" | "location" | "other" | "buttons" | "card" | "template" | "event";
  text?: string;
  url?: string;
  caption?: string;
  buttons?: { id: string; title: string }[];
  /** Raw provider payload for anything we don't model yet. */
  raw?: unknown;
};

export const messages = pgTable(
  "messages",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    workspaceId: bigint("workspace_id", { mode: "number" })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    conversationId: bigint("conversation_id", { mode: "number" })
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    direction: messageDirection("direction").notNull(),
    senderType: senderType("sender_type").notNull(),
    senderUserId: bigint("sender_user_id", { mode: "number" }).references(() => users.id, { onDelete: "set null" }),
    content: jsonb("content").$type<MessageContent>().notNull(),
    channelMessageId: text("channel_message_id"),
    status: text("status").notNull().default("sent"), // queued | sent | delivered | read | failed
    error: text("error"),
    createdAt: createdAt(),
  },
  (t) => [
    index("messages_conversation_idx").on(t.conversationId, t.id),
    index("messages_channel_message_idx").on(t.channelMessageId),
  ],
);

/* ------------------------------------------------------------------ */
/* Inbound webhook queue                                               */
/* ------------------------------------------------------------------ */

export const eventStatus = pgEnum("event_status", ["pending", "processing", "done", "failed"]);

/**
 * Webhook events are stored here and acknowledged immediately, then processed by
 * the worker (src/lib/worker.ts). Events sharing a `contactKey` run strictly in order.
 */
export const inboundEvents = pgTable(
  "inbound_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    channelId: bigint("channel_id", { mode: "number" })
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    contactKey: text("contact_key").notNull(),
    /** Provider's id for this event, used to ignore duplicate deliveries. */
    providerEventId: text("provider_event_id"),
    payload: jsonb("payload").$type<import("../lib/channels/types").NormalizedEvent>().notNull(),
    status: eventStatus("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    runAfter: timestamp("run_after", { withTimezone: true }).notNull().defaultNow(),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    error: text("error"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("inbound_events_dedupe_uq").on(t.channelId, t.providerEventId),
    index("inbound_events_pending_idx").on(t.status, t.runAfter, t.id),
    index("inbound_events_contact_idx").on(t.contactKey, t.status),
  ],
);

/* ------------------------------------------------------------------ */
/* Flows                                                               */
/* ------------------------------------------------------------------ */

export const flowFolders = pgTable("flow_folders", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  workspaceId: bigint("workspace_id", { mode: "number" })
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  createdAt: createdAt(),
});

/** Graph format; validated by src/lib/flows/types.ts. */
export type FlowGraph = import("../lib/flows/types").FlowGraph;

export const flows = pgTable(
  "flows",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    workspaceId: bigint("workspace_id", { mode: "number" })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    folderId: bigint("folder_id", { mode: "number" }).references(() => flowFolders.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    draft: jsonb("draft").$type<FlowGraph>().notNull(),
    published: jsonb("published").$type<FlowGraph>(),
    publishedVersion: integer("published_version").notNull().default(0),
    /** Show this flow in the inbox's "send flow" picker. */
    inInbox: boolean("in_inbox").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [index("flows_ws_idx").on(t.workspaceId, t.updatedAt)],
);

/** Where each contact currently is in a flow, when the bot is waiting for them. */
export type FlowWait =
  | { kind: "buttons" }
  | { kind: "input"; attempts: number };

export const contactFlowState = pgTable("contact_flow_state", {
  contactId: bigint("contact_id", { mode: "number" })
    .primaryKey()
    .references(() => contacts.id, { onDelete: "cascade" }),
  flowId: bigint("flow_id", { mode: "number" })
    .notNull()
    .references(() => flows.id, { onDelete: "cascade" }),
  /** Published version the contact started on; a republish restarts them cleanly. */
  flowVersion: integer("flow_version").notNull(),
  nodeId: text("node_id").notNull(),
  wait: jsonb("wait").$type<FlowWait>().notNull(),
  updatedAt: updatedAt(),
});

/* ------------------------------------------------------------------ */
/* Scheduled jobs (delays, broadcasts, sequences)                      */
/* ------------------------------------------------------------------ */

export const jobStatus = pgEnum("job_status", ["pending", "processing", "done", "failed", "cancelled"]);

export const jobs = pgTable(
  "jobs",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    workspaceId: bigint("workspace_id", { mode: "number" }).references(() => workspaces.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    /** Optional idempotency key: a second job with the same key is ignored. */
    key: text("key").unique(),
    runAt: timestamp("run_at", { withTimezone: true }).notNull().defaultNow(),
    status: jobStatus("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    error: text("error"),
    createdAt: createdAt(),
  },
  (t) => [index("jobs_due_idx").on(t.status, t.runAt)],
);

/* ------------------------------------------------------------------ */
/* AI agent (bring-your-own key)                                       */
/* ------------------------------------------------------------------ */

export const aiProvider = pgEnum("ai_provider", ["anthropic", "openai", "gemini"]);

export const aiSettings = pgTable("ai_settings", {
  workspaceId: bigint("workspace_id", { mode: "number" })
    .primaryKey()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  provider: aiProvider("provider").notNull(),
  model: text("model").notNull(),
  /** Encrypted with src/lib/crypto.ts. */
  apiKey: text("api_key").notNull(),
  /** Who the assistant is, tone, rules. */
  instructions: text("instructions").notNull().default(""),
  /** Business facts: products, prices, hours, policies. */
  knowledge: text("knowledge").notNull().default(""),
  /** Answer messages that no keyword/flow handled (before the fallback flow). */
  autoReply: boolean("auto_reply").notNull().default(false),
  updatedAt: updatedAt(),
});

/* ------------------------------------------------------------------ */
/* WhatsApp message templates (synced from Meta)                       */
/* ------------------------------------------------------------------ */

export const whatsappTemplates = pgTable(
  "whatsapp_templates",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    channelId: bigint("channel_id", { mode: "number" })
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    language: text("language").notNull(),
    category: text("category"),
    status: text("status").notNull(),
    /** Body text with {{1}}, {{2}}... placeholders. */
    body: text("body").notNull().default(""),
    paramCount: integer("param_count").notNull().default(0),
    components: jsonb("components").$type<unknown[]>().notNull().default([]),
    /** Meta's id for the template; needed to edit it. */
    metaId: text("meta_id"),
    /** Why Meta rejected (or paused) it, from the status webhook. */
    reason: text("reason"),
    /** When `status` was last set, so a late retry of an older webhook can't overwrite a newer one. */
    statusAt: timestamp("status_at", { withTimezone: true }),
    syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("wa_templates_uq").on(t.channelId, t.name, t.language)],
);

/* ------------------------------------------------------------------ */
/* Broadcasts                                                          */
/* ------------------------------------------------------------------ */

export type BroadcastAudience = { includeTags: string[]; excludeTags: string[] };
export type BroadcastContent =
  | { kind: "text"; text: string }
  | { kind: "flow"; flowId: number }
  | { kind: "template"; templateId: number; variables: string[] };

export const broadcastStatus = pgEnum("broadcast_status", ["draft", "scheduled", "sending", "sent", "cancelled"]);

export const broadcasts = pgTable("broadcasts", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  workspaceId: bigint("workspace_id", { mode: "number" })
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  channelId: bigint("channel_id", { mode: "number" })
    .notNull()
    .references(() => channels.id, { onDelete: "cascade" }),
  audience: jsonb("audience").$type<BroadcastAudience>().notNull(),
  content: jsonb("content").$type<BroadcastContent>().notNull(),
  status: broadcastStatus("status").notNull().default("draft"),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  createdByUserId: bigint("created_by_user_id", { mode: "number" }).references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
});

export const broadcastRecipients = pgTable(
  "broadcast_recipients",
  {
    broadcastId: bigint("broadcast_id", { mode: "number" })
      .notNull()
      .references(() => broadcasts.id, { onDelete: "cascade" }),
    contactId: bigint("contact_id", { mode: "number" })
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    status: text("status").notNull().default("pending"), // pending | sent | failed | skipped
    messageId: bigint("message_id", { mode: "number" }),
    error: text("error"),
  },
  (t) => [primaryKey({ columns: [t.broadcastId, t.contactId] })],
);

/* ------------------------------------------------------------------ */
/* Drip sequences                                                      */
/* ------------------------------------------------------------------ */

export type DelayUnit = "minutes" | "hours" | "days";
export type SequenceStep = { id: string; delay: { amount: number; unit: DelayUnit }; flowId: number | null };

export const sequences = pgTable("sequences", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  workspaceId: bigint("workspace_id", { mode: "number" })
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  /** Each step's delay counts from the previous step (the first from subscribing). */
  steps: jsonb("steps").$type<SequenceStep[]>().notNull().default([]),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
});

export const enrollmentStatus = pgEnum("enrollment_status", ["active", "completed", "cancelled"]);

export const sequenceEnrollments = pgTable(
  "sequence_enrollments",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    sequenceId: bigint("sequence_id", { mode: "number" })
      .notNull()
      .references(() => sequences.id, { onDelete: "cascade" }),
    contactId: bigint("contact_id", { mode: "number" })
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    status: enrollmentStatus("status").notNull().default("active"),
    /** Index of the next step to send; bumping `generation` invalidates older scheduled jobs. */
    nextStep: integer("next_step").notNull().default(0),
    generation: integer("generation").notNull().default(1),
    nextRunAt: timestamp("next_run_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("enrollments_uq").on(t.sequenceId, t.contactId)],
);

/* ------------------------------------------------------------------ */
/* Triggers & actions (automation rules)                               */
/* ------------------------------------------------------------------ */

export type RuleEvent =
  | "contact_created"
  | "tag_added"
  | "tag_removed"
  | "field_changed"
  | "handed_over"
  | "conversation_archived"
  | "pipeline_stage_changed";

export const automationRules = pgTable("automation_rules", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  workspaceId: bigint("workspace_id", { mode: "number" })
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  event: text("event").$type<RuleEvent>().notNull(),
  /** Only for this tag / field / stage id; empty = any. */
  eventFilter: text("event_filter").notNull().default(""),
  conditions: jsonb("conditions").$type<{ match: "all" | "any"; rules: import("../lib/flows/types").ConditionRule[] }>().notNull(),
  actions: jsonb("actions").$type<import("../lib/flows/types").FlowAction[]>().notNull(),
  active: boolean("active").notNull().default(true),
  runCount: integer("run_count").notNull().default(0),
  lastRunAt: timestamp("last_run_at", { withTimezone: true }),
  createdAt: createdAt(),
});

/* ------------------------------------------------------------------ */
/* Pipelines (kanban)                                                  */
/* ------------------------------------------------------------------ */

export type PipelineStage = { id: string; name: string };

export const pipelines = pgTable("pipelines", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  workspaceId: bigint("workspace_id", { mode: "number" })
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  stages: jsonb("stages").$type<PipelineStage[]>().notNull(),
  createdAt: createdAt(),
});

export const pipelineCards = pgTable(
  "pipeline_cards",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    pipelineId: bigint("pipeline_id", { mode: "number" })
      .notNull()
      .references(() => pipelines.id, { onDelete: "cascade" }),
    contactId: bigint("contact_id", { mode: "number" })
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    stageId: text("stage_id").notNull(),
    /** Deal value in the smallest currency unit, optional. */
    value: integer("value"),
    note: text("note").notNull().default(""),
    position: integer("position").notNull().default(0),
    updatedAt: updatedAt(),
    createdAt: createdAt(),
  },
  // A contact appears at most once per pipeline.
  (t) => [uniqueIndex("pipeline_cards_uq").on(t.pipelineId, t.contactId)],
);

/* ------------------------------------------------------------------ */
/* Template store                                                      */
/* ------------------------------------------------------------------ */

export const templateStatus = pgEnum("template_status", ["pending", "approved", "rejected"]);

export const flowTemplates = pgTable("flow_templates", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  whitelabelId: integer("whitelabel_id")
    .notNull()
    .references(() => whitelabels.id, { onDelete: "cascade" }),
  sourceWorkspaceId: bigint("source_workspace_id", { mode: "number" }).references(() => workspaces.id, { onDelete: "set null" }),
  createdByUserId: bigint("created_by_user_id", { mode: "number" }).references(() => users.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  graph: jsonb("graph").$type<FlowGraph>().notNull(),
  status: templateStatus("status").notNull().default("pending"),
  installs: integer("installs").notNull().default(0),
  createdAt: createdAt(),
});

/* ------------------------------------------------------------------ */
/* Entry-point links & QR codes                                        */
/* ------------------------------------------------------------------ */

export const entryPoints = pgTable(
  "entry_points",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    workspaceId: bigint("workspace_id", { mode: "number" })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Public short code used in /r/<code> and in channel deep links. */
    code: text("code").notNull().unique(),
    channelId: bigint("channel_id", { mode: "number" })
      .notNull()
      .references(() => channels.id, { onDelete: "cascade" }),
    flowId: bigint("flow_id", { mode: "number" }).references(() => flows.id, { onDelete: "set null" }),
    /** Tag given to contacts who arrive through this link. */
    tag: text("tag").notNull().default(""),
    /** WhatsApp: the message pre-filled in the chat box. */
    prefill: text("prefill").notNull().default(""),
    clicks: integer("clicks").notNull().default(0),
    conversions: integer("conversions").notNull().default(0),
    createdAt: createdAt(),
  },
);

/* ------------------------------------------------------------------ */
/* Webhooks & API                                                      */
/* ------------------------------------------------------------------ */

export type WebhookEvent =
  | "contact.created"
  | "message.received"
  | "tag.added"
  | "tag.removed"
  | "field.changed"
  | "conversation.handed_over"
  | "booking.created"
  | "booking.cancelled"
  | "order.created"
  | "order.paid"
  | "order.updated";

export const webhookEndpoints = pgTable("webhook_endpoints", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  workspaceId: bigint("workspace_id", { mode: "number" })
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  url: text("url").notNull(),
  /** Signs deliveries (HMAC-SHA256); encrypted at rest. */
  secret: text("secret").notNull(),
  events: text("events").array().$type<WebhookEvent[]>().notNull(),
  active: boolean("active").notNull().default(true),
  lastStatus: text("last_status"),
  lastDeliveryAt: timestamp("last_delivery_at", { withTimezone: true }),
  createdAt: createdAt(),
});

/* ------------------------------------------------------------------ */
/* Appointment booking                                                 */
/* ------------------------------------------------------------------ */

/** Weekday (0 = Sunday) -> list of [start, end] "HH:MM" ranges in the calendar's timezone. */
export type WeeklyHours = Record<string, [string, string][]>;

export const calendars = pgTable("calendars", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  workspaceId: bigint("workspace_id", { mode: "number" })
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  timezone: text("timezone").notNull(),
  slotMinutes: integer("slot_minutes").notNull().default(30),
  hours: jsonb("hours").$type<WeeklyHours>().notNull(),
  /** Bookable this many days ahead. */
  daysAhead: integer("days_ahead").notNull().default(14),
  /** Minimum notice before a slot, in minutes. */
  minNoticeMinutes: integer("min_notice_minutes").notNull().default(60),
  /** Bookings allowed per slot (e.g. a clinic with two chairs). */
  capacity: integer("capacity").notNull().default(1),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
});

export const bookingStatus = pgEnum("booking_status", ["confirmed", "cancelled"]);

export const bookings = pgTable(
  "bookings",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    calendarId: bigint("calendar_id", { mode: "number" })
      .notNull()
      .references(() => calendars.id, { onDelete: "cascade" }),
    contactId: bigint("contact_id", { mode: "number" }).references(() => contacts.id, { onDelete: "set null" }),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    name: text("name").notNull(),
    phone: text("phone"),
    email: text("email"),
    note: text("note").notNull().default(""),
    status: bookingStatus("status").notNull().default("confirmed"),
    createdAt: createdAt(),
  },
  (t) => [index("bookings_slot_idx").on(t.calendarId, t.startsAt)],
);

/* ------------------------------------------------------------------ */
/* Comment automations (Facebook / Instagram)                          */
/* ------------------------------------------------------------------ */

export const commentAutomations = pgTable("comment_automations", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  workspaceId: bigint("workspace_id", { mode: "number" })
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  channelId: bigint("channel_id", { mode: "number" })
    .notNull()
    .references(() => channels.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  /** Only comments on this post/media id; empty = any post. */
  postId: text("post_id").notNull().default(""),
  /** Comment must contain one of these (case-insensitive); empty = any comment. */
  keywords: text("keywords").array().notNull().default([]),
  /** One is picked at random so replies don't look automated. Empty = no public reply. */
  publicReplies: text("public_replies").array().notNull().default([]),
  /** Sent privately to the commenter's inbox. Empty = none. */
  privateReply: text("private_reply").notNull().default(""),
  active: boolean("active").notNull().default(true),
  triggered: integer("triggered").notNull().default(0),
  createdAt: createdAt(),
});

/** Keyword -> flow triggers (the simplest entry point). */
export const keywordTriggers = pgTable("keyword_triggers", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  workspaceId: bigint("workspace_id", { mode: "number" })
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  keywords: text("keywords").array().notNull(),
  match: text("match").notNull().default("exact"), // exact | contains | starts_with
  flowId: bigint("flow_id", { mode: "number" })
    .notNull()
    .references(() => flows.id, { onDelete: "cascade" }),
  active: boolean("active").notNull().default(true),
  createdAt: createdAt(),
});

/* ------------------------------------------------------------------ */
/* Store: products, carts, orders                                      */
/* ------------------------------------------------------------------ */

export const productCategories = pgTable(
  "product_categories",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    workspaceId: bigint("workspace_id", { mode: "number" })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("product_categories_ws_name_uq").on(t.workspaceId, t.name)],
);

export const products = pgTable(
  "products",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    workspaceId: bigint("workspace_id", { mode: "number" })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    categoryId: bigint("category_id", { mode: "number" }).references(() => productCategories.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    shortDescription: text("short_description"),
    imageUrl: text("image_url"),
    priceMinor: bigint("price_minor", { mode: "number" }).notNull(),
    /** When set and lower than the price, this is what customers pay. */
    salePriceMinor: bigint("sale_price_minor", { mode: "number" }),
    /** null = stock is not tracked. Otherwise the database refuses to let it go below zero. */
    stock: integer("stock"),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    index("products_ws_idx").on(t.workspaceId, t.active),
    check("products_stock_nonneg", sql`${t.stock} is null or ${t.stock} >= 0`),
    check("products_price_nonneg", sql`${t.priceMinor} >= 0`),
  ],
);

/** One open cart per contact. */
export const carts = pgTable(
  "carts",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    workspaceId: bigint("workspace_id", { mode: "number" })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    contactId: bigint("contact_id", { mode: "number" })
      .notNull()
      .references(() => contacts.id, { onDelete: "cascade" }),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("carts_contact_uq").on(t.contactId)],
);

export const cartItems = pgTable(
  "cart_items",
  {
    cartId: bigint("cart_id", { mode: "number" })
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    productId: bigint("product_id", { mode: "number" })
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    quantity: integer("quantity").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.cartId, t.productId] }), check("cart_items_qty_positive", sql`${t.quantity} > 0`)],
);

export const orderStatus = pgEnum("order_status", ["pending", "processing", "shipped", "completed", "cancelled"]);

export const orders = pgTable(
  "orders",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    workspaceId: bigint("workspace_id", { mode: "number" })
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    contactId: bigint("contact_id", { mode: "number" }).references(() => contacts.id, { onDelete: "set null" }),
    /** Human-facing number, unique per bot account. */
    number: integer("number").notNull(),
    currency: text("currency").notNull(),
    subtotalMinor: bigint("subtotal_minor", { mode: "number" }).notNull(),
    shippingMinor: bigint("shipping_minor", { mode: "number" }).notNull().default(0),
    discountMinor: bigint("discount_minor", { mode: "number" }).notNull().default(0),
    totalMinor: bigint("total_minor", { mode: "number" }).notNull(),
    status: orderStatus("status").notNull().default("pending"),
    /** Payment is tracked apart from fulfilment: set when the order is marked paid. */
    paidAt: timestamp("paid_at", { withTimezone: true }),
    note: text("note"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("orders_ws_number_uq").on(t.workspaceId, t.number), index("orders_contact_idx").on(t.contactId)],
);

/** Lines copy name and price at checkout so later catalog edits never rewrite history. */
export const orderItems = pgTable(
  "order_items",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    orderId: bigint("order_id", { mode: "number" })
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    productId: bigint("product_id", { mode: "number" }).references(() => products.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    unitPriceMinor: bigint("unit_price_minor", { mode: "number" }).notNull(),
    quantity: integer("quantity").notNull(),
  },
  (t) => [index("order_items_order_idx").on(t.orderId)],
);
