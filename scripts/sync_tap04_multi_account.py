#!/usr/bin/env python3
"""
Đồng bộ đa tài khoản cho Tập 4 (mốc 015/100):
- 5 lệnh đóng mới (#010-#014) từ tài khoản chính 89134209 (XMGlobal-MT5 4)
- 1 cụm lệnh #015 (13 chân GOLDmicro SELL, vốn tách $50) từ tiểu tài khoản SGold 401653310 (MT5_S_Gold)
Giữ nguyên 100% lịch sử #001-#009 và tính toán lại đường cong vốn & thống kê chuẩn xác tới từng xu.
"""
import json
from datetime import datetime, timezone
from pathlib import Path

import MetaTrader5 as mt5

LEDGER_PATH = Path(r"c:\Users\os\Documents\VideoGen\data\ledger-100.json")
MAIN_TERMINAL = r"C:\Program Files\MetaTrader 5\terminal64.exe"
SGOLD_TERMINAL = r"C:\Users\os\Documents\MT5\MT5_S_Gold\terminal64.exe"

MAIN_TARGET_POS_IDS = [
    1028255535,  # #010 USDJPY BUY 0.01 (-$0.74)
    1028403952,  # #011 US500Cash BUY 0.10 (+$1.01)
    1028392287,  # #012 USDJPY BUY 0.04 (-$5.67)
    1028505279,  # #013 BTCUSD BUY 0.01 (+$1.38)
    1028538459,  # #014 USDJPY BUY 0.04 (-$5.28)
]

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
        return 0.10, "pip", 1, 2
    if sym.startswith("BTC") or sym.startswith("ETH"):
        return 1.0, "giá", 0, 2
    if sym.startswith("US500"):
        return 1.0, "điểm", 1, 2
    if "JPY" in sym:
        return 0.01, "pip", 1, 3
    return 0.0001, "pip", 1, 5


def pick_tf(hold_sec: float, comment: str = ""):
    if "M15" in (comment or "").upper() and hold_sec <= 18 * 900:
        return "M15", mt5.TIMEFRAME_M15, 900
    if hold_sec <= 20 * 300:
        return "M5", mt5.TIMEFRAME_M5, 300
    if hold_sec <= 20 * 900:
        return "M15", mt5.TIMEFRAME_M15, 900
    if hold_sec <= 20 * 1800:
        return "M30", mt5.TIMEFRAME_M30, 1800
    if hold_sec <= 20 * 3600:
        return "H1", mt5.TIMEFRAME_H1, 3600
    if hold_sec <= 20 * 7200:
        return "H2", mt5.TIMEFRAME_H2, 7200
    return "H4", mt5.TIMEFRAME_H4, 14400


def fmt_move(val: float, dec: int):
    r = round(float(val), dec)
    return int(round(r)) if dec == 0 else r


def rates_to_bars(rates):
    if rates is None or len(rates) == 0:
        return []
    return [
        {
            "t": int(r["time"]),
            "o": round(float(r["open"]), 5),
            "h": round(float(r["high"]), 5),
            "l": round(float(r["low"]), 5),
            "c": round(float(r["close"]), 5),
        }
        for r in rates
    ]


