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
  let timeoutSec = 25;
  let delayMs = 3500;
  for (let i = 3; i < argv.length; i++) {
    if (argv[i] === '--trades' && argv[i + 1]) {
      tradesOverride = argv[++i].split(',').map(s => Number(s.trim())).filter(Number.isFinite);
    } else if (argv[i] === '--timeout' && argv[i + 1]) {
      timeoutSec = Math.max(5, Number(argv[++i]) || 25);
    } else if (argv[i] === '--delay' && argv[i + 1]) {
      delayMs = Math.max(500, Number(argv[++i]) || 3500);
    }
  }
  return { slug, tradesOverride, timeoutSec, delayMs };
}

async function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function main() {
  const { slug, tradesOverride, timeoutSec, delayMs } = parseArgs(process.argv);
  if (!slug) {
    console.error('Usage: node scripts/capture_mt5_history_charts.mjs <slug> [--trades 32] [--timeout 25] [--delay 3500]');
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

  // Chụp TUẦN TỰ TỪNG LỆNH MỘT (có nghỉ cooldown giữa các lệnh) để tránh làm tăng RAM
  // hoặc làm chậm nhịp tim s00_radar.txt trên máy live MT5 6 GB RAM.
  const copied = [];
  const reports = [];
  let totalPlanned = 0;

  for (let idx = 0; idx < tradeNos.length; idx++) {
    const n = tradeNos[idx];
    const tr = ledger.trades.find(t => Number(t.tradeNo) === Number(n));
    if (!tr) continue;
    totalPlanned++;

    const padNo = String(n).padStart(3, '0');
    const relOut = `VG_Shots\\history-chart-${padNo}.png`;
    const mt5Png = path.join(mt5FilesDir, relOut);
    const destPng = path.join(outDir, `history-chart-${padNo}.png`);
    if (fs.existsSync(mt5Png)) fs.unlinkSync(mt5Png);
    if (fs.existsSync(doneFile)) fs.unlinkSync(doneFile);

    const entryUnix = Math.floor(Number(tr.entryTimeMsc || 0) / 1000);
    const exitUnix = Math.floor(Number(tr.exitTimeMsc || 0) / 1000);
    const tf = String(tr.waveTimeframe || 'H1').toUpperCase();
    // Với lệnh siêu ngắn S5 (chỉ có tick) vẫn chụp nến M1 trên MT5
    const safeTf = tf === 'S5' ? 'M1' : tf;
    const moveUnit = String(tr.moveUnit || 'pip').replace(/\|/g, '');

    const reqLine = [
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
    ].join('|');

    fs.writeFileSync(reqFile, reqLine + '\n', 'utf8');

    const deadline = Date.now() + timeoutSec * 1000;
    while (Date.now() < deadline) {
      if (fs.existsSync(doneFile)) break;
      await sleep(250);
    }

    if (!fs.existsSync(doneFile)) {
      throw new Error(`Hết thời gian chờ (${timeoutSec}s) TelegramNotifier.ex5 chụp ảnh MT5 cho lệnh #${padNo}.`);
    }

    reports.push(fs.readFileSync(doneFile, 'utf8').trim());
    try { fs.unlinkSync(doneFile); } catch { /* ignore */ }

    if (fs.existsSync(mt5Png) && fs.statSync(mt5Png).size > 1000) {
      fs.copyFileSync(mt5Png, destPng);
      copied.push({
        tradeNo: Number(tr.tradeNo),
        symbol: tr.symbol,
        file: destPng,
        bytes: fs.statSync(destPng).size
      });
      // Dọn bản tạm trong thư mục MQL5\Files\VG_Shots để giữ nhẹ ổ đĩa MT5
      try { fs.unlinkSync(mt5Png); } catch { /* ignore */ }
    }

    if (idx < tradeNos.length - 1 && delayMs > 0) {
      await sleep(delayMs);
    }
  }

  console.log(JSON.stringify({
    status: copied.length === totalPlanned ? 'ok' : 'partial',
    slug,
    mode: 'sequential-single-shot',
    delayMs,
    mt5Report: reports.join('\n'),
    captured: copied
  }, null, 2));

  if (!copied.length) process.exit(1);
}

main().catch(err => {
  console.error(err?.message || err);
  process.exit(1);
});
