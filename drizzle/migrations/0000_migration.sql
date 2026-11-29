
CREATE OR REPLACE FUNCTION public.touch_updated_at() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END $$;

CREATE TABLE public.songs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  title text NOT NULL,
  artist text NOT NULL DEFAULT '',
  stems_folder text NOT NULL DEFAULT '',
  output_folder text NOT NULL DEFAULT '',
  sample_rate integer NOT NULL DEFAULT 48000 CHECK (sample_rate IN (48000, 96000)),
  bed_format text NOT NULL DEFAULT '7.1.2' CHECK (bed_format IN ('2.0','5.1','7.1','5.1.2','7.1.2')),
  stereo_reference_path text,
  duration_s double precision,
  status text NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX songs_user_idx ON public.songs(user_id);
CREATE TRIGGER songs_touch BEFORE UPDATE ON public.songs FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE TABLE public.stems (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  song_id uuid NOT NULL REFERENCES public.songs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid(),
  file_name text NOT NULL,
  file_path text NOT NULL DEFAULT '',
  channels integer NOT NULL DEFAULT 2 CHECK (channels IN (1,2)),
  sample_rate integer,
  bit_depth integer,
  duration_s double precision,
  peak_dbfs double precision,
  lufs_i double precision,
  waveform_peaks jsonb,
  proxy_path text,
  sort_order integer NOT NULL DEFAULT 0,
  UNIQUE (song_id, file_name)
);
CREATE INDEX stems_song_idx ON public.stems(song_id);
CREATE INDEX stems_user_idx ON public.stems(user_id);

CREATE TABLE public.elements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  song_id uuid NOT NULL REFERENCES public.songs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid(),
  stem_id uuid REFERENCES public.stems(id) ON DELETE SET NULL,
  stem_channel text NOT NULL DEFAULT 'mono' CHECK (stem_channel IN ('mono','L','R')),
  name text NOT NULL,
  kind text NOT NULL DEFAULT 'object' CHECK (kind IN ('object','bed')),
  bed_channel text CHECK (bed_channel IN ('L','R','C','LFE','Lss','Rss','Lrs','Rrs','Lts','Rts')),
  x double precision NOT NULL DEFAULT 0 CHECK (x BETWEEN -1 AND 1),
  y double precision NOT NULL DEFAULT 0 CHECK (y BETWEEN -1 AND 1),
  z double precision NOT NULL DEFAULT 0 CHECK (z BETWEEN 0 AND 1),
  size double precision NOT NULL DEFAULT 0 CHECK (size BETWEEN 0 AND 1),
  gain_db double precision NOT NULL DEFAULT 0 CHECK (gain_db BETWEEN -60 AND 12),
  mute boolean NOT NULL DEFAULT false,
  solo boolean NOT NULL DEFAULT false,
  binaural_mode text NOT NULL DEFAULT 'mid' CHECK (binaural_mode IN ('off','near','mid','far')),
  linked_element_id uuid REFERENCES public.elements(id) ON DELETE SET NULL,
  colour text NOT NULL DEFAULT '#f5a524',
  sort_order integer NOT NULL DEFAULT 0,
  CHECK ((kind = 'bed') = (bed_channel IS NOT NULL))
);
CREATE INDEX elements_song_idx ON public.elements(song_id);
CREATE INDEX elements_user_idx ON public.elements(user_id);
CREATE INDEX elements_stem_idx ON public.elements(stem_id);
CREATE INDEX elements_linked_idx ON public.elements(linked_element_id);

CREATE TABLE public.keyframes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  element_id uuid NOT NULL REFERENCES public.elements(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid(),
  time_s double precision NOT NULL CHECK (time_s >= 0),
  x double precision NOT NULL CHECK (x BETWEEN -1 AND 1),
  y double precision NOT NULL CHECK (y BETWEEN -1 AND 1),
  z double precision NOT NULL CHECK (z BETWEEN 0 AND 1),
  size double precision NOT NULL CHECK (size BETWEEN 0 AND 1),
  gain_db double precision NOT NULL CHECK (gain_db BETWEEN -60 AND 12),
  interp text NOT NULL DEFAULT 'linear' CHECK (interp IN ('linear','jump'))
);
CREATE INDEX keyframes_element_idx ON public.keyframes(element_id);
CREATE INDEX keyframes_user_idx ON public.keyframes(user_id);

