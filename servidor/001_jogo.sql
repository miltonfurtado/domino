-- Dominó em rede: regras e estado das partidas.
-- As tabelas ficam no schema "jogo", que a API não expõe. O navegador só chama
-- as quatro funções públicas do fim do arquivo, e cada jogador só recebe a própria mão.
--
-- Pedra: inteiro a*10+b. Na mão e no monte, a <= b. Na mesa, a é a metade da
-- esquerda e b a da direita, então a ponta esquerda é mesa[1]/10 e a direita mesa[n]%10.

create schema if not exists jogo;
revoke all on schema jogo from public;

create table jogo.salas (
  codigo      text primary key,
  fase        text not null default 'espera' check (fase in ('espera','jogando','fim_mao','fim_jogo')),
  alvo        int  not null default 100 check (alvo in (50,100,200)),
  mesa        int[] not null default '{}',
  esquerda    int  not null default 0,          -- quantas pedras há à esquerda da pedra de saída
  monte       int[] not null default '{}',
  vez         int  not null default 0,
  obrigatoria int,                              -- pedra que a saída tem de usar (primeira mão)
  mao_num     int  not null default 0,
  placar      int[] not null default '{}',      -- por jogador, ou por dupla quando são quatro
  eventos     jsonb not null default '[]',
  evento_n    int  not null default 0,
  resultado   jsonb,
  vez_desde   timestamptz not null default now(),
  mexida      timestamptz not null default now()
);

create table jogo.jogadores (
  codigo text not null references jogo.salas on delete cascade,
  lugar  int  not null check (lugar between 0 and 13),
  nome   text not null,
  chave  text,                                  -- sha256 do token do jogador; nulo para o computador
  bot    boolean not null default false,
  mao    int[] not null default '{}',
  pronto boolean not null default false,
  visto  timestamptz not null default now(),
  primary key (codigo, lugar)
);
create index on jogo.salas (mexida);

alter table jogo.salas enable row level security;
alter table jogo.jogadores enable row level security;

-- ---------- regras ----------

create function jogo.encaixa(p int, m int[]) returns boolean
language sql immutable set search_path = '' as $$
  select case when cardinality(m) = 0 then true
    else (p/10) in (m[1]/10, m[cardinality(m)]%10) or (p%10) in (m[1]/10, m[cardinality(m)]%10) end
$$;

create function jogo.pontos(m int[]) returns int
language sql immutable set search_path = '' as $$
  select coalesce(sum(p/10 + p%10), 0)::int from unnest(m) p
$$;

create function jogo.anota(c text, tipo text, l int, extra jsonb default '{}') returns void
language sql set search_path = '' as $$
  update jogo.salas s set
    evento_n = s.evento_n + 1,
    eventos = (select coalesce(jsonb_agg(e order by (e->>'n')::int), '[]') from (
        select e from jsonb_array_elements(s.eventos) e order by (e->>'n')::int desc limit 11) x)
      || jsonb_build_array(jsonb_build_object('n', s.evento_n + 1, 'tipo', tipo, 'lugar', l) || extra),
    mexida = now()
  where codigo = c
$$;

create function jogo.distribui(c text, abre int) returns void
language plpgsql set search_path = '' as $$
declare baralho int[]; n int; l int; quem int; pedra int;
begin
  select array_agg(a*10+b order by gen_random_uuid()) into baralho
    from generate_series(0,6) a, generate_series(0,6) b where a <= b;
  select count(*) into n from jogo.jogadores where codigo = c;
  for l in 0..n-1 loop
    update jogo.jogadores set pronto = false,
      mao = (select array_agg(p order by p) from unnest(baralho[l*7+1 : l*7+7]) p)
      where codigo = c and lugar = l;
  end loop;
  if abre is null then
    -- sai quem tem a maior carroça; sem carroça na mesa, a pedra de mais pontos
    select j.lugar, p into quem, pedra from jogo.jogadores j, unnest(j.mao) p where j.codigo = c
      order by (p/10 = p%10) desc, p/10 + p%10 desc, p desc limit 1;
  else quem := abre; end if;
  update jogo.salas set fase = 'jogando', mesa = '{}', esquerda = 0, monte = baralho[n*7+1 : 28],
    vez = quem, obrigatoria = pedra, mao_num = mao_num + 1, resultado = null, vez_desde = now()
    where codigo = c;
  perform jogo.anota(c, 'saida', quem);
end $$;