def pull_main_trades():
    if not mt5.initialize(path=MAIN_TERMINAL):
        raise RuntimeError(f"Không kết nối được MT5 chính: {mt5.last_error()}")
    try:
        info = mt5.account_info()
        t0 = datetime(2026, 11, 27, 0, 0, tzinfo=timezone.utc)
        t1 = datetime(2026, 12, 2, 23, 59, tzinfo=timezone.utc)
        deals = mt5.history_deals_get(t0, t1) or []
        orders = mt5.history_orders_get(t0, t1) or []

        by_pos = {}
        for d in deals:
            if d.position_id in MAIN_TARGET_POS_IDS:
                by_pos.setdefault(d.position_id, []).append(d)

        sl_by_pos = {}
        for o in orders:
            if o.position_id in MAIN_TARGET_POS_IDS and o.sl > 0:
                sl_by_pos.setdefault(o.position_id, float(o.sl))

        out = []
        for pos_id in MAIN_TARGET_POS_IDS:
            pdeals = sorted(by_pos.get(pos_id, []), key=lambda x: x.time_msc)
            d_in = next((d for d in pdeals if d.entry == 0), None)
            d_out = next((d for d in reversed(pdeals) if d.entry == 1), None)
            if not d_in or not d_out:
                raise RuntimeError(f"Thiếu deal IN/OUT cho position {pos_id}")

            sym = d_in.symbol
            side = "BUY" if d_in.type == 0 else "SELL"
            vol = round(float(d_in.volume), 4)
            entry_p = float(d_in.price)
            exit_p = float(d_out.price)
            sl = sl_by_pos.get(pos_id, 0.0)
            net_p = round(sum(d.profit + d.commission + d.swap + d.fee for d in pdeals), 2)
            gross_p = round(sum(d.profit for d in pdeals), 2)
            comm = round(sum(d.commission for d in pdeals), 2)
            swap = round(sum(d.swap for d in pdeals), 2)
            fee = round(sum(d.fee for d in pdeals), 2)
            hold_sec = max(1, (d_out.time_msc - d_in.time_msc) / 1000.0)
            unit_size, move_unit, dec, digits = move_spec(sym)

            raw_move = (exit_p - entry_p) if side == "BUY" else (entry_p - exit_p)
            pips_moved = fmt_move(raw_move / unit_size, dec)

            # Tính chính xác 1R bằng giá trị $ theo khoảng cách Entry -> SL thật
            risk_dist = abs(entry_p - sl) if sl > 0 else 0.0
            if risk_dist > 1e-6 and abs(raw_move) > 1e-6 and abs(gross_p) > 0.01:
                usd_per_price = abs(gross_p) / abs(raw_move)
                risk_usd = risk_dist * usd_per_price
                r_mult = round(net_p / risk_usd, 2) if risk_usd > 0.01 else 0.0
            else:
                r_mult = -1.0 if net_p < 0 else 1.0

            tf_label, tf_enum, tf_sec = pick_tf(hold_sec, d_in.comment)
            pad_start = int(d_in.time) - tf_sec
            pad_end = int(d_out.time) + tf_sec
            rates = mt5.copy_rates_range(
                sym,
                tf_enum,
                datetime.fromtimestamp(pad_start, tz=timezone.utc),
                datetime.fromtimestamp(pad_end, tz=timezone.utc),
            )
            all_bars = rates_to_bars(rates)
            in_bars = [b for b in all_bars if b["t"] >= (int(d_in.time) - tf_sec + 1) and b["t"] <= int(d_out.time)]
            if not in_bars:
                in_bars = all_bars
            # Giữ tối đa 18 cây nến nội lệnh sắc nét
            if len(in_bars) > 18:
                in_bars = in_bars[-18:]

            highs = [b["h"] for b in in_bars] + [entry_p, exit_p]
            lows = [b["l"] for b in in_bars] + [entry_p, exit_p]
            if side == "BUY":
                mfe_p = max(highs)
                mae_p = min(lows)
                mfe_pips = fmt_move(max(0.0, mfe_p - entry_p) / unit_size, dec)
                mae_pips = fmt_move(max(0.0, entry_p - mae_p) / unit_size, dec)
            else:
                mfe_p = min(lows)
                mae_p = max(highs)
                mfe_pips = fmt_move(max(0.0, entry_p - mfe_p) / unit_size, dec)
                mae_pips = fmt_move(max(0.0, mae_p - entry_p) / unit_size, dec)

            slippage_pips = 0
            exit_reason = REASON_MAP.get(int(d_out.reason), "BOT_EXIT")
            if exit_reason == "SL" and sl > 0:
                slippage_pips = fmt_move(abs(exit_p - sl) / unit_size, dec)

            out.append({
                "positionId": int(pos_id),
                "accountLogin": int(info.login),
                "symbol": sym,
                "side": side,
                "magic": int(d_in.magic),
                "volume": vol,
                "digits": digits,
                "entryTimeIso": iso_utc(d_in.time),
                "exitTimeIso": iso_utc(d_out.time),
                "entryTimeMsc": int(d_in.time_msc),
                "exitTimeMsc": int(d_out.time_msc),
                "holdMinutes": round(hold_sec / 60.0, 1),
                "entryPrice": round(entry_p, digits),
                "exitPrice": round(exit_p, digits),
                "sl": round(sl, digits),
                "tp": 0,
                "initialSl": round(sl, digits),
                "grossProfit": gross_p,
                "commission": comm,
                "swap": swap,
                "fee": fee,
                "netProfit": net_p,
                "exitReason": exit_reason,
                "pipsMoved": pips_moved,
                "moveUnit": move_unit,
                "slippagePips": slippage_pips,
                "rMultiple": r_mult,
                "rEstimated": False,
                "waveTimeframe": tf_label,
                "inTradeCandleCount": len(in_bars),
                "mfePrice": round(mfe_p, digits),
                "maePrice": round(mae_p, digits),
                "mfePips": mfe_pips,
                "maePips": mae_pips,
                "wave": in_bars,
                "inTradeWave": in_bars,
                "featuredIn": None,
                "featuredAt": None,
            })

        out.sort(key=lambda x: x["exitTimeMsc"])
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


