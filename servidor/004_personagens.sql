-- Personagens no lugar do computador: Seu Zé, Dr. Aristides e Tio Bebeto.
-- Aqui ficam o jeito de jogar de cada um, a vez de falar e as falas já prontas para os aparelhos tocarem.
-- Quem escreve as falas é a função "personagens" (servidor/personagens/), que só recebe o que a mesa toda vê.
-- Mesas já abertas continuam com "Computador 1, 2 e 3", que não falam.

alter table jogo.jogadores add column quem text check (quem in ('ze','aristides','bebeto'));  -- nulo: pessoa, ou o computador cobrindo quem saiu
alter table jogo.salas
  add column ia boolean not null default false,          -- falas criadas por IA; só quem tem o código do anfitrião liga
  add column ouvem boolean not null default false,       -- a IA pode receber o que alguém gravar no botão "Falar com eles"
  add column cena int not null default 0,                -- número da última conversa pedida
  add column cena_desde timestamptz,                     -- quando ela foi pedida; nulo depois que as falas chegaram
  add column fala_ev int not null default 0,             -- até que acontecimento os personagens já comentaram
  add column fala_livre timestamptz not null default now();  -- antes disso, ninguém puxa conversa nova

create table jogo.falas (
  n      bigint generated always as identity primary key,
  codigo text not null references jogo.salas on delete cascade,
  lugar  int  not null,
  quem   text not null,
  texto  text not null,
  som    bytea,                                          -- G.711 mu-law, 24 kHz; nulo: o aparelho lê o texto com a própria voz
  feito  timestamptz not null default now()
);
create index on jogo.falas (codigo, n);
alter table jogo.falas enable row level security;

create table jogo.gasto (dia date primary key, cenas int not null default 0, dolares numeric not null default 0);
alter table jogo.gasto enable row level security;

create function jogo.elenco() returns table (ordem int, quem text, nome text)
language sql immutable set search_path = '' as $$
  values (0, 'ze', 'Seu Zé'), (1, 'aristides', 'Dr. Aristides'), (2, 'bebeto', 'Tio Bebeto')
$$;

-- Teto de gasto com IA, em dólares: 1 por dia e 5 por mês. Acima disso as falas voltam a ser as prontas.
create function jogo.tem_verba() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(sum(dolares) filter (where dia = current_date), 0) < 1 and coalesce(sum(dolares), 0) < 5
    from jogo.gasto where dia >= date_trunc('month', current_date)
$$;

-- ---------- a vez de falar ----------
-- Vale comentar carroça na mesa, passe, compra, batida, jogo fechado, saída, gente que chega ou sai,
-- ou cinco acontecimentos sem ninguém falar.
create function jogo.quer_falar(c text) returns boolean
language sql stable set search_path = '' as $$
  select s.fase <> 'espera' and s.fala_livre < now() and s.evento_n > s.fala_ev
    and exists (select 1 from jogo.jogadores j where j.codigo = c and j.bot and j.quem is not null)
    and (s.evento_n >= s.fala_ev + 5 or exists (select 1 from jsonb_array_elements(s.eventos) e where (e->>'n')::int > s.fala_ev
      and (e->>'tipo' <> 'jogou' or (e->>'pedra')::int % 11 = 0)))
  from jogo.salas s where s.codigo = c
$$;

