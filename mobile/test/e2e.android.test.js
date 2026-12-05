// Teste de interface do app Android: carrega mobile/www (a MESMA interface do
// desktop + android-shim.js) num Chromium com tela de celular e plugin nativo
// simulado. Confere: ponte window.api -> plugin, notificações (sem aviso em
// dobro quando o serviço roda), botão voltar, layout de celular.
// Precisa do pacote "playwright" e de mobile/www (npm run web); senão é pulado.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const http = require('http');
const path = require('path');

let chromium = null;
try { ({ chromium } = require('playwright')); } catch (e) { /* sem playwright */ }
const WWW = path.join(__dirname, '..', 'www');
const pronto = !!chromium && fs.existsSync(path.join(WWW, 'index.html'));

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp' };
function servir() {
  const srv = http.createServer((req, res) => {
    const arq = path.join(WWW, decodeURIComponent(req.url.split('?')[0]).replace(/^\/$/, '/index.html'));
    if (!arq.startsWith(WWW) || !fs.existsSync(arq)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(arq)] || 'application/octet-stream' });
    res.end(fs.readFileSync(arq));
  });
  return new Promise((ok) => srv.listen(0, '127.0.0.1', () => ok(srv)));
}

const URL_A = 'https://exemplo.com/sinais.csv';
const csv = (linhas) => 'Item,ROI_Prev_%,Ação,Alvo_Entrada,Alvo_Saída\n' + linhas.join('\n') + '\n';

// Plugin nativo de mentira, no navegador: guarda as chamadas para o teste conferir.
function instalarPlugin(opcoes) {
  window.__chamadas = [];
  window.__csv = {};
  window.__cfg = '';
  const reg = (n, a) => window.__chamadas.push([n, a]);
  const estado = () => ({ rodando: opcoes.rodando, notificacoes: true, bateriaLivre: opcoes.bateriaLivre });
  const metodos = {
    getConfig: async () => ({ json: window.__cfg }),
    setConfig: async (a) => { window.__cfg = a.json; },
    estado: async () => estado(),
    vigiaLigar: async () => { opcoes.rodando = true; return estado(); },
    vigiaDesligar: async () => { opcoes.rodando = false; return estado(); },
    pedirPermissao: async () => estado(),
    fetchText: async (a) => {
      const t = window.__csv[a.url];
      return t === undefined ? { ok: false, error: 'A planilha respondeu com o código HTTP 404.' } : { ok: true, csv: t };
    },
    notificar: async () => {},
    minimizar: async () => {},
    abrirConfigBateria: async () => {},
  };
  window.Capacitor = {
    registerPlugin: () => new Proxy({}, { get: (_, nome) => (a) => { reg(nome, a); return metodos[nome](a); } }),
  };
}

