# Dominó

Dominó tradicional em rede, para duas a quatro pessoas, cada uma no seu celular.

- `index.html`, `estilo.css`, `jogo.js`: a página, sem etapa de build. Só mostra a mesa e manda os pedidos.
- `servidor/001_jogo.sql`: tabelas, regras e as quatro funções que a página chama no Supabase. O servidor confere cada jogada e só entrega a cada pessoa a própria mão.
- `servidor/002_niveis.sql`: os níveis fácil, médio e difícil do computador. As funções que escolhem a jogada só recebem o que quem está na mesa saberia: a própria mão, a mesa, quantas pedras cada um tem e quem passou ou comprou.
- `testes/`: partidas completas pelas funções do servidor (`regras.mjs`), comparação dos níveis (`niveis.sql`), desenho da corrente (`corrente.mjs`), cores com escurecimento forçado (`cores.mjs`) e um servidor local para testar a página (`servidor-local.mjs`).

A chave em `jogo.js` é a chave pública do Supabase, feita para ficar na página.
