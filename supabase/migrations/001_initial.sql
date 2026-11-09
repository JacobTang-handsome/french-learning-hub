begin;
-- PostgreSQL UTF-8 normalization. Accent distinctions are intentionally retained.
create or replace function public.fh_normalize(s text) returns text language sql immutable strict set search_path=pg_catalog as $$
  select regexp_replace(btrim(regexp_replace(translate(lower(normalize(s,NFC)), '’‘‐‑–—', '''''----'), '\s+', ' ', 'g')), '^(le |la |les |un |une |des |l'')', '');
$$;
create table public.content_versions (
  id text primary key, source_kind text not null check(source_kind in ('history','openai-api')),
  source_hash text not null, schema_version integer not null default 1 check(schema_version=1),
  metadata jsonb not null default '{}', package jsonb not null,
  created_at timestamptz not null default clock_timestamp()
);
create unique index one_history_import on public.content_versions(source_kind) where source_kind='history';
create table public.lexemes (
  id text primary key, lemma text not null,
  word_key text generated always as (public.fh_normalize(lemma)) stored unique not null check(word_key<>''),
  payload jsonb not null, version_id text not null references public.content_versions(id)
);
create table public.word_aliases (
  term text not null, alias_key text generated always as (public.fh_normalize(term)) stored primary key check(alias_key<>''),
  word_id text not null references public.lexemes(id)
);
create table public.grammar_topics (
  id text primary key, title text not null,
  topic_key text generated always as (public.fh_normalize(title)) stored unique not null check(topic_key<>''),
  payload jsonb not null, version_id text not null references public.content_versions(id)
);
create table public.lessons (
  id text primary key, day integer unique check(day>0), lesson_date date,
  source_kind text not null check(source_kind in ('history','openai-api')),
  grammar_id text not null references public.grammar_topics(id),
  version_id text not null references public.content_versions(id), payload jsonb not null
);
create table public.lesson_words (
  lesson_id text references public.lessons(id), word_id text references public.lexemes(id),
  primary key(lesson_id,word_id)
);
create table public.generation_runs (
  lesson_date date primary key, status text not null check(status in ('running','complete','failed')),
  owner uuid not null, lease_until timestamptz not null, attempts integer not null default 1,
  version_id text references public.content_versions(id), updated_at timestamptz not null default now()
);

-- Internal ingestion helper. Original history is retained verbatim in content_versions;
-- historical repeats share canonical database entries and keep all lesson links.
create function public.fh_insert_package(p jsonb, v text, history boolean) returns void language plpgsql set search_path=public,pg_temp as $$
declare w jsonb; g jsonb; c jsonb; a text; wid text; gid text; oid text; actual_id text;
begin
  for w in select value from jsonb_array_elements(p->'words') loop
    wid:=w->>'id';
    if history then
      select id into actual_id from lexemes where word_key=fh_normalize(w->>'lemma');
      if actual_id is not null then wid:=actual_id; else
        insert into lexemes(id,lemma,payload,version_id) values(wid,w->>'lemma',w,v);
      end if;
    else
      insert into lexemes(id,lemma,payload,version_id) values(wid,w->>'lemma',w,v);
    end if;
    for a in select distinct x from (
      select w->>'lemma' as x union all select unnest(string_to_array(w->>'term','/'))
      union all select jsonb_array_elements_text(w->'aliases')
    ) q loop
      if history then insert into word_aliases(term,word_id) values(a,wid) on conflict(alias_key) do nothing;
      else
        -- Repeated aliases within one word are fine; another word's alias is not.
        if exists(select 1 from word_aliases where alias_key=fh_normalize(a) and word_id<>wid) then raise exception 'Duplicate vocabulary alias'; end if;
        insert into word_aliases(term,word_id) values(a,wid) on conflict(alias_key) do nothing;
      end if;
    end loop;
  end loop;
  for g in select value from jsonb_array_elements(p->'grammar') loop
    if history then
      insert into grammar_topics(id,title,payload,version_id) values(g->>'id',g->>'title',g,v) on conflict(topic_key) do nothing;
    else insert into grammar_topics(id,title,payload,version_id) values(g->>'id',g->>'title',g,v); end if;
  end loop;
  for c in select value from jsonb_array_elements(p->'courses') loop
    select gt.id into gid from grammar_topics gt where gt.topic_key=fh_normalize((select value->>'title' from jsonb_array_elements(p->'grammar') where value->>'id'=c->>'grammarId'));
    insert into lessons(id,day,lesson_date,source_kind,grammar_id,version_id,payload) values(c->>'id',(c->>'day')::integer,nullif(c->>'date','')::date,case when history then 'history' else 'openai-api' end,gid,v,c);
    for oid in select jsonb_array_elements_text(c->'wordIds') loop
      select id into wid from lexemes where word_key=fh_normalize((select value->>'lemma' from jsonb_array_elements(p->'words') where value->>'id'=oid));
      insert into lesson_words values(c->>'id',wid) on conflict do nothing;
    end loop;
  end loop;
end; $$;

create function public.import_history(p_package jsonb,p_hash text) returns jsonb language plpgsql set search_path=public,pg_temp as $$
declare v text:=encode(sha256(convert_to(p_package::text,'UTF8')),'hex');
begin
  perform pg_advisory_xact_lock(715391);
  if exists(select 1 from content_versions where id=v) then return jsonb_build_object('status','already_imported'); end if;
  if p_package->>'format'<>'french-learning-hub' or (p_package->>'version')::int<>1 or jsonb_array_length(p_package->'courses')<1 then raise exception 'Invalid history package'; end if;
  insert into content_versions(id,source_kind,source_hash,package,metadata) values(v,'history',p_hash,p_package,jsonb_build_object('importedAt',now(),'coverage',p_package->'coverage'));
  perform fh_insert_package(p_package,v,true);
  return jsonb_build_object('status','imported','version',v);
end; $$;

create function public.claim_generation(p_date date,p_owner uuid) returns jsonb language plpgsql set search_path=public,pg_temp as $$
declare r generation_runs;
begin
  if extract(isodow from p_date) not in (2,4,6) or p_date>(now() at time zone 'Asia/Shanghai')::date then raise exception 'Invalid schedule date'; end if;
  if not exists(select 1 from content_versions where source_kind='history') then raise exception 'Import history before generation'; end if;
  if exists(select 1 from lessons where lesson_date=p_date and source_kind='history') then return jsonb_build_object('status','already_in_history','date',p_date); end if;
  insert into generation_runs(lesson_date,status,owner,lease_until) values(p_date,'running',p_owner,now()+interval '15 minutes') on conflict do nothing;
  select * into r from generation_runs where lesson_date=p_date for update;
  if r.status='complete' then return jsonb_build_object('status','already_complete','version',r.version_id); end if;
  if r.owner<>p_owner and r.status='running' and r.lease_until>now() then return jsonb_build_object('status','busy'); end if;
  update generation_runs set owner=p_owner,status='running',lease_until=now()+interval '15 minutes',attempts=attempts+case when r.owner=p_owner then 0 else 1 end,updated_at=now() where lesson_date=p_date;
  return jsonb_build_object('status','claimed');
end; $$;

create function public.generation_context() returns jsonb language sql stable set search_path=public,pg_temp as $$
 select jsonb_build_object('aliases',coalesce((select jsonb_agg(alias_key order by alias_key) from word_aliases),'[]'::jsonb),'grammar',coalesce((select jsonb_agg(title order by title) from grammar_topics),'[]'::jsonb),'next_day',coalesce((select max(day) from lessons),0)+1);
$$;

create function public.commit_generated(p_date date,p_owner uuid,p_package jsonb,p_hash text) returns jsonb language plpgsql set search_path=public,pg_temp as $$
declare r generation_runs; v text; n integer; w jsonb; g jsonb; c jsonb; k text;
begin
  perform pg_advisory_xact_lock(715391);
  select * into r from generation_runs where lesson_date=p_date for update;
  if r.status='complete' then return jsonb_build_object('status','already_complete','version',r.version_id); end if;
  if r.owner is distinct from p_owner or r.status is distinct from 'running' or r.lease_until<now() then raise exception 'Lease missing or expired'; end if;
  if p_package->>'format' is distinct from 'french-learning-hub' or p_package->>'version' is distinct from '1' or
    jsonb_typeof(p_package->'words') is distinct from 'array' or jsonb_typeof(p_package->'grammar') is distinct from 'array' or jsonb_typeof(p_package->'courses') is distinct from 'array' then raise exception 'Invalid package'; end if;
  if jsonb_array_length(p_package->'words')<>15 or jsonb_array_length(p_package->'grammar')<>1 or jsonb_array_length(p_package->'courses')<>1 then raise exception 'Expected 15 words and 1 grammar'; end if;
  c:=p_package->'courses'->0; g:=p_package->'grammar'->0;
  if c->>'date' is distinct from p_date::text or c->>'id' is distinct from 'auto-'||p_date::text or c->>'grammarId' is distinct from g->>'id' or (c->>'targetCount')::int is distinct from 15 then raise exception 'Invalid lesson identity'; end if;
  if jsonb_typeof(c->'wordIds') is distinct from 'array' or jsonb_array_length(c->'wordIds')<>15 or (select count(distinct value) from jsonb_array_elements_text(c->'wordIds'))<>15 then raise exception 'Invalid word links'; end if;
  for k in select unnest(array['title','zh','summary']) loop
    if coalesce(length(btrim(g->>k)),0)=0 then raise exception 'Incomplete grammar'; end if;
  end loop;
  if coalesce(length(g->'lessons'->0->>'content'),0)=0 or g->'lessons'->0->>'courseId' is distinct from c->>'id' then raise exception 'Missing grammar content'; end if;
  for w in select value from jsonb_array_elements(p_package->'words') loop
    for k in select unnest(array['id','term','lemma','pos']) loop
      if coalesce(length(btrim(w->>k)),0)=0 then raise exception 'Incomplete vocabulary'; end if;
    end loop;
    if not (c->'wordIds' ? (w->>'id')) or w->'occurrences'->0->>'courseId' is distinct from c->>'id' or
      coalesce(length(w->'meanings'->>0),0)=0 or coalesce(length(w->'occurrences'->0->>'example'),0)=0 or coalesce(length(w->'occurrences'->0->>'translation'),0)=0 or jsonb_typeof(w->'aliases') is distinct from 'array' then raise exception 'Incomplete vocabulary details'; end if;
  end loop;
  select coalesce(max(day),0)+1 into n from lessons;
  p_package:=jsonb_set(p_package,'{courses,0,day}',to_jsonb(n));
  p_package:=jsonb_set(p_package,'{courses,0,label}',to_jsonb('Day '||n));
  v:=encode(sha256(convert_to(p_package::text,'UTF8')),'hex');
  insert into content_versions(id,source_kind,source_hash,metadata,package) values(v,'openai-api',p_hash,p_package->'provenance',p_package);
  perform fh_insert_package(p_package,v,false);
  if (select count(*) from lesson_words where lesson_id=c->>'id')<>15 then raise exception 'Lesson requires 15 distinct words'; end if;
  update generation_runs set status='complete',version_id=v,updated_at=now() where lesson_date=p_date;
  return jsonb_build_object('status','complete','day',n,'date',p_date,'version',v);
end; $$;

create function public.fail_generation(p_date date,p_owner uuid) returns jsonb language plpgsql set search_path=public,pg_temp as $$
begin
 update generation_runs set status='failed',updated_at=now() where lesson_date=p_date and owner=p_owner and status='running';
 return jsonb_build_object('status','recorded');
end; $$;

create function public.library_packages() returns jsonb language sql stable set search_path=public,pg_temp as $$
 select jsonb_build_object('packages',coalesce(jsonb_agg(package order by created_at,id),'[]'::jsonb),'versions',coalesce(jsonb_agg(jsonb_build_object('id',id,'source',source_kind,'metadata',metadata) order by created_at,id),'[]'::jsonb)) from content_versions;
$$;

-- No anonymous/authenticated database access, even with the public Supabase key.
alter table public.content_versions enable row level security;
alter table public.lexemes enable row level security;
alter table public.word_aliases enable row level security;
alter table public.grammar_topics enable row level security;
alter table public.lessons enable row level security;
alter table public.lesson_words enable row level security;
alter table public.generation_runs enable row level security;
revoke all on public.content_versions, public.lexemes, public.word_aliases, public.grammar_topics, public.lessons, public.lesson_words, public.generation_runs from public,anon,authenticated;
grant all on public.content_versions, public.lexemes, public.word_aliases, public.grammar_topics, public.lessons, public.lesson_words, public.generation_runs to service_role;
revoke all on function public.fh_normalize(text),public.fh_insert_package(jsonb,text,boolean),public.import_history(jsonb,text),public.claim_generation(date,uuid),public.generation_context(),public.commit_generated(date,uuid,jsonb,text),public.fail_generation(date,uuid),public.library_packages() from public,anon,authenticated;
grant execute on function public.fh_normalize(text),public.fh_insert_package(jsonb,text,boolean),public.import_history(jsonb,text),public.claim_generation(date,uuid),public.generation_context(),public.commit_generated(date,uuid,jsonb,text),public.fail_generation(date,uuid),public.library_packages() to service_role;
commit;
