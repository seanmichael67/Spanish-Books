-- Additive, isolated from family/child data. Apply only after approved cutover.
begin;
create schema libros_private;
revoke all on schema libros_private from public, anon, authenticated;
grant usage on schema libros_private to service_role;

create table libros_private.orders (
  id uuid primary key default gen_random_uuid(),
  session_id text not null unique check (session_id ~ '^cs_[A-Za-z0-9_]+$'),
  email text not null check (email = lower(btrim(email)) and length(email) between 3 and 254),
  product text not null,
  purchased bigint not null check (purchased > 0),
  subscription text unique,
  customer text,
  payment text unique,
  subtotal integer not null check (subtotal > 0),
  discount integer not null check (discount between 0 and subtotal),
  tax integer not null check (tax >= 0),
  total integer not null check (total = subtotal + tax - discount),
  check (subscription is null or customer is not null),
  check (subscription is not null or payment is not null or total = 0),
  state text not null default 'checking' check (state in ('checking','active','refunded','disputed','inactive','canceled')),
  refunded integer not null default 0 check (refunded >= 0),
  refund_ids jsonb not null default '[]'::jsonb check (jsonb_typeof(refund_ids)='array'),
  invoice text,
  invoice_created bigint check (invoice_created >= purchased),
  check ((invoice is null) = (invoice_created is null)),
  current_payment text,
  revision bigint not null default 1,
  updated_at timestamptz not null default now()
);
create index on libros_private.orders (email);
create index on libros_private.orders (current_payment);
create table libros_private.deliveries (
  order_id uuid references libros_private.orders primary key,
  status text not null default 'pending' check (status in ('pending','sending','accepted','review','suppressed')),
  generation integer not null default 0,
  first_attempt timestamptz,
  attempts integer not null default 0,
  fingerprint text,
  lease uuid,
  leased_until timestamptz,
  receipt text,
  updated_at timestamptz not null default now()
);
create table libros_private.history (
  order_id uuid not null references libros_private.orders,
  recorded_at timestamptz not null default clock_timestamp(),
  action text not null,
  detail jsonb not null
);
create index on libros_private.history(order_id);
-- An unresolved request cannot be retried past a provider's idempotency window.
create unique index one_refund_attempt on libros_private.history ((detail->>'operation'))
  where action='refund_requested';
create table libros_private.recovery_limits (
  digest text primary key check (digest ~ '^[a-f0-9]{64}$'),
  since timestamptz not null default now(),
  hits integer not null default 1
);
create index on libros_private.recovery_limits(since);
alter table libros_private.recovery_limits enable row level security;
alter table libros_private.orders enable row level security;
alter table libros_private.deliveries enable row level security;
alter table libros_private.history enable row level security;
revoke all on all tables in schema libros_private from public, anon, authenticated;
grant select,insert,update,delete on libros_private.recovery_limits to service_role;
grant select,insert,update on libros_private.orders, libros_private.deliveries to service_role;
grant insert,select on libros_private.history to service_role;

-- JSON RPC keeps buyer addresses out of URLs. Each operation is a single transaction.
create function public.bl_orders(op text, arg jsonb)
returns jsonb language plpgsql security invoker set search_path = pg_catalog, libros_private as $$
declare
  o orders;
  d deliveries;
  result jsonb;
