"""测试按需查看原始局部、预览复用和接收前置检查，全程仅用本地样本。"""
import base64
import hashlib
import io
import json
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'resources/component-workflow/black-white-pair-ui-assets-2026-12-16-optimized'))
from scripts import component_identity as ci, local_runner, result_receipt as rr
from scripts import two_stage_workflow as t, visual_inputs as vi, workflow_guard as g


class VisualTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.source = self.root / 'source.png'
        shutil.copyfile(ROOT / 'test/fixtures/panel.png', self.source)
        self.box = [2, 3, 10, 11]
        self.preview = dict(source=self.source, source_sha256=g.sha256_file(self.source),
                            directory=self.root / 'observations', boxes={'C01': self.box})
        self.output = self.root / 'out'

    def start(self, mode='透明PNG'):
        listing = self.root / 'list.md'
        listing.write_text('| 组件编号 | 组件名称 | 组件描述 | 输出类型 | 组件英文名 |\n| --- | --- | --- | --- | --- |\n' +
                           f'| C01 | 按钮 | 矩形按钮，排除旁边文字 | {mode} | button |', encoding='utf-8')
        ref = ci.make_reference(self.source, self.root / 'button.png', self.box)
        ref.update(observation=dict(status='observed', location='夹具左上角', reference_sha256=ref['reference_sha256']),
                   visual_spec={k: '受控观察 · ' + k for k in ci.VISUAL_IDS}, effects_kind='none')
        receipt = g.build_confirmation_receipt([(listing, 1)], evidence_ref='离线样本')
        lock = t.initialize(self.source, listing, self.output, receipt=receipt, owner='qa', run_id='qa',
                            call_limit=1, identity_specs={'C01': ref},
                            fallback_specs={'C01': dict(background='black', reason='夹具浅色边缘使用黑底')}
                            if mode == '透明PNG' else {})
        self.kw = dict(owner='qa', run_id='qa', fencing_token=lock['fencing_token'])
        self.runner = local_runner.LocalRunner(self.output, self.root / 'events', 'qa')
        self.addCleanup(self.runner.close)
        self.slot = 0
        first = self.run_op('advance')['work']
        self.attempt = {k:first[k] for k in ('attempt_id','component_id','phase')}
        self.stage = self.output / 'stages' / 'C01' / first['phase']
        self.progress = self.stage / 'component-progress.json'

    def run_op(self, op, **args):
        self.slot += 1
        request = dict(id=f'qa-{self.slot}', operation=op, arguments=dict(**self.kw, **args))
        reply = self.runner.execute(request, include_work=True)
        self.assertTrue(self.runner.verify(request, reply)['receipt_verified'])
        return reply

    def accept(self, data, **overrides):
        result = dict(image_url=rr.PREFIX + base64.b64encode(data).decode())
        raw = self.root / f'return-{self.slot}.json'
        raw.write_text(json.dumps(result), encoding='utf-8')
        args = dict(**self.attempt, result_json_path=str(raw), forwarded=True,
                    expected_result_fingerprint=rr.result_fingerprint(result),
                    expected_image_sha256=hashlib.sha256(data).hexdigest())
        args.update(overrides)
        reply = self.run_op('accept-return', **args)
        self.assertEqual(json.loads(raw.read_text('utf-8')), result)
        return reply

    def test_focus_and_resume(self):
        initial = vi.prepare(**self.preview)['visual_inputs']
        local = initial['C01']
        self.assertEqual(local['size'], [8, 8])
        self.assertTrue(local['require_view'])
        self.start()
        # 比观察框宽 2、高 1 的有效原始素材不得被缩放。
        data = self.png((10, 9), 'transparent')
        seen = [local['sha256']]
        work = self.accept(data, seen_sha256=seen)['work']
        self.assertIsNone(work['preflight']['issue'])
        self.assertEqual(work['visual_status'], 'pending')
        self.assertEqual(Path(work['candidate_path']).read_bytes(), data)
        self.assertFalse(work['visual_inputs']['local']['require_view'])
        self.assertEqual(work['size'], [10, 9])
        self.assertEqual(set(work['visual_inputs']), {'local','light','dark'})
        self.assertEqual(sum(t._read(Path(work['qa_record']))['histogram']), 90)
        paths = [Path(v) for v in work['previews'].values()]
        times = [p.stat().st_mtime_ns for p in paths]
        seen += [v['sha256'] for v in work['visual_inputs'].values()]
        resumed = self.run_op('advance', seen_sha256=seen)
        self.assertEqual(resumed['boundary'], 'review')
        self.assertFalse(any(i['require_view'] for i in resumed['work']['visual_inputs'].values()))
        self.assertEqual(times, [p.stat().st_mtime_ns for p in paths])
        self.assertTrue(all(i['require_view'] for i in self.run_op('advance')['work']['visual_inputs'].values()))
        paths[0].write_bytes(b'bad')
        self.assertEqual(self.run_op('advance', seen_sha256=seen)['state'], 'reconcile')
        self.assertEqual(t.status(self.output)['reserved_calls'], 1)
        self.assertEqual(t._read(self.progress)['components'][0]['content_attempts'], 1)

    @staticmethod
    def png(size, mode):
        image = Image.new('RGBA', size, (75,160,10,0 if mode=='empty' else 255))
        if mode == 'transparent':
            image.putpixel((0,0), (0,0,0,0))
            image.putpixel((1,1), (73,56,200,89))
        buffer = io.BytesIO()
        image.save(buffer, 'PNG')
        return buffer.getvalue()

    def test_corrupt_unbound_and_oversize(self):
        self.start()
        png = self.png((12, 12), 'transparent')
        for data in (png[:-4], self.png((8193, 1), 'opaque')):
            self.assertEqual(self.accept(data)['issue'], 'file_or_save_error')
        self.assertEqual(self.accept(png, expected_image_sha256='0'*64)['issue'], 'ownership_uncertain')
        intent = self.stage / 'temp' / (self.attempt['attempt_id'] + '.dispatch-intent.json')
        g.atomic_write_json(intent, dict(t._read(intent), state='available'))
        self.assertEqual(self.accept(png)['issue'], 'ownership_uncertain')
        c = t._read(self.progress)['components'][0]
        self.assertEqual((c['status'], c['attempts'], c['content_attempts']), ('call_reserved',1,0))
        self.assertEqual(t.status(self.output)['reserved_calls'], 1)

    def test_empty_content(self):
        self.start('单图')
        self.assertEqual(self.accept(self.png((11, 10), 'empty'))['work']['preflight']['issue'], 'empty_content')
        self.assertEqual(self.run_op('advance')['boundary'], 'review')

    def test_missing_transparency(self):
        self.start()
        work = self.accept(self.png((13, 10), 'opaque'))['work']
        self.assertEqual(work['preflight']['issue'], 'missing_transparency')
        self.assertEqual(self.run_op('advance')['boundary'], 'review')
        self.assertEqual(t.status(self.output)['reserved_calls'], 1)
        self.assertEqual(t._read(self.progress)['components'][0]['status'], 'saved')

    def test_stale_evidence(self):
        item = vi.prepare(**self.preview)['visual_inputs']['C01']
        seen = [item['sha256']]
        Path(item['path']).write_bytes(b'changed')
        with self.assertRaises(g.GuardError):
            vi.prepare(**self.preview, seen_sha256=seen)
        self.source.write_bytes(self.png((20,24), 'opaque'))
        with self.assertRaises(g.GuardError):
            vi.prepare(**self.preview, seen_sha256=seen)
        self.preview.update(source_sha256=g.sha256_file(self.source))
        self.assertTrue(vi.prepare(**self.preview, seen_sha256=seen)['visual_inputs']['C01']['require_view'])


if __name__ == '__main__':
    unittest.main()
