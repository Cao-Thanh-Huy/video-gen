#!/usr/bin/env node
/**
 * Chụp ảnh History Chart THẬT từ MetaTrader 5 (ChartScreenShot 1366x768) thông qua cầu nối
 * PollVideoGenHistoryShotFlag() đang chạy sẵn trong TelegramNotifier.ex5.
 *
 * Dùng:
 *   node scripts/capture_mt5_history_charts.mjs <slug> [--trades 32] [--timeout 30]
 */
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_MT5_FILES_DIR =
  process.env.MT5_MQL5_FILES_DIR ||
  'C:\\Users\\os\\AppData\\Roaming\\MetaQuotes\\Terminal\\D0E8209F77C8CF37AD8BF550E51FF075\\MQL5\\Files';

function parseArgs(argv) {
  const slug = argv[2];
  let tradesOverride = null;
  let timeoutSec = 30;
  for (let i = 3; i < argv.length; i++) {
    if (argv[i] === '--trades' && argv[i + 1]) {
      tradesOverride = argv[++i].split(',').map(s => Number(s.trim())).filter(Number.isFinite);
    } else if (argv[i] === '--timeout' && argv[i + 1]) {
      timeoutSec = Math.max(5, Number(argv[++i]) || 30);
    }
  }
  return { slug, tradesOverride, timeoutSec };
}

async function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function main() {
  const { slug, tradesOverride, timeoutSec } = parseArgs(process.argv);
  if (!slug) {
    console.error('Usage: node scripts/capture_mt5_history_charts.mjs <slug> [--trades 32] [--timeout 30]');
    process.exit(1);
  }

  const root = path.resolve(process.cwd());
  const projDir = path.join(root, 'projects', slug);
  const outDir = path.join(projDir, 'output');
  const epPath = path.join(projDir, 'episode.json');
  const ledgerPath = path.join(root, 'data', 'ledger-100.json');

  const ep = JSON.parse(fs.readFileSync(epPath, 'utf8'));
  const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));

  const tradeNos = tradesOverride?.length
    ? tradesOverride
    : (Array.isArray(ep.seriesMeta?.tradeNumbers) && ep.seriesMeta.tradeNumbers.length
        ? ep.seriesMeta.tradeNumbers
        : (ep.zones || []).map(z => z.tradeData?.tradeNo).filter(Boolean));

  if (!tradeNos.length) {
    throw new Error(`Không tìm thấy danh sách lệnh nào cho tập ${slug}`);
  }

  const mt5FilesDir = DEFAULT_MT5_FILES_DIR;
  const shotsSubDir = path.join(mt5FilesDir, 'VG_Shots');
  fs.mkdirSync(shotsSubDir, { recursive: true });
  fs.mkdirSync(outDir, { recursive: true });

  const reqFile = path.join(mt5FilesDir, 'VG_HistoryShotReq.csv');
  const doneFile = path.join(mt5FilesDir, 'VG_HistoryShotDone.flag');
  if (fs.existsSync(doneFile)) fs.unlinkSync(doneFile);

  const reqLines = [];
  const planned = [];
  for (const n of tradeNos) {
    const tr = ledger.trades.find(t => Number(t.tradeNo) === Number(n));
    if (!tr) continue;
    const padNo = String(n).padStart(3, '0');
    const relOut = `VG_Shots\\history-chart-${padNo}.png`;
    const mt5Png = path.join(mt5FilesDir, relOut);
    if (fs.existsSync(mt5Png)) fs.unlinkSync(mt5Png);

    const entryUnix = Math.floor(Number(tr.entryTimeMsc || 0) / 1000);
    const exitUnix = Math.floor(Number(tr.exitTimeMsc || 0) / 1000);
    const tf = String(tr.waveTimeframe || 'H1').toUpperCase();
    // Với lệnh siêu ngắn S5 (chỉ có tick) vẫn chụp nến M1 trên MT5
    const safeTf = tf === 'S5' ? 'M1' : tf;
    const moveUnit = String(tr.moveUnit || 'pip').replace(/\|/g, '');

    reqLines.push([
      relOut,
      tr.symbol,
      safeTf,
      tr.side,
      Number(tr.volume || 0).toFixed(2),
      entryUnix,
      exitUnix,
      Number(tr.entryPrice || 0),
      Number(tr.exitPrice || 0),
      Number(tr.sl || 0),
      Number(tr.netProfit || 0).toFixed(2),
      Number(tr.rMultiple || 0).toFixed(2),
      Number(tr.tradeNo),
      Number(tr.pipsMoved || 0).toFixed(1),
      moveUnit
    ].join('|'));

    planned.push({
      tradeNo: Number(tr.tradeNo),
      symbol: tr.symbol,
      mt5Png,
      destPng: path.join(outDir, `history-chart-${padNo}.png`)
    });
  }

  fs.writeFileSync(reqFile, reqLines.join('\n') + '\n', 'utf8');

  const deadline = Date.now() + timeoutSec * 1000;
  while (Date.now() < deadline) {
    if (fs.existsSync(doneFile)) break;
    await sleep(250);
  }

  if (!fs.existsSync(doneFile)) {
    throw new Error(`Hết thời gian chờ (${timeoutSec}s) TelegramNotifier.ex5 chụp ảnh MT5. Kiểm tra xem TelegramNotifier có đang chạy trên MT5 không.`);
  }

  const doneBody = fs.readFileSync(doneFile, 'utf8').trim();
  const copied = [];
  for (const item of planned) {
    if (fs.existsSync(item.mt5Png) && fs.statSync(item.mt5Png).size > 1000) {
      fs.copyFileSync(item.mt5Png, item.destPng);
      copied.push({
        tradeNo: item.tradeNo,
        symbol: item.symbol,
        file: item.destPng,
        bytes: fs.statSync(item.destPng).size
      });
    }
  }

  console.log(JSON.stringify({
    status: copied.length === planned.length ? 'ok' : 'partial',
    slug,
    mt5Report: doneBody,
    captured: copied
  }, null, 2));

  if (!copied.length) process.exit(1);
}

main().catch(err => {
  console.error(err?.message || err);
  process.exit(1);
});