-- Fecha a mão. "bateu" é o lugar de quem ficou sem pedras, ou nulo se o jogo fechou.
create function jogo.encerra(c text, bateu int) returns void
language plpgsql set search_path = '' as $$
declare s jogo.salas; n int; duplas boolean; lados int; soma int[]; menor int; vence int; ganho int; proximo int; novo int[];
begin
  select * into s from jogo.salas where codigo = c;
  select count(*) into n from jogo.jogadores where codigo = c;
  duplas := n = 4;
  lados := case when duplas then 2 else n end;
  select array_agg(t order by l) into soma from (
    select lugar % lados l, sum(jogo.pontos(mao))::int t from jogo.jogadores where codigo = c group by 1) x;
  if bateu is not null then
    vence := bateu % lados; proximo := bateu;
  else
    select min(x) into menor from unnest(soma) x;
    if (select count(*) from unnest(soma) x where x = menor) = 1 then
      vence := array_position(soma, menor) - 1;
      select lugar into proximo from jogo.jogadores where codigo = c and lugar % lados = vence
        order by jogo.pontos(mao), lugar limit 1;
    end if;
  end if;
  novo := s.placar;
  if vence is not null then
    select sum(x) into ganho from unnest(soma) with ordinality u(x, i) where i - 1 <> vence;
    novo[vence+1] := novo[vence+1] + ganho;
  end if;
  update jogo.salas set placar = novo,
    fase = case when vence is not null and novo[vence+1] >= alvo then 'fim_jogo' else 'fim_mao' end,
    resultado = jsonb_build_object('bateu', bateu, 'vence', vence, 'ganho', coalesce(ganho, 0), 'soma', to_jsonb(soma),
      'proximo', proximo, 'maos', (select jsonb_agg(to_jsonb(mao) order by lugar) from jogo.jogadores where codigo = c)),
    vez_desde = now() where codigo = c;
  update jogo.jogadores set pronto = bot where codigo = c;
  perform jogo.anota(c, case when bateu is null then 'fechou' else 'bateu' end, coalesce(bateu, s.vez));
end $$;

create function jogo.passa_vez(c text) returns void
language sql set search_path = '' as $$
  update jogo.salas s set vez = (s.vez + 1) % (select count(*)::int from jogo.jogadores where codigo = c),
    vez_desde = now() where codigo = c
$$;

create function jogo.joga(c text, l int, pedra int, lado text) returns void
language plpgsql set search_path = '' as $$
declare s jogo.salas; m int[]; a int := pedra/10; b int := pedra%10; e int; d int; posta int;
begin
  select * into s from jogo.salas where codigo = c;
  select mao into m from jogo.jogadores where codigo = c and lugar = l;
  if pedra is null or not pedra = any(m) then raise exception 'Essa pedra não está na sua mão.'; end if;
  if s.obrigatoria is not null and pedra <> s.obrigatoria then
    raise exception 'A primeira saída é com a maior carroça.'; end if;
  if cardinality(s.mesa) = 0 then
    posta := pedra; lado := 'd';
    update jogo.salas set mesa = array[pedra], obrigatoria = null where codigo = c;
  else
    e := s.mesa[1]/10; d := s.mesa[cardinality(s.mesa)]%10;
    if lado = 'e' then
      posta := case when b = e then a*10+b when a = e then b*10+a end;
      if posta is null then raise exception 'Essa pedra não encaixa nessa ponta.'; end if;
      update jogo.salas set mesa = posta || mesa, esquerda = esquerda + 1 where codigo = c;
    elsif lado = 'd' then
      posta := case when a = d then a*10+b when b = d then b*10+a end;
      if posta is null then raise exception 'Essa pedra não encaixa nessa ponta.'; end if;
      update jogo.salas set mesa = mesa || posta where codigo = c;
    else raise exception 'Escolha uma ponta.'; end if;
  end if;
  update jogo.jogadores set mao = array_remove(mao, pedra) where codigo = c and lugar = l;
  perform jogo.anota(c, 'jogou', l, jsonb_build_object('pedra', posta, 'lado', lado));
  if cardinality(m) = 1 then perform jogo.encerra(c, l); return; end if;
  -- fechado: nenhuma pedra fora da mesa serve em nenhuma das pontas
  select * into s from jogo.salas where codigo = c;
  if not exists (select 1 from unnest(s.monte) p where jogo.encaixa(p, s.mesa))
     and not exists (select 1 from jogo.jogadores j, unnest(j.mao) p where j.codigo = c and jogo.encaixa(p, s.mesa)) then
    perform jogo.encerra(c, null); return;
  end if;
  perform jogo.passa_vez(c);
