-- Run this once in Supabase -> SQL Editor -> New query -> Run
-- Safe to re-run multiple times (uses IF NOT EXISTS).

create table if not exists public.alif_documents (
  collection text not null check (
    collection in (
      'posts',
      'categories',
      'pages',
      'ads',
      'comments',
      'affiliate_products',
      'config',
      'tags',
      'media',
      'users',
      'subscribers',
      'campaigns',
      'logs'
    )
  ),
  doc_id text not null check (char_length(doc_id) between 1 and 200),
  data jsonb not null default '{}'::jsonb,
  status text,
  slug text,
  updated_at text,
  is_deleted boolean not null default false,
  pending_firebase_sync boolean not null default false,
  synced_to_firebase_at timestamptz,
  server_updated_at timestamptz not null default now(),
  primary key (collection, doc_id)
);

create index if not exists idx_alif_docs_collection_updated
  on public.alif_documents (collection, is_deleted, updated_at desc, doc_id desc);

create index if not exists idx_alif_docs_collection_status
  on public.alif_documents (collection, status, is_deleted);

create index if not exists idx_alif_docs_collection_slug
  on public.alif_documents (collection, slug)
  where is_deleted = false;

create index if not exists idx_alif_docs_pending_firebase
  on public.alif_documents (pending_firebase_sync, server_updated_at asc)
  where pending_firebase_sync = true;

-- Lock down table: only server-side service_role / secret key can access it.
alter table public.alif_documents enable row level security;
grant usage on schema public to service_role;
grant all on table public.alif_documents to service_role;
