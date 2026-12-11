import json
import math
from datetime import datetime, timezone
import MetaTrader5 as mt5

ledger_path = r"c:\Users\os\Documents\VideoGen\data\ledger-100.json"
with open(ledger_path, "r", encoding="utf-8") as f:
    ledger = json.load(f)

term_path = r"C:\Program Files\MetaTrader 5\terminal64.exe"
assert mt5.initialize(path=term_path), mt5.last_error()

target_pids = [1028484980, 1028692125, 1028692112, 1028858201]
t_from = datetime(2026, 11, 30, 0, 0, tzinfo=timezone.utc)
t_to = datetime(2026, 12, 5, 0, 0, tzinfo=timezone.utc)

deals = mt5.history_deals_get(t_from, t_to) or []
orders = mt5.history_orders_get(t_from, t_to) or []

deals_by_pos = {}
for d in deals:
    pid = int(d.position_id)
    if pid in target_pids:
        deals_by_pos.setdefault(pid, []).append(d)

orders_by_pos = {}
for o in orders:
    pid = int(o.position_id)
    if pid in target_pids:
        orders_by_pos.setdefault(pid, []).append(o)

TF_CANDIDATES = [
    ("M5", mt5.TIMEFRAME_M5, 300),
    ("M15", mt5.TIMEFRAME_M15, 900),
    ("M30", mt5.TIMEFRAME_M30, 1800),
    ("H1", mt5.TIMEFRAME_H1, 3600),
    ("H2", mt5.TIMEFRAME_H2, 7200),
    ("H4", mt5.TIMEFRAME_H4, 14400),
]

def pick_bars(symbol, t_start_sec, t_end_sec):
    dur = max(60, t_end_sec - t_start_sec)
    # Choose timeframe yielding 8..18 candles cleanly
    best = None
    for tf_name, tf_const, tf_sec in TF_CANDIDATES:
        est = dur / tf_sec
        if 7 <= est <= 18:
            t0 = datetime.fromtimestamp(t_start_sec - tf_sec, tz=timezone.utc)
            t1 = datetime.fromtimestamp(t_end_sec + tf_sec, tz=timezone.utc)
            rates = mt5.copy_rates_range(symbol, tf_const, t0, t1)
            if rates is not None and len(rates) >= 5:
                # Filter bars overlapping [t_start_sec - tf_sec, t_end_sec]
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
    # Fallback scan all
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

new_trades = []
for pid in target_pids:
    dlist = sorted(deals_by_pos.get(pid, []), key=lambda x: x.time_msc)
    olist = sorted(orders_by_pos.get(pid, []), key=lambda x: x.time_setup_msc)
    ins = [d for d in dlist if d.entry == 0]
    outs = [d for d in dlist if d.entry in (1, 2)]
    entry_d = ins[0]
    exit_d = outs[-1]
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

    # Find initial SL & TP from orders or exit comment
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

    # Calculate risk in USD using actual SL distance & deal PnL ratio (or tick_value)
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

    # Exit reason
    cmt_low = (exit_d.comment or "").lower()
    if exit_d.reason == 4 or "[sl" in cmt_low:
        exit_reason = "SL"
    elif exit_d.reason == 5 or "[tp" in cmt_low:
        exit_reason = "TP"
    else:
        exit_reason = "MANUAL"

    tf_name, bars = pick_bars(sym, int(entry_d.time), int(exit_d.time))
    bars = [
        {
            "t": b["t"],
            "o": round(b["o"], digits),
            "h": round(b["h"], digits),
            "l": round(b["l"], digits),
            "c": round(b["c"], digits),
        }
        for b in bars
    ]

    # Pip/point unit
    if "JPY" in sym.upper():
        pip_size = 0.01
        move_unit = "pip"
    elif "US500" in sym.upper() or "BTC" in sym.upper() or "ETH" in sym.upper():
        pip_size = 1.0
        move_unit = "giá"
    else:
        pip_size = point * 10
        move_unit = "pip"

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
    new_trades.append(tr)
    print(f"PARSED pos={pid} {sym} {side} vol={vol} | entry={entry_p} exit={exit_p} sl={sl} | net={net:+.2f} R={r_mult:+.2f} reason={exit_reason} | hold={hold_min}m tf={tf_name} bars={len(bars)} MFE={mfe_p} ({mfe_pips} {move_unit}) MAE={mae_p} ({mae_pips} {move_unit})")

mt5.shutdown()

# Sort chronologically by exitTimeMsc and append to ledger (skip if already present)
new_trades.sort(key=lambda x: x["exitTimeMsc"])
existing_ids = {int(t["positionId"]) for t in ledger["trades"]}
added = 0
for tr in new_trades:
    if tr["positionId"] in existing_ids:
        continue
    prev = ledger["trades"][-1]
    tr["tradeNo"] = int(prev["tradeNo"]) + 1
    tr["balanceAfter"] = round(float(prev["balanceAfter"]) + tr["netProfit"], 2)
    tr["cumNetProfit"] = round(float(prev["cumNetProfit"]) + tr["netProfit"], 2)
    tr["cumR"] = round(float(prev["cumR"]) + tr["rMultiple"], 2)
    ledger["trades"].append(tr)
    added += 1

# Recompute ledger stats accurately
init_bal = float(ledger.get("initialBalance", 1000.02))
peak = init_bal
max_dd = 0.0
wins = 0
losses = 0
total_net = 0.0
total_r = 0.0
unfeat = 0
for t in ledger["trades"]:
    net_v = float(t["netProfit"])
    total_net += net_v
    total_r += float(t["rMultiple"])
    if net_v >= 0:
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

print("\nLEDGER UPDATED! added=", added, "stats=", json.dumps(ledger["stats"], ensure_ascii=False))
