#!/usr/bin/env node
/**
 * Sinh ảnh MT5 History Chart (output/history-chart-<NN>.png) cho mọi lệnh thuộc 1 tập.
 * Dùng: node scripts/generate_history_charts.mjs <slug>
 */
import fs from 'node:fs';
import path from 'node:path';
import { renderMt5HistoryChartCard } from '../src/engine/mt5-history-card.mjs';

const slug = process.argv[2];
if (!slug) {
  console.error('Usage: node scripts/generate_history_charts.mjs <slug>');
  process.exit(1);
}

const root = path.resolve(process.cwd());
const projDir = path.join(root, 'projects', slug);
const epPath = path.join(projDir, 'episode.json');
const ledgerPath = path.join(root, 'data', 'ledger-100.json');
const extBarsPath = path.join(projDir, 'mt5-history-bars.json');

const ep = JSON.parse(fs.readFileSync(epPath, 'utf8'));
const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
const extBars = fs.existsSync(extBarsPath) ? JSON.parse(fs.readFileSync(extBarsPath, 'utf8')) : {};
const tradeNos = Array.isArray(ep.seriesMeta?.tradeNumbers) && ep.seriesMeta.tradeNumbers.length
  ? ep.seriesMeta.tradeNumbers
  : (ep.zones || []).map(z => z.tradeData?.tradeNo).filter(Boolean);

const outFiles = [];
for (const n of tradeNos) {
  const tr = ledger.trades.find(t => Number(t.tradeNo) === Number(n));
  if (!tr) continue;
  const ext = extBars[String(n)] || {};
  const outPng = path.join(projDir, 'output', `history-chart-${String(n).padStart(3, '0')}.png`);
  renderMt5HistoryChartCard(tr, outPng, {
    bars: ext.bars || tr.wave,
    timeframe: ext.timeframe || tr.waveTimeframe,
    targetTrades: ledger.targetTrades || 100
  });
  outFiles.push(outPng);
}

console.log(JSON.stringify({ status: 'ok', slug, count: outFiles.length, files: outFiles }, null, 2));