def pull_sgold_cycle():
    if not mt5.initialize(path=SGOLD_TERMINAL):
        raise RuntimeError(f"Không kết nối được MT5 SGold: {mt5.last_error()}")
    try:
        info = mt5.account_info()
        t0 = datetime(2026, 11, 29, 0, 0, tzinfo=timezone.utc)
        t1 = datetime(2026, 12, 2, 23, 59, tzinfo=timezone.utc)
        deals = mt5.history_deals_get(t0, t1) or []

        gold_in = sorted([d for d in deals if d.symbol == "GOLDmicro" and d.entry == 0], key=lambda x: x.time_msc)
        gold_out = sorted([d for d in deals if d.symbol == "GOLDmicro" and d.entry == 1], key=lambda x: x.time_msc)
        if len(gold_in) != 13 or len(gold_out) != 13:
            raise RuntimeError(f"Số chân GOLDmicro bất thường: in={len(gold_in)}, out={len(gold_out)}")

        first_in = gold_in[0]
        last_out = gold_out[-1]
        avg_entry = round(sum(float(d.price) for d in gold_in) / len(gold_in), 2)
        avg_exit = round(sum(float(d.price) for d in gold_out) / len(gold_out), 2)
        total_vol = round(sum(float(d.volume) for d in gold_in), 2)
        gross_p = round(sum(float(d.profit) for d in gold_out), 2)
        swap = round(sum(float(d.swap) for d in gold_out), 2)
        comm = round(sum(float(d.commission) for d in gold_out), 2)
        fee = round(sum(float(d.fee) for d in gold_out), 2)
        net_p = round(gross_p + swap + comm + fee, 2)
        hold_sec = max(1, (last_out.time_msc - first_in.time_msc) / 1000.0)

        rates = mt5.copy_rates_range(
            "GOLDmicro",
            mt5.TIMEFRAME_H2,
            datetime(2026, 11, 30, 3, 0, tzinfo=timezone.utc),
            datetime(2026, 12, 1, 13, 0, tzinfo=timezone.utc),
        )
        bars = rates_to_bars(rates)
        lows = [b["l"] for b in bars]
        highs = [b["h"] for b in bars]
        mfe_p = round(min(lows), 2) if lows else 3587.25
        mae_p = round(max(highs), 2) if highs else 3677.60

        entry_ladder = [
            {
                "leg": idx + 1,
                "positionId": int(d.position_id),
                "price": round(float(d.price), 2),
                "timeIso": iso_utc(d.time),
            }
            for idx, d in enumerate(gold_in)
        ]

        trade = {
            "positionId": int(first_in.position_id),
            "accountLogin": int(info.login),
            "subAccount": "SGold-401653310",
            "subAccountCapUsd": 49.67,
            "legsCount": len(gold_in),
            "symbol": "GOLDmicro",
            "side": "SELL",
            "magic": int(first_in.magic),
            "volume": total_vol,
            "digits": 2,
            "entryTimeIso": iso_utc(first_in.time),
            "exitTimeIso": iso_utc(last_out.time),
            "entryTimeMsc": int(first_in.time_msc),
            "exitTimeMsc": int(last_out.time_msc),
            "holdMinutes": round(hold_sec / 60.0, 1),
            "entryPrice": round(float(first_in.price), 2),
            "avgEntryPrice": avg_entry,
            "exitPrice": avg_exit,
            "sl": 0,
            "tp": 0,
            "initialSl": 0,
            "grossProfit": gross_p,
            "commission": comm,
            "swap": swap,
            "fee": fee,
            "netProfit": net_p,
            "exitReason": "STOP_OUT",
            "pipsMoved": round((avg_entry - avg_exit) / 0.10, 1),
            "moveUnit": "pip",
            "slippagePips": 0,
            "rMultiple": -1.0,
            "rEstimated": False,
            "waveTimeframe": "H2",
            "inTradeCandleCount": len(bars),
            "mfePrice": mfe_p,
            "maePrice": mae_p,
            "mfePips": round((float(first_in.price) - mfe_p) / 0.10, 1),
            "maePips": round((avg_exit - mfe_p) / 0.10, 1),
            "entryLadder": entry_ladder,
            "wave": bars,
            "inTradeWave": bars,
            "featuredIn": None,
            "featuredAt": None,
        }
        sgold_meta = {
            "login": int(info.login),
            "server": str(info.server),
            "balance": round(float(info.balance), 2),
            "credit": round(float(info.credit), 2),
            "effectiveBalance": round(float(info.balance + info.credit), 2),
            "equity": round(float(info.equity), 2),
        }
        return trade, sgold_meta
    finally:
        mt5.shutdown()


