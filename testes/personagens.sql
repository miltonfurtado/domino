-- Quem pode chamar o quê, e o que a conversa recebe. Num Postgres local, nunca no servidor do jogo.
\set ON_ERROR_STOP 0
begin;
do $$ declare m jsonb; r jsonb; c text; begin
  m := public.criar_mesa('Milton'); c := m->>'codigo';
  perform public.agir_mesa(c, m->>'token', 'computador'); perform public.agir_mesa(c, m->>'token', 'computador'); perform public.agir_mesa(c, m->>'token', 'computador');
  begin perform public.agir_mesa(c, m->>'token', 'trocar', valor => 1); raise exception 'FALHA: trocou com os três na mesa'; exception when others then raise notice 'ok, recusa: %', sqlerrm; end;
  perform public.agir_mesa(c, m->>'token', 'comecar'); update jogo.salas set fala_livre = now() - interval '1 s' where codigo = c;
  r := public.cena_abre(c, m->>'token'); raise notice 'recebe: %', r;
  if r::text ~ 'mao"|maos|obrigatoria' then raise exception 'FALHA: a conversa recebeu mão'; end if;
  if public.cena_abre(c, m->>'token') is not null then raise exception 'FALHA: duas conversas ao mesmo tempo'; end if;
  if public.cena_abre(c, m->>'token', true) is not null then raise exception 'FALHA: ouviu sem permissão'; end if;
  perform public.cena_grava(c, 999, '[{"quem":"ze","texto":"velha"}]', 0); if exists (select 1 from jogo.falas where codigo = c) then raise exception 'FALHA: gravou conversa vencida'; end if;
  perform public.cena_grava(c, 1, '[{"quem":"ze","texto":"oi","dura":2}]', 0.4); if not exists (select 1 from jogo.falas where codigo = c) then raise exception 'FALHA: não gravou'; end if;
  perform public.mesa_ia(c, m->>'token', true, true); update jogo.salas set cena_desde = null where codigo = c;
  if not (public.cena_abre(c, m->>'token', true)->>'ia')::boolean then raise exception 'FALHA: IA devia valer'; end if;
  perform public.cena_grava(c, 2, '[]', 0.7); update jogo.salas set fala_livre = now() - interval '1 s', fala_ev = 0 where codigo = c;
  if (public.cena_abre(c, m->>'token')->>'ia')::boolean then raise exception 'FALHA: passou do teto do dia'; end if; raise notice 'ok, teto do dia';
  perform public.entrar_mesa(c, 'Ana'); if (select count(*) from jogo.jogadores where codigo = c and quem is not null) <> 2 then raise exception 'FALHA: quem assume o lugar herdou o personagem'; end if; raise notice 'ok, lugar assumido';
end $$;
rollback;
set role anon;
select public.cena_abre('AAAA','x'); select public.cena_grava('AAAA',1,'[]',0); select public.mesa_ia('AAAA','x',true,true); select public.ouvir_fala('AAAA','x',1); select * from jogo.falas; select * from jogo.gasto;
