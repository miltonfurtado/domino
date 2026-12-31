-- Níveis do computador: 1 fácil (como era), 2 médio, 3 difícil. A mesa guarda a escolha.
-- Mesas já abertas continuam no fácil.

alter table jogo.salas add column nivel int not null default 1 check (nivel in (1,2,3));
-- O que a mesa toda viu faltar a cada um: bit k ligado = não tem o número k, porque passou ou comprou nele.
alter table jogo.jogadores add column falta int not null default 0;

create function jogo.bits_das_pontas(mesa int[]) returns int
language sql immutable set search_path = '' as $$ select (1 << mesa[1]/10) | (1 << mesa[cardinality(mesa)]%10) $$;

-- ---------- só anotam a mais o que faltou a cada um ----------

create or replace function jogo.distribui(c text, abre int) returns void
language plpgsql set search_path = '' as $$
declare baralho int[]; n int; l int; quem int; pedra int;
begin
  select array_agg(a*10+b order by gen_random_uuid()) into baralho
    from generate_series(0,6) a, generate_series(0,6) b where a <= b;
  select count(*) into n from jogo.jogadores where codigo = c;
  for l in 0..n-1 loop
    update jogo.jogadores set pronto = false, falta = 0,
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

-- Quem compra só para quando acha uma pedra que serve, e ela é jogada em seguida: na mão que fica,
-- as duas pontas de agora faltam com certeza. Do que se sabia antes nada vale para as pedras novas.
create or replace function jogo.compra(c text, l int) returns void
language plpgsql set search_path = '' as $$
declare s jogo.salas; m int[];
begin
  select * into s from jogo.salas where codigo = c;
  select mao into m from jogo.jogadores where codigo = c and lugar = l;
  if exists (select 1 from unnest(m) p where jogo.encaixa(p, s.mesa)) then
    raise exception 'Você tem pedra que encaixa.'; end if;
  if cardinality(s.monte) = 0 then raise exception 'O monte acabou.'; end if;
  update jogo.jogadores set mao = mao || s.monte[1], falta = jogo.bits_das_pontas(s.mesa) where codigo = c and lugar = l;
  update jogo.salas set monte = s.monte[2:], vez_desde = now() where codigo = c;
  perform jogo.anota(c, 'comprou', l);
end $$;

create or replace function jogo.passa(c text, l int) returns void
language plpgsql set search_path = '' as $$
declare s jogo.salas; m int[];
begin
  select * into s from jogo.salas where codigo = c;
  select mao into m from jogo.jogadores where codigo = c and lugar = l;
  if exists (select 1 from unnest(m) p where jogo.encaixa(p, s.mesa)) then
    raise exception 'Você tem pedra que encaixa.'; end if;
  if cardinality(s.monte) > 0 then raise exception 'Antes de passar, compre do monte.'; end if;
  update jogo.jogadores set falta = falta | jogo.bits_das_pontas(s.mesa) where codigo = c and lugar = l;
  perform jogo.anota(c, 'passou', l);
  perform jogo.passa_vez(c);
end $$;

-- ---------- o computador ----------
-- As funções abaixo não leem as tabelas: só recebem o que qualquer pessoa sentada ali saberia,
-- isto é, a própria mão, a mesa, quantas pedras cada um tem, o tamanho do monte e quem já passou ou comprou.
--   quantas: pedras na mão de cada lugar.  faltas: por lugar, bit k ligado = não tem o número k.

-- Nível médio: olha uma jogada à frente.
create function jogo.escolhe_medio(m int[], mesa int[], l int, faltas int[], out pedra int, out lado text)
language sql stable set search_path = '' as $$
  with pontas as (select mesa[1]/10 e, mesa[cardinality(mesa)]%10 d),
  fora as (select a*10+b p from generate_series(0,6) a, generate_series(a,6) b
    where a*10+b <> all(m) and a*10+b <> all(mesa) and b*10+a <> all(mesa)),
  op as (  -- cada jogada possível e as pontas que ela deixa
    select p, 'd' l2, coalesce(e, p/10) ne, case when p/10 = d then p%10 else coalesce(case when p%10 = d then p/10 end, p%10) end nd
      from unnest(m) p, pontas where d is null or d in (p/10, p%10)
    union all
    select p, 'e', case when p/10 = e then p%10 else p/10 end, d
      from unnest(m) p, pontas where e in (p/10, p%10) and e <> d)
  select p, l2 from op, lateral (
    select (select count(*) from unnest(m) x where x <> p and (x/10 in (ne, nd) or x%10 in (ne, nd))) minhas,
           (select count(*) from fora where fora.p/10 in (ne, nd) or fora.p%10 in (ne, nd)) alheias,
           faltas[(l+1) % cardinality(faltas) + 1] f) y
  order by p/10 + p%10 + case when p%11 = 0 then 5 else 0 end      -- livrar-se do peso e das carroças
    + 2.5*minhas - case when minhas = 0 then 5 else 0 end           -- guardar pedra para a próxima vez
    - 0.7*alheias                                                   -- deixar pontas que já saíram muito
    + case when f>>ne & 1 = 1 and f>>nd & 1 = 1 then 9              -- trancar quem joga em seguida
           when f>>ne & 1 = 1 or f>>nd & 1 = 1 then 3 else 0 end
    + random() desc limit 1