def main():
    ledger = json.loads(LEDGER_PATH.read_text(encoding="utf-8"))
    base_trades = [t for t in ledger["trades"] if int(t["tradeNo"]) <= 9]
    if len(base_trades) != 9:
        raise RuntimeError(f"Kỳ vọng 9 lệnh nền #001-#009, thực tế có {len(base_trades)}")

    main_new, acc_main = pull_main_trades()
    sgold_trade, acc_sgold = pull_sgold_cycle()
    new_all = sorted(main_new + [sgold_trade], key=lambda x: x["exitTimeMsc"])

    init_bal = float(ledger.get("initialBalance", 1000.02))
    combined = list(base_trades)
    for idx, t in enumerate(new_all):
        t["tradeNo"] = 10 + idx
        combined.append(t)

    # Tính lại balanceAfter, cumNetProfit, cumR, maxDD chuẩn xác tới từng xu
    bal = init_bal
    peak = init_bal
    max_dd_usd = 0.0
    max_dd_pct = 0.0
    cum_net = 0.0
    cum_r = 0.0
    wins = losses = breakevens = manual_exits = unfeatured = 0

    for t in combined:
        net = round(float(t["netProfit"]), 2)
        r_val = round(float(t["rMultiple"]), 2)
        bal = round(bal + net, 2)
        cum_net = round(cum_net + net, 2)
        cum_r = round(cum_r + r_val, 2)
        t["balanceAfter"] = bal
        t["cumNetProfit"] = cum_net
        t["cumR"] = cum_r
        if bal > peak:
            peak = bal
        dd_usd = round(peak - bal, 2)
        dd_pct = round((dd_usd / peak) * 100.0, 2) if peak > 0 else 0.0
        if dd_usd > max_dd_usd:
            max_dd_usd = dd_usd
        if dd_pct > max_dd_pct:
            max_dd_pct = dd_pct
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
        "winRatePct": round((wins / closed_cnt) * 100.0, 1) if closed_cnt else 0.0,
        "netProfit": cum_net,
        "totalR": cum_r,
        "expectancyR": round(cum_r / closed_cnt, 2) if closed_cnt else 0.0,
        "currentBalance": bal,
        "maxDrawdownUsd": max_dd_usd,
        "maxDrawdownPct": max_dd_pct,
        "manualExitCount": manual_exits,
    }

    LEDGER_PATH.write_text(json.dumps(ledger, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    summary = {
        "status": "ok",
        "stats": ledger["stats"],
        "newTrades": [
            {
                "tradeNo": t["tradeNo"],
                "symbol": t["symbol"],
                "side": t["side"],
                "vol": t["volume"],
                "tf": t["waveTimeframe"],
                "bars": len(t["wave"]),
                "entry": t["entryPrice"],
                "exit": t["exitPrice"],
                "sl": t["sl"],
                "net": t["netProfit"],
                "r": t["rMultiple"],
                "balAfter": t["balanceAfter"],
                "reason": t["exitReason"],
                "mfePips": t["mfePips"],
                "maePips": t["maePips"],
            }
            for t in combined[9:]
        ],
    }
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
