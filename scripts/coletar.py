#!/usr/bin/env python3
"""Coletor do De Olho nos Trilhos.

Roda no GitHub Actions a cada ~30 min. Só usa a biblioteca padrão.

- Lê a situação das linhas nas fontes oficiais que publicam status em texto.
- Lê o feed RSS do Diário dos Trilhos (notícias de trens e metrô).
- Grava data/status/atual.json, acrescenta mudanças de status em
  data/status/eventos.jsonl e guarda as notícias em data/feed/noticias.json.

Cada fonte é independente: se uma falhar, as outras seguem e o erro fica
registrado em atual.json, sem derrubar a execução.
"""
from __future__ import annotations

import html
import json
import re
import sys
import unicodedata
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
DADOS = RAIZ / "data"
BRT = timezone(timedelta(hours=-3))
UA = "Mozilla/5.0 (compatible; DeOlhoNosTrilhos/1.0; +https://github.com/douugr/de-olho-nos-trilhos)"

FONTE_METRO = "https://www.metro.sp.gov.br/wp-content/themes/metrosp/direto-metro.php?embed=1"
FONTE_TIC = "https://www.tictrens.com.br/"
FONTE_FEED = "https://diariodostrilhos.com/feed/"

# Nome da linha como aparece no Direto do Metrô -> id
NOMES_METRO = {"Azul": "1", "Verde": "2", "Vermelha": "3", "Amarela": "4",
               "Lilás": "5", "Laranja": "6", "Prata": "15", "Ouro": "17"}

PALAVRAS_FALHA = re.compile(
    r"falha|problema|paralis|interromp|descarril|lentid|velocidade reduzida|"
    r"maiores intervalos|alagamento|queda de|fuma[cç]a|inc[eê]ndio|pane|"
    r"via [uú]nica|paese|nos trilhos|curto|panes?|atras", re.I)
PALAVRAS_PROGRAMADO = re.compile(r"obras|programad|manuten[cç][aã]o preventiva|opera[cç][aã]o especial|feriado", re.I)


def agora() -> datetime:
    return datetime.now(BRT)


def baixar(url: str, timeout: int = 25) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "pt-BR,pt;q=0.9"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        bruto = resp.read()
        charset = resp.headers.get_content_charset() or "utf-8"
    return bruto.decode(charset, errors="replace")


def texto_puro(conteudo: str) -> str:
    """Remove scripts, estilos e tags; devolve texto corrido com espaços simples."""
    conteudo = re.sub(r"(?is)<(script|style|noscript)[^>]*>.*?</\1>", " ", conteudo)
    conteudo = re.sub(r"(?s)<[^>]+>", " ", conteudo)
    conteudo = html.unescape(conteudo)
    return re.sub(r"\s+", " ", conteudo).strip()


