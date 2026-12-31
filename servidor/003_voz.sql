-- Conversa por voz entre as pessoas da mesa.
-- O som não passa por aqui: vai direto de um aparelho ao outro (WebRTC). O servidor só diz quem está na
-- conversa e entrega os recados que os navegadores trocam para se encontrar. Só quem está sentado na mesa
-- lê ou manda recados, e cada um só lê os que são para ele.

alter table jogo.jogadores
  add column voz text,                 -- apelido do aparelho na conversa; nulo para quem está fora dela
  add column voz_mic boolean not null default false,
  add column voz_visto timestamptz;

create table jogo.recados (
  n      bigint generated always as identity primary key,
  codigo text not null references jogo.salas on delete cascade,
  de     text not null,
  para   text not null,
  dado   jsonb not null,
  feito  timestamptz not null default now()
);
create index on jogo.recados (codigo, para, n);
alter table jogo.recados enable row level security;

create function jogo.na_voz(j jogo.jogadores) returns boolean
language sql stable set search_path = '' as $$
  select j.voz is not null and not j.bot and j.voz_visto > now() - interval '20 seconds'
$$;

-- Uma chamada faz tudo: marca presença na conversa, deixa os recados novos e traz os que chegaram depois de "desde".
-- Não mexe em "visto": quem só conversa, com o jogo fora da tela, continua sendo coberto pelo computador depois de 45 s.
create function public.voz_mesa(codigo text, token text, voz text, mic boolean default false, envia jsonb default '[]', desde bigint default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare c text := upper(voz_mesa.codigo); l int; eu text := voz_mesa.voz;
begin
  perform 1 from jogo.salas x where x.codigo = c for update;  -- sempre a sala antes do jogador, como em agir_mesa
  l := jogo.quem(c, voz_mesa.token);
  if eu is null then  -- saiu da conversa
    delete from jogo.recados r using jogo.jogadores j where j.codigo = c and j.lugar = l and r.codigo = c and j.voz in (r.de, r.para);
    update jogo.jogadores j set voz = null, voz_mic = false, voz_visto = null where j.codigo = c and j.lugar = l;
    return null;
  end if;
  if eu !~ '^[a-z0-9]{12,40}$' or exists (select 1 from jogo.jogadores j where j.codigo = c and j.lugar <> l and j.voz = eu)
    or jsonb_typeof(envia) <> 'array' or jsonb_array_length(envia) > 60 or length(envia::text) > 60000 then
    raise exception 'Não entendi o pedido de voz.'; end if;

  update jogo.jogadores j set voz = eu, voz_mic = coalesce(voz_mesa.mic, false), voz_visto = now() where j.codigo = c and j.lugar = l;
  delete from jogo.recados r where r.codigo = c and (r.para = eu and r.n <= desde or r.feito < now() - interval '1 minute');
  if (select count(*) from jogo.recados r where r.codigo = c) < 600 then
    insert into jogo.recados (codigo, de, para, dado)
      select c, eu, e->>'para', e->'dado' from jsonb_array_elements(envia) with ordinality x(e, i)
      where e->'dado' is not null and exists (select 1 from jogo.jogadores j where j.codigo = c and j.voz = e->>'para' and jogo.na_voz(j)) order by i;
  end if;
  return jsonb_build_object(
    'pares', (select coalesce(jsonb_agg(jsonb_build_object('voz', j.voz, 'lugar', j.lugar, 'mic', j.voz_mic) order by j.lugar), '[]')
      from jogo.jogadores j where j.codigo = c and j.lugar <> l and jogo.na_voz(j)),
    'recados', (select coalesce(jsonb_agg(jsonb_build_object('n', r.n, 'de', r.de, 'dado', r.dado) order by r.n), '[]')
      from jogo.recados r where r.codigo = c and r.para = eu and r.n > desde));
end $$;

-- Quem deixa a mesa e é substituído pelo computador, ou quem chega no lugar dele, começa fora da conversa.
create function jogo.troca_de_dono() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.chave is distinct from old.chave then new.voz := null; new.voz_mic := false; new.voz_visto := null; end if;
  return new;
end $$;
create trigger troca_de_dono before update of chave on jogo.jogadores for each row execute function jogo.troca_de_dono();

-- A mesa mostra quem está na conversa: 0 fora, 1 só ouvindo, 2 com o microfone aberto.
create or replace function jogo.retrato(c text, eu int) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'codigo', s.codigo, 'fase', s.fase, 'alvo', s.alvo, 'nivel', s.nivel, 'eu', eu,
    'mesa', to_jsonb(s.mesa), 'esquerda', s.esquerda, 'monte', cardinality(s.monte),
    'vez', s.vez, 'mao_num', s.mao_num, 'placar', to_jsonb(s.placar),
    'obrigatoria', case when s.vez = eu then s.obrigatoria end,
    'eventos', s.eventos, 'resultado', s.resultado,
    'mao', (select to_jsonb(mao) from jogo.jogadores where codigo = c and lugar = eu),
    'jogadores', (select jsonb_agg(jsonb_build_object('nome', nome, 'bot', bot, 'n', cardinality(mao),
        'pronto', pronto, 'on', bot or visto > now() - interval '20 seconds',
        'voz', case when not jogo.na_voz(j) then 0 when voz_mic then 2 else 1 end) order by lugar)
      from jogo.jogadores j where codigo = c))
  from jogo.salas s where s.codigo = c
$$;

revoke all on all functions in schema jogo from public;
revoke all on function public.voz_mesa(text,text,text,boolean,jsonb,bigint) from public;
grant execute on function public.voz_mesa(text,text,text,boolean,jsonb,bigint) to anon;
