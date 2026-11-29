-- A. Single fixed owner, no sign-in
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['songs','stems','elements','keyframes','templates','jobs','job_outputs','job_logs','workers','worker_tokens'] LOOP
    EXECUTE format('ALTER TABLE public.%I ALTER COLUMN user_id SET DEFAULT ''00000000-0000-0000-0000-000000000001''::uuid', t);
    EXECUTE format('DROP POLICY IF EXISTS "Owner full access" ON public.%I', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO anon', t);
    EXECUTE format('CREATE POLICY "Studio full access" ON public.%I FOR ALL TO anon, authenticated USING (true) WITH CHECK (true)', t);
  END LOOP;
END $$;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;

DROP POLICY IF EXISTS "Owner reads previews" ON storage.objects;
DROP POLICY IF EXISTS "Owner writes previews" ON storage.objects;
DROP POLICY IF EXISTS "Owner deletes previews" ON storage.objects;
CREATE POLICY "Studio reads previews" ON storage.objects FOR SELECT TO anon, authenticated USING (bucket_id = 'previews');
CREATE POLICY "Studio writes previews" ON storage.objects FOR INSERT TO anon, authenticated WITH CHECK (bucket_id = 'previews');
CREATE POLICY "Studio updates previews" ON storage.objects FOR UPDATE TO anon, authenticated USING (bucket_id = 'previews') WITH CHECK (bucket_id = 'previews');
CREATE POLICY "Studio deletes previews" ON storage.objects FOR DELETE TO anon, authenticated USING (bucket_id = 'previews');

-- Redesign columns
ALTER TABLE public.elements
  ADD COLUMN mode text NOT NULL DEFAULT 'point' CHECK (mode IN ('point','speakers')),
  ADD COLUMN speaker_levels jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN diffuse double precision NOT NULL DEFAULT 0 CHECK (diffuse BETWEEN 0 AND 1),
  ADD COLUMN sub_send double precision NOT NULL DEFAULT 0 CHECK (sub_send BETWEEN 0 AND 1),
  ADD COLUMN keep_in_mains boolean NOT NULL DEFAULT true,
  ADD COLUMN fx jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.songs
  ADD COLUMN bpm double precision NOT NULL DEFAULT 120 CHECK (bpm > 0 AND bpm < 400),
  ADD COLUMN master_fx jsonb NOT NULL DEFAULT '{"limiter_on": false, "ceiling_dbtp": -1}'::jsonb;

CREATE TABLE public.spaces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  song_id uuid NOT NULL REFERENCES public.songs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001'::uuid,
  name text NOT NULL,
  plugin_id text NOT NULL DEFAULT 'builtin.room',
  params jsonb NOT NULL DEFAULT '{}'::jsonb,
  inserts jsonb NOT NULL DEFAULT '[]'::jsonb,
  speaker_levels jsonb NOT NULL DEFAULT '{}'::jsonb,
  tail_travel double precision NOT NULL DEFAULT 0.3 CHECK (tail_travel BETWEEN 0 AND 1),
  gain_db double precision NOT NULL DEFAULT 0 CHECK (gain_db BETWEEN -60 AND 12),
  mute boolean NOT NULL DEFAULT false,
  colour text NOT NULL DEFAULT '#7dd3fc',
  sort_order integer NOT NULL DEFAULT 0
);
CREATE INDEX spaces_song_idx ON public.spaces(song_id);

CREATE TABLE public.element_sends (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  element_id uuid NOT NULL REFERENCES public.elements(id) ON DELETE CASCADE,
  space_id uuid NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001'::uuid,
  amount double precision NOT NULL DEFAULT 0 CHECK (amount BETWEEN 0 AND 1),
  UNIQUE (element_id, space_id)
);
CREATE INDEX element_sends_space_idx ON public.element_sends(space_id);

