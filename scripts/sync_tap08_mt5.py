#!/usr/bin/env python3
"""
Đồng bộ lệnh đóng mới #032 USDJPY BUY 0.03 cho Tập 8 (Mốc 032/100):
- #032 USDJPY BUY 0.03 (89134209, pid=1029644556, 161.160 -> 161.638, SL 160.738, +$8.87, +1.13R)
Giữ nguyên 100% lịch sử đã xuất bản #001-#031 và tính chuẩn balanceAfter/cumNetProfit/cumR/stats.
"""
import json
from datetime import datetime, timezone
from pathlib import Path
import MetaTrader5 as mt5

LEDGER_PATH = Path(r"c:\Users\os\Documents\VideoGen\data\ledger-100.json")
MAIN_TERMINAL = r"C:\Program Files\MetaTrader 5\terminal64.exe"
SGOLD_TERMINAL = r"C:\Users\os\Documents\MT5\MT5_S_Gold\terminal64.exe"
SLUG = "tap-08-tam-ly-sau-lenh-thua-lon-4x5"

REASON_MAP = {
    0: "MANUAL",
    1: "MANUAL",
    2: "MANUAL",
    3: "BOT_EXIT",
    4: "SL",
    5: "TP",
    6: "STOP_OUT",
}

def iso_utc(sec: int) -> str:
    return datetime.fromtimestamp(int(sec), tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

def get_bars(symbol, tf_const, tf_sec, t_start, t_end, digits):
    rates = mt5.copy_rates_range(
        symbol,
        tf_const,
        datetime.fromtimestamp(t_start - tf_sec, tz=timezone.utc),
        datetime.fromtimestamp(t_end + tf_sec, tz=timezone.utc),
    )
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

def pull_032():
    assert mt5.initialize(path=MAIN_TERMINAL), mt5.last_error()
    try:
        info = mt5.account_info()
        t0 = datetime(2026, 12, 10, 0, 0, tzinfo=timezone.utc)
        t1 = datetime(2026, 12, 12, 0, 0, tzinfo=timezone.utc)
        deals = mt5.history_deals_get(t0, t1) or []
        orders = mt5.history_orders_get(t0, t1) or []

        pid = 1029644556
        pd = sorted([d for d in deals if int(d.position_id) == pid], key=lambda x: x.time_msc)
        po = sorted([o for o in orders if int(o.position_id) == pid], key=lambda x: x.time_setup_msc)
        ed = next(d for d in pd if d.entry == 0)
        xd = next(d for d in reversed(pd) if d.entry in (1, 2))

        sym = ed.symbol
        side = "BUY" if ed.type == 0 else "SELL"
        digits = 3
        unit_size = 0.01
        entry_p = round(float(ed.price), digits)
        exit_p = round(float(xd.price), digits)
        sl = round(next((float(o.sl) for o in po if float(o.sl) > 0), 0.0), digits)
        tp = round(next((float(o.tp) for o in po if float(o.tp) > 0), 0.0), digits)

        gross = round(sum(float(d.profit) for d in pd), 2)
        comm = round(sum(float(d.commission) for d in pd), 2)
        swap = round(sum(float(d.swap) for d in pd), 2)
        fee = round(sum(float(d.fee) for d in pd), 2)
        net = round(gross + comm + swap + fee, 2)

        raw_move = (exit_p - entry_p) if side == "BUY" else (entry_p - exit_p)
        pips_moved = round(raw_move / unit_size, 1)
        risk_dist = abs(entry_p - sl) if sl > 0 else 0.0
        usd_per_p = abs(gross / raw_move) if abs(raw_move) > 1e-6 else 0.0
        risk_usd = risk_dist * usd_per_p if risk_dist > 0 and usd_per_p > 0 else 0.0
        r_mult = round(net / risk_usd, 2) if risk_usd > 0.01 else 1.0

        bars = get_bars(sym, mt5.TIMEFRAME_H1, 3600, int(ed.time), int(xd.time), digits)
        highs = [b["h"] for b in bars] + [entry_p, exit_p]
        lows = [b["l"] for b in bars] + [entry_p, exit_p]
        mfe_p, mae_p = max(highs), min(lows)
        mfe_m = round(max(0.0, mfe_p - entry_p) / unit_size, 1)
        mae_m = round(max(0.0, entry_p - mae_p) / unit_size, 1)

        tr = {
            "positionId": pid,
            "accountLogin": int(info.login),
            "symbol": sym,
            "side": side,
            "magic": int(ed.magic),
            "volume": round(sum(float(d.volume) for d in pd if d.entry == 0), 4),
            "digits": digits,
            "entryTimeIso": iso_utc(ed.time),
            "exitTimeIso": iso_utc(xd.time),
            "entryTimeMsc": int(ed.time_msc),
            "exitTimeMsc": int(xd.time_msc),
            "holdMinutes": round((int(xd.time_msc) - int(ed.time_msc)) / 60000.0, 1),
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
            "exitReason": REASON_MAP.get(int(xd.reason), "BOT_EXIT"),
            "pipsMoved": pips_moved,
            "moveUnit": "pip",
            "slippagePips": 0,
            "rMultiple": r_mult,
            "rEstimated": False,
            "waveTimeframe": "H1",
            "inTradeCandleCount": len(bars),
            "mfePrice": round(mfe_p, digits),
            "maePrice": round(mae_p, digits),
            "mfePips": mfe_m,
            "maePips": mae_m,
            "wave": bars,
            "inTradeWave": bars,
            "featuredIn": SLUG,
            "featuredAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        }
        acc_main = {
            "login": int(info.login),
            "server": str(info.server),
            "currency": str(info.currency),
            "balance": round(float(info.balance), 2),
            "credit": round(float(info.credit), 2),
            "effectiveBalance": round(float(info.balance + info.credit), 2),
            "equity": round(float(info.equity), 2),
        }
        return tr, acc_main
    finally:
        mt5.shutdown()

def pull_sgold_meta():
    assert mt5.initialize(path=SGOLD_TERMINAL), mt5.last_error()
    try:
        info = mt5.account_info()
        return {
            "login": int(info.login),
            "server": str(info.server),
            "balance": round(float(info.balance), 2),
            "credit": round(float(info.credit), 2),
            "effectiveBalance": round(float(info.balance + info.credit), 2),
            "equity": round(float(info.equity), 2),
        }
    finally:
        mt5.shutdown()

def main():
    ledger = json.loads(LEDGER_PATH.read_text(encoding="utf-8"))
    base = [t for t in ledger["trades"] if int(t["tradeNo"]) <= 31]
    assert len(base) == 31, f"Expected 31 base trades, got {len(base)}"

    t32, acc_main = pull_032()
    acc_sgold = pull_sgold_meta()

    prev_bal = float(base[-1]["balanceAfter"])
    prev_cum_net = float(base[-1]["cumNetProfit"])
    prev_cum_r = float(base[-1]["cumR"])

    t32["tradeNo"] = 32
    t32["balanceAfter"] = round(prev_bal + float(t32["netProfit"]), 2)
    t32["cumNetProfit"] = round(prev_cum_net + float(t32["netProfit"]), 2)
    t32["cumR"] = round(prev_cum_r + float(t32["rMultiple"]), 2)

    combined = base + [t32]
    init_bal = float(ledger.get("initialBalance", 1000.02))
    peak = init_bal
    max_dd_usd = 0.0
    max_dd_pct = 0.0
    wins = losses = breakevens = manual_exits = unfeatured = 0
    for t in combined:
        b = float(t["balanceAfter"])
        if b > peak:
            peak = b
        dd_usd = round(peak - b, 2)
        dd_pct = round((dd_usd / peak) * 100.0, 1) if peak > 0 else 0.0
        if dd_usd > max_dd_usd:
            max_dd_usd = dd_usd
        if dd_pct > max_dd_pct:
            max_dd_pct = dd_pct
        net = float(t["netProfit"])
        if net > 0.01:
            wins += 1
        elif net < -0.01:
            losses += 1
        else:
            breakevens += 1
        if t.get("exitReason") == "MANUAL":
            manual_exits += 1
        if not t.get("featuredIn"):
            unfeatured += 1

    closed_cnt = len(combined)
    target = int(ledger.get("targetTrades", 100))
    ledger["updatedAt"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"
    ledger["account"] = acc_main
    ledger["subAccounts"] = [acc_sgold]
    ledger["trades"] = combined
    ledger["cursor"] = {
        "lastCloseTimeMsc": max(int(t["exitTimeMsc"]) for t in combined),
        "lastExitIso": combined[-1]["exitTimeIso"],
        "seenPositionIds": sorted(list({int(t["positionId"]) for t in combined})),
    }
    ledger["stats"] = {
        "closedCount": closed_cnt,
        "targetTrades": target,
        "remainingTo100": max(0, target - closed_cnt),
        "unfeaturedCount": unfeatured,
        "wins": wins,
        "losses": losses,
        "breakevens": breakevens,
        "winRatePct": round((wins / closed_cnt) * 100.0, 1),
        "netProfit": round(t32["balanceAfter"] - init_bal, 2),
        "totalR": round(sum(float(t["rMultiple"]) for t in combined), 2),
        "expectancyR": round(sum(float(t["rMultiple"]) for t in combined) / closed_cnt, 2),
        "currentBalance": t32["balanceAfter"],
        "maxDrawdownUsd": max_dd_usd,
        "maxDrawdownPct": max_dd_pct,
        "manualExitCount": manual_exits,
    }

    LEDGER_PATH.write_text(json.dumps(ledger, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(
        f"SYNCED #032: {t32['symbol']} {t32['side']} vol={t32['volume']} "
        f"{t32['entryPrice']}->{t32['exitPrice']} sl={t32['sl']} net={t32['netProfit']:+.2f} "
        f"R={t32['rMultiple']:+.2f} bal={t32['balanceAfter']} tf={t32['waveTimeframe']}({len(t32['wave'])})"
    )
    print("STATS 032/100:", json.dumps(ledger["stats"], ensure_ascii=False))

if __name__ == "__main__":
    main()
