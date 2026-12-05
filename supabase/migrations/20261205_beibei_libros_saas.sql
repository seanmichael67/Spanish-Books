-- Beibei Libros Phase 2/3 SaaS Schema (COPPA-safe: parent email only, optional child first-name label)
create table if not exists public.bl_families (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  stripe_customer_id text,
  last_digest_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.bl_children (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.bl_families(id) on delete cascade,
  display_name text not null default 'Little Reader',
  target_level int not null default 1,
  streak_count int not null default 0,
  streak_last_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.bl_entitlements (
  id uuid primary key default gen_random_uuid(),
  family_id uuid not null references public.bl_families(id) on delete cascade,
  product_id text not null,
  stripe_subscription_id text,
  status text not null default 'active',
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (family_id, product_id)
);

create table if not exists public.bl_reading_progress (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.bl_children(id) on delete cascade,
  book_slug text not null,
  read_count int not null default 1,
  last_read_at timestamptz not null default now(),
  unique (child_id, book_slug)
);

create table if not exists public.bl_word_mastery (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.bl_children(id) on delete cascade,
  word_es text not null,
  exposures int not null default 1,
  game_correct int not null default 0,
  mastered_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (child_id, word_es)
);

create table if not exists public.bl_schools (
  id uuid primary key default gen_random_uuid(),
  family_id uuid references public.bl_families(id) on delete set null,
  school_name text not null,
  campus_name text,
  logo_url text,
  active_until timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_bl_progress_child_last on public.bl_reading_progress(child_id, last_read_at desc);
create index if not exists idx_bl_entitlements_sub on public.bl_entitlements(stripe_subscription_id);

alter table public.bl_families enable row level security;
alter table public.bl_children enable row level security;
alter table public.bl_entitlements enable row level security;
alter table public.bl_reading_progress enable row level security;
alter table public.bl_word_mastery enable row level security;
alter table public.bl_schools enable row level security;
