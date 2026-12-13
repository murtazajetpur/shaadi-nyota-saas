-- Apply to the isolated PostgreSQL database used for Paddle sandbox receipts.
create schema if not exists shaadi_paddle_sandbox;

create table if not exists shaadi_paddle_sandbox.payments (
    wedding_id uuid primary key,
    request_id uuid not null unique,
    package_type text not null,
    price_id text not null check (price_id ~ '^pri_[a-z0-9]{26}$'),
    transaction_id text unique check (transaction_id ~ '^txn_[a-z0-9]{26}$'),
    created_at timestamptz not null default now(),
    completed_at timestamptz,
    check (completed_at is null or transaction_id is not null)
);

revoke all on schema shaadi_paddle_sandbox from public;
revoke all on table shaadi_paddle_sandbox.payments from public;
