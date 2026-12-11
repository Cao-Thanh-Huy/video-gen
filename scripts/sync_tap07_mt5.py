#!/usr/bin/env python3
"""
Đồng bộ 5 lệnh đóng mới (#027-#031) cho Tập 7 (Mốc 031/100):
- #027 US500Cash BUY 0.10 (89134209, -$1.34, -0.20R)
- #028 ETHUSD SELL 0.05 (89134209, +$8.35, +2.54R)
- #029 BTCUSD BUY 0.01 (89134209, +$7.74, +1.17R)
- #030 USDJPY BUY 0.04 (89134209, -$2.53, -0.44R)
- #031 GOLDmicro BUY (401653310, cycle 4 FOMC whipsaw, -$55.07, -1.10R)
Giữ nguyên 100% lịch sử đã xuất bản #001-#026 và tính chuẩn balanceAfter/cumNetProfit/cumR/stats.
"""
import json
from datetime import datetime, timezone
from pathlib import Path
import MetaTrader5 as mt5

LEDGER_PATH = Path(r"c:\Users\os\Documents\VideoGen\data\ledger-100.json")
MAIN_TERMINAL = r"C:\Program Files\MetaTrader 5\terminal64.exe"
SGOLD_TERMINAL = r"C:\Users\os\Documents\MT5\MT5_S_Gold\terminal64.exe"
SLUG = "tap-07-bao-fomc-quet-vang-4x5"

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

def move_spec(symbol: str):
    sym = symbol.upper()
    if sym.startswith("GOLD") or sym.startswith("XAU"):
        return 1.0, "giá", 1, 2
    if sym.startswith("BTC") or sym.startswith("ETH"):
        return 1.0, "giá", 0, 2
    if sym.startswith("US500"):
        return 1.0, "điểm", 1, 2
    if "JPY" in sym:
        return 0.01, "pip", 1, 3
    return 0.0001, "pip", 1, 5

def fmt_move(val: float, dec: int):
    r = round(float(val), dec)
    return int(round(r)) if dec == 0 else r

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

