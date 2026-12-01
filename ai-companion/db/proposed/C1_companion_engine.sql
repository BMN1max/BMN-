-- =====================================================================
-- C1  AI Companion engine (Phase 2): private chat history and daily usage
-- STATUS: PROPOSED. Not run anywhere. Review first. Nothing in the app needs it until you turn the Companion on.
--
-- WHAT IT ADDS (new objects only; no existing table, column, policy or function is changed)
--   Table    public.companion_messages   one row per chat message between a member and their AI companion
--   Table    public.companion_usage      one row per member per UTC day: tokens and requests used (for the daily limits)
--   Function public.companion_usage_add  adds to today's usage in one atomic step (callable by the server only)
--
-- WHO CAN DO WHAT
--   A signed-in member can READ their own rows (row level security: user_id = auth.uid()). They cannot read anyone else's.
--   Nobody can write from the browser: there are no INSERT/UPDATE/DELETE policies, and those privileges are revoked.
--   Only the Render API (service-role key) writes. It always writes the user_id taken from the verified sign-in.
--   These tables are separate from public.messages, so human-to-human messaging is untouched, and they are not among the sources
--   Platform Intelligence scans (posts, comments, content_reports, profiles, messages).
--
-- PRIVACY NOTE  Chat text is stored as readable text in your Supabase database (encrypted at rest by the platform, not end-to-end).
--   Members' rows are deleted automatically if their profile is deleted (ON DELETE CASCADE).
--   Member-facing delete / export / retention controls come in a later phase.
-- IDEMPOTENT  Yes: safe to run twice. Undo with C1_companion_engine.down.sql (this deletes all Companion chat history).
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.companion_messages (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role       text NOT NULL CHECK (role IN ('user', 'assistant')),
  content    text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 20000),
  meta       jsonb NOT NULL DEFAULT '{}'::jsonb,        -- provider, model, token counts for assistant rows; never message text
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS companion_messages_user_created_idx ON public.companion_messages (user_id, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS public.companion_usage (
  user_id       uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  day           date NOT NULL,                           -- UTC day
  input_tokens  bigint NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens bigint NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  requests      integer NOT NULL DEFAULT 0 CHECK (requests >= 0),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, day)
);

ALTER TABLE public.companion_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.companion_usage    ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'companion_messages' AND policyname = 'Members read their own companion messages') THEN
    CREATE POLICY "Members read their own companion messages" ON public.companion_messages
      FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'companion_usage' AND policyname = 'Members read their own companion usage') THEN
    CREATE POLICY "Members read their own companion usage" ON public.companion_usage
      FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
  END IF;
END $$;

-- Belt and braces: even without a policy, the browser roles get no write privileges at all.
REVOKE ALL ON public.companion_messages FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.companion_usage    FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.companion_messages TO authenticated;
GRANT SELECT ON public.companion_usage    TO authenticated;
GRANT ALL    ON public.companion_messages TO service_role;
GRANT ALL    ON public.companion_usage    TO service_role;

CREATE OR REPLACE FUNCTION public.companion_usage_add(p_user uuid, p_day date, p_in integer, p_out integer)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.companion_usage AS u (user_id, day, input_tokens, output_tokens, requests)
  VALUES (p_user, p_day, GREATEST(COALESCE(p_in, 0), 0), GREATEST(COALESCE(p_out, 0), 0), 1)
  ON CONFLICT (user_id, day) DO UPDATE
    SET input_tokens  = u.input_tokens  + EXCLUDED.input_tokens,
        output_tokens = u.output_tokens + EXCLUDED.output_tokens,
        requests      = u.requests + 1,
        updated_at    = now();
$$;
REVOKE ALL ON FUNCTION public.companion_usage_add(uuid, date, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.companion_usage_add(uuid, date, integer, integer) TO service_role;
