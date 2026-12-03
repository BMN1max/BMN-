-- =====================================================================
-- C2  AI Companion: separate chats ("New chat") and saved companion preferences
-- STATUS: PROPOSED. Not run anywhere. Review first. Run C1_companion_engine.sql BEFORE this file. Nothing in the app needs it until you turn the Companion on.
--
-- WHAT IT ADDS
--   Table    public.companion_conversations   one row per chat a member starts with their AI companion (id, title, timestamps)
--   Column   public.companion_messages.conversation_id   (nullable, new, belongs to C1's own table) which chat a message is in
--   Table    public.companion_profiles        one row per member: their saved companion preferences (name, style, traits ...) as small JSON
--
-- WHO CAN DO WHAT   (same model as C1)
--   A signed-in member can READ their own rows (user_id = auth.uid()). Nobody can write from the browser: no write policies, privileges revoked.
--   Only the Render API (service-role key) writes, always with the user_id from the verified sign-in.
--   Deleting a chat (done by the API on the member's request) deletes its messages (ON DELETE CASCADE). Deleting a profile deletes everything.
--   Nothing here touches public.messages, and none of these tables is read by Platform Intelligence.
-- IDEMPOTENT  Yes. Undo with C2_companion_conversations.down.sql (deletes all Companion chats' grouping and saved preferences; messages stay).
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.companion_conversations (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title      text NOT NULL DEFAULT 'New chat' CHECK (char_length(title) BETWEEN 1 AND 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS companion_conversations_user_updated_idx ON public.companion_conversations (user_id, updated_at DESC, id DESC);

ALTER TABLE public.companion_messages ADD COLUMN IF NOT EXISTS conversation_id uuid REFERENCES public.companion_conversations(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS companion_messages_conv_idx ON public.companion_messages (conversation_id, created_at, id) WHERE conversation_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.companion_profiles (
  user_id    uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  persona    jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(persona) = 'object' AND pg_column_size(persona) < 4000),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.companion_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.companion_profiles      ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'companion_conversations' AND policyname = 'Members read their own companion chats') THEN
    CREATE POLICY "Members read their own companion chats" ON public.companion_conversations
      FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'companion_profiles' AND policyname = 'Members read their own companion preferences') THEN
    CREATE POLICY "Members read their own companion preferences" ON public.companion_profiles
      FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
  END IF;
END $$;

REVOKE ALL ON public.companion_conversations FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.companion_profiles      FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.companion_conversations TO authenticated;
GRANT SELECT ON public.companion_profiles      TO authenticated;
GRANT ALL    ON public.companion_conversations TO service_role;
GRANT ALL    ON public.companion_profiles      TO service_role;
