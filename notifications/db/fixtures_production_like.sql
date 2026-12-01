-- Test-only. Brings the disposable test database to what production already has before N1 (see M1 and
-- bmn-supabase-social-features.sql): user_settings / user_blocks, and the first generation of notification triggers.
CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  private_account boolean NOT NULL DEFAULT false, suggest_account boolean NOT NULL DEFAULT true,
  allow_downloads boolean NOT NULL DEFAULT true, allow_comments text NOT NULL DEFAULT 'everyone',
  allow_mentions text NOT NULL DEFAULT 'everyone', allow_tags text NOT NULL DEFAULT 'everyone',
  who_can_message text NOT NULL DEFAULT 'everyone', show_activity_status boolean NOT NULL DEFAULT true,
  read_receipts boolean NOT NULL DEFAULT true, language text NOT NULL DEFAULT 'en',
  notif_prefs jsonb NOT NULL DEFAULT '{}'::jsonb, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS public.user_blocks (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('block','mute','restrict')),
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (user_id, target_id, kind));
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS message text;   -- M0 (production has it)
