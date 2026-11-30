-- MoneyTrack - skema PostgreSQL (idempoten: aman dijalankan berulang). Membutuhkan PostgreSQL 13+.
create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 60),
  email text not null check (char_length(email) <= 254),
  password_hash text not null,
  role text not null default 'user' check (role in ('user', 'admin')),
  status text not null default 'aktif' check (status in ('aktif', 'nonaktif')),
  email_verified boolean not null default false,
  currency text not null default 'IDR',
  theme text not null default 'light' check (theme in ('light', 'dark')),
  created_at timestamptz not null default now()
);
create unique index if not exists users_email_uq on users (lower(email));

create table if not exists sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  token_hash text not null unique,           -- hanya hash token yang disimpan
  user_agent text not null default '',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists sessions_user_idx on sessions (user_id);

create table if not exists login_attempts (
  id bigserial primary key,
  kind text not null,
  key text not null,
  created_at timestamptz not null default now()
);
create index if not exists login_attempts_idx on login_attempts (kind, key, created_at);
create index if not exists login_attempts_time_idx on login_attempts (created_at);

create table if not exists categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references users(id) on delete cascade,   -- null = kategori bawaan
  name text not null check (char_length(name) between 1 and 40),
  kind text not null check (kind in ('income', 'expense')),
  icon text not null default '',
  color text not null default '#16a34a' check (color ~ '^#[0-9a-fA-F]{6}$'),
  is_default boolean not null default false
);
create unique index if not exists categories_uq on categories (coalesce(user_id, '00000000-0000-0000-0000-000000000000'::uuid), kind, lower(name));

create table if not exists wallets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  type text not null check (type in ('Tunai', 'Bank', 'E-Wallet', 'Tabungan')),
  balance numeric(16, 2) not null default 0,
  icon text not null default '',
  color text not null default '#16a34a' check (color ~ '^#[0-9a-fA-F]{6}$'),
  archived boolean not null default false,
  is_primary boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index if not exists wallets_primary_uq on wallets (user_id) where is_primary;
create unique index if not exists wallets_name_uq on wallets (user_id, lower(name)) where not archived;

create table if not exists transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  type text not null check (type in ('income', 'expense', 'transfer')),
  amount numeric(16, 2) not null check (amount > 0),
  occurred_on date not null,
  category_id uuid references categories(id) on delete restrict,
  wallet_id uuid not null references wallets(id) on delete restrict,
  to_wallet_id uuid references wallets(id) on delete restrict,
  note text not null default '' check (char_length(note) <= 200),
  proof_path text,
  deleted_at timestamptz,                    -- soft delete: riwayat tetap ada
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((type = 'transfer') = (to_wallet_id is not null)),
  check (to_wallet_id is null or to_wallet_id <> wallet_id)
);
create index if not exists tx_user_date_idx on transactions (user_id, occurred_on desc) where deleted_at is null;
create index if not exists tx_wallet_idx on transactions (wallet_id);

create table if not exists budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  category_id uuid not null references categories(id) on delete cascade,
  monthly_limit numeric(16, 2) not null check (monthly_limit > 0),
  unique (user_id, category_id)
);

create table if not exists goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  description text not null default '' check (char_length(description) <= 300),
  target numeric(16, 2) not null check (target > 0),
  saved numeric(16, 2) not null default 0 check (saved >= 0),
  started_on date not null default current_date,
  due_on date
);
create table if not exists goal_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  goal_id uuid not null references goals(id) on delete cascade,
  type text not null check (type in ('add', 'withdraw')),
  amount numeric(16, 2) not null check (amount > 0),
  wallet_id uuid not null references wallets(id) on delete restrict,
  created_at timestamptz not null default now()
);
create index if not exists goal_log_idx on goal_log (goal_id, created_at desc);

create table if not exists recurring (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  type text not null check (type in ('income', 'expense')),
  amount numeric(16, 2) not null check (amount > 0),
  category_id uuid references categories(id) on delete restrict,
  wallet_id uuid not null references wallets(id) on delete restrict,
  note text not null default '' check (char_length(note) <= 100),
  frequency text not null check (frequency in ('harian', 'mingguan', 'bulanan')),
  next_on date not null,
  active boolean not null default true
);
create table if not exists audit (
  id bigserial primary key,
  user_id uuid references users(id) on delete set null,
  action text not null,
  entity text not null,
  ref text not null default '',
  detail text not null default '' check (char_length(detail) <= 200),
  created_at timestamptz not null default now()
);

-- Kategori bawaan
insert into categories (name, kind, is_default)
select v.name, v.kind, true from (values
  ('Gaji','income'),('Uang Saku','income'),('Bonus','income'),('Hasil Usaha','income'),('Pendapatan Lainnya','income'),
  ('Makanan & Minuman','expense'),('Transportasi','expense'),('Pendidikan','expense'),('Kebutuhan Sehari-hari','expense'),('Hiburan','expense'),
  ('Kesehatan','expense'),('Tagihan','expense'),('Belanja','expense'),('Sedekah / Donasi','expense'),('Kebutuhan Lainnya','expense')
) as v(name, kind)
on conflict do nothing;

-- Tahap 2b: target tabungan memakai soft delete agar riwayat setoran tetap ada (aman dijalankan ulang)
alter table goals add column if not exists deleted_at timestamptz;