end $$;

create function jogo.compra(c text, l int) returns void
language plpgsql set search_path = '' as $$
declare s jogo.salas; m int[];
begin
  select * into s from jogo.salas where codigo = c;
  select mao into m from jogo.jogadores where codigo = c and lugar = l;
  if exists (select 1 from unnest(m) p where jogo.encaixa(p, s.mesa)) then
    raise exception 'Você tem pedra que encaixa.'; end if;
  if cardinality(s.monte) = 0 then raise exception 'O monte acabou.'; end if;
  update jogo.jogadores set mao = mao || s.monte[1] where codigo = c and lugar = l;
  update jogo.salas set monte = s.monte[2:], vez_desde = now() where codigo = c;
  perform jogo.anota(c, 'comprou', l);
end $$;

create function jogo.passa(c text, l int) returns void
language plpgsql set search_path = '' as $$
declare s jogo.salas; m int[];
begin
  select * into s from jogo.salas where codigo = c;
  select mao into m from jogo.jogadores where codigo = c and lugar = l;
  if exists (select 1 from unnest(m) p where jogo.encaixa(p, s.mesa)) then
    raise exception 'Você tem pedra que encaixa.'; end if;
  if cardinality(s.monte) > 0 then raise exception 'Antes de passar, compre do monte.'; end if;
  perform jogo.anota(c, 'passou', l);
  perform jogo.passa_vez(c);
end $$;

-- Uma jogada do computador: solta a carroça ou a pedra mais pesada que encaixar.
create function jogo.automatica(c text, l int) returns void
language plpgsql set search_path = '' as $$
declare s jogo.salas; m int[]; p int; e int; d int;
begin
  select * into s from jogo.salas where codigo = c;
  select mao into m from jogo.jogadores where codigo = c and lugar = l;
  select x into p from unnest(m) x where jogo.encaixa(x, s.mesa) and (s.obrigatoria is null or x = s.obrigatoria)
    order by (x/10 = x%10) desc, x/10 + x%10 desc, random() limit 1;
  if p is null then
    if cardinality(s.monte) > 0 then perform jogo.compra(c, l); else perform jogo.passa(c, l); end if;
    return;
  end if;
  if cardinality(s.mesa) > 0 then e := s.mesa[1]/10; d := s.mesa[cardinality(s.mesa)]%10; end if;
  perform jogo.joga(c, l, p, case when d in (p/10, p%10) and (e not in (p/10, p%10) or random() < 0.5) then 'd' else 'e' end);
end $$;

-- O relógio da sala anda quando alguém consulta: vez do computador, jogador
-- que sumiu há 45 s e início da próxima mão quando todos já confirmaram.
create function jogo.precisa_andar(c text) returns boolean
language sql stable set search_path = '' as $$
  select case s.fase
    when 'jogando' then exists (select 1 from jogo.jogadores j where j.codigo = c and j.lugar = s.vez and (
      (j.bot and s.vez_desde < now() - interval '1.3 seconds')
      or (not j.bot and j.visto < now() - interval '45 seconds' and s.vez_desde < now() - interval '3 seconds')))
    when 'espera' then false
    else exists (select 1 from jogo.jogadores j where j.codigo = c and not j.bot and j.pronto)
      and not exists (select 1 from jogo.jogadores j where j.codigo = c and not j.pronto and j.visto > now() - interval '20 seconds')
    end
  from jogo.salas s where s.codigo = c
$$;

create function jogo.anda(c text) returns void
language plpgsql set search_path = '' as $$
declare s jogo.salas; n int;
begin
  if not jogo.precisa_andar(c) then return; end if;
  select * into s from jogo.salas where codigo = c for update;
  if not jogo.precisa_andar(c) then return; end if;
  if s.fase = 'jogando' then perform jogo.automatica(c, s.vez);
  elsif s.fase = 'fim_mao' then perform jogo.distribui(c, (s.resultado->>'proximo')::int);
  else
    select count(*) into n from jogo.jogadores where codigo = c;
    update jogo.salas set placar = array_fill(0, array[case when n = 4 then 2 else n end]), mao_num = 0 where codigo = c;
    perform jogo.distribui(c, null);
  end if;
end $$;

