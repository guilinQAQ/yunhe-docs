"use strict";

const { contextBridge, ipcRenderer } = require("electron");

// Expose only the narrow desktop capabilities needed by the web UI. The page
// still runs with contextIsolation, sandbox and without Node.js integration.
contextBridge.exposeInMainWorld("yunheDesktop", Object.freeze({
  isDesktop: true,
  platform: process.platform,
  exportPdf: () => ipcRenderer.invoke("yunhe:export-pdf"),
}));
