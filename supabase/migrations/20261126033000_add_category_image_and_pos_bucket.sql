-- Migration: Add image_url to restaurant_categories and create pos-images bucket
-- Date: 2026-11-26

ALTER TABLE public.restaurant_categories ADD COLUMN IF NOT EXISTS image_url text;

-- Ensure storage bucket for pos-images exists and is public
INSERT INTO storage.buckets (id, name, public) 
VALUES ('pos-images', 'pos-images', true) 
ON CONFLICT (id) DO UPDATE SET public = true;

-- Allow public read & upload/manage on pos-images bucket
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'objects' AND policyname = 'Public read pos-images'
  ) THEN
    CREATE POLICY "Public read pos-images" ON storage.objects FOR SELECT USING (bucket_id = 'pos-images');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'objects' AND policyname = 'Public upload pos-images'
  ) THEN
    CREATE POLICY "Public upload pos-images" ON storage.objects FOR INSERT WITH CHECK (bucket_id = 'pos-images');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'objects' AND policyname = 'Public update pos-images'
  ) THEN
    CREATE POLICY "Public update pos-images" ON storage.objects FOR UPDATE USING (bucket_id = 'pos-images');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'objects' AND policyname = 'Public delete pos-images'
  ) THEN
    CREATE POLICY "Public delete pos-images" ON storage.objects FOR DELETE USING (bucket_id = 'pos-images');
  END IF;
END
$$;
