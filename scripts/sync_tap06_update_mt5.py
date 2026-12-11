import json
from datetime import datetime, timezone
import MetaTrader5 as mt5

LEDGER_PATH = r"c:\Users\os\Documents\VideoGen\data\ledger-100.json"
with open(LEDGER_PATH, "r", encoding="utf-8") as f:
    ledger = json.load(f)

# Keep only #001..#024 so script is idempotent
ledger["trades"] = [t for t in ledger["trades"] if int(t.get("tradeNo", 0)) <= 24]
assert len(ledger["trades"]) == 24, f"Expected 24 trades, got {len(ledger['trades'])}"
prev_bal = float(ledger["trades"][-1]["balanceAfter"])
prev_cum_net = float(ledger["trades"][-1]["cumNetProfit"])
prev_cum_r = float(ledger["trades"][-1]["cumR"])

TF_CANDIDATES = [
    ("M5", mt5.TIMEFRAME_M5, 300),
    ("M15", mt5.TIMEFRAME_M15, 900),
    ("M30", mt5.TIMEFRAME_M30, 1800),
    ("H1", mt5.TIMEFRAME_H1, 3600),
]

def get_bars(symbol, tf_name, tf_const, tf_sec, t_start, t_end, digits):
    t0 = datetime.fromtimestamp(t_start - tf_sec, tz=timezone.utc)
    t1 = datetime.fromtimestamp(t_end + tf_sec, tz=timezone.utc)
    rates = mt5.copy_rates_range(symbol, tf_const, t0, t1)
    if rates is None:
        return []
    return [
        {
            "t": int(r["time"]),
            "o": round(float(r["open"]), digits),
            "h": round(float(r["high"]), digits),
            "l": round(float(r["low"]), digits),
            "c": round(float(r["close"]), digits),
        }
        for r in rates
        if int(r["time"]) + tf_sec >= t_start and int(r["time"]) <= t_end
    ]

# --- #025: MAIN 89134209 USDJPY BUY pos=1029066098 ---
assert mt5.initialize(path=r"C:\Program Files\MetaTrader 5\terminal64.exe"), mt5.last_error()
t_from = datetime(2026, 12, 4, 0, 0, tzinfo=timezone.utc)
t_to = datetime(2026, 12, 6, 0, 0, tzinfo=timezone.utc)
deals = [d for d in (mt5.history_deals_get(t_from, t_to) or []) if int(d.position_id) == 1029066098]
orders = [o for o in (mt5.history_orders_get(t_from, t_to) or []) if int(o.position_id) == 1029066098]
deals.sort(key=lambda x: x.time_msc)
ins = [d for d in deals if d.entry == 0]
outs = [d for d in deals if d.entry in (1, 2)]
ed, xd = ins[0], outs[-1]
sinfo = mt5.symbol_info(ed.symbol)
digits = int(sinfo.digits) if sinfo else 3
entry_p = round(float(ed.price), digits)
exit_p = round(float(xd.price), digits)
gross = round(sum(float(d.profit) for d in deals), 2)
comm = round(sum(float(d.commission) for d in deals), 2)
swap = round(sum(float(d.swap) for d in deals), 2)
fee = round(sum(float(d.fee) for d in deals), 2)
net25 = round(gross + comm + swap + fee, 2)
sl = 0.0
for o in orders:
    if float(o.sl) > 0:
        sl = round(float(o.sl), digits)
        break
if sl == 0 and "[sl " in (xd.comment or "").lower():
    sl = round(float(xd.comment.lower().split("[sl ")[1].split("]")[0]), digits)

sl_dist = abs(entry_p - sl)
price_diff = exit_p - entry_p
usd_per_price = abs(gross / price_diff) if abs(price_diff) > 1e-6 else 0
risk_usd = sl_dist * usd_per_price if usd_per_price > 0 else 7.5
r25 = round(net25 / risk_usd, 2) if risk_usd > 0 else -1.0
bars25 = get_bars(ed.symbol, "M15", mt5.TIMEFRAME_M15, 900, int(ed.time), int(xd.time), digits)
highs25 = [b["h"] for b in bars25] + [entry_p, exit_p]
lows25 = [b["l"] for b in bars25] + [entry_p, exit_p]
bal25 = round(prev_bal + net25, 2)
cum_net25 = round(prev_cum_net + net25, 2)
cum_r25 = round(prev_cum_r + r25, 2)

