#!/usr/bin/env node
// sync-web.js — monta mobile/www a partir dos MESMOS arquivos da interface do
// desktop (index.html, style.css, renderer.js, mosaico.js, lib/, icons/) mais a
// camada Android (web/android-shim.js e web/android.css). Nada da interface é
// copiado à mão: rodar de novo sempre pega a versão atual do desktop.
'use strict';
const fs = require('fs');
const path = require('path');

const RAIZ = path.join(__dirname, '..', '..');           // projeto do desktop
const MOBILE = path.join(__dirname, '..');
const SAIDA = path.join(MOBILE, 'www');

function limpar(dir) { fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); }
function copiar(origem, destino) { fs.mkdirSync(path.dirname(destino), { recursive: true }); fs.copyFileSync(origem, destino); }
function trocar(texto, de, para, onde) {
  if (!texto.includes(de)) throw new Error('index.html mudou: não achei ' + onde + ' (' + de + ')');
  return texto.replace(de, para);
}

limpar(SAIDA);

// 1) arquivos da interface, sem alteração
['style.css', 'renderer.js', 'mosaico.js'].forEach((f) => copiar(path.join(RAIZ, f), path.join(SAIDA, f)));
// lib/vigia.js é só do Electron (CommonJS do processo principal); no Android o vigia é Java
fs.readdirSync(path.join(RAIZ, 'lib')).filter((f) => f.endsWith('.js') && f !== 'vigia.js')
  .forEach((f) => copiar(path.join(RAIZ, 'lib', f), path.join(SAIDA, 'lib', f)));
copiar(path.join(MOBILE, 'web', 'android-shim.js'), path.join(SAIDA, 'android-shim.js'));
copiar(path.join(MOBILE, 'web', 'android.css'), path.join(SAIDA, 'android.css'));

// 2) ícones: no desktop o main.js lista a pasta; aqui a lista é gerada agora
const iconesDir = path.join(RAIZ, 'icons');
const icones = [];
fs.readdirSync(iconesDir).sort().forEach((f) => {
  const m = /^(.+)\.(png|webp|jpe?g|gif|svg)$/i.exec(f);
  if (!m) return;
  copiar(path.join(iconesDir, f), path.join(SAIDA, 'icons', f));
  icones.push({ chave: m[1].toLowerCase(), src: 'icons/' + encodeURIComponent(f) });
});
fs.writeFileSync(path.join(SAIDA, 'icons-manifest.js'), 'window.__ICONES__ = ' + JSON.stringify(icones) + ';\n');

// 3) index.html: viewport de celular, CSS e scripts da camada Android
let html = fs.readFileSync(path.join(RAIZ, 'index.html'), 'utf8');
html = trocar(html, '<meta charset="UTF-8" />',
  '<meta charset="UTF-8" />\n  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />', 'o meta charset');
html = trocar(html, '<link rel="stylesheet" href="style.css" />',
  '<link rel="stylesheet" href="style.css" />\n  <link rel="stylesheet" href="android.css" />', 'o link do style.css');
html = trocar(html, '<script src="lib/planilha.js"></script>',
  '<script src="icons-manifest.js"></script>\n  <script src="android-shim.js"></script>\n  <script src="lib/planilha.js"></script>', 'o primeiro script');
fs.writeFileSync(path.join(SAIDA, 'index.html'), html);

console.log('www pronto: ' + fs.readdirSync(SAIDA).length + ' itens, ' + icones.length + ' ícones');