-- Reserva a vez e devolve o que os personagens podem saber: nada de mão nem de monte. Nulo quando não é hora.
create function public.cena_abre(codigo text, token text, ouviu boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c text := upper(cena_abre.codigo); s jogo.salas; l int;
begin
  select * into s from jogo.salas x where x.codigo = c for update;
  l := jogo.quem(c, cena_abre.token);
  if ouviu then
    if not (s.ia and s.ouvem and jogo.tem_verba()) or s.fase = 'espera' then return null; end if;
    if s.cena_desde > now() - interval '25 seconds' then return jsonb_build_object('ocupado', true); end if;
  elsif not jogo.quer_falar(c) then return null; end if;
  update jogo.salas x set cena = s.cena + 1, cena_desde = now(), fala_ev = s.evento_n, fala_livre = now() + interval '25 seconds' where x.codigo = c;
  update jogo.falas f set som = null where f.codigo = c and f.som is not null and f.feito < now() - interval '1 minute';
  return jsonb_build_object('cena', s.cena + 1, 'ia', s.ia and jogo.tem_verba(), 'eu', l, 'fase', s.fase, 'alvo', s.alvo, 'mao_num', s.mao_num,
    'pontas', case when cardinality(s.mesa) > 0 then jsonb_build_array(s.mesa[1]/10, s.mesa[cardinality(s.mesa)]%10) end,
    'na_mesa', cardinality(s.mesa), 'monte', cardinality(s.monte), 'vez', s.vez, 'placar', to_jsonb(s.placar),
    'resultado', case when s.fase <> 'jogando' then s.resultado - 'maos' end,
    'lugares', (select jsonb_agg(jsonb_build_object('lugar', j.lugar, 'nome', j.nome, 'quem', case when j.bot then j.quem end, 'pedras', cardinality(j.mao)) order by j.lugar)
      from jogo.jogadores j where j.codigo = c),
    'novos', (select coalesce(jsonb_agg(e order by (e->>'n')::int), '[]') from jsonb_array_elements(s.eventos) e where (e->>'n')::int > s.fala_ev),
    'ditas', (select coalesce(jsonb_agg(jsonb_build_object('quem', f.quem, 'texto', f.texto) order by f.n), '[]')
      from (select * from jogo.falas f where f.codigo = c order by f.n desc limit 40) f));
end $$;

-- Guarda as falas prontas e soma o gasto. Uma conversa que demorou demais e já foi substituída só paga a conta.
create function public.cena_grava(codigo text, cena int, falas jsonb, dolares numeric default 0) returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare c text := upper(cena_grava.codigo); s jogo.salas; segundos float8;
begin
  if cena_grava.dolares > 0 then
    insert into jogo.gasto as g (dia, cenas, dolares) values (current_date, 1, cena_grava.dolares)
      on conflict (dia) do update set cenas = g.cenas + 1, dolares = g.dolares + excluded.dolares;
  end if;
  select * into s from jogo.salas x where x.codigo = c for update;
  if not found or s.cena <> cena_grava.cena or s.cena_desde is null then return; end if;
  insert into jogo.falas (codigo, lugar, quem, texto, som)
    select c, j.lugar, j.quem, left(f->>'texto', 220), decode(f->>'som', 'base64')
    from jsonb_array_elements(cena_grava.falas) with ordinality x(f, i)
    join jogo.jogadores j on j.codigo = c and j.bot and j.quem = f->>'quem' order by i;
  select coalesce(sum((f->>'dura')::float8), 0) into segundos from jsonb_array_elements(cena_grava.falas) f;
  update jogo.salas x set cena_desde = null, fala_livre = now() + make_interval(secs => least(segundos, 40) + 5) where x.codigo = c;
end $$;

-- Liga ou desliga a IA na mesa. A função "personagens" confere o código do anfitrião antes de chamar.
create function public.mesa_ia(codigo text, token text, ia boolean, ouvem boolean) returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare c text := upper(mesa_ia.codigo); l int;
begin
  perform 1 from jogo.salas x where x.codigo = c for update;
  l := jogo.quem(c, mesa_ia.token);
  if l <> (select min(j.lugar) from jogo.jogadores j where j.codigo = c and not j.bot) then raise exception 'Só quem abriu a mesa pode mudar isso.'; end if;
  update jogo.salas x set ia = mesa_ia.ia, ouvem = mesa_ia.ia and mesa_ia.ouvem, mexida = now() where x.codigo = c;
end $$;

-- O som de uma fala, para quem está na mesa.
create function public.ouvir_fala(codigo text, token text, fala bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c text := upper(ouvir_fala.codigo);
begin
  perform jogo.quem(c, ouvir_fala.token);
  return (select to_jsonb(encode(f.som, 'base64')) from jogo.falas f where f.codigo = c and f.n = fala);
end $$;

-- ---------- o jeito de jogar ----------

-- Quem assume o lugar de um personagem joga como pessoa.
create or replace function jogo.troca_de_dono() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.chave is distinct from old.chave then new.voz := null; new.voz_mic := false; new.voz_visto := null; new.quem := null; end if;
  return new;
end $$;

-- Como em 002, com uma diferença: o Dr. Aristides joga um nível abaixo do da mesa. No fácil, ele solta qualquer pedra que sirva.
create or replace function jogo.automatica(c text, l int) returns void
language plpgsql set search_path = '' as $$
declare s jogo.salas; m int[]; p int; e int; d int; onde text; quantas int[]; faltas int[]; nv int;
begin
  select * into s from jogo.salas where codigo = c;
  select mao, s.nivel - case when bot and quem = 'aristides' then 1 else 0 end into m, nv from jogo.jogadores where codigo = c and lugar = l;
  -- nível fácil, e também a saída obrigatória: a carroça ou a pedra mais pesada que encaixar
  select x into p from unnest(m) x where jogo.encaixa(x, s.mesa) and (s.obrigatoria is null or x = s.obrigatoria)
    order by case when nv > 0 then (x%11 = 0)::int * 100 + x/10 + x%10 end desc, random() limit 1;
  if p is null then
    if cardinality(s.monte) > 0 then perform jogo.compra(c, l); else perform jogo.passa(c, l); end if;
    return;
  end if;
  if nv > 1 and s.obrigatoria is null then
    select array_agg(cardinality(mao) order by lugar), array_agg(falta order by lugar) into quantas, faltas
      from jogo.jogadores where codigo = c;
    if nv = 2 then select x.pedra, x.lado into p, onde from jogo.escolhe_medio(m, s.mesa, l, faltas) x;
    else select x.pedra, x.lado into p, onde from jogo.escolhe_dificil(m, s.mesa, l, quantas, faltas) x; end if;
  else
    if cardinality(s.mesa) > 0 then e := s.mesa[1]/10; d := s.mesa[cardinality(s.mesa)]%10; end if;
    onde := case when d in (p/10, p%10) and (e not in (p/10, p%10) or random() < 0.5) then 'd' else 'e' end;
  end if;
  perform jogo.joga(c, l, p, onde);
end $$;

-- Tempo de pensar: o Dr. Aristides para de vez em quando para analisar a mesa.
create or replace function jogo.precisa_andar(c text) returns boolean
language sql stable set search_path = '' as $$
  select case s.fase
    when 'jogando' then exists (select 1 from jogo.jogadores j where j.codigo = c and j.lugar = s.vez and (
      (j.bot and s.vez_desde < now() - case when j.quem = 'aristides' and s.evento_n % 4 = 0 then interval '4.5 seconds'
        when j.quem is not null then interval '1.7 seconds' else interval '1.3 seconds' end)
      or (not j.bot and j.visto < now() - interval '45 seconds' and s.vez_desde < now() - interval '3 seconds')))
    when 'espera' then false
    else exists (select 1 from jogo.jogadores j where j.codigo = c and not j.bot and j.pronto)
      and not exists (select 1 from jogo.jogadores j where j.codigo = c and not j.pronto and j.visto > now() - interval '20 seconds')
    end
  from jogo.salas s where s.codigo = c
$$;

create or replace function jogo.anda(c text) returns void
language plpgsql set search_path = '' as $$
declare s jogo.salas; n int; k int; ponta int;
begin
  if not jogo.precisa_andar(c) then return; end if;
  select * into s from jogo.salas where codigo = c for update;
  if not jogo.precisa_andar(c) then return; end if;
  if s.fase = 'jogando' then
    -- De vez em quando o Tio Bebeto tenta encaixar um número que não serve. É só graça: a mesa não muda,
    -- o número é sorteado sem olhar a mão dele, e a jogada de verdade vem em seguida.
    if s.evento_n % 5 = 0 and cardinality(s.mesa) > 0 and exists (select 1 from jogo.jogadores j where j.codigo = c and j.lugar = s.vez and j.bot and j.quem = 'bebeto') then
      ponta := s.mesa[cardinality(s.mesa)]%10;
      select x into k from generate_series(0,6) x where x not in (ponta, s.mesa[1]/10) order by random() limit 1;
      perform jogo.anota(c, 'tentou', s.vez, jsonb_build_object('numero', k, 'ponta', ponta));
      update jogo.salas set vez_desde = now() where codigo = c;
      return;
    end if;
    perform jogo.automatica(c, s.vez);
  elsif s.fase = 'fim_mao' then perform jogo.distribui(c, (s.resultado->>'proximo')::int);
  else
    select count(*) into n from jogo.jogadores where codigo = c;
    update jogo.salas set placar = array_fill(0, array[case when n = 4 then 2 else n end]), mao_num = 0 where codigo = c;
    perform jogo.distribui(c, null);
  end if;
end $$;

-- ---------- na página ----------

create or replace function jogo.retrato(c text, eu int) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'codigo', s.codigo, 'fase', s.fase, 'alvo', s.alvo, 'nivel', s.nivel, 'eu', eu, 'ia', s.ia, 'ouvem', s.ouvem,
    -- quem pede as falas ao servidor é um aparelho só: o da primeira pessoa presente
    'chama', eu = (select min(j.lugar) from jogo.jogadores j where j.codigo = c and not j.bot and j.visto > now() - interval '20 seconds') and jogo.quer_falar(c),
    'falas', (select coalesce(jsonb_agg(jsonb_build_object('n', f.n, 'lugar', f.lugar, 'texto', f.texto, 'som', f.som is not null) order by f.n), '[]')
      from (select * from jogo.falas f where f.codigo = c and f.feito > now() - interval '40 seconds' order by f.n desc limit 6) f),
    'mesa', to_jsonb(s.mesa), 'esquerda', s.esquerda, 'monte', cardinality(s.monte),
    'vez', s.vez, 'mao_num', s.mao_num, 'placar', to_jsonb(s.placar),
    'obrigatoria', case when s.vez = eu then s.obrigatoria end,
    'eventos', s.eventos, 'resultado', s.resultado,
    'mao', (select to_jsonb(mao) from jogo.jogadores where codigo = c and lugar = eu),
    'jogadores', (select jsonb_agg(jsonb_build_object('nome', nome, 'bot', bot, 'quem', quem, 'n', cardinality(mao),
        'pronto', pronto, 'on', bot or visto > now() - interval '20 seconds',
        'voz', case when not jogo.na_voz(j) then 0 when voz_mic then 2 else 1 end) order by lugar)
      from jogo.jogadores j where codigo = c))
  from jogo.salas s where s.codigo = c
$$;

create or replace function public.agir_mesa(codigo text, token text, acao text, pedra int default null, lado text default null, valor int default null)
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

  elsif acao in ('comecar','alvo','nivel','computador','trocar','tirar','duplas') then
    if s.fase <> 'espera' then raise exception 'A partida já começou.'; end if;
    if l <> (select min(j.lugar) from jogo.jogadores j where j.codigo = c and not j.bot) then
      raise exception 'Só quem abriu a mesa pode mudar isso.'; end if;
    if acao = 'alvo' then
      if valor is null or valor not in (50,100,200) then raise exception 'Escolha 50, 100 ou 200 pontos.'; end if;
      update jogo.salas x set alvo = valor where x.codigo = c;
    elsif acao = 'nivel' then
      if valor is null or valor not in (1,2,3) then raise exception 'Escolha fácil, médio ou difícil.'; end if;
      update jogo.salas x set nivel = valor where x.codigo = c;
    elsif acao = 'computador' then
      if n >= 4 then raise exception 'A mesa já tem quatro jogadores.'; end if;
      insert into jogo.jogadores(codigo, lugar, nome, bot, quem)
        select c, n, p.nome, true, p.quem from jogo.elenco() p
        where not exists (select 1 from jogo.jogadores j where j.codigo = c and j.quem = p.quem) order by p.ordem limit 1;
    elsif acao = 'trocar' then
      -- põe no lugar o próximo personagem que ainda não está na mesa
      update jogo.jogadores j set quem = p.quem, nome = p.nome
        from (select e.* from jogo.elenco() e, jogo.elenco() a
          where a.quem = (select y.quem from jogo.jogadores y where y.codigo = c and y.lugar = valor and y.bot)
            and not exists (select 1 from jogo.jogadores y where y.codigo = c and y.quem = e.quem)
          order by (e.ordem - a.ordem + 3) % 3 limit 1) p
        where j.codigo = c and j.lugar = valor and j.bot;
      if not found then raise exception 'Os três personagens já estão na mesa.'; end if;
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
revoke all on function public.cena_abre(text,text,boolean), public.cena_grava(text,int,jsonb,numeric), public.mesa_ia(text,text,boolean,boolean),
  public.ouvir_fala(text,text,bigint) from public, anon, authenticated;
grant execute on function public.cena_abre(text,text,boolean), public.cena_grava(text,int,jsonb,numeric), public.mesa_ia(text,text,boolean,boolean) to service_role;
grant execute on function public.ouvir_fala(text,text,bigint) to anon;