$$;

-- Nível difícil: imagina mãos possíveis para os outros, coerentes com o que se viu, e joga cada uma até o fim.
-- Fica com a jogada que, na média, rende mais pontos para o próprio lado; com quatro, isso já conta o parceiro.
-- Por dentro, a pedra é um bit de 0 a 27, em ordem de peso, com as carroças adiantadas.
create function jogo.escolhe_dificil(m int[], mesa int[], l int, quantas int[], faltas int[], out pedra int, out lado text,
  vezes int default 150, prazo interval default '350 ms')
language plpgsql volatile set search_path = '' as $$
declare
  ps constant int[] := array[0,1,2,3,12,4,13,11,5,14,23,6,15,24,22,16,25,34,26,35,33,36,45,44,46,56,55,66];
  mk int[] := array[0,0,0,0,0,0,0]; pa int[]; pb int[]; pw int[];
  n int := cardinality(quantas); dupla boolean := cardinality(quantas) = 4;
  ops int[] := '{}'; ol text[] := '{}'; oe int[] := '{}'; od int[] := '{}'; tot float8[] := '{}';
  livres int[]; ordem int[]; u int[]; monte int[]; proib int[]; eu int := 0; eus int := 0;
  h int[]; hs int[]; g int[]; gs int[]; e int; d int; e0 int; d0 int; a int; b int; t int; i int; k int; q int; w int;
  v int; mao int; f int; mi int; mn int; passes int; fim timestamptz := clock_timestamp() + prazo;
  vence int; menor int; empate boolean; s int[]; x float8; falha boolean; usado int; feitas int := 0;
begin
  for i in 1..28 loop
    pa[i] := ps[i]/10; pb[i] := ps[i]%10; pw[i] := pa[i]+pb[i];
    mk[pa[i]+1] := mk[pa[i]+1] | (1<<(i-1)); mk[pb[i]+1] := mk[pb[i]+1] | (1<<(i-1));
  end loop;
  e0 := mesa[1]/10; d0 := mesa[cardinality(mesa)]%10;
  foreach t in array m loop
    i := array_position(ps, t); eu := eu | (1<<(i-1)); eus := eus + pw[i];
  end loop;
  -- as jogadas possíveis
  for i in 1..28 loop
    continue when eu>>(i-1) & 1 = 0;
    a := pa[i]; b := pb[i];
    if d0 is null then ops := ops||i; ol := ol||'d'::text; oe := oe||a; od := od||b; tot := tot||0::float8; continue; end if;
    if d0 in (a,b) then ops := ops||i; ol := ol||'d'::text; oe := oe||e0; od := od||(a+b-d0); tot := tot||0::float8; end if;
    if e0 in (a,b) and e0 <> d0 then ops := ops||i; ol := ol||'e'::text; oe := oe||(a+b-e0); od := od||d0; tot := tot||0::float8; end if;
  end loop;
  if cardinality(ops) = 1 then pedra := ps[ops[1]]; lado := ol[1]; return; end if;

  select array_agg(i2) into livres from generate_subscripts(ps, 1) i2
    where ps[i2] <> all(m) and ps[i2] <> all(mesa) and (ps[i2]%10)*10 + ps[i2]/10 <> all(mesa);
  for i in 1..n loop
    proib[i] := 0;
    for k in 0..6 loop if faltas[i]>>k & 1 = 1 then proib[i] := proib[i] | mk[k+1]; end if; end loop;
  end loop;
  -- distribui primeiro para quem tem mais restrição
  select array_agg(j order by (select count(*) from unnest(livres) y where proib[j]>>(y-1) & 1 = 1) desc, j) into ordem
    from generate_series(1, n) j where j <> l+1;

  while feitas < vezes and clock_timestamp() < fim loop
    -- um mundo possível
    for tent in 1..6 loop
      select array_agg(y order by random()) into u from unnest(livres) y;
      falha := false; usado := 0; h := array_fill(0, array[n]); hs := h;
      h[l+1] := eu; hs[l+1] := eus;
      foreach i in array ordem loop
        q := quantas[i];
        if q > 0 then
          foreach t in array u loop
            if usado>>(t-1) & 1 = 0 and proib[i]>>(t-1) & 1 = 0 then
              usado := usado | (1<<(t-1)); h[i] := h[i] | (1<<(t-1)); hs[i] := hs[i] + pw[t]; q := q-1; exit when q = 0;
            end if;
          end loop;
        end if;
        if q > 0 then falha := true;
          foreach t in array u loop
            if usado>>(t-1) & 1 = 0 then
              usado := usado | (1<<(t-1)); h[i] := h[i] | (1<<(t-1)); hs[i] := hs[i] + pw[t]; q := q-1; exit when q = 0;
            end if;
          end loop;
        end if;
      end loop;
      exit when not falha;
    end loop;
    monte := '{}';
    foreach t in array u loop if usado>>(t-1) & 1 = 0 then monte := monte || t; end if; end loop;
    mn := cardinality(monte);

    -- cada jogada possível, até o fim da mão
    for k in 1..cardinality(ops) loop
      g := h; gs := hs; t := ops[k]; e := oe[k]; d := od[k];
      g[l+1] := eu & ~(1<<(t-1)); gs[l+1] := eus - pw[t]; v := l; mi := 1; passes := 0; vence := null; empate := false;
      if g[l+1] = 0 then vence := l; end if;
      while vence is null loop
        v := (v+1) % n; mao := g[v+1]; f := mao & (mk[e+1] | mk[d+1]);
        while f = 0 and mi <= mn loop
          t := monte[mi]; mi := mi+1; mao := mao | (1<<(t-1)); gs[v+1] := gs[v+1] + pw[t]; f := (1<<(t-1)) & (mk[e+1] | mk[d+1]);
        end loop;
        if f = 0 then
          passes := passes+1; g[v+1] := mao;
          exit when passes = n;
          continue;
        end if;
        passes := 0;
        if random() < 0.25 then f := f & -f; end if;            -- nem sempre a mais pesada, para variar
        t := floor(ln(f::float8)/0.693147180559945 + 1e-9)::int + 1;
        mao := mao & ~(1<<(t-1)); g[v+1] := mao; gs[v+1] := gs[v+1] - pw[t];
        if mao = 0 then vence := v; exit; end if;
        a := pa[t]; b := pb[t];
        if d in (a,b) and (e not in (a,b) or random() < 0.5) then d := a+b-d; else e := a+b-e; end if;
      end loop;
      -- quanto valeu para o meu lado
      if dupla then
        s := array[gs[1]+gs[3], gs[2]+gs[4]];
        if vence is null then
          if s[1] = s[2] then x := 0; else vence := case when s[1] < s[2] then 0 else 1 end; end if;
        end if;
        if vence is not null then x := case when vence%2 = l%2 then s[2-l%2] else -s[l%2+1] end; end if;
      else
        w := 0; menor := 999;
        for i in 1..n loop w := w + gs[i];
          if gs[i] < menor then menor := gs[i]; q := i; empate := false; elsif gs[i] = menor then empate := true; end if;
        end loop;
        if vence is null then if empate then x := 0; else vence := q-1; end if; end if;
        if vence is not null then x := case when vence = l then w - gs[l+1] else -(w - gs[vence+1]) end; end if;
      end if;
      tot[k] := tot[k] + x;
    end loop;
    feitas := feitas+1;
  end loop;

  k := 1;
  for i in 2..cardinality(ops) loop if tot[i] > tot[k] then k := i; end if; end loop;
  pedra := ps[ops[k]]; lado := ol[k];
