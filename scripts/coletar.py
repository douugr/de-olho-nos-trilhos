#!/usr/bin/env python3
"""Coletor do De Olho nos Trilhos.

Roda no GitHub Actions a cada ~30 min. Só usa a biblioteca padrão.

- Lê a situação das linhas em várias fontes, por ordem de prioridade: Direto do Metrô,
  TIC Trens, página pública da ARTESP, backend do app Próximo Trem e site da ViaMobilidade.
  A primeira fonte que traz a linha vence; discordâncias ficam em "divergencias".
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
FONTE_ARTESP = "https://ccm.artesp.sp.gov.br/metroferroviario/status-linhas/"
# Dois endereços do mesmo backend do app Próximo Trem; tenta um e depois o outro.
FONTES_PROXIMO_TREM = (
    "https://fde-proximotrem-prd-hhbqdtdzdyhtgxhr.a01.azurefd.net/api/v1/lines",
    "https://apim-proximotrem-prd-brazilsouth-001.azure-api.net/api/v1/lines",
)
FONTE_VIAMOBILIDADE = "https://www.viamobilidade.com.br/"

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
    if any(p in s for p in ("reduzid", "parcial", "intervalo", "lentid", "alterad", "restri", "via unica", "falha",
                            "impacto", "ocorrencia", "paese")):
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


def ler_artesp() -> dict[str, dict]:
    """Página pública de status da ARTESP (concessionárias fiscalizadas: linhas 4 a 9)."""
    texto = texto_puro(baixar(FONTE_ARTESP))
    cabecalhos = list(re.finditer(r"Linha\s+(\d{1,2})\s*-\s*[A-Za-zÀ-ÿ]+", texto))
    resultado = {}
    for i, m in enumerate(cabecalhos):
        lid = m.group(1)
        if lid not in VALIDAS or lid in resultado:
            continue
        fim = cabecalhos[i + 1].start() if i + 1 < len(cabecalhos) else len(texto)
        bloco = texto[m.end():fim]
        sit = re.search(r"Situa[çc][ãa]o:\s*(.+?)(?:\s{2,}|$)", bloco)
        st = STATUS_RE.search(bloco)
        status = (st.group(1) if st else (sit.group(1) if sit else "")).strip()[:80]
        desde = re.search(r"Situa[çc][ãa]o desde\s+(\d{2}/\d{2}\s+\d{2}:\d{2})", bloco)
        detalhe = sit.group(1).strip()[:300] if sit and sit.group(1).strip() != status else None
        if status:
            resultado[lid] = {"status": status, "nivel": classificar(status), "fonte": "ARTESP",
                              "descricao": detalhe, "desde_fonte": desde.group(1) if desde else None}
    if not resultado:
        raise ValueError("nenhuma linha encontrada na página da ARTESP")
    return resultado


def ler_proximo_trem() -> dict[str, dict]:
    """Backend do app oficial 'Próximo Trem' (não documentado; cobre as 15 linhas)."""
    falhas = []
    dados = {}
    for url in FONTES_PROXIMO_TREM:
        try:
            dados = json.loads(baixar(url, timeout=40))
            break
        except Exception as e:  # noqa: BLE001
            falhas.append(f"{url.split('/')[2]}: {type(e).__name__}: {e}")
    else:
        raise ConnectionError("; ".join(falhas))
    resultado = {}
    for item in dados.get("Data") or dados.get("data") or []:
        lid = str(item.get("Code") or item.get("code") or "").strip()
        status = str(item.get("StatusLabel") or item.get("statusLabel") or "").strip()
        if lid in VALIDAS and status:
            desc = str(item.get("Description") or "").strip()
            resultado[lid] = {"status": status, "nivel": classificar(status), "fonte": "Próximo Trem",
                              "descricao": desc[:300] if desc and desc != status else None}
    if not resultado:
        raise ValueError("resposta do Próximo Trem sem linhas")
    return resultado


def ler_viamobilidade() -> dict[str, dict]:
    """Raspagem do site da ViaMobilidade/Motiva (reserva)."""
    pagina = baixar(FONTE_VIAMOBILIDADE)
    resultado = {}
    for m in re.finditer(r'<li[^>]*class="[^"]*\bline-(\d{1,2})\b[^"]*"[^>]*>(.*?)</li>', pagina, re.S | re.I):
        lid, bloco = m.group(1), m.group(2)
        st = re.search(r'class="[^"]*\bstatus\b[^"]*"[^>]*>(.*?)</', bloco, re.S | re.I)
        status = texto_puro(st.group(1)) if st else ""
        desc = re.search(r"<p[^>]*>(.*?)</p>", bloco, re.S | re.I)
        if lid in VALIDAS and status:
            d = texto_puro(desc.group(1)) if desc else ""
            resultado[lid] = {"status": status[:80], "nivel": classificar(status), "fonte": "ViaMobilidade",
                              "descricao": d[:300] or None}
    if not resultado:
        raise ValueError("blocos line-N não encontrados no site da ViaMobilidade (HTML mudou?)")
    return resultado


# Ordem de prioridade: a primeira fonte que trouxer a linha vence; as outras servem de conferência.
FONTES = (
    ("Direto do Metrô", lambda: ler_metro()),
    ("TIC Trens", lambda: ler_tic()),
    ("ARTESP", lambda: ler_artesp()),
    ("Próximo Trem", lambda: ler_proximo_trem()),
    ("ViaMobilidade", lambda: ler_viamobilidade()),
)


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
    conferencia: dict[str, list] = {}
    erros = {}
    for nome, func in FONTES:
        try:
            for lid, leitura in func().items():
                conferencia.setdefault(lid, []).append({"fonte": nome, "nivel": leitura["nivel"], "status": leitura["status"]})
                leituras.setdefault(lid, leitura)
        except Exception as e:  # noqa: BLE001 - uma fonte nunca derruba as outras
            erros[nome] = f"{type(e).__name__}: {e}"[:300]
    divergencias = {lid: lst for lid, lst in conferencia.items()
                    if len({x["nivel"] for x in lst if x["nivel"] != "desconhecido"}) > 1}

    atual_linhas = {}
    eventos = []
    for l in linhas:
        lid = l["id"]
        leitura = leituras.get(lid)
        prev = ant_linhas.get(lid, {})
        if leitura is None:
            if prev.get("nivel") not in (None, "sem_fonte"):
                atual_linhas[lid] = {**prev, "desatualizado": True}  # fonte fora do ar: mantém a última leitura
            else:
                atual_linhas[lid] = {"status": None, "nivel": "sem_fonte", "fonte": None, "desde": None}
            continue
        mudou = prev.get("nivel") != leitura["nivel"]
        desde = momento if mudou else prev.get("desde") or momento
        atual_linhas[lid] = {**leitura, "desde": desde}
        if mudou:
            eventos.append({"ts": momento, "linha": lid, "de": prev.get("nivel"), "para": leitura["nivel"],
                            "status": leitura["status"], "descricao": leitura.get("descricao"),
                            "fonte": leitura["fonte"]})

    estado = {"verificado_em": momento, "linhas": atual_linhas, "erros": erros, "divergencias": divergencias}
    salvar(DADOS / "status" / "atual.json", estado)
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
        salvar(DADOS / "status" / "atual.json", estado)

    print(f"{momento}: {len(leituras)} linhas lidas, {len(eventos)} mudanças, erros: {list(erros) or 'nenhum'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
