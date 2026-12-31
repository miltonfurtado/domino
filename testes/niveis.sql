-- Compara os níveis em partidas entre computadores, num Postgres local. Nunca rode no servidor do jogo.
-- Uso: psql -f niveis.sql; depois, por exemplo, call teste.arena('A', array[3,2], 60);  (um nível por lugar)
-- Responde vitórias por lado, mãos jogadas e pontos feitos por lado.
create schema if not exists teste;
create or replace procedure teste.arena(c text, niveis int[], partidas int, inout v int[] default null, inout maos int default 0, inout saldo int[] default null) language plpgsql as $$
declare n int := cardinality(niveis); la int := case when n=4 then 2 else n end; s jogo.salas; g int; i int; k int; rot int; p int[];
begin
  v := array_fill(0,array[la]); saldo := v; maos := 0;
  for g in 1..partidas loop
    delete from jogo.salas where codigo=c; insert into jogo.salas(codigo,placar) values(c,array_fill(0,array[la]));
    for i in 0..n-1 loop insert into jogo.jogadores(codigo,lugar,nome,bot) values(c,i,'B'||i,true); end loop;
    perform jogo.distribui(c,null);
    loop
      select * into s from jogo.salas where codigo=c;
      if s.fase='jogando' then
        update jogo.salas set nivel=niveis[s.vez+1] where codigo=c; perform jogo.automatica(c,s.vez);
      else
        maos := maos+1;
        if s.resultado->>'vence' is not null then k := (s.resultado->>'vence')::int+1; saldo[k] := saldo[k]+(s.resultado->>'ganho')::int; end if;
        if s.fase='fim_jogo' then v[k]:=v[k]+1; exit; end if;
        commit; perform jogo.distribui(c,(s.resultado->>'proximo')::int);
      end if;
    end loop;
  end loop;
  delete from jogo.salas where codigo=c; commit;
end $$;

-- a anotação do que falta bate com as mãos? tempo de cada escolha?
create or replace procedure teste.sonda(c text, n int, nv int, seg int) language plpgsql as $$
declare s jogo.salas; t0 timestamptz := clock_timestamp(); t1 timestamptz; q int:=0; ruim int:=0; usadas int:=0; mx float:=0; tt float:=0; x float; i int; dir int;
begin
 delete from jogo.salas where codigo=c; insert into jogo.salas(codigo,placar,nivel,alvo) values(c,array_fill(0,array[case when n=4 then 2 else n end]),nv,200);
 for i in 0..n-1 loop insert into jogo.jogadores(codigo,lugar,nome,bot) values(c,i,'B'||i,true); end loop;
 perform jogo.distribui(c,null);
 while clock_timestamp()<t0+make_interval(secs=>seg) loop
  select * into s from jogo.salas where codigo=c;
  if s.fase='jogando' then
   q:=q+1; select count(*) into dir from jogo.jogadores where codigo=c and falta<>0; usadas:=usadas+dir;
   -- quem não está na vez não pode ter número marcado como faltando
   select count(*) into dir from jogo.jogadores j, unnest(mao) p where codigo=c and lugar<>s.vez and ((falta>>(p/10))&1=1 or (falta>>(p%10))&1=1); if dir>0 then ruim:=ruim+1; end if;
   t1:=clock_timestamp(); perform jogo.automatica(c,s.vez); x:=extract(epoch from clock_timestamp()-t1)*1000; tt:=tt+x; mx:=greatest(mx,x);
  else commit; update jogo.salas set placar=array_fill(0,array[case when n=4 then 2 else n end]) where codigo=c; perform jogo.distribui(c,(s.resultado->>'proximo')::int); end if;
 end loop;
 delete from jogo.salas where codigo=c; commit;
 raise notice 'n=% nivel=% jogadas=% marcas=% ERRADAS=% ms medio=% max=%',n,nv,q,usadas,ruim,round((tt/q)::numeric,1),round(mx::numeric,1);
end $$;