end $$;

-- Uma jogada do computador, no nível da mesa. Também joga por quem saiu ou sumiu.
create or replace function jogo.automatica(c text, l int) returns void
language plpgsql set search_path = '' as $$
declare s jogo.salas; m int[]; p int; e int; d int; onde text; quantas int[]; faltas int[];
begin
  select * into s from jogo.salas where codigo = c;
  select mao into m from jogo.jogadores where codigo = c and lugar = l;
  -- nível fácil, e também a saída obrigatória: a carroça ou a pedra mais pesada que encaixar
  select x into p from unnest(m) x where jogo.encaixa(x, s.mesa) and (s.obrigatoria is null or x = s.obrigatoria)
    order by (x/10 = x%10) desc, x/10 + x%10 desc, random() limit 1;
  if p is null then
    if cardinality(s.monte) > 0 then perform jogo.compra(c, l); else perform jogo.passa(c, l); end if;
    return;
  end if;
  if s.nivel > 1 and s.obrigatoria is null then
    select array_agg(cardinality(mao) order by lugar), array_agg(falta order by lugar) into quantas, faltas
      from jogo.jogadores where codigo = c;
    if s.nivel = 2 then select x.pedra, x.lado into p, onde from jogo.escolhe_medio(m, s.mesa, l, faltas) x;
    else select x.pedra, x.lado into p, onde from jogo.escolhe_dificil(m, s.mesa, l, quantas, faltas) x; end if;
  else
    if cardinality(s.mesa) > 0 then e := s.mesa[1]/10; d := s.mesa[cardinality(s.mesa)]%10; end if;
    onde := case when d in (p/10, p%10) and (e not in (p/10, p%10) or random() < 0.5) then 'd' else 'e' end;
  end if;
  perform jogo.joga(c, l, p, onde);
end $$;

-- ---------- o nível na página ----------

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
        'pronto', pronto, 'on', bot or visto > now() - interval '20 seconds') order by lugar)
      from jogo.jogadores where codigo = c))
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

  elsif acao in ('comecar','alvo','nivel','computador','tirar','duplas') then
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
