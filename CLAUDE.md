# De Olho nos Trilhos

Projeto do Douglas: página estática (GitHub Pages) com a situação dos trens e do metrô de SP e o histórico de falhas por operadora.

- A rotina diária do agente está em `docs/ROTINA_DIARIA.md`. Siga-a exatamente quando a tarefa for "rodar o boletim".
- Antes de qualquer commit em `data/`, rode `python scripts/validar.py`.
- O coletor (`.github/workflows/coletar.yml`) faz commits a cada 30 min: sempre `git pull --rebase` antes de `git push`.
- Textos em português do Brasil. Nunca copie trechos de notícias: descreva com suas palavras e cite o link.
- Só biblioteca padrão do Python; a página é HTML/CSS/JS puro, sem build.
- Ao mudar `assets/app.js` ou `assets/style.css`, troque o `?v=` nas referências do `index.html` para o navegador não misturar versões antigas e novas.
