// De Olho nos Trilhos: página estática que lê os dados JSON do repositório.
(() => {
  "use strict";

  const REPO_RAW = "https://raw.githubusercontent.com/douugr/de-olho-nos-trilhos/main/";
  const local = !location.hostname.endsWith("github.io") && !location.hostname.endsWith("douugr.dev.br");
  const NIVEL_TEXTO = {
    normal: "Normal", alterada: "Operação alterada", paralisada: "Paralisada", encerrada: "Operação encerrada",
    informativo: "Operação especial", desconhecido: "Status não reconhecido", sem_fonte: "Sem leitura automática",
  };
  const TIPO_TEXTO = {
    sinalizacao: "sinalização", energia: "energia", trem: "trem", via: "via", descarrilamento: "descarrilamento",
    clima: "chuva", externa: "causa externa", incendio: "incêndio", outros: "outros",
  };
  const REDES = [
    { titulo: "Trens metropolitanos", filtro: (l) => l.rede === "trem" },
    { titulo: "Metrô estatal", filtro: (l) => l.rede === "metro" && l.tipo === "estatal" },
    { titulo: "Metrô privado", filtro: (l) => l.rede === "metro" && l.tipo === "privada" },
  ];

  const $ = (sel) => document.querySelector(sel);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = (v, casas = 1) => v.toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
  const dataBR = (iso) => { const [a, m, d] = iso.slice(0, 10).split("-"); return `${d}/${m}/${a}`; };
  const horaBR = (iso) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

  async function obter(caminho, texto = false) {
    const urls = local ? [caminho] : [REPO_RAW + caminho + "?t=" + Math.floor(Date.now() / 60000), caminho];
    for (const url of urls) {
      try {
        const r = await fetch(url, { cache: "no-store" });
        if (r.ok) return texto ? r.text() : r.json();
      } catch (_) { /* tenta a próxima */ }
    }
    return null;
  }

  function operadoraEm(linha, dataISO, refs) {
    const periodos = refs?.operadoras_por_periodo?.[linha.id];
    if (periodos) {
      for (const p of periodos) {
        if ((!p.desde || dataISO >= p.desde) && (!p.ate || dataISO <= p.ate)) return { operadora: p.operadora, tipo: p.tipo };
      }
    }
    return { operadora: linha.operadora, tipo: linha.tipo };
  }

  // ---------- Boletim ----------
  function renderBoletim(b) {
    if (!b) return;
    const item = (o) => `<li><strong>Linha ${esc(o.linhas.join(", "))}</strong> (${esc(o.operadora || "")}): ${esc(o.descricao)}${o.fonte ? ` <a href="${esc(o.fonte.url)}">fonte</a>` : ""}</li>`;
    const secao = (titulo, lista, vazio) => `<h4>${titulo}</h4>${lista?.length ? `<ul>${lista.map(item).join("")}</ul>` : `<p class="nota">${vazio}</p>`}`;
    $("#boletim-conteudo").innerHTML =
      `<p>${esc(b.resumo)}</p>` +
      secao(`Ontem (${dataBR(b.ontem_data)})`, b.ontem, "Nenhuma falha registrada.") +
      secao(`Hoje até ${esc(b.hora_corte || "7h30")}`, b.manha, "Nenhuma falha registrada até agora.") +
      `<p class="nota">Gerado em ${horaBR(b.gerado_em)}.</p>`;
    $("#boletim").hidden = false;
  }

  // ---------- Agora ----------
  function renderAgora(linhas, atual, noticias) {
    const agoraMs = Date.now();
    const recentes = (noticias || []).filter((n) => n.possivel_falha && n.publicado && agoraMs - new Date(n.publicado) < 6 * 3600e3);
    $("#verificado").textContent = atual?.verificado_em ? `Última leitura automática: ${horaBR(atual.verificado_em)}` : "Aguardando a primeira leitura automática.";
    $("#agora").innerHTML = REDES.map((rede) => {
      const cards = linhas.filter(rede.filtro).map((l) => {
        const st = atual?.linhas?.[l.id] || { nivel: "sem_fonte" };
        const noticia = recentes.find((n) => n.linhas.includes(l.id));
        const rotulo = st.status && st.nivel !== "sem_fonte" ? st.status : NIVEL_TEXTO[st.nivel] || st.nivel;
        return `<div class="card" style="--cor:${esc(l.cor)}">
          <div class="nome">${esc(l.id)} · ${esc(l.nome)}</div>
          <div class="op">${esc(l.operadora)} · ${l.tipo === "estatal" ? "estatal" : "privada"}</div>
          <span class="badge ${esc(st.nivel)}">${esc(rotulo)}</span>
          ${st.descricao && st.nivel !== "normal" ? `<div class="noticia">${esc(st.descricao)}</div>` : ""}
          ${st.fonte ? `<div class="op">fonte: ${esc(st.fonte)}${st.desatualizado ? " (fora do ar; última leitura)" : ""}</div>` : ""}
          ${noticia ? `<div class="noticia">Notícia recente: <a href="${esc(noticia.link)}">${esc(noticia.titulo)}</a></div>` : ""}
        </div>`;
      }).join("");
      return `<div class="grupo"><p class="grupo-titulo">${rede.titulo}</p><div class="cards">${cards}</div></div>`;
    }).join("");
  }

  // ---------- Ocorrências ----------
  function prepararOcorrencias(ocorrencias, linhasPorId, refs) {
    return ocorrencias
      .map((o) => {
        const ops = o.linhas.map((id) => linhasPorId[id] && operadoraEm(linhasPorId[id], o.data, refs)).filter(Boolean);
        return { ...o, ops, tipos: [...new Set(ops.map((x) => x.tipo))] };
      })
      .sort((a, b) => (b.data + (b.inicio || "")).localeCompare(a.data + (a.inicio || "")));
  }

  function renderOcorrencias(lista, linhasPorId) {
    let tipo = "todas", linha = "", limite = 15;
    const sel = $("#filtro-linha");
    Object.values(linhasPorId).forEach((l) => sel.insertAdjacentHTML("beforeend", `<option value="${esc(l.id)}">Linha ${esc(l.id)}-${esc(l.nome)}</option>`));
    const desenhar = () => {
      const filtradas = lista.filter((o) => (tipo === "todas" || o.tipos.includes(tipo)) && (!linha || o.linhas.includes(linha)));
      $("#ocorrencias").innerHTML = filtradas.slice(0, limite).map((o) => {
        const pills = o.linhas.map((id) => `<span class="pill" style="--cor:${esc(linhasPorId[id]?.cor)}">${esc(id)}</span>`).join("");
        const ops = [...new Set(o.ops.map((x) => x.operadora))].join(", ");
        return `<li><div class="quando">${dataBR(o.data)}${o.inicio ? `<br>${esc(o.inicio)}` : ""}</div><div>
          <div class="tags">${pills}<span class="pill tipo">${esc(TIPO_TEXTO[o.tipo] || o.tipo)}</span>${o.gravidade === "alta" ? '<span class="pill alta">grave</span>' : ""}</div>
          <div>${esc(o.descricao)}</div>
          <div class="fonte">${esc(ops)}${o.fonte ? ` · <a href="${esc(o.fonte.url)}">${esc(o.fonte.titulo)}</a>` : ""}</div></div></li>`;
      }).join("") || '<li><div></div><div class="nota">Nenhuma ocorrência com esse filtro.</div></li>';
      $("#mais").hidden = filtradas.length <= limite;
    };
    document.querySelectorAll(".chip").forEach((b) => b.addEventListener("click", () => {
      document.querySelectorAll(".chip").forEach((x) => x.classList.toggle("ativo", x === b));
      tipo = b.dataset.tipo; limite = 15; desenhar();
    }));
    sel.addEventListener("change", () => { linha = sel.value; limite = 15; desenhar(); });
    $("#mais").addEventListener("click", () => { limite += 30; desenhar(); });
    desenhar();
  }

  // ---------- Gráficos ----------
  function graficoConcessao(ad) {
    if (!ad) return;
    const rows = ad.linhas.map((r) => ({ ...r, a: r.antes / r.meses_antes, d: r.depois / r.meses_depois }));
    const vmax = Math.max(...rows.map((r) => r.d)) * 1.1;
    const W = 760, x0 = 220, x1 = 720, sx = (v) => x0 + (v / vmax) * (x1 - x0), yr = (i) => 70 + i * 74, H = 70 + rows.length * 74 + 20;
    const linhas = rows.map((r, i) => {
      const y = yr(i);
      return `<g>
        <text x="0" y="${y - 4}" font-size="14">${esc(r.rotulo)}</text>
        <text x="0" y="${y + 13}" class="suave">${esc(r.operadora)}</text>
        <text x="0" y="${y + 31}" font-weight="600" style="fill:var(--acento)">×${num(r.d / r.a)} após a concessão</text>
        <line x1="${sx(r.a)}" x2="${sx(r.d) - (r.estimativa ? 8 : 0)}" y1="${y}" y2="${y}" stroke="var(--cinza)" stroke-width="3" ${r.estimativa ? 'stroke-dasharray="5 4"' : ""}/>
        <circle cx="${sx(r.a)}" cy="${y}" r="7" fill="var(--cinza)"><title>${esc(r.periodo_antes)}: ${r.antes} falhas em ${num(r.meses_antes)} meses</title></circle>
        <text x="${sx(r.a)}" y="${y + 24}" text-anchor="middle" class="suave">${num(r.a)}</text>
        <circle cx="${sx(r.d)}" cy="${y}" r="8" fill="${r.estimativa ? "none" : "var(--acento)"}" stroke="var(--acento)" stroke-width="2.5"><title>${esc(r.periodo_depois)}: ${r.depois} falhas em ${num(r.meses_depois)} meses</title></circle>
        <text x="${sx(r.d)}" y="${y - 14}" text-anchor="middle" font-weight="600">${num(r.d)}</text>
        ${r.estimativa ? `<text x="${sx(r.d) + 4}" y="${y + 26}" text-anchor="end" class="suave">estimativa: poucos dias de operação</text>` : ""}
      </g>`;
    }).join("");
    $("#grafico-concessao").innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Média mensal de falhas antes e depois da concessão">
      <circle cx="6" cy="16" r="6" fill="var(--cinza)"/><text x="18" y="20" class="suave">Último período da CPTM</text>
      <circle cx="200" cy="16" r="6" fill="var(--acento)"/><text x="212" y="20" class="suave">Primeiro período da concessionária (falhas por mês)</text>
      ${linhas}</svg>`;
  }

  function grafico2026(g, linhasPorId) {
    if (!g) return;
    const rows = g.por_linha;
    const vmax = Math.max(...rows.map((r) => r.falhas));
    const W = 760, x0 = 250, x1 = 700, bh = 22, gap = 12, H = 30 + rows.length * (bh + gap);
    const barras = rows.map((r, i) => {
      const l = linhasPorId[r.linha], y = 30 + i * (bh + gap), w = ((x1 - x0) * r.falhas) / vmax;
      const privada = /ViaMobilidade|TIC/.test(r.operadora_no_ano);
      return `<g>
        <rect x="0" y="${y + 4}" width="6" height="${bh - 8}" fill="${esc(l?.cor)}"/>
        <text x="12" y="${y + 11}">Linha ${esc(r.linha)}-${esc(l?.nome)}</text>
        <text x="12" y="${y + 25}" class="suave" font-size="11">${esc(r.operadora_no_ano)}</text>
        <rect x="${x0}" y="${y}" width="${w}" height="${bh}" rx="3" fill="${privada ? "var(--acento)" : "var(--cinza)"}"><title>${r.falhas} falhas</title></rect>
        <text x="${x0 + w + 6}" y="${y + 15}" font-weight="600">${r.falhas}</text>
      </g>`;
    }).join("");
    $("#grafico-2026").innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Falhas em 2026 por linha">
      <text x="0" y="14" class="suave">Azul: operada por concessionária o ano todo · cinza: CPTM o ano todo ou na maior parte dele</text>${barras}</svg>
      <p class="nota">${esc(g.descricao)} Fonte: <a href="${esc(g.fonte.url)}">${esc(g.fonte.titulo)}</a>.</p>`;
  }

  // ---------- Monitoramento ----------
  function horasForaDoNormal(eventosTxt) {
    const porLinha = {};
    (eventosTxt || "").split("\n").filter(Boolean).forEach((s) => {
      try { const e = JSON.parse(s); (porLinha[e.linha] ||= []).push(e); } catch (_) { /* linha inválida */ }
    });
    const horas = {};
    for (const [id, evs] of Object.entries(porLinha)) {
      evs.sort((a, b) => a.ts.localeCompare(b.ts));
      horas[id] = evs.reduce((soma, e, i) => {
        if (e.para !== "alterada" && e.para !== "paralisada") return soma;
        const fim = i + 1 < evs.length ? new Date(evs[i + 1].ts) : new Date();
        return soma + (fim - new Date(e.ts)) / 3600e3;
      }, 0);
    }
    return horas;
  }

  function renderMonitoramento(linhas, lista, eventosTxt, meta) {
    const inicio = meta?.inicio_monitoramento || "2026-12-07";
    const dias = Math.max(1, (Date.now() - new Date(inicio + "T00:00:00-03:00")) / 864e5);
    const horas = horasForaDoNormal(eventosTxt);
    const contagem = {};
    lista.filter((o) => o.data >= inicio)
      .forEach((o) => o.linhas.forEach((id) => { contagem[id] = (contagem[id] || 0) + 1; }));
    const porTipo = { estatal: { linhas: 0, falhas: 0 }, privada: { linhas: 0, falhas: 0 } };
    const corpo = linhas.map((l) => {
      porTipo[l.tipo].linhas++; porTipo[l.tipo].falhas += contagem[l.id] || 0;
      const h = horas[l.id];
      return `<tr><td>${esc(l.id)}-${esc(l.nome)}</td><td>${esc(l.operadora)}</td><td>${l.tipo}</td>
        <td class="num">${contagem[l.id] || 0}</td><td class="num">${h === undefined ? "—" : num(h)}</td></tr>`;
    }).join("");
    const media = (t) => porTipo[t].linhas ? num((porTipo[t].falhas / porTipo[t].linhas) * (30 / dias)) : "—";
    const resumo = dias >= 7
      ? `Média de ocorrências por linha a cada 30 dias: <strong>estatais ${media("estatal")}</strong> · <strong>privadas ${media("privada")}</strong>.`
      : "A média por linha aparece depois de 7 dias de registro.";
    $("#monitoramento").innerHTML = `<p class="nota">Desde ${dataBR(inicio)} (${Math.max(1, Math.floor(dias))} ${dias < 2 ? "dia" : "dias"}). ${resumo} Horas fora do normal só existem para linhas com leitura automática.</p>
      <div style="overflow-x:auto"><table class="tabela"><thead><tr><th>Linha</th><th>Operadora</th><th>Tipo</th><th>Ocorrências</th><th>Horas fora do normal</th></tr></thead><tbody>${corpo}</tbody></table></div>`;
  }

  // ---------- Início ----------
  async function iniciar() {
    const [linhas, ocorrencias, refs, atual, noticias, eventos, boletim, meta] = await Promise.all([
      obter("data/linhas.json"), obter("data/ocorrencias.json"), obter("data/referencias.json"),
      obter("data/status/atual.json"), obter("data/feed/noticias.json"), obter("data/status/eventos.jsonl", true),
      obter("data/boletins/ultimo.json"), obter("data/meta.json"),
    ]);
    if (!linhas) { $("#verificado").textContent = "Não foi possível carregar os dados."; return; }
    const linhasPorId = Object.fromEntries(linhas.map((l) => [l.id, l]));
    const lista = prepararOcorrencias(ocorrencias || [], linhasPorId, refs);
    renderBoletim(boletim);
    renderAgora(linhas, atual, noticias);
    renderOcorrencias(lista, linhasPorId);
    graficoConcessao(refs?.antes_depois);
    grafico2026(refs?.globo_2026, linhasPorId);
    renderMonitoramento(linhas, lista, eventos, meta);
  }
  iniciar();
})();