tr25 = {
    "positionId": 1029066098,
    "accountLogin": 89134209,
    "symbol": ed.symbol,
    "side": "BUY",
    "magic": int(ed.magic),
    "volume": round(sum(float(d.volume) for d in ins), 4),
    "digits": digits,
    "entryTimeIso": datetime.fromtimestamp(int(ed.time), tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    "exitTimeIso": datetime.fromtimestamp(int(xd.time), tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    "entryTimeMsc": int(ed.time_msc),
    "exitTimeMsc": int(xd.time_msc),
    "holdMinutes": round((int(xd.time_msc) - int(ed.time_msc)) / 60000.0, 1),
    "entryPrice": entry_p,
    "exitPrice": exit_p,
    "sl": sl,
    "tp": 0.0,
    "initialSl": sl,
    "grossProfit": gross,
    "commission": comm,
    "swap": swap,
    "fee": fee,
    "netProfit": net25,
    "exitReason": "SL",
    "pipsMoved": round((exit_p - entry_p) / 0.01, 1),
    "moveUnit": "pip",
    "slippagePips": round(abs(exit_p - sl) / 0.01, 1),
    "rMultiple": r25,
    "rEstimated": False,
    "waveTimeframe": "M15",
    "inTradeCandleCount": len(bars25),
    "mfePrice": max(highs25),
    "maePrice": min(lows25),
    "mfePips": round(abs(max(highs25) - entry_p) / 0.01, 1),
    "maePips": round(abs(min(lows25) - entry_p) / 0.01, 1),
    "wave": bars25,
    "inTradeWave": bars25,
    "featuredIn": "tap-06-ky-luat-hai-qua-ngot-4x5",
    "featuredAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    "tradeNo": 25,
    "balanceAfter": bal25,
    "cumNetProfit": cum_net25,
    "cumR": cum_r25,
}
mt5.shutdown()

# --- #026: SGOLD 401653310 GOLDmicro BUY unified cycle (15:30Z -> 16:42Z) ---
assert mt5.initialize(path=r"C:\Users\os\Documents\MT5\MT5_S_Gold\terminal64.exe"), mt5.last_error()
s_deals = mt5.history_deals_get(datetime(2026, 12, 4, 15, 0, tzinfo=timezone.utc), datetime(2026, 12, 5, 0, 0, tzinfo=timezone.utc)) or []
by_pos_g = {}
for d in s_deals:
    if d.symbol != "GOLDmicro":
        continue
    by_pos_g.setdefault(int(d.position_id), []).append(d)

legs = []
for pid, dlist in by_pos_g.items():
    dlist.sort(key=lambda x: x.time_msc)
    ins_g = [d for d in dlist if d.entry == 0]
    outs_g = [d for d in dlist if d.entry in (1, 2)]
    if not ins_g or not outs_g:
        continue
    if ins_g[0].type != 0:  # BUY only
        continue
    legs.append({
        "posId": pid,
        "vol": sum(float(d.volume) for d in ins_g),
        "entryPrice": float(ins_g[0].price),
        "exitPrice": float(outs_g[-1].price),
        "entryMsc": int(ins_g[0].time_msc),
        "exitMsc": int(outs_g[-1].time_msc),
        "entrySec": int(ins_g[0].time),
        "exitSec": int(outs_g[-1].time),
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
net26 = round(tot_gross + tot_comm + tot_swap + tot_fee, 2)
r26 = round(net26 / 50.0, 2)  # Same 1R=$50 benchmark as #015 (-$49.28 = -1R) & #023 (+$50.08 = +1R)

t_start26 = legs[0]["entrySec"]
t_end26 = max(x["exitSec"] for x in legs)
bars26 = get_bars("GOLDmicro", "M5", mt5.TIMEFRAME_M5, 300, t_start26, t_end26, 2)
highs26 = [b["h"] for b in bars26] + [avg_entry, avg_exit]
lows26 = [b["l"] for b in bars26] + [avg_entry, avg_exit]
bal26 = round(bal25 + net26, 2)
cum_net26 = round(cum_net25 + net26, 2)
cum_r26 = round(cum_r25 + r26, 2)

tr26 = {
    "positionId": legs[0]["posId"],
    "accountLogin": 401653310,
    "symbol": "GOLDmicro",
    "side": "BUY",
    "magic": 882026,
    "volume": tot_vol,
    "digits": 2,
    "entryTimeIso": datetime.fromtimestamp(t_start26, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    "exitTimeIso": datetime.fromtimestamp(t_end26, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    "entryTimeMsc": legs[0]["entryMsc"],
    "exitTimeMsc": max(x["exitMsc"] for x in legs),
    "holdMinutes": round((max(x["exitMsc"] for x in legs) - legs[0]["entryMsc"]) / 60000.0, 1),
    "entryPrice": avg_entry,
    "avgEntryPrice": avg_entry,
    "exitPrice": avg_exit,
    "sl": 0.0,
    "tp": avg_exit,
    "initialSl": 0.0,
    "grossProfit": tot_gross,
    "commission": tot_comm,
    "swap": tot_swap,
    "fee": tot_fee,
    "netProfit": net26,
    "exitReason": "TP",
    "pipsMoved": round(avg_exit - avg_entry, 1),
    "moveUnit": "giá",
    "slippagePips": 0.0,
    "rMultiple": r26,
    "rEstimated": False,
    "waveTimeframe": "M5",
    "inTradeCandleCount": len(bars26),
    "mfePrice": max(highs26),
    "maePrice": min(lows26),
    "mfePips": round(abs(max(highs26) - avg_entry), 1),
    "maePips": round(abs(min(lows26) - avg_entry), 1),
    "wave": bars26,
    "inTradeWave": bars26,
    "featuredIn": "tap-06-ky-luat-hai-qua-ngot-4x5",
    "featuredAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    "tradeNo": 26,
    "balanceAfter": bal26,
    "cumNetProfit": cum_net26,
    "cumR": cum_r26,
}
mt5.shutdown()

ledger["trades"].extend([tr25, tr26])

# Recompute ledger stats cleanly
wins = sum(1 for t in ledger["trades"] if float(t["netProfit"]) >= 0)
losses = len(ledger["trades"]) - wins
init_b = float(ledger.get("initialBalance", 1000.02))
peak = init_b
max_dd = 0.0
for t in ledger["trades"]:
    b = float(t["balanceAfter"])
    if b > peak:
        peak = b
    dd = (peak - b) / peak * 100.0
    if dd > max_dd:
        max_dd = dd

ledger["stats"] = {
    "closedCount": len(ledger["trades"]),
    "targetTrades": 100,
    "wins": wins,
    "losses": losses,
    "winRatePct": round(wins / len(ledger["trades"]) * 100.0, 1),
    "netProfit": round(bal26 - init_b, 2),
    "totalR": round(sum(float(t["rMultiple"]) for t in ledger["trades"]), 2),
    "currentBalance": bal26,
    "maxDrawdownPct": round(max_dd, 1),
}

with open(LEDGER_PATH, "w", encoding="utf-8") as f:
    json.dump(ledger, f, ensure_ascii=False, indent=2)

print("=== SYNCED #025 & #026 ===")
print("#025:", tr25["symbol"], tr25["side"], tr25["volume"], f"{tr25['entryPrice']}->{tr25['exitPrice']} sl={tr25['sl']}", f"net={net25:+.2f} R={r25:+.2f} bal={bal25} bars={len(bars25)} hold={tr25['holdMinutes']}m")
print("#026:", tr26["symbol"], tr26["side"], tr26["volume"], f"avgEntry={avg_entry}->exit={avg_exit} move={tr26['pipsMoved']} low={min(lows26)} high={max(highs26)}", f"net={net26:+.2f} R={r26:+.2f} bal={bal26} bars={len(bars26)} hold={tr26['holdMinutes']}m")
print("TẬP 6 (#020-#026) NET:", round(bal26 - 838.42, 2), "R:", round(sum(float(t["rMultiple"]) for t in ledger["trades"][19:]), 2))
print("STATS 026/100:", json.dumps(ledger["stats"], ensure_ascii=False))
for i, b in enumerate(bars26):
    print(f"  #026 bar {i:02d}:", b)
