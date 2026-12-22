-- BMN Board AI identity and secure publishing.
-- Apply only after reviewing. These RPCs are service-role-only; the API verifies the caller's access token first.
CREATE TABLE IF NOT EXISTS public.bmn_board_ai_replies (
  source_post_id uuid PRIMARY KEY REFERENCES public.board_posts(id) ON DELETE CASCADE,
  reply_post_id uuid NOT NULL UNIQUE REFERENCES public.board_posts(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.bmn_board_ai_replies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bmn_board_ai_replies FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.bmn_board_ai_reply(p_requester uuid, p_source uuid, p_bot uuid, p_body text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE src public.board_posts; v_id uuid; v_body text := btrim(coalesce(p_body, ''));
BEGIN
  IF p_requester IS NULL OR p_bot IS NULL OR char_length(v_body) < 1 OR char_length(v_body) > 500 THEN
    RAISE EXCEPTION 'Invalid AI reply';
  END IF;
  SELECT * INTO src FROM public.board_posts WHERE id = p_source FOR UPDATE;
  IF NOT FOUND OR src.author_id <> p_requester OR src.deleted_at IS NOT NULL OR src.status <> 'published'
     OR src.body !~* '(^|[^A-Za-z0-9_])@ai([[:space:][:punct:]]|$)' THEN
    RAISE EXCEPTION 'The source post is not an eligible @AI mention';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_bot AND lower(username) = 'bmnteam') THEN
    RAISE EXCEPTION 'BMN Team bot profile is not configured';
  END IF;
  -- One reply per source post, even if the client retries.
  PERFORM pg_advisory_xact_lock(hashtextextended('bmn-board-ai:' || p_source::text, 0));
  SELECT reply_post_id INTO v_id FROM public.bmn_board_ai_replies WHERE source_post_id = p_source;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;
  INSERT INTO public.board_posts(author_id, body, parent_id, root_id, media)
  VALUES (p_bot, v_body, src.id, coalesce(src.root_id, src.id), '[]'::jsonb) RETURNING id INTO v_id;
  INSERT INTO public.bmn_board_ai_replies(source_post_id, reply_post_id) VALUES (p_source, v_id);
  INSERT INTO public.board_post_tags(post_id, tag)
    SELECT v_id, t FROM unnest(public.board_extract_tags(v_body)) AS t ON CONFLICT DO NOTHING;
  PERFORM public.board_notify(src.author_id, p_bot, 'reply', v_id);
  RETURN v_id;
END;
$$;

CREATE TABLE IF NOT EXISTS public.bmn_board_ai_replies (
  source_post_id uuid PRIMARY KEY REFERENCES public.board_posts(id) ON DELETE CASCADE,
  reply_post_id uuid NOT NULL UNIQUE REFERENCES public.board_posts(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.bmn_board_ai_replies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bmn_board_ai_replies FROM anon, authenticated;
REVOKE ALL ON FUNCTION public.bmn_board_ai_reply(uuid,uuid,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmn_board_ai_reply(uuid,uuid,uuid,text) TO service_role;

CREATE OR REPLACE FUNCTION public.bmn_board_ai_publish(p_actor uuid, p_bot uuid, p_body text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_id uuid; v_body text := btrim(coalesce(p_body, ''));
BEGIN
  IF p_actor IS NULL OR NOT public.pi_is_owner(p_actor) THEN RAISE EXCEPTION 'Owner access required'; END IF;
  IF char_length(v_body) < 1 OR char_length(v_body) > 500 THEN RAISE EXCEPTION 'Posts can be 1–500 characters'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_bot AND lower(username) = 'bmnteam') THEN
    RAISE EXCEPTION 'BMN Team bot profile is not configured';
  END IF;
  INSERT INTO public.board_posts(author_id, body, media) VALUES (p_bot, v_body, '[]'::jsonb) RETURNING id INTO v_id;
  INSERT INTO public.board_post_tags(post_id, tag)
    SELECT v_id, t FROM unnest(public.board_extract_tags(v_body)) AS t ON CONFLICT DO NOTHING;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.bmn_board_ai_publish(uuid,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmn_board_ai_publish(uuid,uuid,text) TO service_role;

-- Client-safe owner capability check. It reveals only the caller's own owner status.
CREATE OR REPLACE FUNCTION public.bmn_board_is_owner()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT auth.uid() IS NOT NULL AND public.is_bmn_owner();
$$;
REVOKE ALL ON FUNCTION public.bmn_board_is_owner() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmn_board_is_owner() TO authenticated;
