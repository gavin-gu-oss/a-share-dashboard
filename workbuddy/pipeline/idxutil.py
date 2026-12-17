"""指数口径工具（2026-12-18a）：调样生效日、隐含盈利链接、PE 口径断点。pro.py、model_val.py、websrc.py 共用，保证同一页面上口径一致。"""
import bisect, calendar as _cal, math

BRK = 0.15   # 调样日隐含盈利单日变化超过 ±15%（对数）记为口径断点


def rebal_days(dates):
    """3 / 6 / 9 / 12 月第二个周五的下一交易日（中证 / 上证系列定期调样生效日）"""
    out = set()
    if not dates: return out
    for y in range(int(dates[0][:4]), int(dates[-1][:4]) + 1):
        for m in (3, 6, 9, 12):
            f = [d for wk in _cal.Calendar().monthdatescalendar(y, m) for d in wk if d.weekday() == 4 and d.month == m][1].isoformat()
            k = bisect.bisect_right(dates, f)
            if k < len(dates): out.add(dates[k])
    return out


def chain_earn(dates, close, pe):
    """隐含盈利 = 收盘 ÷ PE；调样生效日这一天按链接处理（不计变化），去掉成分调整造成的台阶"""
    rb = rebal_days(dates); e = [close[0] / pe[0]]
    for i in range(1, len(dates)):
        e.append(e[-1] * (1 if dates[i] in rb else (close[i] / pe[i]) / (close[i - 1] / pe[i - 1])))
    return e


def pe_breaks(dates, close, pe, thr=BRK):
    """调样生效日隐含盈利跳变超过阈值的日子：PE 分位在这一天前后不是同一口径"""
    rb = rebal_days(dates); out = []
    for i in range(1, len(dates)):
        if dates[i] in rb:
            j = math.log((close[i] / pe[i]) / (close[i - 1] / pe[i - 1]))
            if abs(j) > thr: out.append(dict(date=dates[i], pe0=round(pe[i - 1], 2), pe1=round(pe[i], 2), jump=round(math.expm1(j), 3)))
    return out
