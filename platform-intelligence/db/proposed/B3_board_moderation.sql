-- B3: include public BMN Board posts in the existing Platform Intelligence moderation queue.
-- Additive only: existing feed/comment/message/profile moderation behaviour is preserved.
BEGIN;

ALTER TABLE public.pi_scan_cursors DROP CONSTRAINT IF EXISTS pi_scan_cursors_source_check;
ALTER TABLE public.pi_scan_cursors ADD CONSTRAINT pi_scan_cursors_source_check
  CHECK (source IN ('posts','comments','content_reports','profiles','messages','board_posts','board_reports'));

ALTER TABLE public.pi_content_analyses DROP CONSTRAINT IF EXISTS pi_content_analyses_subject_type_check;
ALTER TABLE public.pi_content_analyses ADD CONSTRAINT pi_content_analyses_subject_type_check
  CHECK (subject_type IN ('post','comment','message','profile','media','board_post'));

ALTER TABLE public.pi_moderation_cases DROP CONSTRAINT IF EXISTS pi_moderation_cases_subject_type_check;
ALTER TABLE public.pi_moderation_cases ADD CONSTRAINT pi_moderation_cases_subject_type_check
  CHECK (subject_type IN ('post','comment','message','profile','media','account','report','board_post'));

ALTER TABLE public.pi_policy_decisions DROP CONSTRAINT IF EXISTS pi_policy_decisions_subject_type_check;
ALTER TABLE public.pi_policy_decisions ADD CONSTRAINT pi_policy_decisions_subject_type_check
  CHECK (subject_type IN ('post','comment','message','profile','media','account','report','verification_request','board_post'));

ALTER TABLE public.pi_moderation_actions DROP CONSTRAINT IF EXISTS pi_moderation_actions_subject_type_check;
ALTER TABLE public.pi_moderation_actions ADD CONSTRAINT pi_moderation_actions_subject_type_check
  CHECK (subject_type IN ('post','comment','message','profile','media','account','board_post'));

CREATE OR REPLACE FUNCTION public.pi_fetch_board_subject(p_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE r jsonb; v_user uuid;
BEGIN
  SELECT jsonb_build_object(
    'found', true, 'user_id', b.author_id, 'created_at', b.created_at,
    'text', coalesce(b.body, ''), 'has_media', jsonb_array_length(coalesce(b.media, '[]'::jsonb)) > 0,
    'tag_count', cardinality(coalesce(public.board_extract_tags(coalesce(b.body, '')), ARRAY[]::text[]))
  ) INTO r
  FROM public.board_posts b
  WHERE b.id = p_id AND b.status = 'published' AND b.deleted_at IS NULL;
  IF r IS NULL THEN RETURN jsonb_build_object('found', false, 'reason', 'Board post not found or no longer published'); END IF;
  v_user := (r ->> 'user_id')::uuid;
  RETURN r || jsonb_build_object(
    'account_age_days', (SELECT extract(epoch FROM (now() - p.created_at)) / 86400 FROM public.profiles p WHERE p.id = v_user),
    'author_verified', EXISTS (SELECT 1 FROM public.bmn_verified_users v WHERE v.user_id = v_user),
    'author_posts_1h', (SELECT count(*) FROM public.board_posts b2 WHERE b2.author_id = v_user AND b2.created_at > now() - interval '1 hour' AND b2.deleted_at IS NULL),
    'username', (SELECT username FROM public.profiles WHERE id = v_user),
    'display_name', (SELECT display_name FROM public.profiles WHERE id = v_user),
    'verified', EXISTS (SELECT 1 FROM public.bmn_verified_users v WHERE v.user_id = v_user),
    'is_owner', public.pi_is_owner(v_user)
  );
END $$;

CREATE OR REPLACE FUNCTION public.pi_enqueue_board_content(p_limit integer DEFAULT 200) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE cur public.pi_scan_cursors; r record; v_total integer := 0; v_ts timestamptz; v_id uuid;
  v_zero constant uuid := '00000000-0000-0000-0000-000000000000';
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 1000 THEN RAISE EXCEPTION 'limit must be between 1 and 1000' USING ERRCODE = '22023'; END IF;
  IF NOT public.pi_flag_on('moderation_analysis') THEN RETURN 0; END IF;
  INSERT INTO public.pi_scan_cursors(source,last_created_at) VALUES ('board_posts',now()) ON CONFLICT(source) DO NOTHING;
  SELECT * INTO cur FROM public.pi_scan_cursors WHERE source='board_posts' FOR UPDATE;
  FOR r IN SELECT id,created_at FROM public.board_posts
    WHERE status='published' AND deleted_at IS NULL AND created_at <= now() - interval '5 seconds'
      AND (created_at,id) > (cur.last_created_at,coalesce(cur.last_id,v_zero))
    ORDER BY created_at,id LIMIT p_limit
  LOOP
    PERFORM public.pi_enqueue_job('analyze_content',jsonb_build_object('subject_type','board_post','subject_id',r.id),5::smallint,'analyze:board_post:'||r.id);
    v_total := v_total + 1; v_ts := r.created_at; v_id := r.id;
  END LOOP;
  IF v_ts IS NOT NULL THEN UPDATE public.pi_scan_cursors SET last_created_at=v_ts,last_id=v_id,updated_at=now() WHERE source='board_posts'; END IF;

  -- User reports of Board posts enter the same human-review path as reports of feed posts.
  INSERT INTO public.pi_scan_cursors(source,last_created_at) VALUES ('board_reports',now()) ON CONFLICT(source) DO NOTHING;
  SELECT * INTO cur FROM public.pi_scan_cursors WHERE source='board_reports' FOR UPDATE;
  v_ts := NULL;
  FOR r IN SELECT id,board_post_id,reason,created_at FROM public.content_reports
    WHERE board_post_id IS NOT NULL AND created_at <= now() - interval '2 seconds'
      AND (created_at,id) > (cur.last_created_at,coalesce(cur.last_id,v_zero))
    ORDER BY created_at,id LIMIT p_limit
  LOOP
    PERFORM public.pi_enqueue_job('analyze_content',
      jsonb_build_object('subject_type','board_post','subject_id',r.board_post_id,'report_id',r.id,'source','user_report','report_reason',r.reason),
      2::smallint,'analyze:board-report:'||r.id);
    v_total := v_total + 1; v_ts := r.created_at; v_id := r.id;
  END LOOP;
  IF v_ts IS NOT NULL THEN UPDATE public.pi_scan_cursors SET last_created_at=v_ts,last_id=v_id,updated_at=now() WHERE source='board_reports'; END IF;
  RETURN v_total;
END $$;

REVOKE ALL ON FUNCTION public.pi_fetch_board_subject(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pi_fetch_board_subject(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.pi_enqueue_board_content(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pi_enqueue_board_content(integer) TO service_role;

COMMIT;