def sem_acento(s: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn").lower()


def classificar(status: str) -> str:
    """Normaliza o texto oficial em um nível: normal, alterada, paralisada, encerrada, informativo, desconhecido."""
    s = sem_acento(status)
    if not s:
        return "desconhecido"
    if "paralis" in s or "interromp" in s:
        return "paralisada"
    if "encerrad" in s or "fechad" in s:
        return "encerrada"
    if "normal" in s:
        return "normal"
    if "transitori" in s or "especial" in s or "programad" in s:
        return "informativo"
    if any(p in s for p in ("reduzid", "parcial", "intervalo", "lentid", "alterad", "restri", "via unica", "falha")):
        return "alterada"
    return "desconhecido"


STATUS_RE = re.compile(
    r"(Opera[çc][ãa]o com [A-Za-zÀ-ÿ]+ [A-Za-zÀ-ÿ]+|Opera[çc][ãa]o [A-Za-zÀ-ÿ]+|Velocidade Reduzida|Paralisad[ao]|"
    r"Circula[çc][ãa]o [A-Za-zÀ-ÿ]+|Dados Indispon[íi]veis|Maiores Intervalos)", re.I)


def ler_metro() -> dict[str, dict]:
    texto = texto_puro(baixar(FONTE_METRO))
    posicoes = []
    for nome, lid in NOMES_METRO.items():
        m = re.search(rf"\b{re.escape(nome)}\b", texto)
        if m:
            posicoes.append((m.start(), m.end(), nome, lid))
    posicoes.sort()
    resultado = {}
    for i, (_, fim, nome, lid) in enumerate(posicoes):
        prox = posicoes[i + 1][0] if i + 1 < len(posicoes) else min(len(texto), fim + 120)
        trecho = texto[fim:prox]
        m = STATUS_RE.search(trecho)
        status = m.group(1).strip() if m else trecho.strip()[:60]
        resultado[lid] = {"status": status, "nivel": classificar(status), "fonte": "Direto do Metrô"}
    if not resultado:
        raise ValueError("nenhuma linha encontrada no Direto do Metrô")
    return resultado


def ler_tic() -> dict[str, dict]:
    texto = texto_puro(baixar(FONTE_TIC))
    m = re.search(r"Status linha 7\s*Rubi(.{0,120})", texto, re.I) or re.search(r"7\s*Rubi(.{0,80})", texto, re.I)
    if not m:
        raise ValueError("status da Linha 7 não encontrado no site da TIC Trens")
    s = STATUS_RE.search(m.group(1))
    status = s.group(1).strip() if s else m.group(1).strip()[:60]
    return {"7": {"status": status, "nivel": classificar(status), "fonte": "TIC Trens"}}


LINHA_RE = re.compile(r"Linha\s+(\d{1,2})\b|\b(\d{1,2})-(?:Azul|Verde|Vermelha|Amarela|Lil[aá]s|Laranja|Rubi|Diamante|"
                      r"Esmeralda|Turquesa|Coral|Safira|Jade|Prata|Ouro)", re.I)
NOME_PARA_ID = {"azul": "1", "verde": "2", "vermelha": "3", "amarela": "4", "lilas": "5", "laranja": "6",
                "rubi": "7", "diamante": "8", "esmeralda": "9", "turquesa": "10", "coral": "11",
                "safira": "12", "jade": "13", "prata": "15", "ouro": "17"}
VALIDAS = set(NOME_PARA_ID.values())


def linhas_citadas(texto: str) -> list[str]:
    ids = set()
    for m in LINHA_RE.finditer(texto):
        n = m.group(1) or m.group(2)
        if n in VALIDAS:
            ids.add(n)
    t = sem_acento(texto)
    for nome, lid in NOME_PARA_ID.items():
        if re.search(rf"linha\s+(?:\d{{1,2}}\s*-\s*)?{nome}\b", t):
            ids.add(lid)
    return sorted(ids, key=int)


def ler_feed() -> list[dict]:
    raiz = ET.fromstring(baixar(FONTE_FEED).encode("utf-8"))
    itens = []
    for it in raiz.iter("item"):
        titulo = (it.findtext("title") or "").strip()
        link = (it.findtext("link") or "").strip()
        guid = (it.findtext("guid") or link).strip()
        resumo = texto_puro(it.findtext("description") or "")
        resumo = re.sub(r"\s*The post .* appeared first on.*$|\s*O post .* apareceu primeiro em.*$", "", resumo)
        cats = [c.text.strip() for c in it.findall("category") if c.text]
        try:
            pub = parsedate_to_datetime(it.findtext("pubDate") or "").astimezone(BRT).isoformat(timespec="minutes")
        except (TypeError, ValueError):
            pub = None
        base = f"{titulo} {resumo}"
        itens.append({
            "guid": guid, "titulo": titulo, "link": link, "publicado": pub, "resumo": resumo[:400],
            "categorias": cats, "linhas": linhas_citadas(base + " " + " ".join(cats)),
            "possivel_falha": bool(PALAVRAS_FALHA.search(base)) and not PALAVRAS_PROGRAMADO.search(titulo),
        })
    return itens


def carregar(caminho: Path, padrao):
    try:
        return json.loads(caminho.read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return padrao


def salvar(caminho: Path, dados) -> None:
    caminho.parent.mkdir(parents=True, exist_ok=True)
    caminho.write_text(json.dumps(dados, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def main() -> int:
    momento = agora().isoformat(timespec="minutes")
    linhas = carregar(DADOS / "linhas.json", [])
    anterior = carregar(DADOS / "status" / "atual.json", {})
    ant_linhas = anterior.get("linhas", {})

    leituras: dict[str, dict] = {}
    erros = {}
    for nome, func in (("Direto do Metrô", ler_metro), ("TIC Trens", ler_tic)):
        try:
            leituras.update(func())
        except Exception as e:  # noqa: BLE001 - uma fonte nunca derruba as outras
            erros[nome] = f"{type(e).__name__}: {e}"[:300]

    atual_linhas = {}
    eventos = []
    for l in linhas:
        lid = l["id"]
        leitura = leituras.get(lid)
        if leitura is None:
            atual_linhas[lid] = {"status": None, "nivel": "sem_fonte", "fonte": None, "desde": None}
            continue
        prev = ant_linhas.get(lid, {})
        mudou = prev.get("nivel") != leitura["nivel"] or prev.get("status") != leitura["status"]
        desde = momento if mudou else prev.get("desde") or momento
        atual_linhas[lid] = {**leitura, "desde": desde}
        if mudou:
            eventos.append({"ts": momento, "linha": lid, "de": prev.get("nivel"), "para": leitura["nivel"],
                            "status": leitura["status"], "fonte": leitura["fonte"]})

    salvar(DADOS / "status" / "atual.json", {"verificado_em": momento, "linhas": atual_linhas, "erros": erros})
    if eventos:
        with (DADOS / "status" / "eventos.jsonl").open("a", encoding="utf-8") as f:
            for ev in eventos:
                f.write(json.dumps(ev, ensure_ascii=False) + "\n")

    try:
        novos = ler_feed()
        guardados = carregar(DADOS / "feed" / "noticias.json", [])
        por_guid = {n["guid"]: n for n in guardados}
        for n in novos:
            por_guid[n["guid"]] = {**por_guid.get(n["guid"], {}), **n}
        todas = sorted(por_guid.values(), key=lambda n: n.get("publicado") or "", reverse=True)[:400]
        salvar(DADOS / "feed" / "noticias.json", todas)
    except Exception as e:  # noqa: BLE001
        erros["Diário dos Trilhos (RSS)"] = f"{type(e).__name__}: {e}"[:300]
        salvar(DADOS / "status" / "atual.json", {"verificado_em": momento, "linhas": atual_linhas, "erros": erros})

    print(f"{momento}: {len(leituras)} linhas lidas, {len(eventos)} mudanças, erros: {list(erros) or 'nenhum'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
