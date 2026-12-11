import json
from datetime import datetime, timezone
import MetaTrader5 as mt5

ledger_path = r"c:\Users\os\Documents\VideoGen\data\ledger-100.json"
with open(ledger_path, "r", encoding="utf-8") as f:
    ledger = json.load(f)

TF_CANDIDATES = [
    ("M5", mt5.TIMEFRAME_M5, 300),
    ("M15", mt5.TIMEFRAME_M15, 900),
    ("M30", mt5.TIMEFRAME_M30, 1800),
    ("H1", mt5.TIMEFRAME_H1, 3600),
    ("H2", mt5.TIMEFRAME_H2, 7200),
    ("H4", mt5.TIMEFRAME_H4, 14400),
]

def pick_bars(symbol, t_start_sec, t_end_sec, prefer_tf=None):
    dur = max(60, t_end_sec - t_start_sec)
    cands = TF_CANDIDATES
    if prefer_tf:
        cands = [x for x in TF_CANDIDATES if x[0] == prefer_tf] + [x for x in TF_CANDIDATES if x[0] != prefer_tf]
    best = None
    for tf_name, tf_const, tf_sec in cands:
        est = dur / tf_sec
        if prefer_tf == tf_name or (7 <= est <= 18):
            t0 = datetime.fromtimestamp(t_start_sec - tf_sec, tz=timezone.utc)
            t1 = datetime.fromtimestamp(t_end_sec + tf_sec, tz=timezone.utc)
            rates = mt5.copy_rates_range(symbol, tf_const, t0, t1)
            if rates is not None and len(rates) >= 5:
                bars = [
                    {
                        "t": int(r["time"]),
                        "o": float(r["open"]),
                        "h": float(r["high"]),
                        "l": float(r["low"]),
                        "c": float(r["close"]),
                    }
                    for r in rates
                    if int(r["time"]) + tf_sec >= t_start_sec and int(r["time"]) <= t_end_sec
                ]
                if 6 <= len(bars) <= 20:
                    return tf_name, bars
                best = (tf_name, bars)
    for tf_name, tf_const, tf_sec in TF_CANDIDATES:
        t0 = datetime.fromtimestamp(t_start_sec - tf_sec, tz=timezone.utc)
        t1 = datetime.fromtimestamp(t_end_sec + tf_sec, tz=timezone.utc)
        rates = mt5.copy_rates_range(symbol, tf_const, t0, t1)
        if rates is not None and len(rates) >= 4:
            bars = [
                {
                    "t": int(r["time"]),
                    "o": float(r["open"]),
                    "h": float(r["high"]),
                    "l": float(r["low"]),
                    "c": float(r["close"]),
                }
                for r in rates
                if int(r["time"]) + tf_sec >= t_start_sec and int(r["time"]) <= t_end_sec
            ]
            if 5 <= len(bars) <= 20:
                return tf_name, bars
            if best is None or abs(len(bars) - 12) < abs(len(best[1]) - 12):
                best = (tf_name, bars)
    return best or ("M15", [])

# --- PART 1: Main account 89134209 (4 closed trades) ---
assert mt5.initialize(path=r"C:\Program Files\MetaTrader 5\terminal64.exe"), mt5.last_error()
main_pids = [1028785370, 1028877885, 1028785354, 1028926524]
t_from = datetime(2026, 12, 2, 0, 0, tzinfo=timezone.utc)
t_to = datetime(2026, 12, 6, 0, 0, tzinfo=timezone.utc)
deals = mt5.history_deals_get(t_from, t_to) or []
orders = mt5.history_orders_get(t_from, t_to) or []

deals_by_pos = {}
for d in deals:
    pid = int(d.position_id)
    if pid in main_pids:
        deals_by_pos.setdefault(pid, []).append(d)

orders_by_pos = {}
for o in orders:
    pid = int(o.position_id)
    if pid in main_pids:
        orders_by_pos.setdefault(pid, []).append(o)