create function jogo.retrato(c text, eu int) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'codigo', s.codigo, 'fase', s.fase, 'alvo', s.alvo, 'eu', eu,
    'mesa', to_jsonb(s.mesa), 'esquerda', s.esquerda, 'monte', cardinality(s.monte),
    'vez', s.vez, 'mao_num', s.mao_num, 'placar', to_jsonb(s.placar),
    'obrigatoria', case when s.vez = eu then s.obrigatoria end,
    'eventos', s.eventos, 'resultado', s.resultado,
    'mao', (select to_jsonb(mao) from jogo.jogadores where codigo = c and lugar = eu),
    'jogadores', (select jsonb_agg(jsonb_build_object('nome', nome, 'bot', bot, 'n', cardinality(mao),
        'pronto', pronto, 'on', bot or visto > now() - interval '20 seconds') order by lugar)
      from jogo.jogadores where codigo = c))
  from jogo.salas s where s.codigo = c
$$;

create function jogo.resumo(t text) returns text
language sql immutable set search_path = '' as $$ select encode(sha256(convert_to(t, 'UTF8')), 'hex') $$;

create function jogo.limpa_nome(nome text) returns text
language plpgsql immutable set search_path = '' as $$
declare r text := left(btrim(regexp_replace(coalesce(nome, ''), '[[:cntrl:][:space:]]+', ' ', 'g')), 14);
begin
  if r = '' then raise exception 'Escreva seu nome.'; end if;
  return r;
end $$;

create function jogo.quem(c text, token text) returns int
language plpgsql stable set search_path = '' as $$
declare l int;
begin
  select lugar into l from jogo.jogadores where codigo = c and chave = jogo.resumo(token) and token is not null;
  if l is null then raise exception 'Você não está mais nesta mesa.' using errcode = 'P0002'; end if;
  return l;
end $$;

-- ---------- o que o navegador pode chamar ----------

