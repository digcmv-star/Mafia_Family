# Máfia em Família

Jogo de Máfia (estilo Lobisomem) online. Cada pessoa joga do próprio celular. Ninguém precisa de cadastro: basta abrir o link.

Não tem dependências: só Node.js.

## Publicar no Render (do mesmo jeito que o jogo de buraco)

1. **GitHub:** crie um repositório novo (ex.: `mafia`) e envie estes arquivos mantendo as pastas:
   - `server.js`
   - `package.json`
   - `public/index.html`
2. **Render:** New → Web Service → escolha o repositório.
   - Language: **Node**
   - Build Command: `npm install`
   - Start Command: `node server.js`
   - Instance type: **Free**
3. Clique em Create. Em uns 2 minutos sai um link do tipo `https://mafia-xxxx.onrender.com`.

## Jogar

- Abra o link, digite seu nome e toque em **Criar sala**.
- Toque em **Compartilhar link** e mande no grupo da família.
- Cada um abre, digita o nome e entra. Você escolhe o tempo de discussão e as cartas (ou deixa no automático) e começa.

## Modo simulação (testar com bots)

Na sala, o anfitrião usa **+1 bot** ou **Completar até 6/8/10** para encher a mesa com bots. Dá para jogar sozinho ou em dupla. Os bots agem à noite, comentam na roda de conversa (às vezes mentem!) e votam. Com bots na mesa, o dia termina sozinho quando todos votam.

## Tempos

O anfitrião escolhe a duração da noite (30 s a 2 min, ou sem limite) e o tempo de discussão do dia (30 s a 10 min). Quando a noite acaba, quem não agiu fica sem ação.

## Bom saber

- No plano grátis do Render o servidor dorme depois de uns 15 minutos sem uso. A primeira pessoa a abrir pode esperar até 1 minuto.
- As salas ficam na memória: se o servidor dormir ou reiniciar, a sala some e é só criar outra.
- Testar no computador: `node server.js` e abrir http://localhost:3000
