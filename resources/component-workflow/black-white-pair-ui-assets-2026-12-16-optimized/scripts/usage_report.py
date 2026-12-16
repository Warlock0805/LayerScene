"""只读统计显式提供的会话用量日志；不发现其他会话、不估算图像账单。"""
from __future__ import annotations

import argparse
import json
from pathlib import Path


def summarize(path, *, start_timestamp=None, end_timestamp=None, end_latest=False):
    if type(end_latest) is not bool or end_latest and (start_timestamp is None or end_timestamp is not None):
        raise ValueError('end_latest 需要起始边界，且不能同时指定结束时间')
    first = latest = None
    records = decreases = invalid_lines = invalid_usage_records = 0
    previous = None
    session_id = None
    sessions = set()
    window_rows = []
    with Path(path).open(encoding='utf-8') as stream:
        for line in stream:
            try:
                row = json.loads(line)
            except ValueError:
                invalid_lines += 1
                continue
            if not isinstance(row, dict):
                continue
            data = row.get('payload')
            if not isinstance(data, dict):
                continue
            if row.get('type') == 'session_meta':
                session_id = data.get('id')
                if session_id:
                    sessions.add(session_id)
            if row.get('type') != 'event_msg' or data.get('type') != 'token_count':
                continue
            info = data.get('info')
            usage = info.get('total_token_usage') if isinstance(info, dict) else None
            if not isinstance(usage, dict):
                continue
            names = ('input_tokens', 'cached_input_tokens', 'output_tokens', 'total_tokens')
            if any(type(usage.get(key)) is not int or usage[key] < 0 for key in names):
                invalid_usage_records += 1
                continue
            if usage['cached_input_tokens'] > usage['input_tokens']:
                invalid_usage_records += 1
                continue
            current = dict(timestamp=row.get('timestamp'), **{key: usage[key] for key in names})
            current['uncached_input_tokens'] = usage['input_tokens'] - usage['cached_input_tokens']
            current['reasoning_output_tokens'] = usage.get('reasoning_output_tokens')
            if previous is not None and any(current[key] < previous[key] for key in names):
                decreases += 1
            previous = current
            first = first or current
            latest = current
            records += 1
            window_rows.append(current)
    result = dict(source=str(Path(path).resolve()), session_id=session_id,
                usage_available=latest is not None, first=first, latest=latest,
                usage_records=records, counter_decreases=decreases, invalid_lines=invalid_lines,
                invalid_usage_records=invalid_usage_records,
                cumulative_counter_continuous=latest is not None and decreases == 0,
                scope='explicit_session_log', image_generation_usage=None,
                limitations=['累计计数取最新值，不累加每条累计值；重复事件不重复收费统计。',
                             '缓存输入包含在输入内，推理输出通常包含在输出内，不再次相加。',
                             '仅覆盖该日志；不据此推定其他会话、子任务、生图服务用量或实际账单。',
                             '计数下降时不能把最新值当作完整会话总量。'])
    if end_latest:
        end_timestamp = latest['timestamp'] if latest else None
    if start_timestamp is not None or end_timestamp is not None:
        starts = [i for i, row in enumerate(window_rows) if row['timestamp'] == start_timestamp]
        ends = [i for i, row in enumerate(window_rows) if row['timestamp'] == end_timestamp]
        valid = (start_timestamp is not None and end_timestamp is not None
                 and len(starts) == len(ends) == 1 and starts[0] < ends[0] and len(sessions) <= 1
                 and invalid_lines == 0 and invalid_usage_records == 0)
        delta = None
        if valid:
            rows = window_rows[starts[0]:ends[0]+1]
            names = ('input_tokens', 'cached_input_tokens', 'uncached_input_tokens', 'output_tokens', 'total_tokens')
            valid = not any(b[k] < a[k] for a, b in zip(rows, rows[1:]) for k in names)
            if valid:
                delta = {k: rows[-1][k] - rows[0][k] for k in names}
        result['interval'] = dict(start_timestamp=start_timestamp, end_timestamp=end_timestamp,
            usage_available=bool(valid), delta=delta, scope='explicit_exact_counter_boundaries',
            attribution='仅该会话区间；区间内混有其他工作时不能归到某组件',
            reason=None if valid else '缺失或重复边界、边界顺序错误、计数下降或混入多个会话')
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('log', type=Path)
    parser.add_argument('--start-timestamp')
    parser.add_argument('--end-timestamp')
    parser.add_argument('--end-latest', action='store_true', help='一次读取完成累计值和从精确起点到最新计数的差量')
    args = parser.parse_args()
    print(json.dumps(summarize(args.log, start_timestamp=args.start_timestamp,
                               end_timestamp=args.end_timestamp, end_latest=args.end_latest), ensure_ascii=True))


if __name__ == '__main__':
    main()
