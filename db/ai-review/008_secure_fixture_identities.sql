-- REVIEW ONLY. Fixture authorization registry, not production auth or migration.
create table socialrush_ai.mock_fixture_identities(
 user_id uuid primary key references auth.users(id) on delete cascade,
 role text not null check(role in ('customer','owner')),
 blocked boolean not null default true,
 anonymous boolean not null default true,
 session_version integer not null default 1 check(session_version between 1 and 1000000),
 agency_id text references socialrush_ai.mock_agencies(id)
);
alter table socialrush_ai.mock_fixture_identities enable row level security;
revoke all on socialrush_ai.mock_fixture_identities from public,anon,authenticated,service_role;
grant select on socialrush_ai.mock_fixture_identities to service_role;
create policy mock_fixture_identity_service on socialrush_ai.mock_fixture_identities for select to service_role using(true);
create function socialrush_ai.read_mock_fixture_identity(p_user uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('id',user_id::text,'role',role,'blocked',blocked,'anonymous',anonymous,'version',session_version,'agencyId',agency_id)
 from socialrush_ai.mock_fixture_identities where user_id=p_user
$$;
revoke all on function socialrush_ai.read_mock_fixture_identity(uuid) from public,anon,authenticated,service_role;
grant execute on function socialrush_ai.read_mock_fixture_identity(uuid) to service_role;
