#!/usr/bin/env python3
"""
Trích xuất lịch sử lệnh đã đóng & dữ liệu sóng giá nội lệnh từ MetaTrader 5 (Windows)
vào file sổ cái JSON append-only theo cơ chế con trỏ (cursor) an toàn.
"""

import argparse
import json
import os
import re
import shutil
import sys
import time
from datetime import datetime, timezone
from types import SimpleNamespace

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")

DEAL_ENTRY_IN = 0
DEAL_ENTRY_OUT = 1
DEAL_ENTRY_INOUT = 2
DEAL_ENTRY_OUT_BY = 3

DEAL_TYPE_BUY = 0
DEAL_TYPE_SELL = 1

DEAL_REASON_MAP = {
    0: "MANUAL",      # Client terminal
    1: "MANUAL",      # Mobile
    2: "MANUAL",      # Web
    3: "BOT_EXIT",    # Expert Advisor
    4: "SL",          # Stop Loss
    5: "TP",          # Take Profit
    6: "STOP_OUT",    # Stop Out
}


def to_ns(item):
    if isinstance(item, dict):
        return SimpleNamespace(**item)
    return item


def iso_utc(sec):
    return datetime.fromtimestamp(sec, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_since_ts(since_str):
    if not since_str:
        return int(time.time()) - 30 * 86400
    text = since_str.strip()
    if len(text) == 10:
        dt = datetime.strptime(text, "%Y-%m-%d").replace(tzinfo=timezone.utc)
    else:
        dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
    return int(dt.timestamp())


def infer_digits(symbol, prices):
    for p in prices:
        if not p:
            continue
        s = f"{p:.6f}".rstrip("0").rstrip(".")
        if "." in s:
            d = len(s.split(".")[1])
            if d > 0:
                return min(6, max(2, d))
    sym = symbol.upper()
    if "JPY" in sym:
        return 3
    if sym.startswith("XAU") or sym.startswith("BTC") or sym.startswith("ETH"):
        return 2
    return 5


CRYPTO_BASES = ("BTC", "ETH", "SOL", "BNB", "XRP", "ADA", "DOGE")
INDEX_BASES = ("US30", "US100", "NAS100", "SPX500", "US500", "DE40", "GER40", "UK100", "JP225", "HK50")


def infer_move_unit(symbol, digits, point):
    """Trả về (unit_size, move_unit_label, decimals) phù hợp từng lớp tài sản."""
    sym = symbol.upper()
    if sym.startswith("XAU"):
        return 0.10, "pip", 1
    if sym.startswith("XAG"):
        return 0.01, "pip", 1
    if any(sym.startswith(c) for c in CRYPTO_BASES):
        return 1.0, "giá", 0
    if any(sym.startswith(idx) for idx in INDEX_BASES):
        return 1.0, "điểm", 1
    if "JPY" in sym or digits == 3:
        return 0.01, "pip", 1
    if digits in (4, 5):
        return 0.0001, "pip", 1
    unit_size = (point * 10.0) if digits in (3, 5) else (point if point > 0 else 1.0)
    return unit_size, "pip", 1


def format_move(value, decimals):
    val = round(float(value), decimals)
    if decimals == 0:
        return int(round(val))
    return val


TF_SECONDS = {
    "S5": 5,
    "M1": 60,
    "M2": 120,
    "M3": 180,
    "M5": 300,
    "M10": 600,
    "M15": 900,
    "M30": 1800,
    "H1": 3600,
    "H4": 14400,
    "D1": 86400,
}
TF_COMMENT_RE = re.compile(r"(?:^|[^A-Za-z0-9])(M1|M2|M3|M5|M10|M15|M30|H1|H4|D1)(?:$|[^A-Za-z0-9])", re.IGNORECASE)
SL_COMMENT_RE = re.compile(r"\[sl\s+([0-9]+(?:\.[0-9]+)?)\]", re.IGNORECASE)
TP_COMMENT_RE = re.compile(r"\[tp\s+([0-9]+(?:\.[0-9]+)?)\]", re.IGNORECASE)


def extract_comment_price(pattern, texts):
    for text in texts:
        if not text:
            continue
        m = pattern.search(str(text))
        if m:
            try:
                val = float(m.group(1))
                if val > 0:
                    return val
            except ValueError:
                pass
    return 0.0


def detect_timeframe_from_comment(comment):
    if not comment:
        return None
    m = TF_COMMENT_RE.search(str(comment))
    if not m:
        return None
    tf = m.group(1).upper()
    return tf if tf in TF_SECONDS else None


def pick_wave_timeframe(hold_sec, override_tf=None, comment=None):
    """Chọn khung thời gian MT5 khớp lệnh thực tế (ưu tiên override -> comment EA nếu đủ >=1 nến -> tự chọn sao cho <= 20 nến)."""
    if override_tf and str(override_tf).strip().lower() != "auto":
        tf = str(override_tf).strip().upper()
        if tf in TF_SECONDS:
            return tf, TF_SECONDS[tf]
    from_comment = detect_timeframe_from_comment(comment)
    if from_comment and hold_sec >= TF_SECONDS[from_comment]:
        return from_comment, TF_SECONDS[from_comment]
    sec = max(1, int(hold_sec))
    if sec <= 20 * 60:
        return "M1", 60
    if sec <= 20 * 300:
        return "M5", 300
    if sec <= 20 * 900:
        return "M15", 900
    if sec <= 20 * 1800:
        return "M30", 1800
    if sec <= 20 * 3600:
        return "H1", 3600
    if sec <= 20 * 14400:
        return "H4", 14400
    return "D1", 86400


def downsample_candles(candles, max_points=64, key_times=()):
    if len(candles) <= max_points:
        return candles
    essential = {0, len(candles) - 1}
    for kt in key_times:
        if kt is not None:
            essential.add(min(range(len(candles)), key=lambda idx: abs(candles[idx]["t"] - kt)))
    room = max(0, max_points - len(essential))
    others = [idx for idx in range(len(candles)) if idx not in essential]
    if room > 0 and others:
        step = len(others) / float(room)
        essential.update(others[min(len(others) - 1, int(i * step))] for i in range(room))
    return [candles[i] for i in sorted(essential)]


def build_demo_fixture():
    now = int(time.time())
    t1_in = now - 5 * 3600
    t1_out = now - 4 * 3600 - 1200
    t2_in = now - 3 * 3600 - 1800
    t2_out = now - 2 * 3600 - 600
    t3_in = now - 7000
    t3_out = now - 3600

    def make_trade_wave(t_in, t_out, pre_closes, in_closes, post_closes, *, sl, tp, side, digits=2):
        out = []
        lo_bound = min(sl, tp)
        hi_bound = max(sl, tp)
        tol = (10 ** (-digits)) * 5.0
        base_spread = abs(in_closes[0]) * 0.00032
        prev_c = pre_closes[0] - (pre_closes[1] - pre_closes[0]) * 0.5 if len(pre_closes) > 1 else pre_closes[0]

        def add_candle(t_val, o_val, c_val, idx_seed, *, clamp_inside=False, is_exit=False):
            body = abs(c_val - o_val)
            bias_hi = ((idx_seed * 7 + 3) % 5) / 5.0
            bias_lo = ((idx_seed * 11 + 2) % 5) / 5.0
            wick_hi = base_spread * (0.30 + bias_hi * 1.05) + body * 0.16
            wick_lo = base_spread * (0.30 + bias_lo * 1.05) + body * 0.16
            if c_val >= o_val:
                wick_lo *= 1.25
            else:
                wick_hi *= 1.25
            h_val = max(o_val, c_val) + wick_hi
            l_val = min(o_val, c_val) - wick_lo
            if clamp_inside:
                h_val = min(h_val, hi_bound - tol)
                l_val = max(l_val, lo_bound + tol)
                h_val = max(h_val, o_val, c_val)
                l_val = min(l_val, o_val, c_val)
            elif is_exit:
                # Chạm đúng mức SL/TP tại nến thoát mà không vọt râu quá xa
                target_exit = c_val
                if (side == "BUY" and abs(target_exit - sl) <= tol * 4) or (side == "SELL" and abs(target_exit - tp) <= tol * 4):
                    l_val = max(l_val, target_exit - tol * 1.5)
                if (side == "BUY" and abs(target_exit - tp) <= tol * 4) or (side == "SELL" and abs(target_exit - sl) <= tol * 4):
                    h_val = min(h_val, target_exit + tol * 1.5)
            out.append({
                "time": int(t_val),
                "open": round(o_val, digits),
                "high": round(h_val, digits),
                "low": round(l_val, digits),
                "close": round(c_val, digits),
            })

        pre_n = len(pre_closes)
        for i, p in enumerate(pre_closes):
            t_val = t_in - (pre_n - i) * 60
            add_candle(t_val, prev_c, p, i)
            prev_c = p

        in_n = len(in_closes)
        for i, p in enumerate(in_closes):
            t_val = t_in if i == 0 else (t_out if i == in_n - 1 else t_in + int((t_out - t_in) * (i / float(in_n - 1))))
            is_last = (i == in_n - 1)
            add_candle(t_val, prev_c, p, i + 10, clamp_inside=(not is_last), is_exit=is_last)
            prev_c = p

        for i, p in enumerate(post_closes):
            t_val = t_out + (i + 1) * 60
            add_candle(t_val, prev_c, p, i + 40)
            prev_c = p

        return out

    return {
        "account": {"login": 99001122, "server": "S00-EdgeCore-Live", "currency": "USD", "balance": 1017.68, "equity": 1017.68},
        "symbolInfo": {
            "XAUUSD": {"digits": 2, "point": 0.01, "trade_tick_size": 0.01, "trade_tick_value": 1.0},
            "BTCUSD": {"digits": 2, "point": 0.01, "trade_tick_size": 0.01, "trade_tick_value": 0.01},
            "USDJPY": {"digits": 3, "point": 0.001, "trade_tick_size": 0.001, "trade_tick_value": 0.65}
        },
        "openPositionIds": [900999],
        "deals": [
            {"ticket": 101, "order": 201, "position_id": 900001, "symbol": "BTCUSD", "type": 0, "entry": 0, "reason": 3, "magic": 520, "volume": 0.03, "price": 82450.00, "profit": 0.0, "commission": -0.15, "swap": 0.0, "fee": 0.0, "time": t1_in, "time_msc": t1_in * 1000},
            {"ticket": 102, "order": 202, "position_id": 900001, "symbol": "BTCUSD", "type": 1, "entry": 1, "reason": 4, "magic": 520, "volume": 0.03, "price": 82250.00, "profit": -6.00, "commission": -0.15, "swap": 0.0, "fee": 0.0, "time": t1_out, "time_msc": t1_out * 1000},
            {"ticket": 103, "order": 203, "position_id": 900002, "symbol": "XAUUSD", "type": 0, "entry": 0, "reason": 3, "magic": 520, "volume": 0.02, "price": 2632.00, "profit": 0.0, "commission": -0.07, "swap": 0.0, "fee": 0.0, "time": t2_in, "time_msc": t2_in * 1000},
            {"ticket": 104, "order": 204, "position_id": 900002, "symbol": "XAUUSD", "type": 1, "entry": 1, "reason": 5, "magic": 520, "volume": 0.02, "price": 2639.50, "profit": 15.00, "commission": -0.07, "swap": 0.0, "fee": 0.0, "time": t2_out, "time_msc": t2_out * 1000},
            {"ticket": 105, "order": 205, "position_id": 900003, "symbol": "USDJPY", "type": 1, "entry": 0, "reason": 3, "magic": 520, "volume": 0.05, "price": 154.280, "profit": 0.0, "commission": -0.15, "swap": 0.0, "fee": 0.0, "time": t3_in, "time_msc": t3_in * 1000},
            {"ticket": 106, "order": 206, "position_id": 900003, "symbol": "USDJPY", "type": 0, "entry": 1, "reason": 5, "magic": 520, "volume": 0.05, "price": 153.990, "profit": 9.42, "commission": -0.15, "swap": 0.0, "fee": 0.0, "time": t3_out, "time_msc": t3_out * 1000},
            {"ticket": 107, "order": 207, "position_id": 900999, "symbol": "XAUUSD", "type": 0, "entry": 0, "reason": 3, "magic": 520, "volume": 0.02, "price": 2641.00, "profit": 0.0, "commission": -0.07, "swap": 0.0, "fee": 0.0, "time": now - 900, "time_msc": (now - 900) * 1000}
        ],
        "orders": [
            {"ticket": 201, "position_id": 900001, "symbol": "BTCUSD", "sl": 82250.00, "tp": 82950.00, "time_setup_msc": t1_in * 1000},
            {"ticket": 203, "position_id": 900002, "symbol": "XAUUSD", "sl": 2629.00, "tp": 2639.50, "time_setup_msc": t2_in * 1000},
            {"ticket": 205, "position_id": 900003, "symbol": "USDJPY", "sl": 154.465, "tp": 153.990, "time_setup_msc": t3_in * 1000}
        ],
        "ratesBySymbol": {
            "BTCUSD": make_trade_wave(
                t1_in, t1_out,
                [82410, 82435],
                [82450, 82498, 82555, 82585, 82542, 82495, 82458, 82422, 82448, 82398, 82362, 82378, 82342, 82315, 82296, 82312, 82282, 82250],
                [82274, 82295],
                sl=82250.00, tp=82950.00, side="BUY", digits=2
            ),
            "XAUUSD": make_trade_wave(
                t2_in, t2_out,
                [2631.5, 2631.8],
                [2632.0, 2632.4, 2631.6, 2630.6, 2629.9, 2630.8, 2631.9, 2632.9, 2633.8, 2633.4, 2634.6, 2635.5, 2635.1, 2636.3, 2637.4, 2638.2, 2638.9, 2639.5],
                [2639.1, 2638.8],
                sl=2629.00, tp=2639.50, side="BUY", digits=2
            ),
            "USDJPY": make_trade_wave(
                t3_in, t3_out,
                [154.296, 154.286],
                [154.280, 154.316, 154.342, 154.312, 154.272, 154.238, 154.254, 154.205, 154.168, 154.184, 154.138, 154.102, 154.068, 154.035, 154.048, 154.015, 154.002, 153.990],
                [154.008, 154.022],
                sl=154.465, tp=153.990, side="SELL", digits=3
            )
        }
    }


class FixtureClient:
    def __init__(self, fixture):
        self.fixture = fixture

    def account_info(self):
        return to_ns(self.fixture.get("account") or {"login": 0, "server": "fixture", "currency": "USD", "balance": 1000.0, "equity": 1000.0})

    def positions_get(self):
        return [to_ns({"identifier": pid}) for pid in self.fixture.get("openPositionIds", [])]

    def history_deals_get(self, date_from=None, date_to=None, position=None):
        deals = [to_ns(d) for d in self.fixture.get("deals", [])]
        if position is not None:
            return [d for d in deals if getattr(d, "position_id", 0) == position]
        out = []
        for d in deals:
            t = getattr(d, "time", 0)
            if date_from is not None and t < date_from:
                continue
            if date_to is not None and t > date_to:
                continue
            out.append(d)
        return out

    def history_orders_get(self, position=None):
        orders = [to_ns(o) for o in self.fixture.get("orders", [])]
        return [o for o in orders if getattr(o, "position_id", 0) == position]

    def symbol_info(self, symbol):
        info = (self.fixture.get("symbolInfo") or {}).get(symbol)
        return to_ns(info) if info else None

    def copy_rates_range(self, symbol, tf_name, dt_from, dt_to):
        rates = (self.fixture.get("ratesBySymbol") or {}).get(symbol, [])
        t_from = int(dt_from.timestamp())
        t_to = int(dt_to.timestamp())
        return [r for r in rates if t_from <= r["time"] <= t_to]

    def copy_ticks_range(self, symbol, dt_from, dt_to):
        return []

    def tf_const(self, tf_name):
        return tf_name


class Mt5LiveClient:
    def __init__(self, mt5):
        self.mt5 = mt5

    def account_info(self):
        return self.mt5.account_info()

    def positions_get(self):
        return self.mt5.positions_get() or []

    def history_deals_get(self, date_from=None, date_to=None, position=None):
        if position is not None:
            return self.mt5.history_deals_get(position=position) or []
        return self.mt5.history_deals_get(date_from, date_to) or []

    def history_orders_get(self, position=None):
        return (self.mt5.history_orders_get(position=position) or []) if position is not None else []

    def symbol_info(self, symbol):
        return self.mt5.symbol_info(symbol)

    def copy_rates_range(self, symbol, tf_const, dt_from, dt_to):
        arr = self.mt5.copy_rates_range(symbol, tf_const, dt_from, dt_to)
        if arr is None:
            return []
        return [
            {
                "time": int(r["time"]),
                "open": float(r["open"]),
                "high": float(r["high"]),
                "low": float(r["low"]),
                "close": float(r["close"]),
            }
            for r in arr
        ]

    def copy_ticks_range(self, symbol, dt_from, dt_to):
        arr = self.mt5.copy_ticks_range(symbol, dt_from, dt_to, self.mt5.COPY_TICKS_ALL)
        if arr is None:
            return []
        return arr

    def tf_const(self, tf_name):
        return getattr(self.mt5, f"TIMEFRAME_{tf_name}")


def load_ledger(path):
    if os.path.exists(path):
        with open(path, "r", encoding="utf-8") as f:
            return json.load(f)
    return {
        "version": 1,
        "targetTrades": 100,
        "createdAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "updatedAt": None,
        "account": None,
        "initialBalance": None,
        "cursor": None,
        "stats": {},
        "trades": [],
    }


def save_json_atomic(path, payload):
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    tmp = f"{path}.{os.getpid()}.{int(time.time() * 1000)}.tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
        f.write("\n")
    for attempt in range(4):
        try:
            os.replace(tmp, path)
            return
        except PermissionError:
            time.sleep(0.05 * (attempt + 1))
    # Fallback trên Windows nếu đích đang bị Windows Defender hoặc tiến trình khác giữ handle ngắn
    shutil.copyfile(tmp, path)
    try:
        os.unlink(tmp)
    except OSError:
        pass


def recompute_ledger_stats(ledger, current_balance):
    trades = ledger.get("trades", [])
    total_net = sum(t.get("netProfit", 0.0) for t in trades)
    if ledger.get("initialBalance") is None:
        if current_balance is not None:
            ledger["initialBalance"] = round(float(current_balance) - total_net, 2)
        else:
            ledger["initialBalance"] = 1000.0

    init_bal = float(ledger["initialBalance"])
    running_bal = init_bal
    cum_net = 0.0
    cum_r = 0.0
    peak_bal = init_bal
    max_dd_usd = 0.0
    max_dd_pct = 0.0

    wins = 0
    losses = 0
    breakevens = 0
    manual_exits = 0
    unfeatured = 0

    for idx, t in enumerate(trades, start=1):
        t["tradeNo"] = idx
        net = float(t.get("netProfit", 0.0))
        r_val = float(t.get("rMultiple", 0.0))
        running_bal = round(running_bal + net, 2)
        cum_net = round(cum_net + net, 2)
        cum_r = round(cum_r + r_val, 2)
        t["balanceAfter"] = running_bal
        t["cumNetProfit"] = cum_net
        t["cumR"] = cum_r

        if running_bal > peak_bal:
            peak_bal = running_bal
        dd_usd = round(peak_bal - running_bal, 2)
        dd_pct = round((dd_usd / peak_bal) * 100.0, 2) if peak_bal > 0 else 0.0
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

    count = len(trades)
    target = int(ledger.get("targetTrades", 100))
    win_rate = round((wins / count) * 100.0, 1) if count > 0 else 0.0
    expectancy_r = round(cum_r / count, 2) if count > 0 else 0.0

    ledger["stats"] = {
        "closedCount": count,
        "targetTrades": target,
        "remainingTo100": max(0, target - count),
        "unfeaturedCount": unfeatured,
        "wins": wins,
        "losses": losses,
        "breakevens": breakevens,
        "winRatePct": win_rate,
        "netProfit": round(cum_net, 2),
        "totalR": round(cum_r, 2),
        "expectancyR": expectancy_r,
        "currentBalance": round(running_bal, 2),
        "maxDrawdownUsd": round(max_dd_usd, 2),
        "maxDrawdownPct": round(max_dd_pct, 2),
        "manualExitCount": manual_exits,
    }


def extract_closed_trades(client, ledger, args):
    acc = client.account_info()
    acc_balance = round(float(getattr(acc, "balance", 0.0)), 2) if acc else 0.0
    acc_credit = round(float(getattr(acc, "credit", 0.0)), 2) if acc else 0.0
    acc_effective_balance = round(acc_balance + acc_credit, 2) if acc else 0.0
    acc_dict = {
        "login": getattr(acc, "login", 0),
        "server": getattr(acc, "server", ""),
        "currency": getattr(acc, "currency", "USD"),
        "balance": acc_balance,
        "credit": acc_credit,
        "effectiveBalance": acc_effective_balance,
        "equity": round(float(getattr(acc, "equity", 0.0)), 2),
    } if acc else None

    open_positions = client.positions_get()
    open_pos_ids = {
        int(getattr(p, "identifier", 0) or getattr(p, "ticket", 0))
        for p in open_positions
    }
    open_pos_ids.discard(0)

    existing_pos_ids = {int(t["positionId"]) for t in ledger.get("trades", [])}
    cursor = ledger.get("cursor")
    cursor_msc = int(cursor.get("lastCloseTimeMsc", 0)) if cursor else 0
    cursor_seen = set(cursor.get("seenPositionIds", [])) if cursor else set()

    if cursor_msc > 0:
        from_ts = max(0, int(cursor_msc / 1000) - 120)
    else:
        from_ts = parse_since_ts(args.since)
    to_ts = int(time.time()) + 86400

    deals = client.history_deals_get(date_from=from_ts, date_to=to_ts)
    candidate_close_msc = {}
    for d in deals:
        pos_id = int(getattr(d, "position_id", 0) or 0)
        entry = int(getattr(d, "entry", -1))
        dtype = int(getattr(d, "type", -1))
        if pos_id <= 0 or entry not in (DEAL_ENTRY_OUT, DEAL_ENTRY_INOUT, DEAL_ENTRY_OUT_BY):
            continue
        if dtype not in (DEAL_TYPE_BUY, DEAL_TYPE_SELL):
            continue
        if pos_id in open_pos_ids or pos_id in existing_pos_ids:
            continue
        if args.symbol and getattr(d, "symbol", "") != args.symbol:
            continue
        if args.magic is not None and int(getattr(d, "magic", -1)) != args.magic:
            continue

        t_msc = int(getattr(d, "time_msc", 0) or int(getattr(d, "time", 0)) * 1000)
        if cursor_msc > 0:
            if t_msc < cursor_msc:
                continue
            if t_msc == cursor_msc and pos_id in cursor_seen:
                continue
        if pos_id not in candidate_close_msc or t_msc > candidate_close_msc[pos_id]:
            candidate_close_msc[pos_id] = t_msc

    ordered_pos_ids = sorted(candidate_close_msc.keys(), key=lambda pid: (candidate_close_msc[pid], pid))
    target_cap = max(1, int(args.max_trades))
    remaining_slots = max(0, target_cap - len(ledger.get("trades", [])))
    if remaining_slots == 0:
        ordered_pos_ids = []
    else:
        ordered_pos_ids = ordered_pos_ids[:remaining_slots]

    running_balance_ref = (
        ledger["trades"][-1]["balanceAfter"]
        if ledger.get("trades")
        else (acc_dict["effectiveBalance"] if acc_dict and acc_dict["effectiveBalance"] > 0 else 1000.0)
    )

    imported = []
    for pos_id in ordered_pos_ids:
        pos_deals = sorted(
            client.history_deals_get(position=pos_id),
            key=lambda d: (int(getattr(d, "time_msc", 0) or int(getattr(d, "time", 0)) * 1000), int(getattr(d, "ticket", 0)))
        )
        in_deals = [d for d in pos_deals if int(getattr(d, "entry", -1)) in (DEAL_ENTRY_IN, DEAL_ENTRY_INOUT)]
        out_deals = [d for d in pos_deals if int(getattr(d, "entry", -1)) in (DEAL_ENTRY_OUT, DEAL_ENTRY_INOUT, DEAL_ENTRY_OUT_BY)]
        if not in_deals or not out_deals:
            continue

        first_in = in_deals[0]
        last_out = out_deals[-1]
        symbol = getattr(first_in, "symbol", "") or getattr(last_out, "symbol", "")
        side = "BUY" if int(getattr(first_in, "type", 0)) == DEAL_TYPE_BUY else "SELL"
        magic = int(getattr(first_in, "magic", 0) or 0)

        in_vol = sum(float(getattr(d, "volume", 0.0)) for d in in_deals)
        out_vol = sum(float(getattr(d, "volume", 0.0)) for d in out_deals)
        if in_vol <= 0 or out_vol <= 0:
            continue

        entry_price = sum(float(getattr(d, "price", 0.0)) * float(getattr(d, "volume", 0.0)) for d in in_deals) / in_vol
        exit_price = sum(float(getattr(d, "price", 0.0)) * float(getattr(d, "volume", 0.0)) for d in out_deals) / out_vol

        entry_msc = int(getattr(first_in, "time_msc", 0) or int(getattr(first_in, "time", 0)) * 1000)
        exit_msc = int(getattr(last_out, "time_msc", 0) or int(getattr(last_out, "time", 0)) * 1000)
        entry_sec = int(entry_msc // 1000)
        exit_sec = max(entry_sec + 1, int(exit_msc // 1000))
        hold_minutes = round((exit_sec - entry_sec) / 60.0, 1)

        pos_orders = sorted(
            client.history_orders_get(position=pos_id),
            key=lambda o: int(getattr(o, "time_setup_msc", 0) or int(getattr(o, "time_done_msc", 0)) or 0)
        )
        sl_vals = [float(getattr(o, "sl", 0.0)) for o in pos_orders if float(getattr(o, "sl", 0.0)) > 0]
        tp_vals = [float(getattr(o, "tp", 0.0)) for o in pos_orders if float(getattr(o, "tp", 0.0)) > 0]
        all_comments = [getattr(d, "comment", "") for d in pos_deals] + [getattr(o, "comment", "") for o in pos_orders]
        if not sl_vals:
            c_sl = extract_comment_price(SL_COMMENT_RE, all_comments)
            if c_sl > 0:
                sl_vals.append(c_sl)
        if not tp_vals:
            c_tp = extract_comment_price(TP_COMMENT_RE, all_comments)
            if c_tp > 0:
                tp_vals.append(c_tp)
        initial_sl = sl_vals[0] if sl_vals else 0.0
        final_sl = sl_vals[-1] if sl_vals else 0.0
        final_tp = tp_vals[-1] if tp_vals else 0.0

        sym_info = client.symbol_info(symbol)
        digits = int(getattr(sym_info, "digits", 0)) if sym_info else infer_digits(symbol, [entry_price, exit_price, final_sl, final_tp])
        point = float(getattr(sym_info, "point", 0.0)) if sym_info else (10.0 ** (-digits))
        pip_size, move_unit, move_decimals = infer_move_unit(symbol, digits, point)

        gross_profit = round(sum(float(getattr(d, "profit", 0.0)) for d in pos_deals), 2)
        commission = round(sum(float(getattr(d, "commission", 0.0)) for d in pos_deals), 2)
        swap = round(sum(float(getattr(d, "swap", 0.0)) for d in pos_deals), 2)
        fee = round(sum(float(getattr(d, "fee", 0.0)) for d in pos_deals), 2)
        net_profit = round(gross_profit + commission + swap + fee, 2)

        exit_code = int(getattr(last_out, "reason", -1))
        exit_reason = DEAL_REASON_MAP.get(exit_code, "OTHER")

        direction = 1.0 if side == "BUY" else -1.0
        pips_moved = format_move(((exit_price - entry_price) * direction) / pip_size, move_decimals) if pip_size > 0 else 0

        slippage_pips = 0.0
        if exit_reason == "SL" and final_sl > 0 and pip_size > 0:
            slippage_pips = round(((final_sl - exit_price) * direction) / pip_size, max(1, move_decimals))
        elif exit_reason == "TP" and final_tp > 0 and pip_size > 0:
            slippage_pips = round(((exit_price - final_tp) * direction) / pip_size, max(1, move_decimals))

        # Quy đổi R-Multiple theo SL gốc và tick_value (fallback 1% balance nếu không có SL)
        sl_ref = initial_sl if initial_sl > 0 else final_sl
        tick_size = float(getattr(sym_info, "trade_tick_size", 0.0)) if sym_info else point
        tick_value = float(getattr(sym_info, "trade_tick_value", 0.0)) if sym_info else 0.0
        r_estimated = False
        risk_usd = 0.0
        if sl_ref > 0 and abs(entry_price - sl_ref) > 0 and tick_size > 0 and tick_value > 0:
            risk_usd = (abs(entry_price - sl_ref) / tick_size) * tick_value * in_vol
        if risk_usd <= 0.01:
            r_estimated = True
            risk_usd = max(1.0, abs(running_balance_ref) * 0.01)
        r_multiple = round(net_profit / risk_usd, 2)
        running_balance_ref += net_profit

        # Sóng nến nội lệnh thực tế từ MT5 (Entry -> Exit, giữ nguyên OHLC gốc, thường <= 20 nến)
        trade_comment = (
            getattr(first_in, "comment", "")
            or (getattr(pos_orders[0], "comment", "") if pos_orders else "")
            or getattr(last_out, "comment", "")
        )
        tf_name, tf_sec = pick_wave_timeframe(
            exit_sec - entry_sec,
            override_tf=getattr(args, "timeframe", None),
            comment=trade_comment,
        )
        raw_rates = client.copy_rates_range(
            symbol,
            client.tf_const(tf_name),
            datetime.fromtimestamp(entry_sec - 2 * tf_sec, tz=timezone.utc),
            datetime.fromtimestamp(exit_sec + 2 * tf_sec, tz=timezone.utc),
        )

        entry_bar_sec = (entry_sec // tf_sec) * tf_sec
        in_trade_rates = [r for r in raw_rates if entry_bar_sec <= r["time"] <= exit_sec]
        if not in_trade_rates:
            in_trade_rates = [r for r in raw_rates if (entry_sec - tf_sec) <= r["time"] <= (exit_sec + tf_sec)]
        if not in_trade_rates:
            in_trade_rates = raw_rates

        # Nếu lệnh đóng nhanh (< 2 phút) khiến khung M1 chỉ có < 2 nến, tổng hợp nến 5 giây (S5) từ tick thật MT5
        if len(in_trade_rates) < 2 and (exit_sec - entry_sec) <= 120 and hasattr(client, "copy_ticks_range"):
            ticks = client.copy_ticks_range(
                symbol,
                datetime.fromtimestamp(max(0, entry_sec - 5), tz=timezone.utc),
                datetime.fromtimestamp(exit_sec + 5, tz=timezone.utc),
            )
            buckets = {}
            for tk in ticks:
                ts = int(tk["time"])
                if ts < (entry_sec // 5) * 5 or ts > exit_sec + 1:
                    continue
                b = (ts // 5) * 5
                price = float(tk["bid"]) if float(tk["bid"]) > 0 else float(tk["last"])
                if price <= 0:
                    continue
                if b not in buckets:
                    buckets[b] = {"time": b, "open": price, "high": price, "low": price, "close": price}
                else:
                    c = buckets[b]
                    c["high"] = max(c["high"], price)
                    c["low"] = min(c["low"], price)
                    c["close"] = price
            s5_bars = [buckets[k] for k in sorted(buckets)]
            if len(s5_bars) >= 3:
                tf_name = "S5"
                tf_sec = 5
                raw_rates = s5_bars
                in_trade_rates = s5_bars

        if in_trade_rates:
            highs = [float(r["high"]) for r in in_trade_rates]
            lows = [float(r["low"]) for r in in_trade_rates]
            if side == "BUY":
                mfe_price = max(max(highs), entry_price, exit_price)
                mae_price = min(min(lows), entry_price, exit_price)
                mfe_t = max(in_trade_rates, key=lambda r: r["high"])["time"]
                mae_t = min(in_trade_rates, key=lambda r: r["low"])["time"]
            else:
                mfe_price = min(min(lows), entry_price, exit_price)
                mae_price = max(max(highs), entry_price, exit_price)
                mfe_t = min(in_trade_rates, key=lambda r: r["low"])["time"]
                mae_t = max(in_trade_rates, key=lambda r: r["high"])["time"]
        else:
            mfe_price = max(entry_price, exit_price) if side == "BUY" else min(entry_price, exit_price)
            mae_price = min(entry_price, exit_price) if side == "BUY" else max(entry_price, exit_price)
            mfe_t = exit_sec
            mae_t = entry_sec

        mfe_pips = format_move(max(0.0, ((mfe_price - entry_price) * direction) / pip_size), move_decimals) if pip_size > 0 else 0
        mae_pips = format_move(max(0.0, ((entry_price - mae_price) * direction) / pip_size), move_decimals) if pip_size > 0 else 0

        def _compact(bars):
            return [
                {
                    "t": int(r["time"]),
                    "o": round(float(r["open"]), digits),
                    "h": round(float(r["high"]), digits),
                    "l": round(float(r["low"]), digits),
                    "c": round(float(r["close"]), digits),
                }
                for r in bars
            ]

        compact_rates = _compact(raw_rates)
        compact_in_trade = _compact(in_trade_rates)
        wave = downsample_candles(compact_rates, max_points=64, key_times=(entry_sec, exit_sec, mfe_t, mae_t))
        in_trade_wave = downsample_candles(compact_in_trade, max_points=24, key_times=(entry_sec, exit_sec, mfe_t, mae_t))
        in_trade_candle_count = len(in_trade_rates)

        trade_rec = {
            "tradeNo": 0,
            "positionId": pos_id,
            "symbol": symbol,
            "side": side,
            "magic": magic,
            "volume": round(in_vol, 4),
            "digits": digits,
            "entryTimeIso": iso_utc(entry_sec),
            "exitTimeIso": iso_utc(exit_sec),
            "entryTimeMsc": entry_msc,
            "exitTimeMsc": exit_msc,
            "holdMinutes": hold_minutes,
            "entryPrice": round(entry_price, digits),
            "exitPrice": round(exit_price, digits),
            "sl": round(final_sl, digits) if final_sl > 0 else 0.0,
            "tp": round(final_tp, digits) if final_tp > 0 else 0.0,
            "initialSl": round(initial_sl, digits) if initial_sl > 0 else 0.0,
            "grossProfit": gross_profit,
            "commission": commission,
            "swap": swap,
            "fee": fee,
            "netProfit": net_profit,
            "exitReason": exit_reason,
            "pipsMoved": pips_moved,
            "moveUnit": move_unit,
            "slippagePips": slippage_pips,
            "rMultiple": r_multiple,
            "rEstimated": r_estimated,
            "waveTimeframe": tf_name,
            "inTradeCandleCount": in_trade_candle_count,
            "mfePrice": round(mfe_price, digits),
            "maePrice": round(mae_price, digits),
            "mfePips": mfe_pips,
            "maePips": mae_pips,
            "wave": wave,
            "inTradeWave": in_trade_wave,
            "featuredIn": None,
            "featuredAt": None,
        }
        imported.append(trade_rec)

    if imported:
        ledger["trades"].extend(imported)
        max_close_msc = max(t["exitTimeMsc"] for t in ledger["trades"])
        seen_at_max = [t["positionId"] for t in ledger["trades"] if t["exitTimeMsc"] == max_close_msc]
        ledger["cursor"] = {
            "lastCloseTimeMsc": max_close_msc,
            "lastExitIso": iso_utc(max_close_msc // 1000),
            "seenPositionIds": seen_at_max,
        }

    if acc_dict:
        ledger["account"] = acc_dict
    ledger["updatedAt"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    recompute_ledger_stats(ledger, acc_dict["effectiveBalance"] if acc_dict else None)
    return imported


def main():
    parser = argparse.ArgumentParser(description="Đồng bộ lịch sử lệnh đã đóng từ MetaTrader 5")
    parser.add_argument("--ledger", required=True, help="Đường dẫn file ledger-100.json")
    parser.add_argument("--since", default=None, help="Ngày bắt đầu lấy lệnh lần đầu (YYYY-MM-DD)")
    parser.add_argument("--max-trades", type=int, default=100, help="Mục tiêu tổng số lệnh (mặc định 100)")
    parser.add_argument("--symbol", default=None, help="Lọc theo 1 mã cụ thể")
    parser.add_argument("--magic", type=int, default=None, help="Lọc theo Magic Number")
    parser.add_argument("--timeframe", default="auto", help="Khung thời gian nến xuất từ MT5 (auto, M1, M5, M15, M30, H1, H4, D1)")
    parser.add_argument("--terminal-path", default=None, help="Đường dẫn terminal64.exe nếu có nhiều MT5")
    parser.add_argument("--mock-fixture", default=None, help="File JSON giả lập MT5 phục vụ kiểm thử")
    parser.add_argument("--demo", action="store_true", help="Chạy dữ liệu mẫu 3 lệnh đóng để xem thử pipeline")
    args = parser.parse_args()

    ledger = load_ledger(args.ledger)
    ledger["targetTrades"] = max(1, int(args.max_trades))

    if args.mock_fixture:
        with open(args.mock_fixture, "r", encoding="utf-8") as f:
            client = FixtureClient(json.load(f))
        newly_imported = extract_closed_trades(client, ledger, args)
    elif args.demo:
        client = FixtureClient(build_demo_fixture())
        newly_imported = extract_closed_trades(client, ledger, args)
    else:
        try:
            import MetaTrader5 as mt5
        except ImportError:
            print(
                "Chưa cài gói Python MetaTrader5. Trên Windows Server có MT5 hãy chạy: pip install MetaTrader5",
                file=sys.stderr,
            )
            sys.exit(2)

        init_ok = mt5.initialize(path=args.terminal_path) if args.terminal_path else mt5.initialize()
        if not init_ok:
            print(f"Không kết nối được MT5 Terminal (mã lỗi: {mt5.last_error()}). Hãy mở sẵn MT5 và đăng nhập tài khoản.", file=sys.stderr)
            sys.exit(3)
        try:
            client = Mt5LiveClient(mt5)
            newly_imported = extract_closed_trades(client, ledger, args)
        finally:
            mt5.shutdown()

    save_json_atomic(args.ledger, ledger)

    unfeatured = [
        {
            "tradeNo": t["tradeNo"],
            "positionId": t["positionId"],
            "symbol": t["symbol"],
            "side": t["side"],
            "netProfit": t["netProfit"],
            "rMultiple": t["rMultiple"],
            "exitReason": t["exitReason"],
            "exitTimeIso": t["exitTimeIso"],
        }
        for t in ledger["trades"]
        if not t.get("featuredIn")
    ]

    summary = {
        "status": "ok",
        "ledgerPath": os.path.abspath(args.ledger),
        "newlyImportedCount": len(newly_imported),
        "newlyImportedTrades": [t["tradeNo"] for t in newly_imported],
        "cursor": ledger.get("cursor"),
        "account": ledger.get("account"),
        "stats": ledger.get("stats"),
        "unfeaturedTrades": unfeatured,
    }
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
