# De Olho nos Trilhos

Situação dos trens e do metrô de São Paulo e o histórico de falhas de cada operadora, estatal ou privada.

**Página:** https://douugr.dev.br/de-olho-nos-trilhos/

## Como funciona

| Parte | Quando roda | O que faz |
| --- | --- | --- |
| Coletor (`scripts/coletar.py`, GitHub Actions) | a cada ~30 min | Lê o status oficial das linhas e o feed de notícias; grava `data/status/` e `data/feed/` |
| Agente diário (Claude, tarefa agendada) | ~07:30 (Brasília) | Junta o registro automático, o feed e a imprensa; registra as ocorrências com fonte e publica o boletim do dia. Instruções em [`docs/ROTINA_DIARIA.md`](docs/ROTINA_DIARIA.md) |
| Página (`index.html`, GitHub Pages) | sempre | Mostra o status, o boletim, as ocorrências e as comparações entre operadoras |

## Fontes

Lidas pelo coletor nesta ordem; a primeira que traz a linha vence, e as discordâncias ficam em `divergencias` no `data/status/atual.json`.

| Fonte | Linhas | Observação |
| --- | --- | --- |
| [Direto do Metrô](https://www.metro.sp.gov.br/pt_BR/sua-viagem/direto-metro/) | 1, 2, 3, 4, 5, 15, 17 | Página oficial do Metrô |
| [TIC Trens](https://www.tictrens.com.br/) | 7 | Site da concessionária |
| [ARTESP – status das linhas](https://ccm.artesp.sp.gov.br/metroferroviario/status-linhas/) | 4, 5, 6, 8, 9, 11, 12, 13 | Página pública da agência reguladora (a API exige chave, e as vagas estão esgotadas) |
| [ViaMobilidade](https://www.viamobilidade.com.br/) | várias | Raspagem do site, só como reserva |
| [Diário dos Trilhos](https://diariodostrilhos.com/) (RSS) | todas | Notícias; ajudam o agente diário a achar causas |

A Linha 10 (CPTM) ainda não tem fonte automática de status; ela aparece pelo feed de notícias e pelo boletim diário. O X/Twitter (ex.: @DiariodaCPTM) não é lido porque a API é paga.

## Dados

A lista completa de fontes (coletor, agente diário e levantamentos) fica em `data/fontes.json` e é exibida na aba Sobre.


| Arquivo | Conteúdo |
| --- | --- |
| `data/linhas.json` | Linhas, operadora atual, estatal ou privada, cor |
| `data/referencias.json` | Operadora de cada linha por período; levantamento TV Globo 2026; antes e depois das concessões |
| `data/ocorrencias.json` | Uma ocorrência por falha, com data, linhas, tipo, gravidade, descrição e fonte |
| `data/boletins/` | Boletim diário (`ultimo.json` = o mais recente) |
| `data/status/atual.json` | Última leitura automática |
| `data/status/eventos.jsonl` | Cada mudança de status registrada pelo coletor |
| `data/feed/noticias.json` | Últimas notícias do feed, com as linhas citadas |

## Metodologia

- **Operadora na data:** cada falha é atribuída à operadora que estava na linha naquele dia. As linhas 11, 12 e 13 foram da CPTM na maior parte de 2026.
- **Antes e depois da concessão:** média mensal de falhas no último período da CPTM e no primeiro da concessionária. Linhas 8 e 9: jan/2021–jan/2022 contra jan/2022–jan/2023 (TV Globo). Linha 7: 1º semestre de 2025 contra 1º semestre de 2026 (TV Globo). Linhas 11 e 12: estimativa frágil com cerca de 15 dias de operação da Trivia.
- **Ocorrências anteriores a 07/12/2026:** seleção dos casos de maior repercussão, não a lista completa. A partir dessa data, o registro é diário.
- **Horas fora do normal:** só para linhas com status automático; soma o tempo entre uma leitura "alterada" ou "paralisada" e a próxima leitura diferente.
- Nenhuma contagem é ponderada por passageiros ou extensão da linha.

## Rodar localmente

```bash
python3 scripts/coletar.py      # precisa de internet
python3 scripts/validar.py
python3 -m http.server 8000     # abra http://localhost:8000
```