async function abrir(browser, url, opcoes, viewport) {
  const ctx = await browser.newContext({ viewport: viewport || { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const erros = [];
  page.on('pageerror', (e) => erros.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/ERR_|fonts\.g/.test(m.text())) erros.push(m.text()); });
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.addInitScript(instalarPlugin, opcoes);
  await page.goto(url);
  return { ctx, page, erros };
}

const chamadas = (page, nome) => page.evaluate((n) => window.__chamadas.filter((c) => c[0] === n).map((c) => c[1]), nome);

async function configurarLink(page) {
  await page.evaluate(([u, c]) => { window.__csv[u] = c; }, [URL_A, csv(['Sunflower,"5,5%",aguardando,"0,5",', 'Gold,"-4%",aguardando,,"7"'])]);
  // sem link, o app já abre o painel de configurações sozinho
  await page.waitForSelector('#painel-config.aberto');
  await page.fill('#input-url', URL_A);
  await page.click('#btn-salvar-config');
  await page.waitForSelector('.linha, #estado-sem-sinais:not([hidden])', { timeout: 5000 });
}

test('app Android: ponte, notificações, voltar e layout', { skip: !pronto && 'sem playwright ou sem mobile/www (rode: npm run web)' }, async () => {
  const srv = await servir();
  const base = 'http://127.0.0.1:' + srv.address().port + '/';
  const browser = await chromium.launch();
  try {
    // ---------------- serviço NÃO rodando: a interface avisa sozinha ----------------
    {
      const { ctx, page, erros } = await abrir(browser, base, { rodando: false, bateriaLivre: false });
      await page.waitForSelector('#estado-vazio:not([hidden])');
      assert.ok(await page.evaluate(() => document.documentElement.classList.contains('android')), 'classe .android');
      for (const id of ['btn-minimizar', 'btn-fechar', 'btn-perfis']) {
        assert.strictEqual(await page.isVisible('#' + id), false, id + ' deveria estar escondido no celular');
      }
      assert.ok(await page.isVisible('#btn-config'), 'engrenagem visível');
      const largura = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
      assert.ok(largura[0] <= largura[1], 'sem rolagem horizontal da página: ' + largura);

      await configurarLink(page);
      assert.strictEqual((await chamadas(page, 'setConfig')).length >= 1, true, 'configuração foi para o plugin nativo');
      const salvo = JSON.parse(await page.evaluate(() => window.__cfg));
      assert.strictEqual(salvo.sheetUrl, URL_A);
      assert.strictEqual((await chamadas(page, 'vigiaLigar')).length, 1, 'ligou o vigia ao salvar o link');
      assert.deepStrictEqual((await chamadas(page, 'fetchText'))[0], { url: URL_A }, 'busca passou pelo plugin');

      // o vigia está rodando agora (mock) => a interface NÃO notifica (evita aviso em dobro)
      await page.evaluate(([u, c]) => { window.__csv[u] = c; }, [URL_A, csv(['Sunflower,"5,5%",COMPRAR,"0,5",', 'Gold,"-4%",aguardando,,"7"'])]);
      await page.click('#btn-atualizar');
      await page.waitForSelector('.linha--compra, .linha.compra, .linha');
      await page.waitForTimeout(400);
      assert.strictEqual((await chamadas(page, 'notificar')).length, 0, 'com o serviço rodando a interface não notifica');

      // desliga o vigia pela configuração => agora a interface notifica
      await page.click('#btn-config');
      await page.uncheck('#input-bandeja');
      await page.click('#btn-salvar-config');
      assert.strictEqual((await chamadas(page, 'vigiaDesligar')).length, 1);
      await page.evaluate(([u, c]) => { window.__csv[u] = c; }, [URL_A, csv(['Sunflower,"5,5%",COMPRAR,"0,5",', 'Gold,"-4%",VENDER Stop Loss,,"7"'])]);
      await page.click('#btn-atualizar');
      await page.waitForFunction(() => window.__chamadas.some((c) => c[0] === 'notificar'), null, { timeout: 5000 });
      const aviso = (await chamadas(page, 'notificar'))[0];
      assert.match(aviso.titulo, /VENDER — Gold/);
      assert.match(aviso.corpo, /ROI -4,0%/);
      assert.strictEqual(aviso.tag, 'sfl-gold-sell');

      // botão voltar: fecha a configuração; sem nada aberto devolve false
      await page.click('#btn-config');
      await page.waitForSelector('#painel-config.aberto');
      assert.strictEqual(await page.evaluate(() => window.__sflVoltar()), true);
      await page.waitForSelector('#painel-config:not(.aberto)');
      assert.strictEqual(await page.evaluate(() => window.__sflVoltar()), false);

      // textos do painel trocados para o vocabulário do celular
      await page.click('#btn-config');
      assert.match(await page.textContent('#input-bandeja + span'), /Continuar vigiando com o app fechado/);
      assert.strictEqual(await page.isVisible('.android-bateria button'), true, 'botão de bateria aparece se não liberado');
      await page.screenshot({ path: process.env.SHOT_DIR ? path.join(process.env.SHOT_DIR, 'config.png') : undefined, ...(process.env.SHOT_DIR ? {} : { type: 'png' }) });
      assert.deepStrictEqual(erros, [], 'erros na página: ' + erros.join(' | '));
      await ctx.close();
    }

    // ---------------- mosaico em retrato e paisagem ----------------
    {
      const { ctx, page, erros } = await abrir(browser, base, { rodando: true, bateriaLivre: true });
      await page.waitForSelector('#estado-vazio:not([hidden])');
      await configurarLink(page);
      await page.click('#btn-mosaico');
      await page.waitForSelector('#mosaico-area:not([hidden])');
      await page.waitForTimeout(600);
      if (process.env.SHOT_DIR) await page.screenshot({ path: path.join(process.env.SHOT_DIR, 'mosaico-retrato.png') });
      const m = await page.evaluate(() => { const a = document.getElementById('mosaico-area'); return { w: a.clientWidth, sw: a.scrollWidth, widgets: document.querySelectorAll('.widget').length }; });
      assert.ok(m.widgets >= 1, 'mosaico criou widgets');
      await page.setViewportSize({ width: 915, height: 412 });
      await page.waitForTimeout(600);
      if (process.env.SHOT_DIR) await page.screenshot({ path: path.join(process.env.SHOT_DIR, 'mosaico-paisagem.png') });
      assert.deepStrictEqual(erros, [], 'erros na página: ' + erros.join(' | '));
      await ctx.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }
});