def pull_main():
    assert mt5.initialize(path=MAIN_TERMINAL), mt5.last_error()
    try:
        info = mt5.account_info()
        t0 = datetime(2026, 12, 2, 0, 0, tzinfo=timezone.utc)
        t1 = datetime(2026, 12, 11, 0, 0, tzinfo=timezone.utc)
        deals = mt5.history_deals_get(t0, t1) or []
        orders = mt5.history_orders_get(t0, t1) or []

        targets = [
            (1029061139, "H1", mt5.TIMEFRAME_H1, 3600),
            (1028785332, "H8", mt5.TIMEFRAME_H8, 28800),
            (1029496346, "M15", mt5.TIMEFRAME_M15, 900),
            (1029471425, "H1", mt5.TIMEFRAME_H1, 3600),
        ]
        out = []
        for pid, tf_name, tf_const, tf_sec in targets:
            pd = sorted([d for d in deals if int(d.position_id) == pid], key=lambda x: x.time_msc)
            po = sorted([o for o in orders if int(o.position_id) == pid], key=lambda x: x.time_setup_msc)
            ed = next(d for d in pd if d.entry == 0)
            xd = next(d for d in reversed(pd) if d.entry in (1, 2))
            sym = ed.symbol
            side = "BUY" if ed.type == 0 else "SELL"
            unit_size, move_unit, dec, digits = move_spec(sym)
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
            pips_moved = fmt_move(raw_move / unit_size, dec)
            risk_dist = abs(entry_p - sl) if sl > 0 else 0.0
            usd_per_p = abs(gross / raw_move) if abs(raw_move) > 1e-6 else 0.0
            risk_usd = risk_dist * usd_per_p if risk_dist > 0 and usd_per_p > 0 else 0.0
            r_mult = round(net / risk_usd, 2) if risk_usd > 0.01 else (-1.0 if net < 0 else 1.0)

            bars = get_bars(sym, tf_const, tf_sec, int(ed.time), int(xd.time), digits)
            highs = [b["h"] for b in bars] + [entry_p, exit_p]
            lows = [b["l"] for b in bars] + [entry_p, exit_p]
            if side == "BUY":
                mfe_p, mae_p = max(highs), min(lows)
                mfe_m = fmt_move(max(0.0, mfe_p - entry_p) / unit_size, dec)
                mae_m = fmt_move(max(0.0, entry_p - mae_p) / unit_size, dec)
            else:
                mfe_p, mae_p = min(lows), max(highs)
                mfe_m = fmt_move(max(0.0, entry_p - mfe_p) / unit_size, dec)
                mae_m = fmt_move(max(0.0, mae_p - entry_p) / unit_size, dec)

            out.append({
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
                "moveUnit": move_unit,
                "slippagePips": 0,
                "rMultiple": r_mult,
                "rEstimated": False,
                "waveTimeframe": tf_name,
                "inTradeCandleCount": len(bars),
                "mfePrice": round(mfe_p, digits),
                "maePrice": round(mae_p, digits),
                "mfePips": mfe_m,
                "maePips": mae_m,
                "wave": bars,
                "inTradeWave": bars,
                "featuredIn": SLUG,
                "featuredAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            })
        acc_meta = {
            "login": int(info.login),
            "server": str(info.server),
            "currency": str(info.currency),
            "balance": round(float(info.balance), 2),
            "credit": round(float(info.credit), 2),
            "effectiveBalance": round(float(info.balance + info.credit), 2),
            "equity": round(float(info.equity), 2),
        }
        return out, acc_meta
    finally:
        mt5.shutdown()

def pull_gold_c4():
    assert mt5.initialize(path=SGOLD_TERMINAL), mt5.last_error()
    try:
        info = mt5.account_info()
        deals = mt5.history_deals_get(
            datetime(2026, 12, 4, 16, 43, tzinfo=timezone.utc),
            datetime(2026, 12, 11, 0, 0, tzinfo=timezone.utc),
        ) or []
        g_deals = [d for d in deals if d.symbol == "GOLDmicro"]
        buy_ins = sorted([d for d in g_deals if d.type == 0 and d.entry == 0], key=lambda x: x.time_msc)
        final_outs = sorted([d for d in g_deals if d.entry == 1], key=lambda x: x.time_msc)
        tot_gross = round(sum(float(d.profit) for d in g_deals), 2)
        tot_swap = round(sum(float(d.swap) for d in g_deals), 2)
        tot_comm = round(sum(float(d.commission) for d in g_deals), 2)
        tot_fee = round(sum(float(d.fee) for d in g_deals), 2)
        net = round(tot_gross + tot_swap + tot_comm + tot_fee, 2)
        r_mult = round(net / 50.0, 2)

        tot_vol = round(sum(float(d.volume) for d in buy_ins), 2)
        avg_entry = round(sum(float(d.price) * float(d.volume) for d in buy_ins) / tot_vol, 2)
        avg_exit = round(sum(float(d.price) * float(d.volume) for d in final_outs) / sum(float(d.volume) for d in final_outs), 2)

        first_in = buy_ins[0]
        last_out = final_outs[-1]

        # M30 bars of the FOMC Dec 9 19:00Z -> Dec 10 03:40Z storm (16 crisp candles showing -68 drop -> +136 spike -> -100 crash)
        t_fomc = int(datetime(2026, 12, 9, 19, 0, tzinfo=timezone.utc).timestamp())
        t_end = int(last_out.time)
        rates = mt5.copy_rates_range(
            "GOLDmicro",
            mt5.TIMEFRAME_M30,
            datetime.fromtimestamp(t_fomc, tz=timezone.utc),
            datetime.fromtimestamp(t_end + 1800, tz=timezone.utc),
        )
        bars = [
            {
                "t": int(r["time"]),
                "o": round(float(r["open"]), 2),
                "h": round(float(r["high"]), 2),
                "l": round(float(r["low"]), 2),
                "c": round(float(r["close"]), 2),
            }
            for r in (rates if rates is not None else [])
            if int(r["time"]) <= t_end
        ]
        highs = [b["h"] for b in bars] + [avg_entry, avg_exit]
        lows = [b["l"] for b in bars] + [avg_entry, avg_exit]

        tr = {
            "positionId": int(first_in.position_id),
            "accountLogin": int(info.login),
            "symbol": "GOLDmicro",
            "side": "BUY",
            "magic": int(first_in.magic),
            "volume": tot_vol,
            "digits": 2,
            "entryTimeIso": iso_utc(first_in.time),
            "exitTimeIso": iso_utc(last_out.time),
            "entryTimeMsc": int(first_in.time_msc),
            "exitTimeMsc": int(last_out.time_msc),
            "holdMinutes": round((int(last_out.time_msc) - int(first_in.time_msc)) / 60000.0, 1),
            "entryPrice": avg_entry,
            "avgEntryPrice": avg_entry,
            "exitPrice": avg_exit,
            "sl": avg_exit,
            "tp": 0.0,
            "initialSl": avg_exit,
            "grossProfit": tot_gross,
            "commission": tot_comm,
            "swap": tot_swap,
            "fee": tot_fee,
            "netProfit": net,
            "exitReason": "STOP_OUT",
            "pipsMoved": round(avg_exit - avg_entry, 1),
            "moveUnit": "giá",
            "slippagePips": 0.0,
            "rMultiple": r_mult,
            "rEstimated": False,
            "waveTimeframe": "M30",
            "inTradeCandleCount": len(bars),
            "mfePrice": round(max(highs), 2),
            "maePrice": round(min(lows), 2),
            "mfePips": round(max(0.0, max(highs) - avg_entry), 1),
            "maePips": round(max(0.0, avg_entry - min(lows)), 1),
            "wave": bars,
            "inTradeWave": bars,
            "featuredIn": SLUG,
            "featuredAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        }
        acc_sgold = {
            "login": int(info.login),
            "server": str(info.server),
            "balance": round(float(info.balance), 2),
            "credit": round(float(info.credit), 2),
            "effectiveBalance": round(float(info.balance + info.credit), 2),
            "equity": round(float(info.equity), 2),
        }
        return tr, acc_sgold
    finally:
        mt5.shutdown()

def main():
    ledger = json.loads(LEDGER_PATH.read_text(encoding="utf-8"))
    base = [t for t in ledger["trades"] if int(t["tradeNo"]) <= 26]
    assert len(base) == 26, f"Expected 26 base trades, got {len(base)}"

    main_trades, acc_main = pull_main()
    gold_trade, acc_sgold = pull_gold_c4()
    new_trades = sorted(main_trades + [gold_trade], key=lambda x: x["exitTimeMsc"])

    prev_bal = float(base[-1]["balanceAfter"])
    prev_cum_net = float(base[-1]["cumNetProfit"])
    prev_cum_r = float(base[-1]["cumR"])

    for idx, t in enumerate(new_trades):
        t["tradeNo"] = 27 + idx
        prev_bal = round(prev_bal + float(t["netProfit"]), 2)
        prev_cum_net = round(prev_cum_net + float(t["netProfit"]), 2)
        prev_cum_r = round(prev_cum_r + float(t["rMultiple"]), 2)
        t["balanceAfter"] = prev_bal
        t["cumNetProfit"] = prev_cum_net
        t["cumR"] = prev_cum_r

    combined = base + new_trades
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
        "netProfit": round(prev_bal - init_bal, 2),
        "totalR": round(sum(float(t["rMultiple"]) for t in combined), 2),
        "expectancyR": round(sum(float(t["rMultiple"]) for t in combined) / closed_cnt, 2),
        "currentBalance": prev_bal,
        "maxDrawdownUsd": max_dd_usd,
        "maxDrawdownPct": max_dd_pct,
        "manualExitCount": manual_exits,
    }

    LEDGER_PATH.write_text(json.dumps(ledger, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    cluster_net = round(sum(float(t["netProfit"]) for t in new_trades), 2)
    cluster_r = round(sum(float(t["rMultiple"]) for t in new_trades), 2)
    print(f"=== SYNCED TẬP 7 (#027-#031) ===")
    for t in new_trades:
        print(
            f"  #{t['tradeNo']} {t['symbol']:10s} {t['side']:4s} vol={t['volume']} "
            f"{t['entryPrice']}->{t['exitPrice']} sl={t['sl']} net={t['netProfit']:+6.2f} "
            f"R={t['rMultiple']:+5.2f} bal={t['balanceAfter']} tf={t['waveTimeframe']}({len(t['wave'])}) reason={t['exitReason']}"
        )
    print(f"CLUSTER NET: {cluster_net:+.2f} | CLUSTER R: {cluster_r:+.2f}")
    print("STATS 031/100:", json.dumps(ledger["stats"], ensure_ascii=False))

if __name__ == "__main__":
    main()