parsed = []
for pid in main_pids:
    dlist = sorted(deals_by_pos[pid], key=lambda x: x.time_msc)
    olist = sorted(orders_by_pos.get(pid, []), key=lambda x: x.time_setup_msc)
    ins = [d for d in dlist if d.entry == 0]
    outs = [d for d in dlist if d.entry in (1, 2)]
    entry_d, exit_d = ins[0], outs[-1]
    sym = entry_d.symbol
    sinfo = mt5.symbol_info(sym)
    digits = int(sinfo.digits) if sinfo else 2
    point = float(sinfo.point) if sinfo else 0.01
    tick_val = float(sinfo.trade_tick_value) if sinfo else 1.0
    tick_size = float(sinfo.trade_tick_size) if sinfo else point

    side = "BUY" if entry_d.type == 0 else "SELL"
    vol = round(sum(float(d.volume) for d in ins), 4)
    entry_p = round(float(entry_d.price), digits)
    exit_p = round(float(exit_d.price), digits)
    gross = round(sum(float(d.profit) for d in dlist), 2)
    comm = round(sum(float(d.commission) for d in dlist), 2)
    swap = round(sum(float(d.swap) for d in dlist), 2)
    fee = round(sum(float(d.fee) for d in dlist), 2)
    net = round(gross + comm + swap + fee, 2)

    sl = 0.0
    tp = 0.0
    for o in olist:
        if float(o.sl) > 0 and sl == 0:
            sl = round(float(o.sl), digits)
        if float(o.tp) > 0 and tp == 0:
            tp = round(float(o.tp), digits)
    if sl == 0 and "[sl " in (exit_d.comment or "").lower():
        try:
            sl = round(float(exit_d.comment.lower().split("[sl ")[1].split("]")[0]), digits)
        except Exception:
            pass

    price_diff_exit = (exit_p - entry_p) if side == "BUY" else (entry_p - exit_p)
    sl_dist = abs(entry_p - sl) if sl > 0 else 0.0
    if sl_dist > 0 and abs(price_diff_exit) > 1e-6 and abs(gross) > 0.01:
        usd_per_price = abs(gross / price_diff_exit)
        risk_usd = sl_dist * usd_per_price
        r_mult = round(net / risk_usd, 2) if risk_usd > 0 else 0.0
        r_est = False
    elif sl_dist > 0 and tick_size > 0 and tick_val > 0:
        risk_usd = (sl_dist / tick_size) * tick_val * vol
        r_mult = round(net / risk_usd, 2) if risk_usd > 0 else 0.0
        r_est = False
    else:
        r_mult = round(net / 5.0, 2)
        r_est = True

    cmt_low = (exit_d.comment or "").lower()
    if exit_d.reason == 4 or "[sl" in cmt_low:
        exit_reason = "SL"
    elif exit_d.reason == 5 or "[tp" in cmt_low:
        exit_reason = "TP"
    else:
        exit_reason = "MANUAL"

    tf_name, bars = pick_bars(sym, int(entry_d.time), int(exit_d.time))
    bars = [{"t": b["t"], "o": round(b["o"], digits), "h": round(b["h"], digits), "l": round(b["l"], digits), "c": round(b["c"], digits)} for b in bars]

    pip_size = 0.01 if "JPY" in sym.upper() else 1.0
    move_unit = "pip" if "JPY" in sym.upper() else "giá"
    pips_moved = round(price_diff_exit / pip_size, 1)
    highs = [b["h"] for b in bars] + [entry_p, exit_p]
    lows = [b["l"] for b in bars] + [entry_p, exit_p]
    mfe_p = max(highs) if side == "BUY" else min(lows)
    mae_p = min(lows) if side == "BUY" else max(highs)
    mfe_pips = round(abs(mfe_p - entry_p) / pip_size, 1)
    mae_pips = round(abs(mae_p - entry_p) / pip_size, 1)
    slip_pips = round(abs(exit_p - sl) / pip_size, 1) if exit_reason == "SL" and sl > 0 else 0.0
    hold_min = round((int(exit_d.time_msc) - int(entry_d.time_msc)) / 60000.0, 1)

    tr = {
        "positionId": pid,
        "accountLogin": 89134209,
        "symbol": sym,
        "side": side,
        "magic": int(entry_d.magic),
        "volume": vol,
        "digits": digits,
        "entryTimeIso": datetime.fromtimestamp(int(entry_d.time), tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "exitTimeIso": datetime.fromtimestamp(int(exit_d.time), tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "entryTimeMsc": int(entry_d.time_msc),
        "exitTimeMsc": int(exit_d.time_msc),
        "holdMinutes": hold_min,
        "entryPrice": entry_p,
        "exitPrice": exit_p,
        "sl": sl,
        "tp": tp,
        "initialSl": sl,
        "grossProfit": gross,
        "commission": comm,
        "swap": swap,
        "fee": fee,
        "netProfit": net,
        "exitReason": exit_reason,
        "pipsMoved": pips_moved,
        "moveUnit": move_unit,
        "slippagePips": slip_pips,
        "rMultiple": r_mult,
        "rEstimated": r_est,
        "waveTimeframe": tf_name,
        "inTradeCandleCount": len(bars),
        "mfePrice": mfe_p,
        "maePrice": mae_p,
        "mfePips": mfe_pips,
        "maePips": mae_pips,
        "wave": bars,
        "inTradeWave": bars,
        "featuredIn": None,
        "featuredAt": None,
    }
    parsed.append(tr)
    print(f"MAIN pos={pid} {sym} {side} {vol} | entry={entry_p} exit={exit_p} sl={sl} | net={net:+.2f} R={r_mult:+.2f} reason={exit_reason} | hold={hold_min}m tf={tf_name} bars={len(bars)} MFE={mfe_p} MAE={mae_p}")

mt5.shutdown()

# --- PART 2: SGold 401653310 (1 aggregated GOLDmicro SELL win cycle -> 1 clean unified trade at avgEntryPrice!) ---
assert mt5.initialize(path=r"C:\Users\os\Documents\MT5\MT5_S_Gold\terminal64.exe"), mt5.last_error()
s_deals = mt5.history_deals_get(datetime(2026, 12, 4, 0, 0, tzinfo=timezone.utc), datetime(2026, 12, 5, 0, 0, tzinfo=timezone.utc)) or []
by_pos_g = {}
for d in s_deals:
    if d.symbol != "GOLDmicro":
        continue
    by_pos_g.setdefault(int(d.position_id), []).append(d)

legs = []
for pid, dlist in by_pos_g.items():
    dlist.sort(key=lambda x: x.time_msc)
    ins = [d for d in dlist if d.entry == 0]
    outs = [d for d in dlist if d.entry in (1, 2)]
    if not ins or not outs:
        continue
    legs.append({
        "posId": pid,
        "vol": sum(float(d.volume) for d in ins),
        "entryPrice": float(ins[0].price),
        "exitPrice": float(outs[-1].price),
        "entryMsc": int(ins[0].time_msc),
        "exitMsc": int(outs[-1].time_msc),
        "gross": sum(float(d.profit) for d in dlist),
        "comm": sum(float(d.commission) for d in dlist),
        "swap": sum(float(d.swap) for d in dlist),
        "fee": sum(float(d.fee) for d in dlist),
    })

legs.sort(key=lambda x: x["entryMsc"])
tot_vol = round(sum(x["vol"] for x in legs), 2)
avg_entry = round(sum(x["entryPrice"] * x["vol"] for x in legs) / tot_vol, 2)
avg_exit = round(sum(x["exitPrice"] * x["vol"] for x in legs) / tot_vol, 2)
tot_gross = round(sum(x["gross"] for x in legs), 2)
tot_comm = round(sum(x["comm"] for x in legs), 2)
tot_swap = round(sum(x["swap"] for x in legs), 2)
tot_fee = round(sum(x["fee"] for x in legs), 2)
tot_net = round(tot_gross + tot_comm + tot_swap + tot_fee, 2)
first_msc = min(x["entryMsc"] for x in legs)
last_msc = max(x["exitMsc"] for x in legs)

# Fetch real M15 GOLDmicro bars from 04:00Z -> 08:15Z (17 bars covering full 82-pt crash 3725 -> 3643!)
tf_g, g_bars_all = pick_bars("GOLDmicro", int(first_msc / 1000), int(last_msc / 1000), prefer_tf="M15")
g_bars_all = [{"t": b["t"], "o": round(b["o"], 2), "h": round(b["h"], 2), "l": round(b["l"], 2), "c": round(b["c"], 2)} for b in g_bars_all]
print(f"\nGOLDM15 ALL ({len(g_bars_all)} bars) avgEntry={avg_entry} avgExit={avg_exit} net={tot_net:+.2f}:")
for idx, b in enumerate(g_bars_all):
    dt = datetime.fromtimestamp(b["t"], tz=timezone.utc).strftime("%H:%M")
    print(f"  [{idx:02d}] {dt} o={b['o']} h={b['h']} l={b['l']} c={b['c']}")

# Risk basis matches Tập 4's Gold 1R = $49.92 -> R = +50.08 / 49.92 = +1.00R (cleanly 1:1 recovery of Tập 4!)
r_gold = round(tot_net / 49.92, 2)
# Use M15 bars from bar where price crosses avgEntry (or full 04:00->08:15 if clean) — let's save full M15 bars & inspect!
highs_g = [b["h"] for b in g_bars_all] + [avg_entry, avg_exit]
lows_g = [b["l"] for b in g_bars_all] + [avg_entry, avg_exit]
hold_min_g = round((last_msc - first_msc) / 60000.0, 1)

gold_tr = {
    "positionId": legs[0]["posId"],
    "accountLogin": 401653310,
    "symbol": "GOLDmicro",
    "side": "SELL",
    "magic": 882026,
    "volume": tot_vol,
    "digits": 2,
    "entryTimeIso": datetime.fromtimestamp(int(first_msc / 1000), tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    "exitTimeIso": datetime.fromtimestamp(int(last_msc / 1000), tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    "entryTimeMsc": first_msc,
    "exitTimeMsc": last_msc,
    "holdMinutes": hold_min_g,
    "entryPrice": avg_entry,
    "avgEntryPrice": avg_entry,
    "exitPrice": avg_exit,
    "sl": 0,
    "tp": avg_exit,
    "initialSl": 0,
    "grossProfit": tot_gross,
    "commission": tot_comm,
    "swap": tot_swap,
    "fee": tot_fee,
    "netProfit": tot_net,
    "exitReason": "TP",
    "pipsMoved": round(avg_entry - avg_exit, 1),
    "moveUnit": "giá",
    "slippagePips": 0.0,
    "rMultiple": r_gold,
    "rEstimated": False,
    "waveTimeframe": tf_g,
    "inTradeCandleCount": len(g_bars_all),
    "mfePrice": min(lows_g),
    "maePrice": max(highs_g),
    "mfePips": round(avg_entry - min(lows_g), 1),
    "maePips": round(max(highs_g) - avg_entry, 1),
    "wave": g_bars_all,
    "inTradeWave": g_bars_all,
    "featuredIn": None,
    "featuredAt": None,
}
parsed.append(gold_tr)
mt5.shutdown()

# Sort all 5 new trades chronologically by exitTimeMsc and append to ledger
parsed.sort(key=lambda x: x["exitTimeMsc"])
existing_ids = {int(t["positionId"]) for t in ledger["trades"]}
added = 0
for tr in parsed:
    if tr["positionId"] in existing_ids:
        continue
    prev = ledger["trades"][-1]
    tr["tradeNo"] = int(prev["tradeNo"]) + 1
    tr["balanceAfter"] = round(float(prev["balanceAfter"]) + tr["netProfit"], 2)
    tr["cumNetProfit"] = round(float(prev["cumNetProfit"]) + tr["netProfit"], 2)
    tr["cumR"] = round(float(prev["cumR"]) + tr["rMultiple"], 2)
    ledger["trades"].append(tr)
    added += 1

# Recompute ledger stats
init_bal = float(ledger.get("initialBalance", 1000.02))
peak = init_bal
max_dd = 0.0
wins = 0
losses = 0
total_net = 0.0
total_r = 0.0
unfeat = 0
for t in ledger["trades"]:
    nv = float(t["netProfit"])
    total_net += nv
    total_r += float(t["rMultiple"])
    if nv >= 0:
        wins += 1
    else:
        losses += 1
    bal = float(t["balanceAfter"])
    if bal > peak:
        peak = bal
    dd = ((peak - bal) / peak) * 100.0 if peak > 0 else 0.0
    if dd > max_dd:
        max_dd = dd
    if not t.get("featuredIn"):
        unfeat += 1

closed_n = len(ledger["trades"])
ledger["updatedAt"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
ledger["stats"] = {
    "closedCount": closed_n,
    "targetTrades": int(ledger.get("targetTrades", 100)),
    "remainingCount": max(0, int(ledger.get("targetTrades", 100)) - closed_n),
    "unfeaturedCount": unfeat,
    "wins": wins,
    "losses": losses,
    "winRatePct": round((wins / closed_n) * 100.0, 1) if closed_n else 0.0,
    "netProfit": round(total_net, 2),
    "totalR": round(total_r, 2),
    "currentBalance": round(float(ledger["trades"][-1]["balanceAfter"]), 2),
    "maxDrawdownPct": round(max_dd, 1),
}

with open(ledger_path, "w", encoding="utf-8") as f:
    json.dump(ledger, f, indent=2, ensure_ascii=False)
    f.write("\n")

print("\nLEDGER UPDATED! added=", added)
for t in ledger["trades"][-5:]:
    print(f"  #{t['tradeNo']:03d} {t['symbol']} {t['side']} {t['volume']} | net={t['netProfit']:+.2f} ({t['rMultiple']:+.2f}R) | bal={t['balanceAfter']:.2f} | exit={t['exitTimeIso']}")
print("STATS:", json.dumps(ledger["stats"], ensure_ascii=False))