CREATE TABLE public.space_keyframes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id uuid NOT NULL REFERENCES public.spaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001'::uuid,
  move_id uuid,
  time_s double precision NOT NULL CHECK (time_s >= 0),
  x double precision NOT NULL DEFAULT 0,
  y double precision NOT NULL DEFAULT 0,
  z double precision NOT NULL DEFAULT 0,
  size double precision NOT NULL DEFAULT 0,
  gain_db double precision NOT NULL DEFAULT 0,
  speaker_levels jsonb,
  interp text NOT NULL DEFAULT 'linear' CHECK (interp IN ('linear','jump'))
);
CREATE INDEX space_keyframes_space_idx ON public.space_keyframes(space_id);

CREATE TABLE public.sections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  song_id uuid NOT NULL REFERENCES public.songs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001'::uuid,
  name text NOT NULL,
  start_s double precision NOT NULL CHECK (start_s >= 0),
  end_s double precision NOT NULL,
  colour text NOT NULL DEFAULT '#f5a524',
  CHECK (end_s > start_s)
);
CREATE INDEX sections_song_idx ON public.sections(song_id);

CREATE TABLE public.moves (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  song_id uuid NOT NULL REFERENCES public.songs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001'::uuid,
  target_type text NOT NULL CHECK (target_type IN ('element','space')),
  target_id uuid NOT NULL,
  preset text NOT NULL,
  start_s double precision NOT NULL CHECK (start_s >= 0),
  end_s double precision NOT NULL,
  period_bars double precision NOT NULL DEFAULT 4 CHECK (period_bars > 0),
  depth double precision NOT NULL DEFAULT 1 CHECK (depth BETWEEN 0 AND 1),
  direction integer NOT NULL DEFAULT 1 CHECK (direction IN (1,-1)),
  params jsonb NOT NULL DEFAULT '{}'::jsonb,
  CHECK (end_s > start_s)
);
CREATE INDEX moves_song_idx ON public.moves(song_id);
CREATE INDEX moves_target_idx ON public.moves(target_id);

ALTER TABLE public.keyframes
  ADD COLUMN move_id uuid REFERENCES public.moves(id) ON DELETE CASCADE,
  ADD COLUMN speaker_levels jsonb;
ALTER TABLE public.keyframes ALTER COLUMN user_id SET DEFAULT '00000000-0000-0000-0000-000000000001'::uuid;
ALTER TABLE public.space_keyframes ADD CONSTRAINT space_keyframes_move_fk FOREIGN KEY (move_id) REFERENCES public.moves(id) ON DELETE CASCADE;
CREATE INDEX keyframes_move_idx ON public.keyframes(move_id);
CREATE INDEX space_keyframes_move_idx ON public.space_keyframes(move_id);

CREATE TABLE public.monitor_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001'::uuid,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('headphones','speakers')),
  layout text NOT NULL CHECK (layout IN ('2.0','5.1.2','7.1.4','9.1.6')),
  output_map jsonb NOT NULL DEFAULT '{}'::jsonb,
  trims jsonb NOT NULL DEFAULT '{}'::jsonb,
  active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX monitor_profiles_one_active ON public.monitor_profiles(user_id) WHERE active;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['spaces','element_sends','space_keyframes','sections','moves','monitor_profiles'] LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY "Studio full access" ON public.%I FOR ALL TO anon, authenticated USING (true) WITH CHECK (true)', t);
  END LOOP;
END $$;

-- Moves point at an element or a space; remove them when the target goes.
CREATE OR REPLACE FUNCTION public.delete_target_moves() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  DELETE FROM public.moves WHERE target_id = OLD.id;
  RETURN OLD;
END $$;
CREATE TRIGGER elements_delete_moves AFTER DELETE ON public.elements FOR EACH ROW EXECUTE FUNCTION public.delete_target_moves();
CREATE TRIGGER spaces_delete_moves AFTER DELETE ON public.spaces FOR EACH ROW EXECUTE FUNCTION public.delete_target_moves();

-- 7.1.2 top beds sit at the middle-above speakers
UPDATE public.elements SET x = -1, y = 0, z = 1 WHERE kind = 'bed' AND bed_channel = 'Lts';
UPDATE public.elements SET x = 1, y = 0, z = 1 WHERE kind = 'bed' AND bed_channel = 'Rts';