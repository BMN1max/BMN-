-- Undo for C2_companion_conversations.sql. Run it BEFORE C1's down script if you remove both.
-- WARNING: deletes all saved companion preferences and the list of chats. Chat messages themselves remain in public.companion_messages
-- (their conversation_id column is removed, so they are no longer grouped). Nothing else is touched.
DROP INDEX IF EXISTS public.companion_messages_conv_idx;
ALTER TABLE IF EXISTS public.companion_messages DROP COLUMN IF EXISTS conversation_id;
DROP TABLE IF EXISTS public.companion_profiles;
DROP TABLE IF EXISTS public.companion_conversations;