begin
  if op = 'ready' then
    perform 1 from orders limit 1;
    perform 1 from deliveries limit 1;
    return '{"ready":true}'::jsonb;
  elsif op = 'permit' then
    delete from recovery_limits where since < now() - interval '10 minutes';
    insert into recovery_limits(digest) values(arg->>'digest')
      on conflict (digest) do update set hits=recovery_limits.hits+1 where recovery_limits.hits < 3;
    return jsonb_build_object('allowed',found);
  elsif op = 'record' then
    insert into orders(session_id,email,product,purchased,subscription,customer,payment,subtotal,discount,tax,total)
      values(arg->>'session_id',arg->>'email',arg->>'product',(arg->>'purchased')::bigint,
        arg->>'subscription',arg->>'customer',arg->>'payment',(arg->>'subtotal')::integer,
        (arg->>'discount')::integer,(arg->>'tax')::integer,(arg->>'total')::integer)
      -- Simultaneous retries can race on any of the unique indexes.
      -- After a conflict require the same session AND every identity field.
      on conflict do nothing returning * into o;
    if found then
      insert into deliveries(order_id,status) values(o.id,case when arg->>'imported' = 'true' then 'suppressed' else 'pending' end);
      insert into history values(o.id,now(),'record',jsonb_build_object('imported',arg->>'imported' = 'true'));
    else
      select * into strict o from orders where session_id=arg->>'session_id';
      if not (to_jsonb(o) @> (arg - 'imported')) then raise exception 'Order identity mismatch'; end if;
    end if;
    return to_jsonb(o);
  elsif op = 'lookup' then
    select coalesce(jsonb_agg(to_jsonb(t) order by t.purchased desc,t.id),'[]') into result
      from orders t where t.email=arg->>'email' or t.subscription=arg->>'subscription'
        or t.payment=arg->>'payment' or t.current_payment=arg->>'payment'
        or t.id=(arg->>'id')::uuid or t.session_id=arg->>'session_id';
    return result;
  elsif op = 'pending' then
    -- Rotate the oldest batch so a broken provider record cannot starve later orders.
    with batch as (
      select order_id from deliveries where status='pending' or (status='sending' and leased_until < now())
      order by updated_at,order_id limit 25 for update skip locked
    ), touched as (
      update deliveries set updated_at=clock_timestamp() where order_id in (select order_id from batch) returning order_id
    )
    select coalesce(jsonb_agg(to_jsonb(t)),'[]') into result from orders t join touched on touched.order_id=t.id;
    return result;
  end if;

  select * into strict o from orders where id=(arg->>'id')::uuid for update;
  select * into strict d from deliveries where order_id=o.id for update;
  if op = 'sync' then
    if o.revision <> (arg->>'revision')::bigint then return '{"retry":true}'::jsonb; end if;
    -- A canceled subscription cannot restart. A lower refund balance for
    -- the same payment needs explicit failed IDs, never a missing event.
    if o.state='canceled' and arg->>'state' <> 'canceled' then return to_jsonb(o); end if;
    if o.invoice is not null then
      if o.invoice = arg->>'invoice' then
        if o.invoice_created is distinct from (arg->>'invoice_created')::bigint or
           o.current_payment is distinct from (arg->>'current_payment') then
          raise exception 'Invoice identity changed';
        end if;
      elsif arg->>'invoice' is null or coalesce((arg->>'invoice_created')::bigint,0) <= o.invoice_created then
        raise exception 'Unconfirmed invoice order';
      end if;
    end if;
    if o.current_payment is not distinct from (arg->>'current_payment') and
       o.refunded > (arg->>'refunded')::integer and
       (coalesce(jsonb_array_length(arg->'reversed'),0) = 0 or not (o.refund_ids @> (arg->'reversed'))) then
      raise exception 'Unconfirmed refund reversal';
    end if;
    update orders set state=arg->>'state', refunded=(arg->>'refunded')::integer,
      refund_ids=arg->'refund_ids',
      invoice=arg->>'invoice', invoice_created=(arg->>'invoice_created')::bigint, current_payment=arg->>'current_payment',
      revision=revision+1,updated_at=now() where id=o.id returning * into o;
    if o.state in ('refunded','canceled') and d.status in ('pending','sending') then
      update deliveries set status='suppressed',lease=null,leased_until=null,updated_at=now() where order_id=o.id;
    end if;
    insert into history values(o.id,now(),'sync',arg - 'id');
    return to_jsonb(o);
  elsif op = 'refund_request' then
    if o.revision is distinct from (arg->>'revision')::bigint or
       coalesce(o.current_payment,o.payment) is distinct from (arg->>'payment') or
       coalesce(arg->>'operation','') !~ '^[a-f0-9]{64}$' or
       coalesce((arg->>'amount')::integer,0) <= 0 then raise exception 'Stale refund request'; end if;
    -- The order lock also serializes requests with DIFFERENT operation keys.
    -- A new balance or another provider refund does not resolve a lost reply.
    -- Each operator request covers the entire remaining payment. A new one
    -- requires a confirmed failure or cancellation of every prior attempt.
    if exists (
      select 1 from history prev where prev.order_id=o.id and prev.action='refund_requested'
        and prev.detail->>'payment'=arg->>'payment'
        and not exists (
          select 1 from history obs where obs.order_id=o.id and obs.action='refund_observed'
            and obs.detail->>'operation'=prev.detail->>'operation'
            and obs.detail->>'status' in ('failed','canceled')
        )
    ) then return '{"claimed":false}'::jsonb; end if;
    insert into history values(o.id,clock_timestamp(),'refund_requested',arg - 'id')
      on conflict do nothing;
    return jsonb_build_object('claimed',found);
  elsif op = 'refund_attempts' then
    select coalesce(jsonb_agg(h.detail order by h.recorded_at desc),'[]') into result
      from history h where h.order_id=o.id and h.action='refund_requested';
    return result;
  elsif op = 'refund_observed' then
    if not exists (select 1 from history h where h.order_id=o.id and h.action='refund_requested'
        and h.detail->>'operation'=arg->>'operation') then raise exception 'Unknown refund'; end if;
    if not exists (select 1 from history h where h.order_id=o.id and h.action='refund_observed'
        and h.detail = arg - 'id') then
      insert into history values(o.id,clock_timestamp(),'refund_observed',arg - 'id');
    end if;
    return '{"recorded":true}'::jsonb;
  elsif op = 'delivery' then
    return to_jsonb(d);
  elsif op = 'claim' then
    if o.state <> 'active' or d.generation <> (arg->>'generation')::integer or
       d.status not in ('pending','sending') or d.leased_until > now() then
      return jsonb_build_object('status',d.status);
    end if;
    -- Never guess whether a timed-out send succeeded beyond Resend's 24h window.
    if d.first_attempt <= now() - interval '23 hours' or d.fingerprint <> arg->>'fingerprint' then
      update deliveries set status='review',updated_at=now(),lease=null,leased_until=null where order_id=o.id;
      return '{"status":"review"}'::jsonb;
    end if;
    update deliveries set status='sending',first_attempt=coalesce(first_attempt,now()),attempts=attempts+1,
      fingerprint=arg->>'fingerprint',lease=gen_random_uuid(),leased_until=now()+interval '2 minutes',
      updated_at=now() where order_id=o.id returning * into d;
    return jsonb_build_object('status','claimed','lease',d.lease);
  elsif op = 'finish' then
    if d.status <> 'sending' or d.lease is distinct from (arg->>'lease')::uuid then return '{"stale":true}'::jsonb; end if;
    update deliveries set status=case when arg->>'receipt' is null then 'pending' else 'accepted' end,
      receipt=arg->>'receipt', lease=null,leased_until=null,updated_at=now() where order_id=o.id returning * into d;
    insert into history values(o.id,now(),d.status,jsonb_build_object('generation',d.generation,'receipt',d.receipt));
    return jsonb_build_object('status',d.status);
  elsif op = 'reissue' then
    if o.state <> 'active' or d.status not in ('review','accepted','suppressed')
       or d.generation is distinct from (arg->>'generation')::integer then raise exception 'Cannot reissue'; end if;
    update deliveries set status='pending',generation=generation+1,first_attempt=null,attempts=0,
      fingerprint=null,receipt=null,lease=null,leased_until=null,updated_at=now() where order_id=o.id;
    insert into history values(o.id,now(),'reissue',jsonb_build_object('generation',d.generation+1));
    return '{"queued":true}'::jsonb;
  end if;
  raise exception 'Unknown order operation';
end;
$$;
revoke all on function public.bl_orders(text,jsonb) from public,anon,authenticated;
grant execute on function public.bl_orders(text,jsonb) to service_role;
commit;
