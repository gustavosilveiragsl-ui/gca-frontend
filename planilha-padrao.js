// planilha-padrao.js — emite a contagem por marca na "planilha padrão do Protheus" (19/12/2026).
// É a mesma planilha que as filiais sem GCA preenchem à mão (abas COMECE AQUI, INVENTARIO e CADASTRO, mesmas
// colunas e cores), só que já preenchida: todas as filiais chegam ao Protheus no mesmo formato e a ferramenta
// que junta as planilhas lê as duas do mesmo jeito. Não mudar nome de aba, de coluna nem a posição das células da capa.
// O nome do cadastro segue a padronização: NOME DO ITEM + ESPECIFICAÇÃO + CAPACIDADE + MODELO (MARCA).
// A separação em partes é a MESMA de _ferramenta/padrao_nome.py (função separar): mudou num lado, mudar no outro.
(function (raiz) {
  const limpo = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
  const TAM = /^(\d{2}|PP|P|M|G|GG|XG|XGG|EXG|EG|EGG|[2-9]G|ESP)$/;
  const CONC = 'ENEL|LIGHT|EQUATORIAL|NEOENERGIA PE|NEOENERGIA|ENERGISA|COPEL|CAER|RORAIMA ENERGIA|CEMIG|CPFL';
  const MED = /^(N?\d[\p{L}\p{N}_.,/"+\-]*|M\d+([.,]\d+)?|T\d+)$/u;
  const UNID = new Set(['MM', 'CM', 'M', 'MT', 'MTS', 'KG', 'G', 'GR', 'L', 'LT', 'ML', 'V', 'KV', 'W', 'A', 'AMP', 'POL', 'HZ', 'TON', 'MM2']);
  const LIGA = new Set(['CLASSE', 'CL', 'TIPO', 'TAM', 'TM', 'N', 'COM', 'DE', 'ATE']);
  const COMPOSTO = new Set(['MINI', 'PORTA', 'GUARDA', 'SACA', 'MICRO', 'AR']);

  function nomePadrao(cod, d) {
    let s = limpo(d).replace(/\s*\/\s*/g, '/');
    if (s.endsWith('/U')) s = s.slice(0, -2);
    const i = s.lastIndexOf('/');
    if (i > 0 && TAM.test(s.slice(i + 1))) {
      const nome = s.slice(0, i), tam = s.slice(i + 1);
      const m = String(cod).startsWith('OI05') ? nome.match(new RegExp(`^(.*\\S) (${CONC})$`)) : null;
      return m ? `${m[1]} ${tam} PADRAO ${m[2]}` : `${nome} ${tam}`;
    }
    return s;
  }
  // [NOME DO ITEM, ESPECIFICAÇÃO, CAPACIDADE, complemento do modelo]. Nunca troca a ordem das palavras.
  function separar(cod, d) {
    let s = nomePadrao(cod, d), comp = '';
    const ip = s.indexOf(' PADRAO ');
    if (String(cod).startsWith('OI05') && ip >= 0) { comp = s.slice(ip + 1); s = s.slice(0, ip); }
    const m = s.match(/^(.*(?:[A-Z]{3,}| U))\/((?:N?\d|[MT]\d).*)$/);
    let p, cap;
    if (m) { p = m[1].split(' '); cap = m[2]; }
    else {
      p = s.split(' '); const t = p.length; let k = t;
      while (k > 1 && (MED.test(p[k - 1]) || ((UNID.has(p[k - 1]) || p[k - 1] === 'X') && MED.test(p[k - 2])) || (k === t && TAM.test(p[k - 1])))) k--;
      if (k > 1 && k < t && LIGA.has(p[k - 1])) k--;
      cap = p.slice(k).join(' '); p = p.slice(0, k);
    }
    const n = p.length > 1 && COMPOSTO.has(p[0]) ? 2 : 1;
    return [p.slice(0, n).join(' '), p.slice(n).join(' '), cap, comp];
  }

  const UN = { PR: 'P', PAR: 'P', PARES: 'P', UND: 'UN', UNID: 'UN', UNIDADE: 'UN' };
  const SEM = 'SEM MARCA';
  const PRONTO = 'Pronto. Nada mais a fazer', PEDE_CA = 'INFORMAR CA';

  // Quantidade que vai para o Protheus: a contagem já com o que entrou ou saiu depois dela (decisão do usuário, 19/12/2026).
  // Mesma regra da virada: a tratativa leva o saldo do GCA ao contado; o resto é movimento normal.
  //   x: { contado, sistema (saldo no instante da contagem), agora (saldo de hoje), pendente (divergência sem tratar), linhas: [quantidade] }
  // Devolve { linhas, obs } ou { falta } quando não dá para saber a quantidade certa (a planilha sai com a linha INCOMPLETA).
  function ajustar({ contado, sistema, agora, pendente, linhas }) {
    const r3 = (v) => Math.round(v * 1000) / 1000;
    if (agora === contado) return { linhas, obs: '' };
    if (pendente && contado !== sistema) return agora === sistema ? { linhas, obs: 'Diferença da contagem ainda em tratativa no GCA' } : { falta: 'Trate a divergência deste item no GCA' };
    const mexeu = r3(agora - contado), com = linhas.map((q, i) => (q > 0 ? i : -1)).filter(i => i >= 0);
    if (com.length === 1 && r3(linhas[com[0]] + mexeu) >= 0) return { linhas: linhas.map((q, i) => (i === com[0] ? r3(q + mexeu) : q)), obs: `Contado ${contado}, ${mexeu > 0 ? 'entrou' : 'saiu'} ${Math.abs(mexeu)} depois: já ajustado` };
    return { falta: com.length > 1 ? 'Mexeu depois da contagem e tem mais de uma marca: reconte no GCA' : 'Mexeu depois da contagem: reconte no GCA' };
  }

  // linhas: { codigo, item, un, marca, ca, quantidade (null = falta saber), falta (por que está incompleta),
  //           precisa_ca (EPI que existe com CA e foi contado sem informar), situacao (TEM_CODIGO|CADASTRAR|DUVIDA|null), codigo_novo,
  //           descricao_nova, sem_marca (item que não tem marca), nao_contado, obs }
  // Devolve as linhas do INVENTARIO e do CADASTRO, já na ordem e no texto da planilha padrão.
  function montar(linhas, filial) {
    // O mesmo item e marca em dois armazéns do GCA é um saldo só no Protheus, mesmo quando a marca foi decidida num
    // armazém e ficou só com a sugestão no outro (caso Maranhão, 22/12/2026: 6 armazéns, a mesma marca saía em 2 linhas).
    // Vale a decisão conferida; entre iguais, a mais firme (código > cadastrar > dúvida). Dois códigos diferentes = CONFIRMAR.
    const juntas = new Map(), NAO_CONF = /^Sugestão do sistema, não conferida$/;
    const peso = (l) => (l.conferido ? 10 : 0) + ({ TEM_CODIGO: 3, CADASTRAR: 2, DUVIDA: 1 }[l.situacao] || 0);
    for (const l of linhas) {
      const marca = l.nao_contado ? '' : (limpo(l.marca) || SEM), ca = String(l.ca || '').replace(/\D/g, '').replace(/^0+/, '');
      const k = [l.codigo || l.item, ca || marca, l.nao_contado ? 'NC' : l.falta ? 'F' : ''].join('|');   // incompleta de um armazém não esconde o que o outro contou
      const obs = String(l.obs || '').split(' / ').filter(Boolean), j = juntas.get(k);
      if (!j) { juntas.set(k, { ...l, marca, ca, quantidade: Number(l.quantidade) || 0, obs, codigos: new Set(l.situacao === 'TEM_CODIGO' && l.codigo_novo && l.conferido !== false ? [l.codigo_novo] : []) }); continue; }
      j.quantidade = Math.round((j.quantidade + (Number(l.quantidade) || 0)) * 1000) / 1000;
      obs.forEach(o => { if (!j.obs.includes(o)) j.obs.push(o); });
      j.falta = j.falta || l.falta; j.precisa_ca = j.precisa_ca || l.precisa_ca; j.sem_estoque = j.sem_estoque && l.sem_estoque;
      if (l.situacao === 'TEM_CODIGO' && l.codigo_novo && l.conferido !== false) j.codigos.add(l.codigo_novo);
      if (peso(l) > peso(j)) Object.assign(j, { situacao: l.situacao, codigo_novo: l.codigo_novo, descricao_nova: l.descricao_nova, conferido: l.conferido });
    }
    for (const j of juntas.values()) {
      if (j.conferido) j.obs = j.obs.filter(o => !NAO_CONF.test(o));
      if (!(Number(j.quantidade) > 0)) j.obs = j.obs.filter(o => !/^Marca usada, sem estoque no dia$/.test(o) || j.sem_estoque);
      else j.obs = j.obs.filter(o => !/^Marca usada, sem estoque no dia$/.test(o));
      if (j.codigos.size > 1) { j.situacao = 'DUVIDA'; j.codigo_novo = null; j.obs.unshift(`Armazéns com códigos diferentes: ${[...j.codigos].join(' e ')}`); }
    }
    // Marca usada sem estoque e sem CA, quando a mesma marca está com CA no item: é a mesma marca, não sai linha a mais.
    for (const [k, j] of juntas) {
      if (j.nao_contado || j.ca || j.quantidade > 0 || !j.sem_estoque) continue;
      if ([...juntas.values()].some(o => o !== j && (o.codigo || o.item) === (j.codigo || j.item) && o.ca && o.marca === j.marca)) juntas.delete(k);
    }
    const inv = [], cad = new Map(), tot = { VERDE: 0, AMARELO: 0, VERMELHO: 0, PENDENTE: 0, pecas: 0, semCa: 0 };
    const ordem = (x, y) => limpo(x.item).replace(/\s*\/\s*/g, '/').localeCompare(limpo(y.item).replace(/\s*\/\s*/g, '/'), 'pt-BR', { numeric: true }) || x.marca.localeCompare(y.marca, 'pt-BR');
    for (const l of [...juntas.values()].sort(ordem)) {
      const cod = limpo(l.codigo), epi = cod.startsWith('EP'), un = UN[limpo(l.un)] || limpo(l.un) || 'UN';
      let cor, falta, nova = '', desc = '', escolha = '', chave = '';
      if (l.nao_contado) { cor = 'PENDENTE'; falta = 'Ninguém contou este item: conte no GCA'; }
      else if (l.situacao === 'TEM_CODIGO' && l.codigo_novo) { cor = 'VERDE'; falta = PRONTO; nova = l.codigo_novo; desc = l.descricao_nova || ''; escolha = nova; }
      else if (l.marca === SEM && !l.ca && !l.sem_marca) { cor = 'PENDENTE'; falta = 'Falta saber a marca: acerte no GCA'; }
      else if (l.situacao === 'CADASTRAR') {
        cor = 'VERMELHO'; escolha = 'CADASTRAR - NENHUM DESTES SERVE';
        const semCa = epi && !l.ca && !l.sem_marca, pedir = semCa && !!l.precisa_ca;
        const [i, e, c, comp] = separar(cod, l.item), fim = l.ca ? `CA${l.ca}` : pedir ? (l.marca && l.marca !== SEM ? `${l.marca} - ${PEDE_CA}` : PEDE_CA) : l.marca === SEM ? '' : l.marca;   // a marca ajuda a achar o CA; some quando ele é digitado
        const modelo = `${comp} ${fim}`.trim(), nome = [i, e, c, modelo].filter(Boolean).join(' ');
        const conf = pedir ? 'Falta informar o CA' : nome.length > 70 ? 'Nome com mais de 70 letras' : 'Completo';
        falta = conf === 'Completo' ? 'Vai para cadastro. Nada mais a fazer' : `Vai para cadastro. ${conf}`;
        desc = `CADASTRAR: ${nome}`;
        const kc = pedir ? `${nome}|${l.marca}` : nome;   // duas marcas sem CA são dois produtos
        if (!cad.has(kc)) { cad.set(kc, { v: [i, e, c, modelo, nome, un, cod, limpo(l.item), l.marca, l.ca, filial, conf], semCa, pedir, chave: cad.size + 1 }); if (pedir) tot.semCa++; }
        chave = cad.get(kc).chave;
      } else { cor = 'AMARELO'; falta = 'Código em dúvida: escolha no GCA'; }
      if (l.falta) { cor = 'PENDENTE'; falta = l.falta; }
      tot[cor]++; tot.pecas += l.falta ? 0 : l.quantidade;
      inv.push({ cor, chave, semCa: !!chave && epi && !l.ca && !l.sem_marca, v: [{ VERDE: 'TEM CÓDIGO', AMARELO: 'CONFIRMAR', VERMELHO: 'CADASTRAR', PENDENTE: 'INCOMPLETA' }[cor], falta, cod, limpo(l.item), un, '', l.marca,
        l.ca || (epi && !l.nao_contado ? 'NAO TEM' : ''), l.nao_contado || l.falta ? null : l.quantidade, nova, desc, escolha, '', '', limpo(l.obs.join(' / '))] });
    }
    tot.pecas = Math.round(tot.pecas * 1000) / 1000;
    return { inv, cad: [...cad.values()], tot };
  }

  const CAB_INV = [['SITUAÇÃO', 14], ['O QUE FALTA', 44], ['CÓDIGO ANTIGO', 17], ['DESCRIÇÃO', 46], ['UN', 6], ['ARMAZÉM', 11], ['MARCA', 22], ['CA', 12], ['QUANTIDADE', 13],
    ['CÓDIGO NOVO', 14], ['DESCRIÇÃO NOVA', 62], ['ESCOLHA DO CÓDIGO', 36], ['CAPACIDADE OU MEDIDA', 14], ['DESCRIÇÃO DO ITEM', 18], ['OBSERVAÇÃO', 52]];
  const CAB_CAD = [['NOME DO ITEM', 18], ['ESPECIFICAÇÃO', 40], ['CAPACIDADE', 16], ['MODELO (MARCA)', 30], ['DESCRIÇÃO COMPLETA', 62], ['UN', 6], ['CÓDIGO ANTIGO', 17], ['DESCRIÇÃO ANTIGA', 42],
    ['MARCA', 22], ['CA', 12], ['FILIAL', 22], ['CONFERÊNCIA', 28]];
  const COR = { VERDE: 'FFC6EFCE', AMARELO: 'FFFFEB9C', VERMELHO: 'FFFFC7CE', PENDENTE: 'FFD9D9D9' };

  // ── Gravador de .xlsx com cores, sem biblioteca de fora (a SheetJS da tela não grava cor). Só o que esta planilha usa. ──
  const xml = (v) => String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const letra = (n) => { let t = ''; while (n > 0) { t = String.fromCharCode(65 + (n - 1) % 26) + t; n = Math.floor((n - 1) / 26); } return t; };
  class Aba {
    constructor(nome, op) { this.nome = nome; this.op = op; this.cel = new Map(); this.lin = new Map(); this.col = new Map(); this.juntas = []; this.autoFilter = null; this.cond = []; }
    getRow(r) { if (!this.lin.has(r)) this.lin.set(r, {}); return this.lin.get(r); }
    getColumn(c) { if (!this.col.has(c)) this.col.set(c, {}); return this.col.get(c); }
    getCell(r, c) { if (!this.cel.has(r)) this.cel.set(r, new Map()); const l = this.cel.get(r); if (!l.has(c)) l.set(c, {}); return l.get(c); }
    mergeCells(r1, c1, r2, c2) { this.juntas.push(`${letra(c1)}${r1}:${letra(c2)}${r2}`); }
  }
  class Livro {
    constructor() { this.abas = []; }
    addWorksheet(nome, op) { const a = new Aba(nome, op); this.abas.push(a); return a; }
    gravar() {
      const fontes = ['<font><sz val="10"/><name val="Arial"/></font>'], fundos = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
      const bordas = ['<border><left/><right/><top/><bottom/><diagonal/></border>'], xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'], cache = new Map(), dxfs = [];
      const pos = (l, x) => { let i = l.indexOf(x); if (i < 0) i = l.push(x) - 1; return i; };
      const estilo = (c) => {
        const k = JSON.stringify([c.font, c.fill, c.border, c.alignment, c.numFmt]);
        if (cache.has(k)) return cache.get(k);
        const f = c.font, fo = f ? pos(fontes, `<font>${f.bold ? '<b/>' : ''}<sz val="${f.size}"/>${f.color ? `<color rgb="${f.color.argb}"/>` : ''}<name val="${f.name}"/></font>`) : 0;
        const fu = c.fill ? pos(fundos, `<fill><patternFill patternType="solid"><fgColor rgb="${c.fill.fgColor.argb}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
        const bo = c.border ? pos(bordas, `<border>${['left', 'right', 'top', 'bottom'].map(l => `<${l} style="${c.border[l].style}"><color rgb="${c.border[l].color.argb}"/></${l}>`).join('')}<diagonal/></border>`) : 0;
        const a = c.alignment, al = a ? `<alignment${a.horizontal ? ` horizontal="${a.horizontal}"` : ''}${a.vertical ? ` vertical="${a.vertical === 'middle' ? 'center' : a.vertical}"` : ''}${a.wrapText ? ' wrapText="1"' : ''}/>` : '';
        const nf = c.numFmt === '@' ? 49 : c.numFmt === 'dd/mm/yyyy' ? 164 : 0;
        const i = xfs.push(`<xf numFmtId="${nf}" fontId="${fo}" fillId="${fu}" borderId="${bo}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"${al ? ` applyAlignment="1">${al}</xf>` : '/>'}`) - 1;
        cache.set(k, i); return i;
      };
      const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
      const arqs = this.abas.map((a, n) => {
        const linhas = [...new Set([...a.cel.keys(), ...a.lin.keys()])].sort((x, y) => x - y).map(r => {
          const h = a.lin.get(r)?.height, cs = [...(a.cel.get(r) || new Map())].sort((x, y) => x[0] - y[0]).map(([c, o]) => {
            const ref = `${letra(c)}${r}`, st = estilo(o), v = o.value;
            if (v == null) return `<c r="${ref}" s="${st}"/>`;
            if (v instanceof Date) return `<c r="${ref}" s="${st}"><v>${v.getTime() / 864e5 + 25569}</v></c>`;
            if (v.formula) return `<c r="${ref}" s="${st}"${typeof v.result === 'number' ? '' : ' t="str"'}><f>${xml(v.formula)}</f><v>${xml(v.result)}</v></c>`;
            if (typeof v === 'number') return `<c r="${ref}" s="${st}"><v>${v}</v></c>`;
            return `<c r="${ref}" s="${st}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
          }).join('');
          return `<row r="${r}"${h ? ` ht="${h}" customHeight="1"` : ''}>${cs}</row>`;
        }).join('');
        const { xSplit: x, ySplit: y } = a.op, f = a.autoFilter;
        const pane = y ? `<pane xSplit="${x}" ySplit="${y}" topLeftCell="${letra(x + 1)}${y + 1}" activePane="bottomRight" state="frozen"/><selection pane="bottomRight" activeCell="${letra(x + 1)}${y + 1}" sqref="${letra(x + 1)}${y + 1}"/>` : '';
        return { nome: `xl/worksheets/sheet${n + 1}.xml`, txt: `${XML}<worksheet xmlns="${NS}"><sheetPr><tabColor rgb="${a.op.cor}"/><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView showGridLines="0"${n ? '' : ' tabSelected="1"'} workbookViewId="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>`
          + `<cols>${[...a.col].sort((p, q) => p[0] - q[0]).map(([c, o]) => `<col min="${c}" max="${c}" width="${o.width}" customWidth="1"${o.hidden ? ' hidden="1"' : ''}/>`).join('')}</cols><sheetData>${linhas}</sheetData>${f ? `<autoFilter ref="${f}"/>` : ''}`
          + `${a.juntas.length ? `<mergeCells count="${a.juntas.length}">${a.juntas.map(j => `<mergeCell ref="${j}"/>`).join('')}</mergeCells>` : ''}${a.cond.map(({ ref, formula, cor }, i) => `<conditionalFormatting sqref="${ref}"><cfRule type="expression" dxfId="${pos(dxfs, `<dxf><fill><patternFill patternType="solid"><bgColor rgb="${cor}"/></patternFill></fill></dxf>`)}" priority="${i + 1}"><formula>${xml(formula)}</formula></cfRule></conditionalFormatting>`).join('')}<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>` };
      });
      const filtros = this.abas.map((a, i) => (a.autoFilter ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${a.nome}'!${a.autoFilter.replace(/([A-Z]+)(\d+)/g, '$$$1$$$2')}</definedName>` : '')).join('');
      const lista = (tag, l) => `<${tag} count="${l.length}">${l.join('')}</${tag}>`;
      arqs.push(
        { nome: 'xl/styles.xml', txt: `${XML}<styleSheet xmlns="${NS}"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts>${lista('fonts', fontes)}${lista('fills', fundos)}${lista('borders', bordas)}<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>${lista('cellXfs', xfs)}<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>${dxfs.length ? lista('dxfs', dxfs) : ''}</styleSheet>` },
        { nome: 'xl/workbook.xml', txt: `${XML}<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets>${this.abas.map((a, i) => `<sheet name="${xml(a.nome)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${filtros ? `<definedNames>${filtros}</definedNames>` : ''}</workbook>` },
        { nome: 'xl/_rels/workbook.xml.rels', txt: `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${this.abas.map((a, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${this.abas.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>` },
        { nome: '_rels/.rels', txt: `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>` });
      const tipo = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
      arqs.unshift({ nome: '[Content_Types].xml', txt: `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${tipo}sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${tipo}styles+xml"/>${this.abas.map((a, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${tipo}worksheet+xml"/>`).join('')}</Types>` });
      return zip(arqs);
    }
  }
  // ZIP sem compressão (o .xlsx é um zip de XMLs)
  const TAB = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = TAB[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zip(arqs) {
    const enc = new TextEncoder(), partes = [], fim = []; let pos = 0;
    const cabeca = (campos) => { const b = new Uint8Array(campos.reduce((s, [t]) => s + t, 0)), v = new DataView(b.buffer); let p = 0; for (const [t, x] of campos) { if (t === 2) v.setUint16(p, x, true); else v.setUint32(p, x, true); p += t; } return b; };
    for (const a of arqs) {
      const n = enc.encode(a.nome), d = enc.encode(a.txt), comum = [[2, 20], [2, 0x800], [2, 0], [2, 0], [2, 0x21], [4, crc32(d)], [4, d.length], [4, d.length], [2, n.length], [2, 0]];
      const loc = cabeca([[4, 0x04034b50], ...comum]);
      fim.push(cabeca([[4, 0x02014b50], [2, 20], ...comum, [2, 0], [2, 0], [2, 0], [4, 0], [4, pos]]), n);
      partes.push(loc, n, d); pos += loc.length + n.length + d.length;
    }
    const tam = fim.reduce((s, b) => s + b.length, 0); partes.push(...fim, cabeca([[4, 0x06054b50], [2, 0], [2, 0], [2, arqs.length], [2, arqs.length], [4, tam], [4, pos], [2, 0]]));
    const r = new Uint8Array(partes.reduce((s, b) => s + b.length, 0)); let p = 0; for (const b of partes) { r.set(b, p); p += b.length; } return r;
  }

  // cab: { filial, codigo, armazem, responsavel, data (Date), avisos: [texto] }
  function gerar(linhas, cab) {
    const { inv, cad, tot } = montar(linhas, cab.filial);
    const wb = new Livro();
    const fonte = (o = {}) => ({ name: 'Arial', size: 10, ...o });
    const fundo = (c) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: c } });
    const fio = { style: 'thin', color: { argb: 'FFD0D0D0' } }, borda = { top: fio, left: fio, bottom: fio, right: fio };
    const AZUL = 'FF1F3864', CINZA = 'FF595959';
    const topo = (ws, titulo, sub, ult) => {
      for (const r of [1, 2]) for (let c = 1; c <= ult; c++) ws.getCell(r, c).fill = fundo(AZUL);
      ws.getCell(1, 1).value = titulo; ws.getCell(1, 1).font = fonte({ size: 15, bold: true, color: { argb: 'FFFFFFFF' } });
      ws.getCell(2, 1).value = sub; ws.getCell(2, 1).font = fonte({ color: { argb: 'FFDCE6F5' } });
      ws.getRow(1).height = 26; ws.getRow(2).height = 18;
    };
    const cabecalho = (ws, r, cols, cor) => cols.forEach(([t, w], i) => {
      const c = ws.getCell(r, i + 1); c.value = t; c.font = fonte({ size: 9, bold: true, color: { argb: 'FFFFFFFF' } }); c.fill = fundo(cor(i));
      c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true }; ws.getColumn(i + 1).width = w;
    });
    const aba = (nome, cor, vista) => wb.addWorksheet(nome, { cor, ...vista });

    // ── COMECE AQUI (células fixas: C5 a C9, C13 a C19, C21) ──
    const w0 = aba('COMECE AQUI', AZUL, {});
    topo(w0, 'Inventário por marca: planilha padrão das filiais', 'Emitida pelo GCA a partir da contagem por marca. Para mudar algo, mude no GCA e baixe de novo.', 7);
    [3, 34, 44, 3, 20, 70, 3].forEach((w, i) => { w0.getColumn(i + 1).width = w; });
    const tit = (r, c, t) => { w0.getCell(r, c).value = t; w0.getCell(r, c).font = fonte({ size: 12, bold: true, color: { argb: AZUL } }); };
    const dado = (r, a, b, cor) => {
      w0.getCell(r, 2).value = a; w0.getCell(r, 2).font = fonte(); const c = w0.getCell(r, 3); c.value = b === '' || b == null ? null : b;
      c.font = fonte({ bold: true }); c.border = borda; c.alignment = { horizontal: 'left', wrapText: true }; if (cor) { c.fill = fundo(cor); w0.getCell(r, 2).fill = fundo(cor); } return c;
    };
    tit(4, 2, '1. Dados da filial');
    dado(5, 'Filial', cab.filial); dado(6, 'Código da filial no Protheus', cab.codigo); dado(7, 'Armazém contado', cab.armazem); dado(8, 'Responsável pela contagem', cab.responsavel);
    dado(9, 'Data da contagem', cab.data).numFmt = 'dd/mm/yyyy';
    tit(11, 2, '2. Andamento');
    [['Linhas preenchidas', inv.length], ['Tem código', tot.VERDE, COR.VERDE], ['Confirmar (escolher o código)', tot.AMARELO, COR.AMARELO], ['Cadastrar', tot.VERMELHO, COR.VERMELHO],
      ['Incompletas', tot.PENDENTE, COR.PENDENTE], ['Produtos na aba CADASTRO', cad.length], ['Total de peças contadas', tot.pecas]].forEach((x, i) => dado(13 + i, ...x));
    const longo = cad.some(c => !c.pedir && c.v[4].length > 70);
    const pronta = !inv.length ? 'NÃO: inventário vazio' : !cab.filial || !cab.codigo || !cab.armazem || !cab.responsavel || !cab.data ? 'NÃO: faltam dados da filial'
      : tot.PENDENTE ? 'NÃO: há linhas incompletas' : tot.AMARELO ? 'NÃO: há amarelas para escolher' : tot.semCa ? 'NÃO: falta CA na aba CADASTRO' : longo ? 'NÃO: aba CADASTRO com nome longo' : 'SIM';
    const p = dado(21, 'PRONTA PARA ENVIAR?', pronta);
    // o que se completa na própria planilha (capa e aba CADASTRO) recalcula na hora; o resto só muda no GCA
    const fimCad = 4 + Math.max(1, cad.length), conta = (x) => `COUNTIF(CADASTRO!$L$5:$L$${fimCad},"${x}*")>0`;
    if (inv.length && !tot.PENDENTE && !tot.AMARELO) p.value = { formula: `IF(OR(C5="",C6="",C7="",C8="",C9=""),"NÃO: faltam dados da filial",IF(${conta('Falta')},"NÃO: falta CA na aba CADASTRO",IF(${conta('Nome')},"NÃO: aba CADASTRO com nome longo","SIM")))`, result: pronta };
    w0.cond.push({ ref: 'C21', formula: '$C$21="SIM"', cor: COR.VERDE }, { ref: 'C21', formula: '$C$21<>"SIM"', cor: COR.VERMELHO });
    if (tot.semCa) dado(20, 'Produtos sem o CA informado', { formula: `COUNTIF(CADASTRO!$L$5:$L$${fimCad},"Falta*")`, result: tot.semCa }, COR.AMARELO);
    tit(4, 5, 'Para conferir');
    (cab.avisos?.length ? cab.avisos : ['Nada a conferir.']).forEach((a, i) => {
      w0.mergeCells(5 + i, 5, 5 + i, 6); const c = w0.getCell(5 + i, 5); c.value = a; c.font = fonte(); c.alignment = { wrapText: true, vertical: 'middle' };
      w0.getRow(5 + i).height = Math.max(20, Math.ceil(a.length / 85) * 14 + 4);
    });

    // ── INVENTARIO (cabeçalho na linha 5) ──
    const w1 = aba('INVENTARIO', 'FFFFC000', { xSplit: 3, ySplit: 5 });
    topo(w1, 'Inventário por marca', 'Uma linha para cada marca (no EPI, para cada CA). O mesmo código antigo pode se repetir em várias linhas.', CAB_INV.length);
    w1.getCell(3, 1).value = `Filial: ${cab.filial}   |   Linhas: ${inv.length}   |   Faltando algo: ${tot.PENDENTE + tot.AMARELO}`; w1.getCell(3, 1).font = fonte({ bold: true, color: { argb: AZUL } });
    cabecalho(w1, 5, CAB_INV, (i) => ([2, 5, 6, 7, 8, 11, 14].includes(i) ? AZUL : [12, 13].includes(i) ? 'FFA6382B' : CINZA)); w1.getRow(5).height = 30;
    const TEXTO = new Set([3, 6, 8, 10, 12]);
    // Linha para cadastro: o nome, o CA e o que falta vêm da aba CADASTRO (mudou lá, muda aqui). A ligação é pela CHAVE escondida.
    w1.getCell(5, 16).value = 'CHAVE'; w1.getColumn(16).width = 8; w1.getColumn(16).hidden = true;
    const doCad = (col, r) => `INDEX(CADASTRO!$${col}$5:$${col}$${fimCad},MATCH($P${r},CADASTRO!$M$5:$M$${fimCad},0))`;
    inv.forEach(({ cor, v, chave, semCa }, i) => { if (chave) w1.getCell(6 + i, 16).value = chave; v.forEach((x, j) => {
      const r = 6 + i, c = w1.getCell(r, j + 1); c.value = x === '' ? null : x;
      if (chave && j === 10) c.value = { formula: `"CADASTRAR: "&${doCad('E', r)}`, result: x };
      if (chave && j === 1 && cor === 'VERMELHO') c.value = { formula: `"Vai para cadastro. "&IF(${doCad('L', r)}="Completo","Nada mais a fazer",${doCad('L', r)})`, result: x };
      if (semCa && j === 7) { const d = doCad('D', r); c.value = { formula: `IF(ISNUMBER(VALUE(MID(${d},3,4))),MID(${d},3,20),IF(ISNUMBER(SEARCH("${PEDE_CA}",${d})),"","NAO TEM"))`, result: cad.find(k => k.chave === chave).pedir ? '' : 'NAO TEM' }; }
      c.border = borda; c.font = fonte({ size: [1, 3].includes(j) || j === 10 ? 9 : 10, bold: j === 0 || j === 9, ...(j === 10 && cor === 'VERMELHO' ? { color: { argb: 'FF9C0006' } } : {}) });
      c.alignment = { vertical: 'middle', ...([0, 4, 5].includes(j) ? { horizontal: 'center' } : {}) };
      if (j < 2) c.fill = fundo(COR[cor]); if (TEXTO.has(j + 1) && !c.value?.formula) c.numFmt = '@';
    }); });
    w1.autoFilter = `A5:${letra(CAB_INV.length)}${5 + Math.max(1, inv.length)}`;

    // ── CADASTRO ──
    const w2 = aba('CADASTRO', 'FFC00000', { xSplit: 1, ySplit: 4 });
    topo(w2, 'Cadastro de produtos novos', 'A DESCRIÇÃO COMPLETA junta sozinha as colunas A a D: mude o nome nelas. Onde aparecer INFORMAR CA, digite o número na coluna CA: a marca sai do nome e fica só o CA (se o item não tem CA, deixe só a marca na coluna D).', CAB_CAD.length);
    cabecalho(w2, 4, CAB_CAD, (i) => (i < 6 ? AZUL : CINZA)); w2.getRow(4).height = 28;
    w2.getCell(4, 13).value = 'CHAVE'; w2.getColumn(13).width = 8; w2.getColumn(13).hidden = true;
    cad.forEach(({ v, semCa, chave }, i) => { w2.getCell(5 + i, 13).value = chave; v.forEach((x, j) => {
      const r = 5 + i, c = w2.getCell(r, j + 1); c.value = x === '' ? null : x;
      if (j === 3 && semCa) c.value = { formula: `IF(J${r}="","${x.replace(/"/g, '""')}","CA"&SUBSTITUTE(SUBSTITUTE(UPPER(J${r}),"CA","")," ",""))`, result: x };
      if (j === 4) c.value = { formula: `TRIM(A${r}&" "&B${r}&" "&C${r}&" "&D${r})`, result: x };
      if (j === 11) c.value = { formula: `IF(ISNUMBER(SEARCH("${PEDE_CA}",D${r})),"Falta informar o CA",IF(LEN(E${r})>70,"Nome com mais de 70 letras","Completo"))`, result: x };
      c.border = borda; c.font = fonte({ size: 9, bold: j === 4 }); c.alignment = { vertical: 'middle' };
      if ([2, 6].includes(j) || (j === 3 && !semCa)) c.numFmt = '@';   // célula com fórmula não pode ser texto
    }); });
    if (cad.length) w2.cond.push({ ref: `L5:L${fimCad}`, formula: '$L5<>"Completo"', cor: COR.AMARELO }, { ref: `D5:D${fimCad} J5:J${fimCad}`, formula: 'LEFT($L5,5)="Falta"', cor: COR.AMARELO });
    w2.autoFilter = `A4:${letra(CAB_CAD.length)}${4 + Math.max(1, cad.length)}`;
    return { arquivo: wb.gravar(), tot, pronta, cadastro: cad.length, linhas: inv.length };
  }
  const nomeArquivo = (filial, d, armazem) => `INVENTARIO - ${[filial, armazem].filter(Boolean).map(x => limpo(x).replace(/[\\/:*?"<>|]/g, ' ')).join(' - ')} - ${d.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }).replace(/\//g, '-')}.xlsx`;

  const api = { gerar, montar, ajustar, separar, nomeArquivo };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else raiz.PlanilhaPadrao = api;
})(typeof window !== 'undefined' ? window : globalThis);
