# Sobra

App pessoal de gastos e metas de economia. PWA sem dependências nem etapa de build: funciona offline e guarda os dados só no aparelho.

- Testes: `npm test`
- Rodar localmente: `npm start` e abrir http://localhost:8080

## Instalar no celular

Os arquivos precisam estar em um endereço HTTPS (GitHub Pages, por exemplo). Depois, abra o endereço no celular:

- Android (Chrome): menu, "Instalar app" ou "Adicionar à tela inicial".
- iPhone (Safari): Compartilhar, "Adicionar à Tela de Início". Comece a lançar só depois de instalar: no iPhone o app instalado não enxerga os dados do Safari.

## Publicar uma mudança

Aumente `VERSION` em `sw.js` e envie para a branch `main`. Sem isso, os celulares continuam na versão antiga.

## Como os cálculos funcionam

- O mês vai do dia de recebimento (padrão: 10) até a véspera do próximo e leva o nome do mês em que começa.
- Contas com vencimento seguem o mês do calendário (02/12 é de dezembro). As do mês seguinte que vencem antes do pagamento aparecem também como aviso no mês atual.
- Sobra = renda fixa + extras − gastos fixos − outros gastos − guardado em metas.
- Renda e gastos fixos entram sozinhos todo mês. Mudanças valem do mês atual em diante.
- Gasto fixo marcado como previsão (ex.: mercado): os lançamentos da categoria abatem do previsto; só o excedente soma. Quando o mês fecha, conta só o que foi usado, e o resto entra na sobra. Durante o mês, o que não for usado pode ser direcionado.
- Parcelamento: item fixo com número de parcelas; termina sozinho na última.
- Fechamento: a sobra guardada pelo aviso do dia de recebimento entra na meta com a data do último dia do mês que fechou.
- Marcar uma conta como paga não muda a sobra: ela já foi descontada.
- Comparação: gastos lançados até o mesmo dia do mês anterior, a partir do primeiro mês registrado por inteiro.
- Previsão do fim do mês = sobra − média diária dos outros gastos × dias restantes.
- Meta final de renda = valor inicial + toda a renda desde o mês em que a meta foi criada.
