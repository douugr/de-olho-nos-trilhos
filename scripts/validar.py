#!/usr/bin/env python3
"""Confere os arquivos de dados antes de cada commit do agente diário.

Uso: python scripts/validar.py   (sai com código 1 se encontrar erro)
"""
import json
import re
import sys
from pathlib import Path

DADOS = Path(__file__).resolve().parent.parent / "data"
TIPOS = {"sinalizacao", "energia", "trem", "via", "descarrilamento", "clima", "externa", "incendio", "outros"}
GRAVIDADES = {"baixa", "media", "alta"}
DATA_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
HORA_RE = re.compile(r"^\d{2}:\d{2}$")


def main() -> int:
    erros = []
    linhas = {l["id"] for l in json.loads((DADOS / "linhas.json").read_text(encoding="utf-8"))}
    ocorrencias = json.loads((DADOS / "ocorrencias.json").read_text(encoding="utf-8"))
    ids = set()
    for i, o in enumerate(ocorrencias):
        onde = f"ocorrencias[{i}] ({o.get('id', 'sem id')})"
        for campo in ("id", "data", "linhas", "tipo", "gravidade", "descricao", "fonte", "origem"):
            if campo not in o:
                erros.append(f"{onde}: falta o campo '{campo}'")
        if o.get("id") in ids:
            erros.append(f"{onde}: id repetido")
        ids.add(o.get("id"))
        if not DATA_RE.match(str(o.get("data", ""))):
            erros.append(f"{onde}: data fora do formato AAAA-MM-DD")
        for h in ("inicio", "fim"):
            if h in o and not HORA_RE.match(str(o[h])):
                erros.append(f"{onde}: {h} fora do formato HH:MM")
        if not o.get("linhas") or any(l not in linhas for l in o.get("linhas", [])):
            erros.append(f"{onde}: linhas inválidas {o.get('linhas')}")
        if o.get("tipo") not in TIPOS:
            erros.append(f"{onde}: tipo '{o.get('tipo')}' não está em {sorted(TIPOS)}")
        if o.get("gravidade") not in GRAVIDADES:
            erros.append(f"{onde}: gravidade inválida")
        fonte = o.get("fonte") or {}
        if not str(fonte.get("url", "")).startswith("http"):
            erros.append(f"{onde}: fonte sem URL")

    fontes = json.loads((DADOS / "fontes.json").read_text(encoding="utf-8"))
    for g in fontes.get("grupos", []):
        for f in g.get("fontes", []):
            if not str(f.get("url", "")).startswith("http") or not f.get("nome"):
                erros.append(f"fontes.json ({g.get('id')}): fonte sem nome ou URL: {f}")

    for arq in sorted((DADOS / "boletins").glob("*.json")):
        try:
            b = json.loads(arq.read_text(encoding="utf-8"))
            for campo in ("data", "gerado_em", "resumo", "ontem_data", "ontem", "manha"):
                if campo not in b:
                    erros.append(f"{arq.name}: falta o campo '{campo}'")
        except json.JSONDecodeError as e:
            erros.append(f"{arq.name}: JSON inválido ({e})")

    for e in erros:
        print("ERRO:", e)
    print(f"{len(ocorrencias)} ocorrências conferidas, {len(erros)} erro(s).")
    return 1 if erros else 0


if __name__ == "__main__":
    sys.exit(main())
