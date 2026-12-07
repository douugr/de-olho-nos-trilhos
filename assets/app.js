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

  const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
  const $ = (sel) => document.querySelector(sel);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // Cor do texto sobre a cor da linha (amarelo e cinza claro pedem texto escuro).
  const textoSobre = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(String(hex).slice(i, i + 2), 16) / 255);
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.6 ? "#1B2129" : "#FFFFFF";
  };
  const bala = (l, extra = "") => l ? `<span class="bala ${extra}" style="--cor:${esc(l.cor)};--txt:${textoSobre(l.cor)}" title="Linha ${esc(l.id)}-${esc(l.nome)}">${esc(l.id)}</span>` : "";
  const ICONE = {
    normal: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="9"/><path d="M5.5 10.3l3 3 6-6.3" fill="none" stroke="var(--fundo-icone)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    alterada: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 1.5l9 16H1z"/><path d="M10 7v4.6M10 14.2v.3" stroke="var(--fundo-icone)" stroke-width="2.2" stroke-linecap="round"/></svg>',
    paralisada: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6.3 1h7.4L19 6.3v7.4L13.7 19H6.3L1 13.7V6.3z"/><path d="M6.8 6.8l6.4 6.4M13.2 6.8l-6.4 6.4" stroke="var(--fundo-icone)" stroke-width="2.2" stroke-linecap="round"/></svg>',
    informativo: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="9"/><path d="M10 9v5M10 6v.3" stroke="var(--fundo-icone)" stroke-width="2.2" stroke-linecap="round"/></svg>',
    sem_fonte: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="3 3"/></svg>',
  };
  ICONE.encerrada = ICONE.informativo; ICONE.desconhecido = ICONE.sem_fonte;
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

  // ---------- Fontes ----------
  let URL_FONTE = {};
  let LINHAS = {};
  const linkFonte = (nome) => URL_FONTE[nome] ? `<a href="${esc(URL_FONTE[nome])}">${esc(nome)}</a>` : esc(nome);

  function renderFontes(f) {
    if (!f) return;
    f.grupos.find((g) => g.id === "status")?.fontes.forEach((x) => { URL_FONTE[x.nome] = x.url; });
    $("#lista-fontes").innerHTML = f.grupos.map((g) => `
      <section class="grupo-fontes"><h3>${esc(g.titulo)}</h3><p class="nota">${esc(g.como)}</p>
        <ul class="fontes-lista">${g.fontes.map((x) => `<li><a href="${esc(x.url)}">${esc(x.nome)}</a><span>${esc(x.detalhe)}</span></li>`).join("")}</ul>
      </section>`).join("") + `<p class="nota">Lista atualizada em ${dataBR(f.atualizado_em)}.</p>`;
  }

  // ---------- Abas ----------
  // As abas vêm do próprio HTML, para o script nunca ficar fora de sincronia com a página.
  const ABAS = [...document.querySelectorAll("section.aba")].map((el) => el.id.replace(/^aba-/, ""));
  function abrirAba() {
    const atual = ABAS.includes(location.hash.slice(1)) ? location.hash.slice(1) : "agora";
    ABAS.forEach((a) => { $(`#aba-${a}`).hidden = a !== atual; });
    document.querySelectorAll(".abas a").forEach((el) => {
      const sel = el.dataset.aba === atual;
      el.classList.toggle("ativa", sel);
      el.setAttribute("aria-selected", sel);
    });
    window.dispatchEvent(new Event("aba"));
  }
  window.addEventListener("hashchange", () => { abrirAba(); window.scrollTo({ top: 0 }); });

  // ---------- Boletim ----------
  function renderBoletim(b) {
    if (!b) { $("#boletim").hidden = true; $("#boletim-vazio").hidden = false; return; }
    const item = (o) => `<li><span class="balas">${o.linhas.map((id) => bala(LINHAS[id])).join("")}</span><div>${esc(o.descricao)}
      <span class="op">${esc(o.operadora || "")}${o.fonte ? `, <a href="${esc(o.fonte.url)}">${esc(o.fonte.titulo)}</a>` : ""}</span></div></li>`;
    const lista = (el, itens, vazio) => { $(el).innerHTML = itens?.length ? itens.map(item).join("") : `<li class="nota">${vazio}</li>`; };
    $("#boletim-resumo").textContent = b.resumo;
    $("#boletim-gerado").textContent = `gerado em ${horaBR(b.gerado_em)}`;
    const cabeca = (n, txt) => `<span class="contador">${n}</span><span>${n === 1 ? "falha" : "falhas"} ${txt}</span>`;
    $("#boletim-ontem-titulo").innerHTML = cabeca(b.ontem?.length || 0, `ontem, ${dataBR(b.ontem_data).slice(0, 5)}`);
    $("#boletim-manha-titulo").innerHTML = cabeca(b.manha?.length || 0, `hoje até ${b.hora_corte || "7h30"}`);
    lista("#boletim-ontem", b.ontem, "Nenhuma falha registrada.");
    lista("#boletim-manha", b.manha, "Nenhuma falha até agora.");
    $("#boletim").hidden = false;
    const fontes = [...(b.ontem || []), ...(b.manha || [])].filter((o) => o.fonte);
    $("#boletim-fontes").innerHTML = fontes.length
      ? `Fontes deste boletim: ${fontes.map((o) => `<a href="${esc(o.fonte.url)}">linha ${esc(o.linhas.join("/"))}, ${esc(o.fonte.titulo)}</a>`).join("; ")}.` : "";
    const n = (b.ontem?.length || 0) + (b.manha?.length || 0);
    $("#link-boletim").innerHTML = `<a href="#boletim"><strong>Boletim do dia</strong><span>${n} ${n === 1 ? "falha" : "falhas"} entre ontem e hoje cedo. Ver detalhes</span></a>`;
  }

  // ---------- Agora ----------
  function linhaStatusHTML(l, st, noticia, detalhada) {
    const rotulo = st.status && st.nivel !== "sem_fonte" ? st.status : NIVEL_TEXTO[st.nivel] || st.nivel;
    const extra = [];
    if (detalhada && st.descricao) extra.push(`<p class="detalhe">${esc(st.descricao)}</p>`);
    if (noticia) extra.push(`<p class="detalhe">Notícia: <a href="${esc(noticia.link)}">${esc(noticia.titulo)}</a></p>`);
    const fonte = st.fonte ? `Fonte: ${linkFonte(st.fonte)}${st.desatualizado ? ", fora do ar (última leitura)" : ""}` : "";
    return `<li class="linha-status ${esc(st.nivel)}">
      ${bala(l, "grande")}
      <div class="ls-nome"><strong>${esc(l.nome)}</strong><span>${esc(l.operadora)}, ${l.tipo}</span></div>
      <div class="ls-status"><span class="estado ${esc(st.nivel)}">${ICONE[st.nivel] || ""}${esc(rotulo)}</span>${fonte ? `<span class="ls-fonte">${fonte}</span>` : ""}</div>
      ${extra.length ? `<div class="ls-extra">${extra.join("")}</div>` : ""}
    </li>`;
  }

  function renderAgora(linhas, atual, noticias) {
    const agoraMs = Date.now();
    const recentes = (noticias || []).filter((n) => n.possivel_falha && n.publicado && agoraMs - new Date(n.publicado) < 6 * 3600e3);
    const st = (l) => atual?.linhas?.[l.id] || { nivel: "sem_fonte" };
    const noticiaDe = (l) => recentes.find((n) => n.linhas.includes(l.id));
    const comProblema = linhas.filter((l) => ["alterada", "paralisada"].includes(st(l).nivel));
    const semLeitura = linhas.filter((l) => ["sem_fonte", "desconhecido"].includes(st(l).nivel));
    const especiais = linhas.filter((l) => ["informativo", "encerrada"].includes(st(l).nivel));

    $("#verificado").textContent = atual?.verificado_em ? `Atualizado às ${horaBR(atual.verificado_em).slice(-5)} de ${horaBR(atual.verificado_em).slice(0, 5)}. Nova leitura a cada 30 minutos.` : "Aguardando a primeira leitura automática.";
    const lista = (ls) => ls.map((l) => `${bala(l)} ${esc(l.nome)}`).join(", ");
    $("#manchete").className = `manchete ${comProblema.length ? "com-problema" : "tudo-normal"}`;
    $("#manchete").innerHTML = comProblema.length
      ? `<p class="manchete-titulo">${comProblema.length === 1 ? "1 linha com problema" : `${comProblema.length} linhas com problema`}</p>
         <p class="manchete-linhas">${lista(comProblema)}</p>`
      : `<p class="manchete-titulo">Circulação normal</p>
         <p class="manchete-linhas">${linhas.length - semLeitura.length - especiais.length} linhas operando sem problemas.</p>`;
    const notas = [];
    if (especiais.length) notas.push(`Operação especial: ${lista(especiais)}.`);
    if (semLeitura.length) notas.push(`Sem leitura automática: ${lista(semLeitura)}.`);
    $("#manchete").insertAdjacentHTML("beforeend", notas.length ? `<p class="manchete-nota">${notas.join(" ")}</p>` : "");

    const problemaHTML = comProblema.length
      ? `<section class="grupo problema"><h2>Com problema agora</h2><ul class="linhas">${comProblema.map((l) => linhaStatusHTML(l, st(l), noticiaDe(l), true)).join("")}</ul></section>` : "";
    $("#agora").innerHTML = problemaHTML + REDES.map((rede) => {
      const ls = linhas.filter(rede.filtro).filter((l) => !comProblema.includes(l));
      if (!ls.length) return "";
      return `<section class="grupo"><h2>${rede.titulo}</h2><ul class="linhas">${ls.map((l) => linhaStatusHTML(l, st(l), noticiaDe(l), false)).join("")}</ul></section>`;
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

  const hojeSP = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

  function renderOcorrencias(lista, linhasPorId) {
    const LOTE = 20;
    let tipo = "todas", soGraves = false, linha = "", mes = "", anteriores = [], mostradas = 0;
    const selLinha = $("#filtro-linha"), selMes = $("#filtro-mes"), ol = $("#ocorrencias");
    Object.values(linhasPorId).forEach((l) => selLinha.insertAdjacentHTML("beforeend", `<option value="${esc(l.id)}">Linha ${esc(l.id)}-${esc(l.nome)}</option>`));
    [...new Set(lista.map((o) => o.data.slice(0, 7)))].sort().reverse().forEach((m) => {
      const n = lista.filter((o) => o.data.startsWith(m)).length;
      selMes.insertAdjacentHTML("beforeend", `<option value="${m}">${MESES[+m.slice(5) - 1]} de ${m.slice(0, 4)} (${n})</option>`);
    });

    const itemHTML = (o, comData = true) => {
      const pills = o.linhas.map((id) => bala(linhasPorId[id])).join("");
      const ops = [...new Set(o.ops.map((x) => x.operadora))].join(", ");
      const quando = comData ? `${dataBR(o.data)}${o.inicio ? `<span class="hora">${esc(o.inicio)}</span>` : ""}` : esc(o.inicio || "—");
      return `<li class="oc ${o.gravidade === "alta" ? "grave" : ""}"><div class="quando">${quando}</div><div class="oc-corpo">
        <div class="tags"><span class="balas">${pills}</span><span class="tipo">${esc(TIPO_TEXTO[o.tipo] || o.tipo)}</span>${o.gravidade === "alta" ? '<span class="selo-grave">Grave</span>' : ""}</div>
        <p class="oc-texto">${esc(o.descricao)}</p>
        <p class="fonte">${esc(ops)}${o.fonte ? `. Fonte: <a href="${esc(o.fonte.url)}">${esc(o.fonte.titulo)}</a>` : ""}</p></div></li>`;
    };
    const carregarMais = () => {
      if (mostradas >= anteriores.length) return;
      const lote = anteriores.slice(mostradas, mostradas + LOTE);
      let mesAtual = mostradas ? anteriores[mostradas - 1].data.slice(0, 7) : "";
      ol.insertAdjacentHTML("beforeend", lote.map((o) => {
        const m = o.data.slice(0, 7), cab = !mes && m !== mesAtual ? `<li class="mes">${MESES[+m.slice(5) - 1]} de ${m.slice(0, 4)}</li>` : "";
        mesAtual = m; return cab + itemHTML(o);
      }).join(""));
      mostradas += lote.length;
      requestAnimationFrame(() => {
        if (!$("#aba-ocorrencias").hidden && $("#sentinela").getBoundingClientRect().top < innerHeight + 400) carregarMais();
      });
    };
    const filtrar = () => {
      const hoje = hojeSP();
      const passa = (o) => (tipo === "todas" || o.tipos.includes(tipo)) && (!linha || o.linhas.includes(linha)) && (!soGraves || o.gravidade === "alta");
      const filtradas = lista.filter(passa);

      // Hoje: só aparece quando nenhum mês está escolhido ou quando o mês escolhido é o atual.
      const mostrarHoje = !mes || mes === hoje.slice(0, 7);
      const deHoje = filtradas.filter((o) => o.data === hoje);
      $("#bloco-hoje").hidden = !mostrarHoje;
      $("#titulo-hoje").textContent = `Hoje, ${dataBR(hoje).slice(0, 5)} · ${deHoje.length} ${deHoje.length === 1 ? "ocorrência" : "ocorrências"}`;
      $("#ocorrencias-hoje").innerHTML = deHoje.length ? deHoje.map((o) => itemHTML(o, false)).join("")
        : '<li class="vazio nota">Nenhuma ocorrência registrada hoje até agora.</li>';

      anteriores = filtradas.filter((o) => o.data !== hoje && (!mes || o.data.startsWith(mes)));
      $("#titulo-anteriores").textContent = mes ? `${MESES[+mes.slice(5) - 1]} de ${mes.slice(0, 4)}` : "Ocorrências anteriores";
      $("#contagem").textContent = `${anteriores.length} ${anteriores.length === 1 ? "ocorrência" : "ocorrências"}`;
      mostradas = 0;
      ol.innerHTML = anteriores.length ? "" : '<li class="vazio nota">Nenhuma ocorrência com esse filtro.</li>';
      carregarMais();
    };
    document.querySelectorAll(".chip[data-tipo]").forEach((b) => b.addEventListener("click", () => {
      document.querySelectorAll(".chip[data-tipo]").forEach((x) => x.classList.toggle("ativo", x === b));
      tipo = b.dataset.tipo; filtrar();
    }));
    const graves = $(".chip[data-grave]");
    graves.addEventListener("click", () => { soGraves = !soGraves; graves.classList.toggle("ativo", soGraves); filtrar(); });
    selLinha.addEventListener("change", () => { linha = selLinha.value; filtrar(); });
    selMes.addEventListener("change", () => { mes = selMes.value; filtrar(); });
    new IntersectionObserver((ents) => { if (ents.some((e) => e.isIntersecting) && !$("#aba-ocorrencias").hidden) carregarMais(); }, { rootMargin: "400px" })
      .observe($("#sentinela"));
    window.addEventListener("aba", () => { if (!$("#aba-ocorrencias").hidden) carregarMais(); });
    filtrar();
  }

  // ---------- Gráficos (desenhados na largura real do contêiner) ----------
  const largura = (el) => Math.max(300, Math.min(860, el.clientWidth || 680));

  function graficoConcessao(ad) {
    const el = $("#grafico-concessao");
    if (!ad || !el.offsetParent) return;
    const W = largura(el), estreito = W < 560;
    const rows = ad.linhas.map((r) => ({ ...r, a: r.antes / r.meses_antes, d: r.depois / r.meses_depois }));
    const vmax = Math.max(...rows.map((r) => r.d)) * 1.08;
    const x0 = estreito ? 16 : 210, x1 = W - 24, passo = estreito ? 104 : 78, topo = estreito ? 76 : 30;
    const sx = (v) => x0 + (v / vmax) * (x1 - x0), H = topo + (rows.length - 1) * passo + (estreito ? 52 : 44);
    const g = rows.map((r, i) => {
      const y = topo + i * passo, ly = estreito ? y - 58 : y - 4;
      const rotulo = estreito
        ? `<text x="0" y="${ly}" font-size="14">${esc(r.rotulo)} <tspan class="suave" font-size="12">· ${esc(r.operadora)}</tspan></text>
           <text x="0" y="${ly + 18}" font-weight="600" style="fill:var(--acento)">×${num(r.d / r.a)} após a concessão</text>`
        : `<text x="0" y="${ly}" font-size="14">${esc(r.rotulo)}</text>
           <text x="0" y="${ly + 17}" class="suave">${esc(r.operadora)}</text>
           <text x="0" y="${ly + 35}" font-weight="600" style="fill:var(--acento)">×${num(r.d / r.a)} após a concessão</text>`;
      return `<g>${rotulo}
        <line x1="${sx(r.a)}" x2="${sx(r.d) - (r.estimativa ? 8 : 0)}" y1="${y}" y2="${y}" stroke="var(--cinza)" stroke-width="3" ${r.estimativa ? 'stroke-dasharray="5 4"' : ""}/>
        <circle cx="${sx(r.a)}" cy="${y}" r="7" fill="var(--cinza)"><title>${esc(r.periodo_antes)}: ${r.antes} falhas em ${num(r.meses_antes)} meses</title></circle>
        <text x="${sx(r.a)}" y="${y + 24}" text-anchor="middle" class="suave">${num(r.a)}</text>
        <circle cx="${sx(r.d)}" cy="${y}" r="8" fill="${r.estimativa ? "none" : "var(--acento)"}" stroke="var(--acento)" stroke-width="2.5"><title>${esc(r.periodo_depois)}: ${r.depois} falhas em ${num(r.meses_depois)} meses</title></circle>
        <text x="${sx(r.d)}" y="${y - 14}" text-anchor="end" font-weight="600">${num(r.d)}</text>
        ${r.estimativa ? `<text x="${x1}" y="${y + (estreito ? 40 : 26)}" text-anchor="end" class="suave">estimativa: poucos dias de operação</text>` : ""}
      </g>`;
    }).join("");
    el.innerHTML = `<p class="legenda"><span class="ponto cinza"></span>Último período da CPTM <span class="ponto azul"></span>Primeiro período da concessionária · falhas por mês</p>
      <svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Média mensal de falhas antes e depois da concessão">${g}</svg>
      <p class="nota">Fontes: ${rows.map((r) => `${esc(r.rotulo)}: <a href="${esc(r.fonte.url)}">${esc(r.fonte.titulo)}</a> (${esc(r.periodo_antes)} × ${esc(r.periodo_depois)})`).join("; ")}.</p>`;
  }

  function grafico2026(dados, linhasPorId) {
    const el = $("#grafico-2026");
    if (!dados || !el.offsetParent) return;
    const W = largura(el), estreito = W < 560;
    const rows = dados.linhas.map((r) => ({ ...r, meses: r.dias / 30.44, taxa: r.falhas / (r.dias / 30.44) }));
    const vmax = Math.max(...rows.map((r) => r.taxa));
    const x0 = estreito ? 11 : 250, x1 = W - (estreito ? 150 : 210), bh = 18;
    let y = 4, linhaAnterior = null;
    const faixas = [];
    const partes = rows.map((r) => {
      const l = linhasPorId[r.linha], novaLinha = r.linha !== linhaAnterior;
      if (novaLinha && linhaAnterior !== null) { faixas.at(-1).y1 = y; y += 12; }
      if (novaLinha) faixas.push({ cor: l?.cor, y0: y, y1: y });
      linhaAnterior = r.linha;
      let rotulo = "";
      if (estreito) {
        if (novaLinha) { rotulo += `<text x="11" y="${y + 13}" font-weight="600">Linha ${esc(r.linha)}-${esc(l?.nome)}</text>`; y += 20; }
        rotulo += `<text x="11" y="${y + 11}" class="suave" font-size="11">${esc(r.operadora)} · ${esc(r.periodo)}</text>`; y += 16;
      } else {
        rotulo = `${novaLinha ? `<text x="11" y="${y + 9}" font-weight="600">Linha ${esc(r.linha)}-${esc(l?.nome)}</text>` : ""}
          <text x="11" y="${y + (novaLinha ? 24 : 13)}" class="suave" font-size="11">${esc(r.operadora)} · ${esc(r.periodo)}</text>`;
      }
      const yb = y, w = Math.max(2, ((x1 - x0) * r.taxa) / vmax);
      const cor = r.tipo === "estatal" ? "var(--cinza)" : "var(--acento)";
      const barra = `<rect x="${x0}" y="${yb}" width="${w}" height="${bh}" rx="3" fill="${cor}" ${r.estimativa ? 'fill-opacity="0.45" stroke="var(--acento)" stroke-dasharray="4 3"' : ""}>
          <title>${esc(r.operadora)}, ${esc(r.periodo)}: ${r.falhas} falhas em ${num(r.meses)} meses</title></rect>
        <text x="${x0 + w + 6}" y="${yb + 13}"><tspan font-weight="600">${num(r.taxa)}/mês</tspan><tspan class="suave" font-size="11"> · ${r.falhas} em ${r.meses < 1 ? `${r.dias} dias` : `${num(r.meses)} meses`}${r.estimativa && !estreito ? " (estimativa)" : ""}</tspan></text>`;
      y += estreito ? bh + 6 : (novaLinha ? 34 : 26);
      return `<g>${rotulo}${barra}</g>`;
    }).join("");
    if (faixas.length) faixas.at(-1).y1 = y;
    const listras = faixas.map((f) => `<rect x="0" y="${f.y0}" width="5" height="${Math.max(4, f.y1 - f.y0 - 6)}" fill="${esc(f.cor)}"/>`).join("");
    el.innerHTML = `<p class="legenda"><span class="ponto azul"></span>Concessionária <span class="ponto cinza"></span>CPTM (estatal) · barras claras e tracejadas: poucos dias de operação</p>
      <svg viewBox="0 0 ${W} ${y}" width="${W}" height="${y}" role="img" aria-label="Média mensal de falhas em 2026 por linha e operadora">${listras}${partes}</svg>
      <p class="nota">${esc(dados.nota_metodo)}</p>
      <p class="nota">Fontes: levantamento da TV Globo publicado por <a href="https://www.spacemoney.com.br/noticias/falhas-linhas-8-9-11-mp-30-passagens">SpaceMoney</a> e <a href="https://spdiario.com.br/noticias/noticias-de-sp/falhas-em-trens-provocam-atrasos-e-lotacao-nas-linhas-8-9-e-11-na-grande-sp.html">SP Diário</a>; períodos da Trivia Trens: <a href="#ocorrencias">ocorrências registradas</a>, cada uma com o link da notícia (<a href="https://github.com/douugr/de-olho-nos-trilhos/blob/main/data/ocorrencias.json">dados</a>).</p>`;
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
      return `<tr><td>${esc(l.id)}-${esc(l.nome)}<span class="so-celular">${esc(l.operadora)} · ${l.tipo}</span></td><td class="so-largo">${esc(l.operadora)}</td><td class="so-largo">${l.tipo}</td>
        <td class="num">${contagem[l.id] || 0}</td><td class="num">${h === undefined ? "—" : num(h)}</td></tr>`;
    }).join("");
    const media = (t) => porTipo[t].linhas ? num((porTipo[t].falhas / porTipo[t].linhas) * (30 / dias)) : "—";
    const resumo = dias >= 7
      ? `Média de ocorrências por linha a cada 30 dias: <strong>estatais ${media("estatal")}</strong> · <strong>privadas ${media("privada")}</strong>.`
      : "A média por linha aparece depois de 7 dias de registro.";
    $("#monitoramento").innerHTML = `<p class="nota">Desde ${dataBR(inicio)} (${Math.max(1, Math.floor(dias))} ${dias < 2 ? "dia" : "dias"}). ${resumo} Horas fora do normal só existem para linhas com leitura automática.</p>
      <div style="overflow-x:auto"><table class="tabela"><thead><tr><th>Linha</th><th class="so-largo">Operadora</th><th class="so-largo">Tipo</th><th class="num">Ocorrências</th><th class="num">Horas fora do normal</th></tr></thead><tbody>${corpo}</tbody></table></div>`;
  }

  // ---------- Horários de atualização (aba Comparações) ----------
  function renderAtualizacoes(atual, boletim) {
    const agente = boletim?.gerado_em ? horaBR(boletim.gerado_em) : null;
    const coletor = atual?.verificado_em ? horaBR(atual.verificado_em) : null;
    const quando = (txt) => txt ? `${txt.slice(0, 5)} às ${txt.slice(-5)}` : "ainda não rodou";
    $("#atualizacao-comparacoes").innerHTML = `
      <div><strong>Agente diário</strong><span>todo dia por volta das 7h30</span><span>Última vez: ${quando(agente)}</span></div>
      <div><strong>Coletor automático</strong><span>a cada 30 minutos</span><span>Última vez: ${quando(coletor)}</span></div>`;
    $("#atualiza-2026").textContent = `Barras da Trivia Trens: atualizadas pelo agente diário (última vez ${quando(agente)}). Demais barras: levantamento da TV Globo até 27/11, não mudam.`;
    $("#atualiza-monitoramento").textContent = `Ocorrências: agente diário (última vez ${quando(agente)}). Horas fora do normal: coletor automático (última leitura ${quando(coletor)}).`;
  }

  // ---------- Início ----------
  async function iniciar() {
    abrirAba();
    const [linhas, ocorrencias, refs, atual, noticias, eventos, boletim, meta, fontes] = await Promise.all([
      obter("data/linhas.json"), obter("data/ocorrencias.json"), obter("data/referencias.json"),
      obter("data/status/atual.json"), obter("data/feed/noticias.json"), obter("data/status/eventos.jsonl", true),
      obter("data/boletins/ultimo.json"), obter("data/meta.json"), obter("data/fontes.json"),
    ]);
    if (!linhas) { $("#verificado").textContent = "Não foi possível carregar os dados."; return; }
    const linhasPorId = Object.fromEntries(linhas.map((l) => [l.id, l]));
    LINHAS = linhasPorId;
    const lista = prepararOcorrencias(ocorrencias || [], linhasPorId, refs);
    renderFontes(fontes);
    renderAgora(linhas, atual, noticias);
    renderBoletim(boletim);
    renderAtualizacoes(atual, boletim);
    renderOcorrencias(lista, linhasPorId);
    const desenharGraficos = () => { graficoConcessao(refs?.antes_depois); grafico2026(refs?.periodos_2026, linhasPorId); };
    let ultimaLargura = 0;
    const talvezRedesenhar = () => {
      const w = $("#grafico-concessao").clientWidth;
      if (w && w !== ultimaLargura) { ultimaLargura = w; desenharGraficos(); }
    };
    window.addEventListener("aba", talvezRedesenhar);
    window.addEventListener("resize", talvezRedesenhar);
    talvezRedesenhar();
    renderMonitoramento(linhas, lista, eventos, meta);
  }
  iniciar();
})();
