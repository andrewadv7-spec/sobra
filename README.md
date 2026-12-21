# Sobra

App pessoal de gastos e metas de economia. PWA sem dependências nem etapa de build: funciona offline e guarda os dados só no aparelho.

- Testes: `npm test`
- Rodar localmente: `npm start` e abrir http://localhost:8080

## Instalar no celular

Os arquivos precisam estar em um endereço HTTPS (GitHub Pages, por exemplo). Depois, abra o endereço no celular:

- Android (Chrome): menu, "Instalar app" ou "Adicionar à tela inicial".
- iPhone (Safari): Compartilhar, "Adicionar à Tela de Início". Comece a lançar só depois de instalar: no iPhone o app instalado não enxerga os dados do Safari.

## Como a previsão é calculada

Renda − gastos fixos − gastos variáveis − guardado em metas − (média diária dos variáveis × dias restantes).
Moradia, Contas, Assinaturas e Educação são fixos e ficam fora da média. Renda e fixos usam o maior valor entre o lançado e o previsto em Ajustes.
