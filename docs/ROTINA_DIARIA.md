# Rotina diária do agente (≈ 07:30, horário de Brasília)

Este arquivo é a instrução completa para a tarefa agendada do Claude. Siga na ordem.

## 1. Preparar

1. Atualize o repositório (`git pull`) na branch `main`.
2. Defina `HOJE` (data de hoje em São Paulo) e `ONTEM`.
3. Leia `data/linhas.json`, `data/referencias.json` (operadora de cada linha por período), `data/ocorrencias.json` e `data/meta.json`.

## 2. Juntar o que aconteceu de ONTEM 00:00 até agora

Use todas estas fontes e cruze as informações:

1. **Registro automático** — `data/status/eventos.jsonl`: mudanças de status lidas pelo GitHub Actions (todas as linhas com fonte ativa; veja o campo `fonte` e as `divergencias` em `data/status/atual.json`). Junte eventos seguidos fora do normal numa única ocorrência, com início e fim.
2. **Feed** — `data/feed/noticias.json`: itens do Diário dos Trilhos com `possivel_falha: true` no período. Abra o link quando precisar de detalhes.
3. **Busca na web** — pesquise as falhas de ONTEM e de HOJE em todas as linhas, cobrindo trens (7 a 13) e metrô (1 a 6, 15 e 17). Use as fontes do grupo `agente` em `data/fontes.json`. Se precisar usar uma fonte que não está lá, acrescente-a nesse grupo (nome, url e detalhe) e atualize `atualizado_em`: a aba Sobre lista exatamente esse arquivo.

Não conte como falha: obras e manutenções programadas avisadas com antecedência, operação especial de eventos e encerramento normal do horário.

## 3. Registrar em `data/ocorrencias.json`

Para cada falha nova (confira antes se já existe a mesma data + linha + causa), acrescente:

```json
{
  "id": "AAAA-MM-DD-l9-sinalizacao",
  "data": "AAAA-MM-DD",
  "inicio": "HH:MM",
  "fim": "HH:MM",
  "linhas": ["9"],
  "tipo": "sinalizacao | energia | trem | via | descarrilamento | clima | externa | incendio | outros",
  "gravidade": "baixa | media | alta",
  "descricao": "Uma frase curta e objetiva, com o trecho afetado.",
  "fonte": {"titulo": "Nome do site", "url": "https://..."},
  "origem": "agente"
}
```

- `inicio` e `fim` só quando a fonte informa. `fim` também pode vir do registro automático.
- `gravidade`: **alta** = linha ou trecho paralisado, passageiros nos trilhos, descarrilamento, fogo ou mais de 2 h de impacto; **media** = velocidade reduzida, via única ou Paese por menos de 2 h; **baixa** = menos de 30 min.
- Uma falha que atinge várias linhas vira uma ocorrência só, com todas as linhas em `linhas`.
- Escreva com suas palavras; nunca copie parágrafos das notícias.
- Toda ocorrência precisa de uma fonte com link. Sem fonte confiável, não registre.

## 3b. Atualizar `periodos_2026` em `data/referencias.json`

Nas linhas da Trivia Trens (11, 12 e 13), as linhas com `"operadora": "Trivia Trens"` somam os dias de operação da concessionária:

- `falhas`: some as ocorrências novas daquela linha registradas no passo 3 (a mesma falha pode contar em mais de uma linha).
- `dias`: some 1 por dia que passou desde a última atualização.
- `periodo`: atualize a data final (ex.: `21–23/07 e 26/11–08/12`).
- Quando passar de 60 dias, troque `estimativa` para `false`.

## 4. Escrever o boletim

Crie `data/boletins/HOJE.json` e copie o mesmo conteúdo para `data/boletins/ultimo.json`:

```json
{
  "data": "HOJE",
  "gerado_em": "AAAA-MM-DDTHH:MM-03:00",
  "hora_corte": "7h30",
  "resumo": "Duas frases: o principal de ontem e da manhã, citando operadoras.",
  "ontem_data": "ONTEM",
  "ontem": [{"linhas": ["9"], "operadora": "ViaMobilidade", "descricao": "...", "fonte": {"titulo": "...", "url": "..."}}],
  "manha": []
}
```

Use a operadora **da data da falha** (ver `operadoras_por_periodo` em `data/referencias.json`). Atualize `ultimo_boletim` em `data/meta.json`.

## 5. Conferir e publicar

1. Rode `python scripts/validar.py`. Corrija até sair sem erros.
2. Faça commit só de `data/ocorrencias.json`, `data/referencias.json`, `data/fontes.json`, `data/boletins/` e `data/meta.json`, com a mensagem `boletim: DD/MM`.
3. `git pull --rebase` (o coletor também faz commits) e `git push origin main`. Se houver conflito, mantenha as duas versões dos arquivos de status e refaça o push.

## 6. Avisar

Encerre com uma mensagem curta ao Douglas: quantas falhas ontem e quantas na manhã, a mais grave e o link da página. Se alguma fonte do coletor aparece em `erros` no `data/status/atual.json` há mais de um dia, avise também.
