"""读取 pipeline 生成的 series.json：cal（上证交易日历）与各序列收盘价（按日历对齐）"""
import numpy as np, json, os
def load(path=None):
    path = path or os.path.join(os.path.dirname(os.path.abspath(__file__)), 'work', 'series.json')
    d = json.load(open(path))
    S = {k: dict(kind=v['kind'], name=v['name'], grp=v['grp'], c=np.array([np.nan if x is None else x for x in v['c']], float),
                 a=None if not v.get('a') else np.array([np.nan if x is None else x for x in v['a']], float), bf=v.get('bf')) for k, v in d['S'].items()}
    return d['cal'], S
