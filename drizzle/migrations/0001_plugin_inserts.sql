ALTER TABLE public.elements ADD COLUMN inserts jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.songs ADD COLUMN master_inserts jsonb NOT NULL DEFAULT '[]'::jsonb;