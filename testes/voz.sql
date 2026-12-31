-- Quem pode o quê na voz. Rode num banco local com os três arquivos de servidor/ (psql -f testes/voz.sql).
\set ON_ERROR_STOP 1
begin; set local role anon;
create function pg_temp.falha(q text) returns text language plpgsql as $$ begin execute q; return 'PASSOU (errado): ' || q; exception when others then return 'recusado: ' || sqlerrm; end $$;
select pg_temp.falha('select * from jogo.recados'), pg_temp.falha('select voz from jogo.jogadores');
select r->>'codigo' c, r->>'token' a from criar_mesa('Ana') r \gset
select r->>'token' b from entrar_mesa(:'c', 'Bia') r \gset
select r->>'token' z from entrar_mesa(:'c', 'Zé') r \gset
select r->>'codigo' c2, r->>'token' x from criar_mesa('De fora') r \gset
select voz_mesa(:'c', :'a', 'aaaaaaaaaaaa', true) a, voz_mesa(:'c', :'b', 'bbbbbbbbbbbb', true) b, voz_mesa(:'c', :'z', 'cccccccccccc', false) z;
select voz_mesa(:'c', :'a', 'aaaaaaaaaaaa', true, '[{"para":"bbbbbbbbbbbb","dado":{"t":"segredo"}},{"para":"naoexiste000","dado":{"t":"x"}}]');
select voz_mesa(:'c', :'z', 'cccccccccccc')->'recados' = '[]' "Zé não lê o recado da Bia", voz_mesa(:'c', :'b', 'bbbbbbbbbbbb')->'recados'->0->'dado'->>'t' = 'segredo' "Bia lê",
  jsonb_array_length(voz_mesa(:'c', :'b', 'bbbbbbbbbbbb')->'recados') = 1 "um só";
select pg_temp.falha(format('select voz_mesa(%L,%L,%L)', :'c', :'z', 'bbbbbbbbbbbb')) "Zé fingindo ser a Bia";
select pg_temp.falha(format('select voz_mesa(%L,%L,%L)', :'c', :'x', 'dddddddddddd')) "pessoa de outra mesa";
select pg_temp.falha(format('select voz_mesa(%L,%L,%L)', :'c', 'chute', 'dddddddddddd')) "token inventado";
select voz_mesa(:'c2', :'x', 'dddddddddddd', true, '[{"para":"bbbbbbbbbbbb","dado":{"t":"intruso"}}]')->'pares' = '[]' "outra mesa não vê ninguém";
select jsonb_array_length(voz_mesa(:'c', :'b', 'bbbbbbbbbbbb', true)->'recados') = 1 "recado de outra mesa não chega";
select position('bbbbbbbbbbbb' in ver_mesa(:'c', :'z')::text) = 0 "ver_mesa não entrega apelidos", ver_mesa(:'c', :'z')->'jogadores'->1->>'voz' = '2' "ver_mesa mostra microfone";
select voz_mesa(:'c', :'b', null); select voz_mesa(:'c', :'a', 'aaaaaaaaaaaa')->'pares' "Bia saiu: resta Zé";
rollback;