CREATE TABLE public.templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  name text NOT NULL,
  rules jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX templates_user_idx ON public.templates(user_id);

CREATE TABLE public.jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  song_id uuid NOT NULL REFERENCES public.songs(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('scan_stems','render_master','render_preview')),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','done','failed','cancelled')),
  progress double precision NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 1),
  message text,
  params jsonb NOT NULL DEFAULT '{}'::jsonb,
  layout_snapshot jsonb,
  report jsonb,
  claimed_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  finished_at timestamptz
);
CREATE INDEX jobs_user_status_idx ON public.jobs(user_id, status, created_at);
CREATE INDEX jobs_song_idx ON public.jobs(song_id);

CREATE TABLE public.job_outputs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid(),
  kind text NOT NULL CHECK (kind IN ('adm_bwf','binaural_wav','stereo_wav','surround_51_wav','report_json','preview_audio')),
  local_path text NOT NULL,
  storage_path text,
  bytes bigint,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX job_outputs_job_idx ON public.job_outputs(job_id);
CREATE INDEX job_outputs_user_idx ON public.job_outputs(user_id);

CREATE TABLE public.job_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job_id uuid NOT NULL REFERENCES public.jobs(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid(),
  at timestamptz NOT NULL DEFAULT now(),
  level text NOT NULL DEFAULT 'info',
  line text NOT NULL
);
CREATE INDEX job_logs_job_idx ON public.job_logs(job_id, id);
CREATE INDEX job_logs_user_idx ON public.job_logs(user_id);

CREATE TABLE public.workers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  name text NOT NULL,
  version text,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  capabilities jsonb NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (user_id, name)
);

CREATE TABLE public.worker_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid(),
  name text NOT NULL,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz
);
CREATE INDEX worker_tokens_user_idx ON public.worker_tokens(user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.songs, public.stems, public.elements, public.keyframes, public.templates, public.jobs, public.job_outputs, public.job_logs, public.workers, public.worker_tokens TO authenticated;
GRANT ALL ON public.songs, public.stems, public.elements, public.keyframes, public.templates, public.jobs, public.job_outputs, public.job_logs, public.workers, public.worker_tokens TO service_role;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['songs','stems','elements','keyframes','templates','jobs','job_outputs','job_logs','workers','worker_tokens'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY "Owner full access" ON public.%I FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id)', t);
  END LOOP;
END $$;

-- Atomic job claim, used only by the worker API with the service role.
CREATE OR REPLACE FUNCTION public.claim_job(_user_id uuid, _types text[], _worker text)
RETURNS SETOF public.jobs LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.jobs j SET status = 'running', claimed_by = _worker, started_at = now(), progress = 0
  WHERE j.id = (
    SELECT id FROM public.jobs
    WHERE user_id = _user_id AND status = 'queued' AND type = ANY(_types)
    ORDER BY created_at ASC
    FOR UPDATE SKIP LOCKED
    LIMIT 1
  )
  RETURNING j.*;
$$;
REVOKE ALL ON FUNCTION public.claim_job(uuid, text[], text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_job(uuid, text[], text) TO service_role;

ALTER PUBLICATION supabase_realtime ADD TABLE public.jobs;
ALTER PUBLICATION supabase_realtime ADD TABLE public.job_logs;
ALTER PUBLICATION supabase_realtime ADD TABLE public.job_outputs;

CREATE POLICY "Owner reads previews" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'previews' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "Owner writes previews" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'previews' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "Owner deletes previews" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'previews' AND (storage.foldername(name))[1] = auth.uid()::text);
