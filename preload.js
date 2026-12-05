// preload.js — roda num contexto isolado, com acesso ao Node, mas expõe
// só um punhado de funções específicas para a janela (renderer.js) via
// contextBridge. A janela em si nunca tem acesso direto ao Node/fs/net —
// só ao que é explicitamente exposto aqui.

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getPerfil: () => ipcRenderer.invoke('perfil:get'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (parcial) => ipcRenderer.invoke('settings:set', parcial),
  perfisListar: () => ipcRenderer.invoke('perfis:listar'),
  perfisCriar: (nome) => ipcRenderer.invoke('perfis:criar', nome),
  perfisAbrir: (nome) => ipcRenderer.invoke('perfis:abrir', nome),
  perfisRenomear: (antigo, novo) => ipcRenderer.invoke('perfis:renomear', antigo, novo),
  perfisExcluir: (nome) => ipcRenderer.invoke('perfis:excluir', nome),
  perfisAtalho: (nome) => ipcRenderer.invoke('perfis:atalho', nome),
  perfisPastaIcones: (nome) => ipcRenderer.invoke('perfis:pasta-icones', nome),
  listarIcones: () => ipcRenderer.invoke('icons:list'),
  fetchSinais: (url) => ipcRenderer.invoke('sinais:fetch', url),
  setAlwaysOnTop: (flag) => ipcRenderer.invoke('window:set-always-on-top', flag),
  garantirTamanho: (largura, altura) => ipcRenderer.invoke('window:garantir-tamanho', largura, altura),
  minimize: () => ipcRenderer.send('window:minimize'),
  close: () => ipcRenderer.send('window:close'),
  focarJanela: () => ipcRenderer.send('window:focus'),
  piscarJanela: () => ipcRenderer.send('window:flash'),
});
