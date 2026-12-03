"""Join K60 monotonic device probes and loopback metadata by persisted job IDs."""
import argparse
import json
import re
import statistics
from collections import Counter
from pathlib import Path

def lines(path):
    return [json.loads(line) for line in path.read_text().splitlines() if line]

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('raw', type=Path)
    parser.add_argument('runs', nargs='+')
    args = parser.parse_args()
    gateway = lines(args.raw / 'gateway.jsonl')
    result = []
    order = []
    for run in args.runs:
        variant, count, repetition = re.fullmatch(r'(baseline|candidate)-(2|3)-r([0-9]+)', run).groups()
        count = int(count)
        records = lines(args.raw / (run + '.device.jsonl'))
        server = [row for row in gateway if row.get('run') == run]
        expected_revision = {
            'baseline': '6a897f80650247cdcc414c71aee67067ce3dc452',
            'candidate': '9d30432b1f4735040999f98c9a9feca2ebd3433f',
        }[variant]
        assert {row['revision'] for row in records} == {expected_revision}, run
        def select(rows, stage, **fields):
            return [row for row in rows if row['stage'] == stage and all(row.get(k) == v for k, v in fields.items())]
        def one(rows, stage, **fields):
            matching = select(rows, stage, **fields)
            assert len(matching) == 1, (run, stage, fields, len(matching))
            return matching[0]
        shots = select(records, 'photoQueued')
        assert len(shots) == count and all(shot['source'] == 'camera' for shot in shots), run
        ids = [shot['jobId'] for shot in shots]
        assert len(set(ids)) == count
        assert [row['jobId'] for row in select(records, 'post')] == ids, run
        assert [row['operation'] for row in select(server, 'postReceived')] == ids, run
        assert not select(server, 'unexpectedPost') and not select(server, 'invalidPost'), run
        assert [row['jobId'] for row in select(records, 'resultFrame')] == ids, run
        order.append({
            'run': run, 'cameraOrder': ids,
            'clientPOSTOrder': [row['jobId'] for row in select(records, 'post')],
            'gatewayPOSTOrder': [row['operation'] for row in select(server, 'postReceived')],
            'firstFrameOrder': [row['jobId'] for row in select(records, 'resultFrame')],
        })
        previous = None
        for slot, shot in enumerate(shots, 1):
            job = {'jobId': shot['jobId']}
            photo = {'photoId': shot['photoId']}
            operation = {'operation': shot['jobId']}
            shutter = one(records, 'shutter', **job)['shutterMono']
            persisted = one(records, 'photoPersisted', **photo)
            started = one(records, 'uploadPrepareStart', **photo)['mono']
            prepared = one(records, 'uploadPrepareEnd', **photo)
            post = one(records, 'post', **job)['mono']
            success = one(records, 'successObserved', **job)['mono']
            committed = one(records, 'resultPersisted', **job)['mono']
            frame = one(records, 'resultFrame', **job)['mono']
            received = one(server, 'postReceived', **operation)
            released = one(server, 'resultReleased', **operation)
            assert shutter <= persisted['mono'] <= shot['mono'] <= started <= prepared['mono'] <= post <= success <= committed <= frame, (run, slot)
            assert max(prepared['width'], prepared['height']) == max(received['width'], received['height']) == 1280
            assert received['slot'] == released['slot'] == slot
            delta = None
            if previous:
                assert previous['committedMono'] <= post, (run, slot)
                assert previous['serverReleaseMono'] <= received['receivedMonoMs'], (run, slot)
                if variant == 'candidate':
                    assert previous['postMono'] <= started <= prepared['mono'] < previous['successMono'], (run, slot)
                else:
                    assert previous['committedMono'] <= started, (run, slot)
                delta = post - previous['committedMono']
            row = {
                'run': run, 'variant': variant, 'count': count, 'repetition': int(repetition), 'slot': slot,
                **job, **photo, 'revision': shot['revision'], 'shutterMono': shutter,
                'persistedMono': persisted['mono'], 'photoQueuedMono': shot['mono'],
                'prepStartMono': started, 'prepEndMono': prepared['mono'], 'postMono': post,
                'successMono': success, 'committedMono': committed, 'resultFrameMono': frame,
                'serverReceivedMono': received['receivedMonoMs'], 'serverReleaseMono': released['hostMonoMs'],
                'toDiskMs': persisted['mono'] - shutter, 'toPrepStartMs': started - shutter,
                'toPrepEndMs': prepared['mono'] - shutter, 'prepareMs': prepared['mono'] - started,
                'toPostMs': post - shutter, 'toResultFrameMs': frame - shutter,
                'previousCommitToPostMs': delta, 'storedBytes': persisted['bytes'],
                'uploadWidth': received['width'], 'uploadHeight': received['height'], 'uploadBytes': received['bytes'],
                'uploadSha256': received['sha256'],
            }
            result.append(row)
            previous = row
    (args.raw / 'joined.jsonl').write_text(''.join(json.dumps(row) + '\n' for row in result))
    (args.raw / 'send-order.jsonl').write_text(''.join(json.dumps(row) + '\n' for row in order))
    print('| 场景 | 张次 | 落盘 | 上传准备开始 | 上传准备结束 | POST | 结果首帧 | 前张结果写库到 POST |')
    print('| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |')
    for row in result:
        times = [f'{row[field]:.1f}' if row[field] is not None else '—' for field in (
            'toDiskMs', 'toPrepStartMs', 'toPrepEndMs', 'toPostMs', 'toResultFrameMs', 'previousCommitToPostMs')]
        print('| ' + ' | '.join([row['run'], str(row['slot']), *times]) + ' |')
    print()
    print('## 对照中位数（毫秒）')
    print()
    print('| 场景 | 张次 | 指标 | 基线 | 候选 | 基线 − 候选 |')
    print('| --- | ---: | --- | ---: | ---: | ---: |')
    for count in (2, 3):
        for slot in range(1, count + 1):
            metrics = [('toPostMs', '快门到 POST'), ('toResultFrameMs', '快门到结果首帧')]
            if slot != 1:
                metrics.append(('previousCommitToPostMs', '前张写库到 POST'))
            for field, label in metrics:
                by_variant = [
                    [row[field] for row in result
                     if (row['variant'], row['count'], row['slot']) == (variant, count, slot)]
                    for variant in ('baseline', 'candidate')
                ]
                if all(by_variant):
                    baseline, candidate = (statistics.median(values) for values in by_variant)
                    print(f'| {count} 张 | {slot} | {label} | {baseline:.1f} | {candidate:.1f} | {baseline-candidate:+.1f} |')
    print()
    print('Validated lengths:', Counter(row['run'] for row in result))

if __name__ == '__main__':
    main()