create function public.criar_mesa(nome text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c text; t text := gen_random_uuid()::text; nm text := jogo.limpa_nome(nome);
begin
  delete from jogo.salas where mexida < now() - interval '2 days';
  if (select count(*) from jogo.salas) >= 2000 then raise exception 'Há mesas demais abertas agora. Tente mais tarde.'; end if;
  loop
    select string_agg(substr('BCDFGHJKLMNPQRSTVXZ', 1 + floor(random()*19)::int, 1), '') into c from generate_series(1,4);
    insert into jogo.salas(codigo) values (c) on conflict do nothing;
    exit when found;
  end loop;
  insert into jogo.jogadores(codigo, lugar, nome, chave) values (c, 0, nm, jogo.resumo(t));
  return jsonb_build_object('codigo', c, 'token', t);
end $$;

create function public.entrar_mesa(codigo text, nome text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c text := upper(btrim(codigo)); t text := gen_random_uuid()::text; nm text := jogo.limpa_nome(nome); s jogo.salas; n int; l int;
begin
  select * into s from jogo.salas x where x.codigo = c for update;
  if not found then raise exception 'Não achei a mesa %. Confira o código.', left(c, 8); end if;
  select count(*) into n from jogo.jogadores j where j.codigo = c;
  if s.fase = 'espera' then
    if n >= 4 then raise exception 'Essa mesa já tem quatro jogadores.'; end if;
    insert into jogo.jogadores(codigo, lugar, nome, chave) values (c, n, nm, jogo.resumo(t));
    l := n;
  else
    -- partida em andamento: só dá para assumir um lugar que está com o computador
    select j.lugar into l from jogo.jogadores j where j.codigo = c and j.bot order by j.lugar limit 1;
    if l is null then raise exception 'Essa partida já começou e a mesa está completa.'; end if;
    update jogo.jogadores j set nome = nm, chave = jogo.resumo(t), bot = false, visto = now(), pronto = false
      where j.codigo = c and j.lugar = l;
  end if;
  perform jogo.anota(c, 'entrou', l);
  return jsonb_build_object('codigo', c, 'token', t);
end $$;

create function public.ver_mesa(codigo text, token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c text := upper(codigo); l int := jogo.quem(upper(codigo), token);
begin
  if exists (select 1 from jogo.jogadores j where j.codigo = c and j.lugar = l and j.visto < now() - interval '5 seconds') then
    perform 1 from jogo.salas x where x.codigo = c for update;  -- sempre a sala antes do jogador, para não travar com agir_mesa
    update jogo.jogadores j set visto = now() where j.codigo = c and j.lugar = l;
  end if;
  perform jogo.anda(c);
  return jogo.retrato(c, l);
end $$;

create function public.agir_mesa(codigo text, token text, acao text, pedra int default null, lado text default null, valor int default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c text := upper(codigo); l int; n int; s jogo.salas; humanos int;
begin
  select * into s from jogo.salas x where x.codigo = c for update;
  l := jogo.quem(c, token);
  update jogo.jogadores j set visto = now() where j.codigo = c and j.lugar = l;
  select count(*) into n from jogo.jogadores j where j.codigo = c;

  if acao in ('jogar','comprar','passar') then
    if s.fase <> 'jogando' then raise exception 'A mão já acabou.'; end if;
    if s.vez <> l then raise exception 'Ainda não é a sua vez.'; end if;
    if acao = 'jogar' then perform jogo.joga(c, l, pedra, lado);
    elsif acao = 'comprar' then perform jogo.compra(c, l);
    else perform jogo.passa(c, l); end if;

  elsif acao = 'continuar' then
    if s.fase in ('fim_mao','fim_jogo') then
      update jogo.jogadores j set pronto = true where j.codigo = c and j.lugar = l;
      perform jogo.anda(c);
    end if;

  elsif acao = 'sair' then
    if s.fase = 'espera' then
      delete from jogo.jogadores j where j.codigo = c and j.lugar = l;
      update jogo.jogadores j set lugar = j.lugar + 9 where j.codigo = c and j.lugar > l;
      update jogo.jogadores j set lugar = j.lugar - 10 where j.codigo = c and j.lugar > 9;
    else
      update jogo.jogadores j set bot = true, chave = null, pronto = true where j.codigo = c and j.lugar = l;
    end if;
    select count(*) into humanos from jogo.jogadores j where j.codigo = c and not j.bot;
    if humanos = 0 then delete from jogo.salas x where x.codigo = c;
    else perform jogo.anota(c, 'saiu', l); end if;
    return null;

  elsif acao in ('comecar','alvo','computador','tirar','duplas') then
    if s.fase <> 'espera' then raise exception 'A partida já começou.'; end if;
    if l <> (select min(j.lugar) from jogo.jogadores j where j.codigo = c and not j.bot) then
      raise exception 'Só quem abriu a mesa pode mudar isso.'; end if;
    if acao = 'alvo' then
      if valor is null or valor not in (50,100,200) then raise exception 'Escolha 50, 100 ou 200 pontos.'; end if;
      update jogo.salas x set alvo = valor where x.codigo = c;
    elsif acao = 'computador' then
      if n >= 4 then raise exception 'A mesa já tem quatro jogadores.'; end if;
      insert into jogo.jogadores(codigo, lugar, nome, bot)
        select c, n, x.nome, true from unnest(array['Computador 1','Computador 2','Computador 3']) x(nome)
        where not exists (select 1 from jogo.jogadores j where j.codigo = c and j.nome = x.nome) order by 3 limit 1;
    elsif acao = 'tirar' then
      delete from jogo.jogadores j where j.codigo = c and j.lugar = valor and j.bot;
      if found then
        update jogo.jogadores j set lugar = j.lugar + 9 where j.codigo = c and j.lugar > valor;
        update jogo.jogadores j set lugar = j.lugar - 10 where j.codigo = c and j.lugar > 9;
      end if;
    elsif acao = 'duplas' then
      -- gira os lugares 1, 2 e 3: em três toques passa por todas as duplas possíveis
      if n = 4 then
        update jogo.jogadores j set lugar = j.lugar + 10 where j.codigo = c and j.lugar > 0;
        update jogo.jogadores j set lugar = (j.lugar - 10) % 3 + 1 where j.codigo = c and j.lugar > 9;
        l := jogo.quem(c, token);
      end if;
    else
      if n < 2 then raise exception 'Falta gente: são pelo menos dois jogadores.'; end if;
      update jogo.salas x set placar = array_fill(0, array[case when n = 4 then 2 else n end]), mao_num = 0 where x.codigo = c;
      perform jogo.distribui(c, null);
    end if;
    update jogo.salas x set mexida = now() where x.codigo = c;
  else raise exception 'Não entendi o pedido.'; end if;
  return jogo.retrato(c, l);
end $$;

revoke all on all functions in schema jogo from public;
revoke all on function public.criar_mesa(text), public.entrar_mesa(text,text), public.ver_mesa(text,text),
  public.agir_mesa(text,text,text,int,text,int) from public;
grant execute on function public.criar_mesa(text), public.entrar_mesa(text,text), public.ver_mesa(text,text),
  public.agir_mesa(text,text,text,int,text,int) to anon;
